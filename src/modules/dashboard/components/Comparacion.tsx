import { cn } from '../../../lib/utils'
import type { Comparacion as TComparacion } from '../../../lib/inicio'

/**
 * "+6% vs. miércoles pasado": verde si sube, error si baja, gris sin dato.
 * `invertir`: donde subir es malo (gastos), los colores se dan vuelta.
 */
export const Comparacion = ({ c, invertir }: { c: TComparacion | null | undefined; invertir?: boolean }) => {
  if (!c) return null
  if (c.pct === null) return <span className="text-[12px] text-texto-3">Sin dato del {c.contra}</span>
  const bueno = invertir ? c.pct < 0 : c.pct > 0
  const malo = invertir ? c.pct > 0 : c.pct < 0
  return (
    <span className={cn('text-[12px] tabular-nums', bueno ? 'text-ok' : malo ? 'text-error' : 'text-texto-3')}>
      {c.pct > 0 ? '+' : ''}{c.pct}% vs. {c.contra}
    </span>
  )
}
