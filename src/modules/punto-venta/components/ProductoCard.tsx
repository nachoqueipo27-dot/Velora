import { useState } from 'react'
import { cn } from '../../../lib/utils'
import { UNIDAD_ABREVIADA, type Producto } from '../../../types/inventario'
import { formatearPesos } from '../../../lib/dinero'
import { textoDuracion } from '../../../lib/agenda/servicios'

interface ProductoCardProps {
  producto: Producto
  onAgregar: () => void
}

/** Tarjeta de producto del Punto de venta (Main.dc.html): nombre, precio y stock. */
export const ProductoCard = ({ producto, onAgregar }: ProductoCardProps) => {
  const [flash, setFlash] = useState(false)
  const esConjunto = producto.tipo === 'conjunto'
  // Servicio (39b): no lleva stock.
  const esServicio = producto.tipo === 'servicio'
  // Paquete de sesiones (39c): tampoco lleva stock.
  const esPaquete = producto.tipo === 'paquete'
  const sinStock = !esConjunto && !esServicio && !esPaquete && producto.stock === 0
  const bajo = !esConjunto && !esServicio && !esPaquete && !sinStock && producto.stock <= producto.stockMinimo
  const unidad = UNIDAD_ABREVIADA[producto.unidadMedida] ?? ''

  const handle = () => {
    if (sinStock) return
    onAgregar()
    setFlash(true)
    setTimeout(() => setFlash(false), 400)
  }

  return (
    <button type="button" onClick={handle} disabled={sinStock}
      className={cn('flex min-h-[104px] flex-col gap-2.5 rounded-tarjeta border bg-superficie p-3.5 text-left text-texto transition-all duration-200',
        'border-borde hover:-translate-y-0.5 hover:border-borde-fuerte',
        sinStock && 'cursor-not-allowed opacity-45 hover:translate-y-0',
        flash && 'border-ok ring-2 ring-ok/40')}>
      <span className="flex items-start gap-2.5">
        {producto.imagen && <img src={producto.imagen} alt="" className="h-9 w-9 shrink-0 rounded-control object-cover" />}
        <span className="line-clamp-2 min-w-0 text-seccion font-medium leading-snug">{producto.nombre}</span>
      </span>
      <span className="mt-auto flex items-baseline justify-between gap-2">
        <span className="font-mono text-[16px] font-semibold tabular-nums">{formatearPesos(producto.precio)}</span>
        <span className={cn('shrink-0 font-mono text-[11px]', sinStock ? 'text-error' : bajo ? 'text-alerta' : 'text-texto-3')}>
          {esPaquete ? 'Paquete' : esServicio ? `Servicio${producto.duracionMin ? ` · ${textoDuracion(producto.duracionMin)}` : ''}` : esConjunto ? 'Conjunto' : sinStock ? 'Sin stock' : `${bajo ? 'Bajo · ' : ''}${producto.stock} ${unidad}`.trim()}
        </span>
      </span>
    </button>
  )
}
