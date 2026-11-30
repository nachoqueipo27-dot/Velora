import { PreciosPorLista } from './components/PreciosPorLista'
import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useInventarioStore } from '../../store/inventarioStore'
import { useNavigationStore } from '../../store/navigationStore'
import { UNIDADES_MEDIDA, UNIDAD_ABREVIADA, permiteDecimales, type ComponenteConjunto, type MovimientoStock } from '../../types/inventario'
import { LotesProducto } from './components/LotesProducto'
import { BloqueOnline } from './components/BloqueOnline'
import { StockBadge } from './components/StockBadge'
import { CodigosDibujados } from './components/CodigosDibujados'
import { ModalProducto } from './ModalProducto'
import { asignarCodigoInterno } from '../../lib/codigosInternos'
import { DialogoAgregarCodigo } from './components/DialogoAgregarCodigo'
import { detalleDeVenta, historialDePrecios, origenDelMotivo, ultimaCompra, type CambioPrecio, type DetalleVenta, type UltimaCompra } from '../../lib/fichaProducto'
import { toast } from '../../store/toastStore'
import { autorizar } from '../../lib/autorizacion'
import { ArrowLeft, ChevronDown, ImageOff } from 'lucide-react'
import { format } from 'date-fns'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { Boton, Dialogo, Segmentado, campo, etiqueta } from '../../components/ui/kit'

// Ficha del producto (Producto.dc.html): cabecera con nombre, categoría, estado y acciones;
// tarjetas de stock, precio, costo y margen (costo y margen con permiso); movimientos de stock
// (cada uno lleva a su origen), historial de precios, códigos dibujados, lotes y última compra.

interface FichaProductoProps {
  onVolver: () => void
  /** Abre Imprimir etiquetas con este producto (y este código, si se elige uno). */
  onImprimirEtiqueta?: (productoId: number, codigo?: string) => void
  /** Abre la pestaña Ingresos (un movimiento de "Agregar stock"). */
  onIrIngresos?: () => void
}

