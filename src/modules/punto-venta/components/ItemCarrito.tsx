import { useEffect, useRef, useState } from 'react'
import { usePosStore } from '../../../store/posStore'
import type { ItemCarrito as TItemCarrito } from '../../../types/pos'
import { UNIDAD_ABREVIADA, permiteDecimales } from '../../../types/inventario'
import { cn } from '../../../lib/utils'
import { Minus, Plus, X } from 'lucide-react'
import { aCentavos, formatearPesos } from '../../../lib/dinero'
import { autorizar } from '../../../lib/autorizacion'
import { registrarActividad } from '../../../lib/registrarActividad'
import { useEdicion } from '../../../lib/permisos'
import { Boton, Dialogo, campo } from '../../../components/ui/kit'
import { ProfesionalDelServicio } from './ProfesionalDelServicio'

// Oculta las flechas nativas del <input type="number"> — el propio par +/- ya cumple esa función.
const sinFlechas = '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'

/** Fila del carrito (Main.dc.html): qué es y cuánto sale la unidad, la cantidad y el total. */
export const ItemCarrito = ({ item }: { item: TItemCarrito }) => {
  const { tipoDescuentoGlobal, actualizarCantidad, actualizarDescuentoItem, quitarProducto, itemEnEdicion, limpiarItemEnEdicion } = usePosStore()
  const permite = permiteDecimales(item.unidadMedida)
  const minCant = permite ? 0.01 : 1
  const abrev = UNIDAD_ABREVIADA[item.unidadMedida]
  const cantidadRef = useRef<HTMLInputElement>(null)
  const ed = useEdicion('punto-venta')
  const [precioNuevo, setPrecioNuevo] = useState<string | null>(null)

  // Cambiar el precio solo para esta venta: según el rol, puede, con autorización o no puede.
  const cambiarPrecio = async () => {
    if (precioNuevo === null) return
    const nuevo = aCentavos(precioNuevo)
    setPrecioNuevo(null)
    if (nuevo <= 0 || nuevo === item.precioUnitario) return
    const ok = await autorizar({
      accion: 'cambiar_precio_pos', titulo: `Cobrar ${item.nombre} a ${formatearPesos(nuevo)}`,
      resumen: [`Precio ${formatearPesos(item.precioUnitario)}`, `Nuevo ${formatearPesos(nuevo)}`],
    })
    if (!ok) return
    usePosStore.getState().cambiarPrecioItem(item.productoId, nuevo)
    await registrarActividad({ modulo: 'Punto de Venta', accion: 'Cambió un precio en la venta', detalle: `${item.nombre}: ${formatearPesos(item.precioUnitario)} → ${formatearPesos(nuevo)} (por ${ok.autorizo})` })
  }

  // Al re-tocar un producto fraccionable ya en el carrito, posStore marca este ítem
  // como "en edición" en vez de sumarle 1 a ciegas — acá se le da el foco y se
  // preselecciona el valor para que escribir un número lo reemplace directo.
  useEffect(() => {
    if (itemEnEdicion !== item.productoId) return
    cantidadRef.current?.focus()
    cantidadRef.current?.select()
    limpiarItemEnEdicion()
  }, [itemEnEdicion, item.productoId, limpiarItemEnEdicion])

  return (
    <>
    <div className="group flex items-center gap-3 border-b border-borde px-5 py-3.5 animate-fade-slide-down">
      <div className="min-w-0 flex-1">
        <div className="truncate text-seccion font-medium">{item.nombre}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-texto-2">
          {/* "$ 1.000/m" en vez de "× $ 1.000": deja explícito que el precio es POR unidad de medida. */}
          <button type="button" onClick={() => setPrecioNuevo(String(item.precioUnitario / 100).replace('.', ','))} disabled={'disabled' in ed}
            title="Cambiar el precio en esta venta" className="rounded-control font-mono tabular-nums underline-offset-2 hover:text-texto hover:underline disabled:no-underline">
            {formatearPesos(item.precioUnitario)}{permite ? `/${abrev}` : ' c/u'}
          </button>
          {item.tipoItem === 'servicio' && <ProfesionalDelServicio item={item} />}
          {/* 39c: el servicio sale de una sesión del paquete del cliente (va a $ 0). */}
          {item.sesion && (
            <label className={cn('flex items-center gap-1.5 rounded-pastilla px-2 py-px text-[11px]', item.sesion.usar ? 'bg-ok-suave text-ok' : 'border border-borde text-texto-2')}
              title={`Paquete ${item.sesion.nombre}`}>
              <input type="checkbox" className="accent-acento" checked={item.sesion.usar} onChange={e => usePosStore.getState().setUsarSesion(item.productoId, e.target.checked)} />
              Usa una sesión de su paquete: le quedan {item.sesion.restan}
            </label>
          )}
          {item.tipoItem === 'paquete' && item.formaPaquete && item.formaPaquete !== 'todo' && (
            <span className="rounded-pastilla bg-alerta-suave px-2 py-px text-[11px] text-alerta">
              {item.formaPaquete === 'mitad' ? 'La mitad queda en la cuenta corriente' : 'Queda en la cuenta corriente'}
            </span>
          )}
          {item.premio && item.premio.ahorro > 0 && (
            <span className="rounded-pastilla bg-ok-suave px-2 py-px text-[11px] font-medium text-ok" title={item.premio.nombre}>
              🎁 {item.premio.nombre} · −{formatearPesos(item.premio.ahorro, { sinCentavosSiCero: true })}
            </span>
          )}
          {item.promo && (
            <span className="rounded-pastilla bg-acento-suave px-2 py-px text-[11px] font-medium text-acento-texto" title={item.promo.nombre}>
              {item.promo.etiqueta} · −{formatearPesos(item.promo.ahorro, { sinCentavosSiCero: true })}
            </span>
          )}
          <label className={cn('flex h-6 items-center overflow-hidden rounded-pastilla border transition-colors',
            item.descuentoItem > 0 ? 'border-alerta/40 bg-alerta-suave' : 'border-borde')}>
            <span className="pl-2 text-[11px] text-texto-3">Desc.</span>
            <input type="number" min={0} value={item.descuentoItem || ''} placeholder="0"
              onChange={e => actualizarDescuentoItem(item.productoId, Number(e.target.value))}
              aria-label="Descuento del ítem"
              className={cn('w-8 bg-transparent text-center font-mono text-[11px] text-texto outline-none placeholder:text-texto-3', sinFlechas)} />
            <span className="pr-2 text-[11px] text-texto-3">{tipoDescuentoGlobal === 'porcentaje' ? '%' : '$'}</span>
          </label>
        </div>
      </div>

      {/* Cantidad + unidad en un único control ("1,5 m"), con − y + a los lados. */}
      <div className="flex h-8 shrink-0 items-center rounded-pastilla border border-borde">
        <button type="button" aria-label="Restar uno"
          onClick={() => actualizarCantidad(item.productoId, item.cantidad - 1)}
          disabled={item.cantidad <= minCant}
          className="flex h-8 w-8 items-center justify-center rounded-l-pastilla text-texto-2 transition-colors hover:bg-superficie-suave hover:text-texto disabled:opacity-25">
          <Minus size={13} />
        </button>
        <span className="flex min-w-[44px] items-baseline justify-center">
          <input ref={cantidadRef}
            type="number" step={permite ? '0.01' : '1'} min={minCant} value={item.cantidad}
            onChange={e => actualizarCantidad(item.productoId, Number(e.target.value))}
            aria-label="Cantidad"
            className={cn('w-10 bg-transparent text-center font-mono text-[13px] text-texto outline-none', sinFlechas)} />
          {permite && <span className="pr-1 text-[10px] text-texto-3">{abrev}</span>}
        </span>
        <button type="button" aria-label="Sumar uno"
          onClick={() => actualizarCantidad(item.productoId, item.cantidad + 1)}
          className="flex h-8 w-8 items-center justify-center rounded-r-pastilla text-texto-2 transition-colors hover:bg-superficie-suave hover:text-texto">
          <Plus size={13} />
        </button>
      </div>

      <div className="w-[88px] shrink-0 text-right font-mono text-seccion font-medium tabular-nums">{formatearPesos(item.subtotal)}</div>

      <button type="button" aria-label="Quitar del carrito" title="Quitar"
        onClick={() => quitarProducto(item.productoId)}
        className="-mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-texto-3 transition-colors hover:bg-error/10 hover:text-error">
        <X size={14} />
      </button>
    </div>

    {/* Fuera de la fila: la fila tiene una animación con transform y el diálogo es fixed. */}
      <Dialogo abierto={precioNuevo !== null} titulo="Cambiar el precio" onCerrar={() => setPrecioNuevo(null)} ancho="w-[360px]"
        acciones={<>
          <Boton onClick={() => setPrecioNuevo(null)}>Cancelar</Boton>
          <Boton principal onClick={() => void cambiarPrecio()} disabled={aCentavos(precioNuevo ?? '') <= 0}>Cambiar</Boton>
        </>}>
        <form className="flex flex-col gap-2 pb-1" onSubmit={e => { e.preventDefault(); void cambiarPrecio() }}>
          <label className="flex flex-col gap-1.5 text-[12px] text-texto-2">{item.nombre}, {permite ? `por ${abrev}` : 'por unidad'}
            <input value={precioNuevo ?? ''} onChange={e => setPrecioNuevo(e.target.value)} inputMode="decimal" autoFocus className={cn(campo, 'font-mono')} />
          </label>
          <span className="text-[12px] text-texto-3">Solo para esta venta: el precio del inventario no cambia. Queda en el Historial.</span>
        </form>
      </Dialogo>
    </>
  )
}
