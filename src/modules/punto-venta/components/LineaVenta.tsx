import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, MessageCircle } from 'lucide-react'
import { usePosStore } from '../../../store/posStore'
import type { ItemCarrito } from '../../../types/pos'
import { permiteDecimales } from '../../../types/inventario'
import { cn } from '../../../lib/utils'
import { aCentavos, formatearPesos, porCantidad } from '../../../lib/dinero'
import { autorizar } from '../../../lib/autorizacion'
import { registrarActividad } from '../../../lib/registrarActividad'
import { ProfesionalDelServicio } from './ProfesionalDelServicio'
import { Foto } from './Foto'
import type { PermisosVenta } from '../permisosVenta'

// Una línea de la venta (42e, PosNuevo.dc.html): cerrada muestra foto, nombre, "9,5 kg × $ 9.900" o
// "2 u. × $ 3.000", el total y el descuento. Con un toque se abre (una sola a la vez; la última
// agregada queda abierta): cantidad con − y +, precio (solo con el permiso "Cambiar el precio en el
// POS"), descuento con Sin desc. / 5 / 10 / 15 % (más del límite pide el PIN de un superior), Nota y
// Quitar. Los servicios con su profesional, las sesiones de paquete, las promos y los premios, como antes.

const num = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 3 })
const unidad = (i: ItemCarrito) => (i.unidadMedida === 'kilogramo' ? 'kg' : i.unidadMedida === 'metro' ? 'm' : i.unidadMedida === 'litro' ? 'L' : i.unidadMedida === 'caja' ? 'cajas' : 'u.')
const campoNum = 'h-10 w-full min-w-0 rounded-control border border-borde-fuerte bg-superficie px-2.5 text-right font-mono text-[15px] text-texto outline-none focus:border-texto disabled:bg-fondo disabled:text-texto-2'

