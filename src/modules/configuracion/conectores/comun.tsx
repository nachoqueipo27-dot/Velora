import type { ReactNode } from 'react'
import { Info } from 'lucide-react'

// Piezas comunes de Configuración → Conectores.

/** Recuadro de ayuda debajo de cada opción. */
export const Ayuda = ({ children }: { children: ReactNode }) => (
  <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

/** "hace 4 minutos". */
export function haceCuanto(iso: string | null): string {
  if (!iso) return 'todavía no'
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  if (min < 1) return 'recién'
  if (min < 60) return `hace ${min} minuto${min === 1 ? '' : 's'}`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} hora${h === 1 ? '' : 's'}`
  const d = Math.round(h / 24)
  return `hace ${d} día${d === 1 ? '' : 's'}`
}
