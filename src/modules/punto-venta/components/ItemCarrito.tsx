import { useEffect, useRef } from 'react'
import { usePosStore } from '../../../store/posStore'
import type { ItemCarrito as TItemCarrito } from '../../../types/pos'
import { UNIDAD_ABREVIADA, permiteDecimales } from '../../../types/inventario'
import { cn } from '../../../lib/utils'
import { Minus, Plus, X } from 'lucide-react'
import { formatearPesos } from '../../../lib/dinero'

// Oculta las flechas nativas del <input type="number"> — el propio par +/- ya cumple esa función.
const sinFlechas = '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'

/** Fila del carrito (Main.dc.html): qué es y cuánto sale la unidad, la cantidad y el total. */
export const ItemCarrito = ({ item }: { item: TItemCarrito }) => {
  const { tipoDescuentoGlobal, actualizarCantidad, actualizarDescuentoItem, quitarProducto, itemEnEdicion, limpiarItemEnEdicion } = usePosStore()
  const permite = permiteDecimales(item.unidadMedida)
  const minCant = permite ? 0.01 : 1
  const abrev = UNIDAD_ABREVIADA[item.unidadMedida]
  const cantidadRef = useRef<HTMLInputElement>(null)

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
    <div className="group flex items-center gap-3 border-b border-borde px-5 py-3.5 animate-fade-slide-down">
      <div className="min-w-0 flex-1">
        <div className="truncate text-seccion font-medium">{item.nombre}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-texto-2">
          {/* "$ 1.000/m" en vez de "× $ 1.000": deja explícito que el precio es POR unidad de medida. */}
          <span className="font-mono tabular-nums">{formatearPesos(item.precioUnitario)}{permite ? `/${abrev}` : ' c/u'}</span>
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
  )
}
