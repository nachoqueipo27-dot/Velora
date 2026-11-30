import { numeroVenta } from '../../lib/ticket/contenido'
import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { getDb } from '../../db'
import { useCajaStore, itemsDeVentas } from '../../store/cajaStore'
import { useNavigationStore } from '../../store/navigationStore'
import { FORMAS_PAGO_CAJA, type CobroCaja, type FormaPago, type ItemVentaCaja } from '../../types/caja'
import { UNIDAD_ABREVIADA } from '../../types/inventario'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { autorizar } from '../../lib/autorizacion'
import { useEdicion } from '../../lib/permisos'
import { BotonesVenta } from '../../components/ticket/BotonesVenta'
import { asegurarCajaAbierta } from '../../lib/caja/apertura'
import { Boton, BotonIcono, Dialogo, Pastilla, cabeceraTabla, campo, etiqueta } from './ui'

const money = formatearPesos
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
const FORMA: Record<string, string> = { ...Object.fromEntries(FORMAS_PAGO_CAJA.map(f => [f.value, f.label])), qr: 'QR Mercado Pago', tiendanube: 'Tiendanube', mercadolibre: 'Mercado Libre' }

// Cantidad legible: "2" para unidades, "0,5 kg" para lo fraccionable.
const cantidadDe = (i: ItemVentaCaja) => {
  const n = i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })
  return i.unidadMedida === 'unidad' ? n : `${n} ${UNIDAD_ABREVIADA[i.unidadMedida]}`
}

// Lo que se vendió, en una línea: "Pan, Coca 500 +3".
const resumenVenta = (items: ItemVentaCaja[] | undefined) => {
  if (!items) return '…'
  if (items.length === 0) return 'Venta sin detalle'
  const partes = items.slice(0, 3).map(i => i.nombre).join(', ')
  return items.length > 3 ? `${partes} +${items.length - 3}` : partes
}

const origenDe = (c: CobroCaja): { label: string; tono: 'neutro' | 'ok' | 'info' | 'alerta' } => {
  if (c.devolucionId != null) return { label: 'Devolución', tono: 'alerta' }
  if (c.otId != null) return { label: 'OT', tono: 'info' }
  if (c.ventaPosId != null) return { label: 'POS', tono: 'ok' }
  return { label: 'Manual', tono: 'neutro' }
}

interface DatosVenta { numero: number; empleado: string | null }

