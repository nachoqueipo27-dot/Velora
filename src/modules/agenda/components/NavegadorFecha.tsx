import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useAgendaStore } from '../../../store/agendaStore'

const redondo = 'flex h-10 items-center justify-center rounded-pastilla border border-borde-fuerte bg-superficie text-[13px] text-texto hover:bg-superficie-suave'

/** ← Hoy → (como en Agenda.dc.html). Lo que avanza depende de la vista: día, semana o mes. */
export const NavegadorFecha = () => {
  const { vistaActiva, navegarAnterior, navegarSiguiente, irAHoy } = useAgendaStore()
  const que = vistaActiva === 'diaria' ? 'Día' : vistaActiva === 'semanal' ? 'Semana' : 'Mes'
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={navegarAnterior} aria-label={`${que} anterior`} className={`${redondo} w-10`}><ChevronLeft size={16} /></button>
      <button type="button" onClick={irAHoy} className={`${redondo} px-3.5`}>Hoy</button>
      <button type="button" onClick={navegarSiguiente} aria-label={`${que} siguiente`} className={`${redondo} w-10`}><ChevronRight size={16} /></button>
    </div>
  )
}