const LABEL_UNIDAD: Record<string, string> = Object.fromEntries(UNIDADES_MEDIDA.map(u => [u.value, u.label.toLowerCase()]))
const pesos = formatearPesos
const pct = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`
const fechaCorta = (iso: string) => format(new Date(iso), 'dd/MM')
const FORMA: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', saldo_favor: 'Saldo a favor', cambio: 'Cambio' }

const Tarjeta = ({ label, valor, nota, notaClase }: { label: string; valor: string; nota?: string; notaClase?: string }) => (
  <div className="min-w-0 rounded-tarjeta border border-borde bg-superficie p-4">
    <div className="font-mono text-etiqueta uppercase text-texto-3">{label}</div>
    <div className="mt-2 truncate font-mono text-[24px] font-semibold tracking-[-0.02em] tabular-nums">{valor}</div>
    {nota && <div className={cn('mt-1 truncate text-[12px] text-texto-2', notaClase)}>{nota}</div>}
  </div>
)

/**
 * Stock con que quedó el producto después de cada movimiento (lista de la más nueva a la más
 * vieja). Se reconstruye hacia atrás desde el stock actual; un ajuste fija el valor (y desde un
 * ajuste viejo se sigue hacia adelante). Lo que no se puede saber queda en null.
 */
function stockDespues(movs: MovimientoStock[], stockActual: number): (number | null)[] {
  const q: (number | null)[] = movs.map(() => null)
  let despues: number | null = stockActual
  movs.forEach((m, i) => {
    if (m.tipo === 'ajuste') { q[i] = m.cantidad; despues = null; return }
    q[i] = despues
    if (despues !== null) despues = m.tipo === 'entrada' ? despues - m.cantidad : despues + m.cantidad
  })
  let antes: number | null = null
  for (let i = movs.length - 1; i >= 0; i--) {
    const m = movs[i]
    if (q[i] !== null) { antes = q[i]; continue }
    if (antes === null) continue
    antes = m.tipo === 'entrada' ? antes + m.cantidad : Math.max(0, antes - m.cantidad)
    q[i] = antes
  }
  return q.map(v => (v === null ? null : Math.round(v * 1000) / 1000))
}

export const FichaProducto = ({ onVolver, onImprimirEtiqueta, onIrIngresos }: FichaProductoProps) => {
  const { productoSeleccionado, movimientos, cargarMovimientos, cargarComponentes, ajustarStock } = useInventarioStore()
  const { setModule, pedir } = useNavigationStore()
  const ed = useEdicion('inventario')
  const verCostos = usePermiso('inventario') === 'editar'
  const [comps, setComps] = useState<ComponenteConjunto[]>([])
  const [ajuste, setAjuste] = useState(false)
  const [editar, setEditar] = useState(false)
  const [versionCodigos, setVersionCodigos] = useState(0)
  const [agregarCodigo, setAgregarCodigo] = useState(false)
  const [historial, setHistorial] = useState<CambioPrecio[]>([])
  const [compra, setCompra] = useState<UltimaCompra | null>(null)
  const [abierto, setAbierto] = useState<number | null>(null)
  const [venta, setVenta] = useState<DetalleVenta | null | 'cargando'>(null)

  const p = productoSeleccionado

  useEffect(() => {
    if (!p) return
    cargarMovimientos(p.id)
    if (p.tipo === 'conjunto') cargarComponentes(p.id).then(setComps)
    historialDePrecios(p.id).then(setHistorial).catch(e => console.error('historial de precios', e))
    ultimaCompra(p.id).then(setCompra).catch(e => console.error('última compra', e))
  }, [p, cargarMovimientos, cargarComponentes])

  const generarCodigo = async () => {
    if (!p) return
    try {
      const codigo = await asignarCodigoInterno(p.id)
      toast.success(`Código ${codigo} generado`)
      setVersionCodigos(v => v + 1)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo generar el código')
    }
  }

  if (!p) return null

  const unidad = permiteDecimales(p.unidadMedida) ? UNIDAD_ABREVIADA[p.unidadMedida] : ''
  const cant = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: 3 })}${unidad ? ` ${unidad}` : ''}`
  const margenPct = p.precio > 0 ? ((p.precio - p.precioCosto) / p.precio) * 100 : 0
  const ultimoPrecio = historial.find(h => h.tipo === 'precio')
  const ultimoCosto = historial.find(h => h.tipo === 'costo')
  // Margen antes del último cambio de costo (con el precio que tenía en ese momento).
  const margenAntes = (() => {
    if (!ultimoCosto || ultimoCosto.anterior <= 0) return null
    const despues = historial.filter(h => h.tipo === 'precio' && h.fecha > ultimoCosto.fecha)
    const precioEntonces = despues.length ? despues[despues.length - 1].anterior : p.precio
    return precioEntonces > 0 ? ((precioEntonces - ultimoCosto.anterior) / precioEntonces) * 100 : null
  })()

  // Movimiento → su origen.
  const abrirMovimiento = async (m: MovimientoStock) => {
    const o = origenDelMotivo(m.motivo)
    if (o.tipo === 'venta') {
      if (abierto === m.id) { setAbierto(null); return }
      setAbierto(m.id); setVenta('cargando')
      setVenta(await detalleDeVenta(o.numero).catch(() => null))
    }
    else if (o.tipo === 'ingreso') onIrIngresos?.()
    else if (o.tipo === 'recepcion') pedir({ modulo: 'proveedores', seccion: 'recepciones' })
    else if (o.tipo === 'modulo') setModule(o.modulo)
  }

  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div className="flex min-w-0 items-end gap-3">
          {p.imagen
            ? <img src={p.imagen} alt="" className="h-14 w-14 shrink-0 rounded-tarjeta object-cover" />
            : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-tarjeta bg-superficie-suave"><ImageOff size={18} className="text-texto-3" /></span>}
          <div className="min-w-0">
            <button type="button" onClick={onVolver} className="flex items-center gap-1 text-[13px] text-texto-2 hover:text-texto">
              <ArrowLeft size={13} /> Inventario
            </button>
            <h1 className="mt-1 truncate text-[26px] font-semibold tracking-[-0.02em]">{p.nombre || 'Sin nombre'}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-seccion text-texto-2">
              {p.categoriaNombre || 'Sin categoría'} · {p.tipo === 'conjunto' ? 'conjunto' : `se vende por ${LABEL_UNIDAD[p.unidadMedida] ?? p.unidadMedida}`}
              {p.borrador && <span className="rounded-pastilla bg-superficie-suave px-2 text-[12px]">Borrador</span>}
              {!p.activo && <span className="rounded-pastilla bg-superficie-suave px-2 text-[12px]">Inactivo</span>}
              {p.trazabilidad !== 'ninguna' && <span className="rounded-pastilla bg-alerta-suave px-2 text-[12px] text-alerta">{p.trazabilidad === 'serie' ? 'Por serie' : 'Por lote'}</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {onImprimirEtiqueta && <Boton onClick={() => onImprimirEtiqueta(p.id)}>Imprimir etiqueta</Boton>}
          {p.tipo === 'simple' && <Boton onClick={() => setAjuste(true)} {...ed}>Ajustar stock</Boton>}
          <Boton principal onClick={() => setEditar(true)} {...ed}>Editar</Boton>
        </div>
      </header>

      <div className={cn('grid grid-cols-2 gap-3', verCostos ? 'xl:grid-cols-4' : 'xl:grid-cols-2')}>
        <Tarjeta label="Stock" valor={p.tipo === 'conjunto' ? '—' : cant(p.stock)}
          nota={p.tipo === 'conjunto' ? 'Se arma con sus componentes' : `Mínimo ${cant(p.stockMinimo)}`}
          notaClase={p.tipo === 'simple' && p.stock <= p.stockMinimo ? 'text-alerta' : undefined} />
        <Tarjeta label="Precio" valor={pesos(p.precio)} nota={ultimoPrecio ? `Actualizado el ${fechaCorta(ultimoPrecio.fecha)}` : 'Sin cambios registrados'} />
        {verCostos && (
          <Tarjeta label="Costo" valor={p.precioCosto ? `${pesos(p.precioCosto)}${p.monedaCosto === 'USD' ? ' USD' : ''}` : '—'}
            nota={ultimoCosto?.porcentaje != null ? `${ultimoCosto.porcentaje > 0 ? '↑' : '↓'} ${pct(Math.abs(ultimoCosto.porcentaje))} en el último cambio (${fechaCorta(ultimoCosto.fecha)})` : 'Sin cambios registrados'}
            notaClase={ultimoCosto?.porcentaje != null && ultimoCosto.porcentaje > 0 ? 'text-error' : undefined} />
        )}
        {verCostos && (
          <Tarjeta label="Margen" valor={p.precio > 0 && p.precioCosto > 0 ? pct(margenPct) : '—'}
            nota={margenAntes !== null ? `Era ${pct(margenAntes)}` : `${pesos(p.precio - p.precioCosto)} por ${p.tipo === 'simple' && unidad ? unidad : 'unidad'}`}
            notaClase={margenPct < 0 ? 'text-error' : undefined} />
        )}
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
          {/* Movimientos de stock */}
          <section className="overflow-hidden rounded-panel border border-borde bg-superficie">
            <div className="flex items-baseline gap-3.5 border-b border-borde px-[18px] py-4">
              <h2 className="m-0 flex-1 text-[15px] font-semibold">Movimientos de stock</h2>
              {movimientos.length > 0 && <>
                <span className="w-20 shrink-0 text-right font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">Cantidad</span>
                <span className="w-20 shrink-0 text-right font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">Quedó en</span>
              </>}
            </div>
            {movimientos.length === 0 ? (
              <p className="px-[18px] py-6 text-texto-3">Sin movimientos registrados.</p>
            ) : (() => { const quedo = stockDespues(movimientos, p.stock); return movimientos.map((m, idx) => {
              const o = origenDelMotivo(m.motivo)
              const conEnlace = o.tipo !== 'ajuste'
              const signo = m.tipo === 'entrada' ? '+' : m.tipo === 'salida' ? '−' : '='
              const estaAbierto = abierto === m.id
              return (
                <div key={m.id} className={cn('border-b border-borde last:border-0', estaAbierto && 'bg-fondo')}>
                  <div className="flex items-center gap-3.5 px-[18px] py-3 text-seccion">
                    <span className="w-[92px] shrink-0 font-mono text-[12px] text-texto-2">{format(new Date(m.fecha), 'dd/MM HH:mm')}</span>
                    <span className="min-w-0 flex-1">
                      {conEnlace ? (
                        <button type="button" onClick={() => void abrirMovimiento(m)} className="flex max-w-full items-center gap-1 text-left font-medium underline-offset-2 hover:underline">
                          <span className="truncate">{m.motivo}</span>
                          {o.tipo === 'venta' && <ChevronDown size={14} className={cn('shrink-0 text-texto-3 transition-transform', estaAbierto && 'rotate-180')} />}
                        </button>
                      ) : <span className="block truncate font-medium">{m.motivo || (m.tipo === 'ajuste' ? 'Ajuste manual' : 'Movimiento')}</span>}
                      {m.lote && !m.motivo?.includes(m.lote) && <span className="block truncate text-[12px] text-texto-3">Lote {m.lote}</span>}
                    </span>
                    <span className={cn('w-20 shrink-0 text-right font-mono font-semibold tabular-nums', m.tipo === 'entrada' && 'text-ok')}>
                      {signo}{cant(m.cantidad)}
                    </span>
                    <span className="w-20 shrink-0 text-right font-mono text-texto-2 tabular-nums" title="Quedó en">
                      {quedo[idx] === null ? '—' : cant(quedo[idx]!)}
                    </span>
                  </div>
                  {estaAbierto && (
                    <div className="pb-3.5 pl-[124px] pr-[18px] text-[13px] leading-relaxed text-texto-2">
                      {venta === 'cargando' ? 'Cargando…' : !venta ? 'No se encontró la venta.' : (
                        <>
                          {venta.items.map((i, k) => (
                            <span key={i.id}>{k > 0 && ' · '}<span className={cn(i.nombre === p.nombre && 'font-medium text-texto')}>{i.nombre} ×{i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })}</span></span>
                          ))}
                          <br />Total <span className="font-mono">{pesos(venta.total)}</span> · {FORMA[venta.formaPago] ?? venta.formaPago}{venta.empleado ? ` · ${venta.empleado}` : ''}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            }) })()}
          </section>

          {/* Historial de precios */}
          <section className="overflow-hidden rounded-panel border border-borde bg-superficie">
            <h2 className="m-0 border-b border-borde px-[18px] py-4 text-[15px] font-semibold">Historial de precios</h2>
            {historial.filter(h => verCostos || h.tipo === 'precio').length === 0 ? (
              <p className="px-[18px] py-6 text-texto-3">Sin cambios de precio registrados.</p>
            ) : historial.filter(h => verCostos || h.tipo === 'precio').map(h => (
              <div key={h.id} className="flex items-center gap-3.5 border-b border-borde px-[18px] py-3 text-seccion last:border-0">
                <span className="w-[92px] shrink-0 font-mono text-[12px] text-texto-2">{format(new Date(h.fecha), 'dd/MM/yy')}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{h.tipo === 'costo' ? 'Costo' : 'Precio de venta'}</span>
                  <span className="block truncate text-[12px] text-texto-3">{h.motivo || '—'} · {h.aplicadoPor}</span>
                </span>
                <span className="shrink-0 text-right font-mono tabular-nums">
                  <span className="text-texto-3 line-through">{pesos(h.anterior)}</span> {pesos(h.nuevo)}
                </span>
                {h.porcentaje != null && (
                  <span className={cn('w-14 shrink-0 text-right font-mono text-[12px]', h.porcentaje > 0 ? (h.tipo === 'costo' ? 'text-error' : 'text-ok') : 'text-texto-2')}>
                    {h.porcentaje > 0 ? '+' : ''}{pct(h.porcentaje)}
                  </span>
                )}
              </div>
            ))}
          </section>
        </div>

        <aside className="flex min-w-0 max-w-[420px] flex-[1_1_320px] flex-col gap-3">
          <CodigosDibujados productoId={p.id} version={`${p.actualizadoEn}-${versionCodigos}`}
            accion={c => onImprimirEtiqueta ? (
              <button type="button" onClick={() => onImprimirEtiqueta(p.id, c.codigo)}
                className="h-8 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] font-medium text-texto hover:bg-superficie-suave">
                Imprimir etiqueta
              </button>
            ) : null}
            sinCodigos={verCostos ? <Boton principal className="self-start" onClick={() => void generarCodigo()}>Generar código</Boton> : null}
            encabezado={verCostos ? (
              <button type="button" onClick={() => setAgregarCodigo(true)} {...ed}
                className="h-[30px] rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] text-texto hover:bg-superficie-suave disabled:opacity-40">Agregar</button>
            ) : null} />
          <DialogoAgregarCodigo productoId={p.id} nombre={p.nombre} abierto={agregarCodigo} onCerrar={() => setAgregarCodigo(false)}
            onGuardado={() => setVersionCodigos(v => v + 1)} />

          {p.tipo === 'simple' && (
            <LotesProducto productoId={p.id} version={p.actualizadoEn} unidad={unidad} />
          )}

          {(p.tipo === 'simple' || p.tipo === 'conjunto') && <BloqueOnline productoId={p.id} version={p.actualizadoEn} />}
          {/* 42e: el precio en cada lista de precios. */}
          <PreciosPorLista producto={p} />

          {p.tipo === 'conjunto' && (
            <section className="rounded-panel border border-borde bg-superficie p-[18px]">
              <div className="font-mono text-etiqueta uppercase text-texto-3">Componentes</div>
              {comps.map(c => (
                <div key={c.id} className="mt-1 flex items-center justify-between gap-2 border-t border-borde py-2.5 text-seccion first:border-0">
                  <span className="min-w-0 truncate"><span className="font-mono">{c.cantidad}×</span> {c.componenteNombre}</span>
                  <StockBadge stock={c.stockComponente} stockMinimo={0} texto={String(c.stockComponente)} />
                </div>
              ))}
            </section>
          )}

          {compra && (
            <section className="flex flex-col gap-2.5 rounded-panel border border-borde bg-superficie p-[18px] text-seccion">
              <div className="font-mono text-etiqueta uppercase text-texto-3">Proveedor</div>
              <button type="button" onClick={() => pedir({ modulo: 'proveedores', seccion: 'ficha', id: compra.proveedorId })}
                className="self-start font-medium underline-offset-2 hover:underline">{compra.proveedor}</button>
              <div className="text-texto-2">
                Última compra {fechaCorta(compra.fecha)} · {cant(compra.cantidad)}{verCostos && compra.costo ? <> a <span className="font-mono">{pesos(compra.costo)}</span></> : ''}
              </div>
            </section>
          )}
        </aside>
      </div>

      <ModalAjuste open={ajuste} onClose={() => setAjuste(false)} stockActual={p.stock} unidad={unidad}
        onConfirm={async (c, tipo, motivo) => {
          setAjuste(false)
          const queda = tipo === 'entrada' ? p.stock + c : tipo === 'salida' ? p.stock - c : c
          if (await autorizar({ accion: 'ajustar_stock', titulo: `Ajustar el stock de ${p.nombre}`, resumen: [`Hay ${cant(p.stock)}`, `Queda en ${cant(queda)}`] })) ajustarStock(p.id, c, tipo, motivo)
        }} />
      <ModalProducto open={editar} producto={p} tipoInicial={p.tipo === 'conjunto' ? 'conjunto' : 'simple'} onClose={() => setEditar(false)} />
    </div>
  )
}

type TipoAjuste = 'entrada' | 'salida' | 'ajuste'

/** Ajustar stock: sumar, restar o fijar el valor, siempre con motivo. */
const ModalAjuste = ({ open, onClose, onConfirm, stockActual, unidad }: {
  open: boolean; onClose: () => void; onConfirm: (cant: number, tipo: TipoAjuste, motivo: string) => void; stockActual: number; unidad: string
}) => {
  const [tipo, setTipo] = useState<TipoAjuste>('entrada')
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState('')
  useEffect(() => { if (open) { setTipo('entrada'); setCantidad(''); setMotivo('') } }, [open])
  const valido = cantidad !== '' && motivo.trim() !== ''
  const n = Number(cantidad) || 0
  const queda = tipo === 'entrada' ? stockActual + n : tipo === 'salida' ? Math.max(0, stockActual - n) : n

  return (
    <Dialogo abierto={open} titulo="Ajustar stock" onCerrar={onClose}
      acciones={<>
        <Boton onClick={onClose}>Cancelar</Boton>
        <Boton principal disabled={!valido} onClick={() => onConfirm(n, tipo, motivo.trim())}>Confirmar</Boton>
      </>}>
      <div className="flex flex-col gap-3 pb-1">
        <p className="text-[13px] text-texto-2">Stock actual: <span className="font-mono text-texto">{stockActual}{unidad ? ` ${unidad}` : ''}</span></p>
        <Segmentado etiqueta="Tipo de movimiento" valor={tipo} onCambiar={setTipo}
          opciones={[{ id: 'entrada', label: 'Sumar' }, { id: 'salida', label: 'Restar' }, { id: 'ajuste', label: 'Fijar valor' }]} />
        <label className={etiqueta}>{tipo === 'ajuste' ? 'Nuevo stock' : 'Cantidad'}
          <input type="number" value={cantidad} onChange={e => setCantidad(e.target.value)} autoFocus className={cn(campo, 'text-right font-mono')} />
        </label>
        <label className={etiqueta}>Motivo *
          <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej. conteo, rotura, regalo" className={campo} />
          <span className="text-[12px] text-texto-3">Queda en los movimientos del producto.</span>
        </label>
        {cantidad !== '' && <p className="text-[13px] text-texto-2">Queda en <span className="font-mono font-medium text-texto">{queda}{unidad ? ` ${unidad}` : ''}</span></p>}
      </div>
    </Dialogo>
  )
}
