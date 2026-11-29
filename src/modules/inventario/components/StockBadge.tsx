import { cn } from '../../../lib/utils'

interface StockBadgeProps {
  stock: number
  stockMinimo: number
  /** Texto a mostrar (ej. "12 kg"); sin esto, "Sin stock" / "Bajo" / "OK". */
  texto?: string
}

/**
 * Stock en pastilla (Inventario.dc.html): gris si está bien, ámbar si está bajo, error sin stock.
 * Negativo (multi-local: dos cajas vendieron la última unidad): "Stock negativo: revisar".
 */
export const StockBadge = ({ stock, stockMinimo, texto }: StockBadgeProps) => {
  if (stock < 0) {
    return (
      <span className="inline-block whitespace-nowrap rounded-pastilla bg-error/10 px-2.5 py-0.5 font-mono text-[12px] font-medium tabular-nums text-error">
        {texto !== undefined ? `${texto} · negativo: revisar` : 'Stock negativo: revisar'}
      </span>
    )
  }
  const sin = stock <= 0
  const bajo = !sin && stock <= stockMinimo
  return (
    <span className={cn('inline-block whitespace-nowrap rounded-pastilla px-2.5 py-0.5 font-mono text-[12px] font-medium tabular-nums',
      sin ? 'bg-error/10 text-error' : bajo ? 'bg-alerta-suave text-alerta' : 'bg-superficie-suave text-texto-2')}>
      {texto !== undefined ? `${texto}${sin ? ' · sin stock' : bajo ? ' · bajo' : ''}` : sin ? 'Sin stock' : bajo ? 'Bajo' : 'OK'}
    </span>
  )
}
