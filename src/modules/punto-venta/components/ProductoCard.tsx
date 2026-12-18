import { memo } from 'react'
import { cn } from '../../../lib/utils'
import { type Producto } from '../../../types/inventario'
import { formatearPesos } from '../../../lib/dinero'
import { textoDuracion } from '../../../lib/agenda/servicios'
import { Foto } from './Foto'

// Tarjeta de producto del punto de venta (42e, PosNuevo.dc.html): la foto (o la inicial), "por kg",
// la cantidad que ya está en la venta sobre la foto, el nombre, el precio y el stock. Un toque agrega.
// El nombre y el precio se ven siempre: si no entran (nombre en 2 líneas, letra más grande de Windows),
// se achica la foto; el precio no se parte en dos renglones (el stock largo se corta con "…").

const numero = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 3 })

interface ProductoCardProps {
  producto: Producto
  /** Cantidad que ya está en la venta (0 si no está). */
  enVenta: number
  /** El precio en la lista de precios elegida. */
  precio: number
  onAgregar: (p: Producto) => void
}

export const ProductoCard = memo(({ producto, enVenta, precio, onAgregar }: ProductoCardProps) => {
  const esConjunto = producto.tipo === 'conjunto'
  // Servicio (39b) y paquete de sesiones (39c): no llevan stock.
  const esServicio = producto.tipo === 'servicio'
  const esPaquete = producto.tipo === 'paquete'
  // 61: un plato sin «Controlar stock» tampoco.
  const conStock = !esConjunto && !esServicio && !esPaquete && producto.controlaStock !== false
  const sinStock = conStock && producto.stock <= 0
  const bajo = conStock && !sinStock && producto.stock <= producto.stockMinimo
  const porKg = producto.unidadMedida === 'kilogramo'
  const stock = esPaquete ? 'PAQUETE' : esServicio ? `SERVICIO${producto.duracionMin ? ` · ${textoDuracion(producto.duracionMin)}` : ''}` : esConjunto ? 'CONJUNTO' : !conStock ? ''
    : sinStock ? 'SIN STOCK' : porKg ? `${numero(producto.stock)} kg` : producto.unidadMedida === 'unidad' ? `STOCK ${numero(producto.stock)}` : `${numero(producto.stock)} ${producto.unidadMedida === 'metro' ? 'm' : producto.unidadMedida === 'litro' ? 'L' : 'cajas'}`

  return (
    <button type="button" onClick={() => onAgregar(producto)} disabled={sinStock} title={sinStock ? 'Sin stock' : undefined}
      className={cn('relative flex h-full w-full flex-col overflow-hidden rounded-[16px] border bg-superficie text-left text-texto transition-[transform,border-color] duration-120',
        enVenta > 0 ? 'border-acento/60' : 'border-borde hover:-translate-y-px hover:border-borde-fuerte',
        sinStock && 'cursor-not-allowed opacity-45 hover:translate-y-0')}>
      <Foto id={producto.id} nombre={producto.nombre} imagen={producto.imagen} className="h-[104px] min-h-[56px] w-full shrink" />
      {enVenta > 0 && (
        <span className="absolute right-2 top-2 flex h-[30px] min-w-[30px] items-center justify-center rounded-[15px] bg-acento px-[9px] text-[13px] font-semibold text-white shadow-md">
          {numero(enVenta)}
        </span>
      )}
      {porKg && <span className="absolute left-2 top-2 rounded-pastilla bg-superficie/90 px-2 py-[3px] text-[11px] font-semibold text-texto">por kg</span>}
      <span className="flex shrink-0 grow flex-col gap-1 px-3 py-2.5">
        <span className="line-clamp-2 text-[13.5px] font-medium leading-tight">{producto.nombre}</span>
        <span className="mt-auto flex min-w-0 items-baseline justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap font-mono text-[15px] font-semibold tabular-nums">{formatearPesos(precio)}{porKg && <span className="text-[12px] font-normal text-texto-2"> /kg</span>}</span>
          <span title={stock} className={cn('min-w-0 truncate font-mono text-[11px]', sinStock ? 'text-error' : bajo ? 'text-alerta' : conStock ? 'text-ok' : 'text-texto-3')}>{stock}</span>
        </span>
      </span>
    </button>
  )
})