export const LineaVenta = ({ item, abierta, permisos }: { item: ItemCarrito; abierta: boolean; permisos: PermisosVenta }) => {
  const { tipoDescuentoGlobal, actualizarCantidad, actualizarDescuentoItem, quitarProducto, itemEnEdicion, limpiarItemEnEdicion, setAbierto, setNotaItem, setPctAutorizado } = usePosStore()
  const decimales = permiteDecimales(item.unidadMedida)
  const minimo = decimales ? 0.001 : 1
  const cantidadRef = useRef<HTMLInputElement>(null)
  const [cant, setCant] = useState(num(item.cantidad))
  const [precio, setPrecio] = useState(String(item.precioUnitario / 100).replace('.', ','))
  const [desc, setDesc] = useState(item.descuentoItem ? String(item.descuentoItem).replace('.', ',') : '')
  const [nota, setNota] = useState<string | null>(null)
  useEffect(() => { setCant(num(item.cantidad)) }, [item.cantidad])
  useEffect(() => { setPrecio(String(item.precioUnitario / 100).replace('.', ',')) }, [item.precioUnitario])
  useEffect(() => { setDesc(item.descuentoItem ? String(item.descuentoItem).replace('.', ',') : '') }, [item.descuentoItem])

  // Al re-tocar un producto fraccionable (metros, litros), la línea se abre y la cantidad recibe el foco.
  useEffect(() => {
    if (itemEnEdicion !== item.productoId || !abierta) return
    cantidadRef.current?.focus(); cantidadRef.current?.select()
    limpiarItemEnEdicion()
  }, [itemEnEdicion, item.productoId, abierta, limpiarItemEnEdicion])

  const leer = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'))
  const fijarCantidad = (n: number) => { if (Number.isFinite(n) && n > 0) actualizarCantidad(item.productoId, Math.max(minimo, n)) }

  // Cambiar el precio solo para esta venta: según el rol, puede, con autorización o no puede.
  const cambiarPrecio = async () => {
    const nuevo = aCentavos(precio.replace(/\./g, '').replace(',', '.'))
    if (!(nuevo > 0) || nuevo === item.precioUnitario) { setPrecio(String(item.precioUnitario / 100).replace('.', ',')); return }
    const ok = await autorizar({
      accion: 'cambiar_precio_pos', titulo: `Cobrar ${item.nombre} a ${formatearPesos(nuevo)}`,
      resumen: [`Precio ${formatearPesos(item.precioUnitario)}`, `Nuevo ${formatearPesos(nuevo)}`],
    })
    if (!ok) { setPrecio(String(item.precioUnitario / 100).replace('.', ',')); return }
    usePosStore.getState().cambiarPrecioItem(item.productoId, nuevo)
    await registrarActividad({ modulo: 'Punto de Venta', accion: 'Cambió un precio en la venta', detalle: `${item.nombre}: ${formatearPesos(item.precioUnitario)} → ${formatearPesos(nuevo)} (por ${ok.autorizo})` })
  }

  /** Un descuento del ítem: si pasa el límite sin PIN (y no se autorizó ya), pide el del superior. */
  const aplicarDescuento = async (valor: number) => {
    const v = Math.max(0, valor || 0)
    if (tipoDescuentoGlobal === 'porcentaje' && v > permisos.umbral + 1e-9 && v > usePosStore.getState().pctAutorizado) {
      const ok = await autorizar({ accion: 'descuento', titulo: `Descuento del ${num(v)} % en ${item.nombre}`, resumen: [`Precio ${formatearPesos(porCantidad(item.precioUnitario, item.cantidad))}`, `Con descuento ${formatearPesos(Math.round(porCantidad(item.precioUnitario, item.cantidad) * (1 - v / 100)))}`] })
      if (!ok) { setDesc(item.descuentoItem ? String(item.descuentoItem) : ''); return }
      setPctAutorizado(v)
    }
    actualizarDescuentoItem(item.productoId, v)
  }

  const descTexto = item.descuentoItem > 0 ? (tipoDescuentoGlobal === 'porcentaje' ? `−${num(item.descuentoItem)} %` : `−${formatearPesos(aCentavos(item.descuentoItem))}`) : null
  const det = item.importeFijo != null ? `${num(item.cantidad)} ${unidad(item)} · etiqueta de balanza` : `${num(item.cantidad)} ${unidad(item)} × ${formatearPesos(item.precioUnitario)}`
  const chips = (
    <>
      {item.tipoItem === 'servicio' && <ProfesionalDelServicio item={item} />}
      {/* 39c: el servicio sale de una sesión del paquete del cliente (va a $ 0). */}
      {item.sesion && (
        <label className={cn('flex items-center gap-1.5 rounded-pastilla px-2 py-px text-[11px]', item.sesion.usar ? 'bg-ok-suave text-ok' : 'border border-borde text-texto-2')} title={`Paquete ${item.sesion.nombre}`}>
          <input type="checkbox" className="accent-acento" checked={item.sesion.usar} onChange={e => usePosStore.getState().setUsarSesion(item.productoId, e.target.checked)} />
          Usa una sesión de su paquete: le quedan {item.sesion.restan}
        </label>
      )}
      {item.tipoItem === 'paquete' && item.formaPaquete && item.formaPaquete !== 'todo' && (
        <span className="rounded-pastilla bg-alerta-suave px-2 py-px text-[11px] text-alerta">{item.formaPaquete === 'mitad' ? 'La mitad queda en la cuenta corriente' : 'Queda en la cuenta corriente'}</span>
      )}
      {item.premio && item.premio.ahorro > 0 && (
        <span className="rounded-pastilla bg-ok-suave px-2 py-px text-[11px] font-medium text-ok" title={item.premio.nombre}>🎁 {item.premio.nombre} · −{formatearPesos(item.premio.ahorro, { sinCentavosSiCero: true })}</span>
      )}
      {item.promo && (
        <span className="rounded-pastilla bg-acento-suave px-2 py-px text-[11px] font-medium text-acento-texto" title={item.promo.nombre}>{item.promo.etiqueta} · −{formatearPesos(item.promo.ahorro, { sinCentavosSiCero: true })}</span>
      )}
      {item.nota && <span className="rounded-pastilla border border-borde px-2 py-px text-[11px] text-texto-2">Nota: {item.nota}</span>}
    </>
  )
  const conChips = item.tipoItem === 'servicio' || !!item.sesion || (item.tipoItem === 'paquete' && item.formaPaquete && item.formaPaquete !== 'todo') || !!item.premio?.ahorro || !!item.promo || !!item.nota

  return (
    <div className={cn('border-b border-borde', abierta ? 'bg-fondo' : 'bg-superficie')}>
      <button type="button" onClick={() => setAbierto(abierta ? null : item.productoId)} aria-expanded={abierta}
        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left">
        <Foto id={item.productoId} nombre={item.nombre} imagen={item.imagen} className="h-10 w-10 rounded-control" letra="text-[18px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">{item.nombre}</span>
          <span className="block truncate font-mono text-[12.5px] text-texto-2 tabular-nums">{det}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-mono text-[14.5px] font-semibold tabular-nums">{formatearPesos(item.subtotal)}</span>
          {descTexto && <span className="block text-[11.5px] text-ok">{descTexto}</span>}
        </span>
        {abierta ? <ChevronUp size={14} className="shrink-0 text-texto-3" /> : <ChevronDown size={14} className="shrink-0 text-texto-3" />}
      </button>
      {!abierta && conChips && <div className="-mt-1 flex flex-wrap items-center gap-1.5 px-4 pb-2.5 pl-[66px]">{chips}</div>}

      {abierta && (
        <div className="flex flex-col gap-2.5 px-4 pb-3.5 pt-0.5">
          {conChips && <div className="flex flex-wrap items-center gap-1.5">{chips}</div>}
          <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,0.8fr)] items-end gap-2 [&>label]:whitespace-nowrap">
            <label className="flex flex-col gap-1 text-[11px] text-texto-2">Cantidad{decimales ? ` (${unidad(item)})` : ''}
              <span className="flex h-10 items-center rounded-control border border-borde-fuerte bg-superficie">
                <button type="button" aria-label="Restar" disabled={item.cantidad <= minimo + 1e-9}
                  onClick={() => fijarCantidad(decimales ? Math.max(minimo, item.cantidad - 1) : item.cantidad - 1)}
                  className="h-full w-9 shrink-0 text-[18px] text-texto-2 hover:text-texto disabled:opacity-25">−</button>
                <input ref={cantidadRef} value={cant} inputMode="decimal" aria-label="Cantidad"
                  onChange={e => setCant(e.target.value)} onBlur={() => fijarCantidad(leer(cant))}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); fijarCantidad(leer(cant)); (e.target as HTMLInputElement).blur() } }}
                  className="min-w-0 flex-1 bg-transparent text-center font-mono text-[15px] font-semibold text-texto outline-none" />
                <button type="button" aria-label="Sumar" onClick={() => fijarCantidad(item.cantidad + 1)}
                  className="h-full w-9 shrink-0 text-[18px] text-texto-2 hover:text-texto">+</button>
              </span>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-texto-2">Precio {decimales ? `por ${unidad(item)}` : 'unitario'}
              <input value={precio} inputMode="decimal" disabled={permisos.precio === 'no_puede'}
                title={permisos.precio === 'no_puede' ? 'Tu rol no puede cambiar precios en la venta' : permisos.precio === 'autorizacion' ? 'Cambiarlo pide el PIN de un superior' : undefined}
                onChange={e => setPrecio(e.target.value)} onBlur={() => void cambiarPrecio()}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} className={campoNum} />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-texto-2">Descuento {tipoDescuentoGlobal === 'porcentaje' ? '%' : '$'}
              <input value={desc} inputMode="decimal" placeholder="—" onChange={e => setDesc(e.target.value)}
                onBlur={() => void aplicarDescuento(Number(desc.replace(',', '.')) || 0)}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} className={campoNum} />
            </label>
          </div>
          {tipoDescuentoGlobal === 'porcentaje' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[0, 5, 10, 15].map(x => (
                <button key={x} type="button" onClick={() => void aplicarDescuento(x)}
                  className={cn('h-8 rounded-pastilla px-3 text-[13px]', item.descuentoItem === x ? 'bg-texto font-medium text-superficie' : 'border border-borde-fuerte bg-superficie text-texto hover:bg-superficie-suave')}>
                  {x ? `${x} %` : 'Sin desc.'}
                </button>
              ))}
              <span className="ml-1 text-[11.5px] text-texto-2">más de {num(permisos.umbral)} % pide PIN</span>
            </div>
          )}
          {nota !== null && (
            <input autoFocus value={nota} onChange={e => setNota(e.target.value)} maxLength={80} placeholder="Ej.: sin sal, para regalo…" aria-label="Nota de la línea"
              onBlur={() => { setNotaItem(item.productoId, nota); setNota(null) }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
              className="h-9 rounded-control border border-borde-fuerte bg-superficie px-3 text-[13px] outline-none focus:border-texto" />
          )}
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setNota(item.nota ?? '')} className="flex items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto"><MessageCircle size={14} />Nota</button>
            <button type="button" onClick={() => quitarProducto(item.productoId)} className="text-[13px] text-error hover:underline">Quitar de la venta</button>
          </div>
        </div>
      )}
    </div>
  )
}
