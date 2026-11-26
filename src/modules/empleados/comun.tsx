import { ChevronLeft, ChevronRight } from 'lucide-react'
import { nombreMes } from '../../lib/fecha'

// Piezas compartidas de Empleados (Empleados.dc.html).

/** ← Noviembre 2026 → para elegir el mes. */
export const SelectorMes = ({ year, month, onCambiar }: { year: number; month: number; onCambiar: (y: number, m: number) => void }) => {
  const mover = (d: number) => { const f = new Date(year, month - 1 + d, 1); onCambiar(f.getFullYear(), f.getMonth() + 1) }
  const boton = 'flex h-[38px] w-[38px] items-center justify-center rounded-pastilla border border-borde-fuerte bg-superficie text-texto hover:bg-superficie-suave'
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={() => mover(-1)} aria-label="Mes anterior" className={boton}><ChevronLeft size={15} /></button>
      <span className="min-w-[128px] text-center text-[13px] font-medium capitalize">{nombreMes(month - 1)} {year}</span>
      <button type="button" onClick={() => mover(1)} aria-label="Mes siguiente" className={boton}><ChevronRight size={15} /></button>
    </div>
  )
}

export const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>