/** Cobros del día. Las ventas del POS se despliegan con sus ítems, cantidades, precios y total. */
export const RegistroCobros = () => {
  const { cobrosHoy, diaYaCerrado, agregarCobro, eliminarCobro } = useCajaStore()
  const setModule = useNavigationStore(s => s.setModule)
  const verDevoluciones = useNavigationStore(s => s.modulosVisibles.includes('devoluciones'))
  const ed = useEdicion('caja-diaria')
  const [monto, setMonto] = useState('')
  const [formaPago, setFormaPago] = useState<FormaPago>('efectivo')
  const [concepto, setConcepto] = useState('')
  const [aEliminar, setAEliminar] = useState<CobroCaja | null>(null)
  const [itemsPorVenta, setItemsPorVenta] = useState<Record<number, ItemVentaCaja[]>>({})
  const [ventas, setVentas] = useState<Record<number, DatosVenta>>({})
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set())

  // Qué se vendió en cada cobro del POS, y el número y el cajero de cada venta.
  useEffect(() => {
    let vigente = true
    const ids = cobrosHoy.map(c => c.ventaPosId).filter((id): id is number => id != null)
    itemsDeVentas(ids)
      .then(items => { if (vigente) setItemsPorVenta(items) })
      .catch(e => console.error('caja: no se pudieron leer los ítems de las ventas', e))
    if (ids.length) {
      getDb().then(db => db.select<{ id: number; numero: number; empleado_nombre: string | null }[]>(
        `SELECT id, numero, empleado_nombre FROM ventas_pos WHERE id IN (${ids.map(() => '?').join(', ')})`, ids))
        .then(f => { if (vigente) setVentas(Object.fromEntries(f.map(v => [v.id, { numero: v.numero, empleado: v.empleado_nombre }]))) })
        .catch(e => console.error('caja: datos de las ventas', e))
    }
    return () => { vigente = false }
  }, [cobrosHoy])

  const alternar = (id: number) => setAbiertos(prev => {
    const s = new Set(prev)
    if (s.has(id)) s.delete(id); else s.add(id)
    return s
  })

  const montoNum = aCentavos(Number(monto) || 0) // el input es en pesos; se guarda en centavos
  const valido = montoNum > 0 && !diaYaCerrado && !ed.disabled

  const registrar = async () => {
    if (!valido) return
    if (!(await asegurarCajaAbierta())) return
    await agregarCobro({ monto: montoNum, formaPago, concepto })
    setMonto(''); setConcepto(''); setFormaPago('efectivo')
  }

  // Más nuevos arriba, como en el diseño.
  const lista = [...cobrosHoy].reverse()

  return (
    <div className="flex h-full flex-col">
      {/* Cobro manual */}
      {diaYaCerrado ? (
        <div className="border-b border-borde px-[18px] py-3 text-[13px] text-texto-2">
          La caja del día ya fue cerrada. No se pueden registrar nuevos cobros.
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2 border-b border-borde bg-fondo px-[18px] py-3">
          <label className={cn(etiqueta, 'w-32')}>Monto
            <input type="number" min={0} value={monto} onChange={e => setMonto(e.target.value)} placeholder="0"
              onKeyDown={e => e.key === 'Enter' && registrar()} className={cn(campo, 'text-right font-mono')} />
          </label>
          <label className={cn(etiqueta, 'w-40')}>Forma de pago
            <select value={formaPago} onChange={e => setFormaPago(e.target.value as FormaPago)} className={campo}>
              {FORMAS_PAGO_CAJA.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </label>
          <label className={cn(etiqueta, 'min-w-[200px] flex-1')}>Concepto
            <input value={concepto} onChange={e => setConcepto(e.target.value)} placeholder="Detalle del cobro"
              onKeyDown={e => e.key === 'Enter' && registrar()} className={campo} />
          </label>
          <Boton principal onClick={registrar} disabled={!valido} {...ed}><Plus size={14} />Registrar cobro</Boton>
        </div>
      )}

      {lista.length === 0 ? (
        <div className="p-10 text-center text-texto-3">Sin cobros registrados hoy</div>
      ) : lista.map(c => {
        const o = origenDe(c)
        const manual = c.otId == null && c.ventaPosId == null && c.devolucionId == null
        const esVenta = c.ventaPosId != null
        const items = esVenta ? itemsPorVenta[c.ventaPosId!] : undefined
        const datos = esVenta ? ventas[c.ventaPosId!] : undefined
        const abierto = esVenta && abiertos.has(c.id)
        const titulo = esVenta
          ? `Venta ${datos ? numeroVenta(datos.numero) : ''} · ${items ? `${items.length} producto${items.length === 1 ? '' : 's'}` : '…'}`
          : c.concepto || (c.otId != null ? 'Cobro de OT' : 'Cobro')
        const fila = (
          <>
            <span className="w-11 shrink-0 font-mono text-[12px] text-texto-2">{hora(c.fecha)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-seccion font-medium">{titulo}</span>
              <span className="mt-0.5 block truncate text-[12px] text-texto-2">{esVenta ? resumenVenta(items) : o.label === 'OT' ? c.concepto ?? 'Orden de trabajo' : c.devolucionId != null ? 'Se le devolvió al cliente: sale de la caja' : 'Cobro manual'}</span>
            </span>
            {!esVenta && <Pastilla tono={o.tono}>{o.label}</Pastilla>}
            <Pastilla>{FORMA[c.formaPago] ?? c.formaPago}</Pastilla>
            <span className={cn('w-24 shrink-0 text-right font-mono text-[15px] font-semibold tabular-nums', c.monto < 0 && 'text-error')}>{money(c.monto)}</span>
          </>
        )
        return (
          <div key={c.id} className={cn('border-b border-borde last:border-0', abierto && 'bg-fondo')}>
            {esVenta ? (
              <button type="button" onClick={() => alternar(c.id)} aria-expanded={abierto}
                className="flex w-full items-center gap-3.5 px-[18px] py-3.5 text-left hover:bg-fondo">
                {fila}
                <ChevronDown size={16} aria-hidden="true" className={cn('shrink-0 text-texto-3 transition-transform', abierto && 'rotate-180')} />
              </button>
            ) : (
              <div className="flex items-center gap-3.5 px-[18px] py-3.5">
                {fila}
                <span className="flex w-7 shrink-0 justify-end">
                  {manual && !diaYaCerrado && (
                    <BotonIcono onClick={() => setAEliminar(c)} {...ed} aria-label="Eliminar cobro" className="hover:bg-error/10 hover:text-error"><Trash2 size={14} /></BotonIcono>
                  )}
                </span>
              </div>
            )}

            {abierto && (
              <div className="pb-[18px] pl-[76px] pr-[18px] pt-1">
                {!items ? (
                  <span className="text-[12px] text-texto-3">Cargando…</span>
                ) : items.length === 0 ? (
                  <span className="text-[12px] text-texto-3">Esta venta no tiene ítems guardados.</span>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-[13px] tabular-nums">
                        <thead><tr className={cabeceraTabla}>
                          <th className="py-2.5 font-normal">Producto</th>
                          <th className="py-2.5 text-right font-normal">Cant.</th>
                          <th className="py-2.5 text-right font-normal">Precio</th>
                          <th className="py-2.5 text-right font-normal">Desc.</th>
                          <th className="py-2.5 text-right font-normal">Subtotal</th>
                        </tr></thead>
                        <tbody>
                          {items.map(i => {
                            const desc = Math.round(i.precioUnitario * i.cantidad) - i.subtotal
                            return (
                              <tr key={i.id} className="border-t border-borde">
                                <td className="py-2.5">
                                  {i.nombre}
                                  {i.libre && <span className="ml-2 text-[11px] text-texto-3">Producto X{i.codigo ? ` · ${i.codigo}` : ''}</span>}
                                </td>
                                <td className="py-2.5 text-right font-mono">{cantidadDe(i)}</td>
                                <td className="py-2.5 text-right font-mono text-texto-2">{money(i.precioUnitario)}</td>
                                <td className="py-2.5 text-right font-mono text-texto-2">{desc > 0 ? money(desc) : '—'}</td>
                                <td className="py-2.5 text-right font-mono font-medium">{money(i.subtotal)}</td>
                              </tr>
                            )
                          })}
                          {(() => {
                            // Descuento general de la venta: lo que no llegó al cobro.
                            const descuento = items.reduce((t, i) => t + i.subtotal, 0) - c.monto
                            return descuento > 0 && (
                              <tr className="border-t border-borde">
                                <td colSpan={4} className="py-2.5 text-texto-2">Descuento de la venta</td>
                                <td className="py-2.5 text-right font-mono text-texto-2">− {money(descuento)}</td>
                              </tr>
                            )
                          })()}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-borde-fuerte pt-3">
                      <div className="text-[13px] text-texto-2">
                        {FORMA[c.formaPago] ?? c.formaPago}{datos?.empleado ? ` · Cajero: ${datos.empleado}` : ''}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mr-2 font-mono text-seccion font-semibold tabular-nums">Total {money(c.monto)}</span>
                        {c.ventaPosId != null && datos
                          ? <BotonesVenta ventaId={c.ventaPosId} numero={datos.numero} />
                          : verDevoluciones && <Boton className="h-[34px] px-3.5" onClick={() => setModule('devoluciones')}>Devolución o cambio</Boton>}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}

      <Dialogo abierto={aEliminar !== null} titulo="Eliminar cobro" onCerrar={() => setAEliminar(null)} ancho="w-[400px]"
        acciones={<>
          <Boton onClick={() => setAEliminar(null)}>Cancelar</Boton>
          <Boton peligro onClick={async () => {
            const c = aEliminar
            setAEliminar(null)
            if (c && await autorizar({ accion: 'anular_venta', titulo: `Borrar el cobro de ${money(c.monto)}`, resumen: [c.concepto || 'Cobro manual', money(c.monto)] })) await eliminarCobro(c.id)
          }}>Eliminar</Boton>
        </>}>
        <p className="pb-2 text-[13px] text-texto-2">
          ¿Eliminar el cobro manual <span className="text-texto">{aEliminar?.concepto || ''}</span> por <span className="font-mono">{money(aEliminar?.monto ?? 0)}</span>?
        </p>
      </Dialogo>
    </div>
  )
}
