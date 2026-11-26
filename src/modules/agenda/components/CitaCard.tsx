import { cn } from '../../../lib/utils'
import { horaDe } from '../../../lib/fecha'
import type { Cita } from '../../../types/agenda'

interface CitaCardProps {
  cita: Cita
  onClick?: (e: React.MouseEvent) => void
  compacta?: boolean
  /** Se pisa con otra cita del mismo empleado: se marca en rojo (como en Agenda.dc.html). */
  enConflicto?: boolean
  style?: React.CSSProperties
  className?: string
}

/**
 * Cita en la grilla. El color es el que se eligió para la cita (un dato guardado, no un color
 * de pantalla): va en el borde izquierdo y, muy suave, de fondo.
 */
export const CitaCard = ({ cita, onClick, compacta, enConflicto, style, className }: CitaCardProps) => {
  const resumen = `${horaDe(cita.fechaInicio)}–${horaDe(cita.fechaFin)} · ${cita.titulo}${cita.empleadoNombre ? ` · ${cita.empleadoNombre}` : ''}${cita.clienteNombre ? ` · ${cita.clienteNombre}` : ''}${enConflicto ? ' · se pisa con otra cita' : ''}`
  if (compacta) {
    return (
      <button type="button" onClick={onClick} style={style} title={resumen}
        className={cn('flex w-full items-center gap-1 truncate rounded-[6px] px-1 py-0.5 text-left text-[11px] hover:bg-superficie-suave', className)}>
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', enConflicto && 'ring-2 ring-error')} style={{ backgroundColor: cita.color }} />
        <span className="truncate text-texto-2"><span className="font-mono">{horaDe(cita.fechaInicio)}</span> {cita.titulo}</span>
      </button>
    )
  }

  return (
    <button type="button" onClick={onClick} title={resumen}
      style={enConflicto ? style : { borderLeftColor: cita.color, backgroundColor: `${cita.color}1F`, ...style }}
      className={cn('overflow-hidden border-l-[3px] px-2 py-1 text-left text-[12px] leading-snug transition-shadow hover:shadow-md',
        enConflicto && 'border-error bg-error/10', className)}>
      <div className="truncate font-medium text-texto">{cita.titulo}</div>
      <div className="truncate text-texto-2">
        <span className="font-mono">{horaDe(cita.fechaInicio)}</span>{cita.empleadoNombre ? ` · ${cita.empleadoNombre}` : ''}
      </div>
      {cita.clienteNombre && <div className="truncate text-texto-3">{cita.clienteNombre}</div>}
    </button>
  )
}
