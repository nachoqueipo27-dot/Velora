import { useMemo } from 'react'
import { cn } from '../../lib/utils'
import { useAgendaStore } from '../../store/agendaStore'
import { gridMensual, esHoy, mismoDia } from '../../lib/fecha'
import { CitaCard } from './components/CitaCard'
import type { Cita } from '../../types/agenda'
import { useEdicion } from '../../lib/permisos'

interface VistaMensualProps {
  onIrADia: (fecha: Date) => void
  onVerCita: (c: Cita) => void
  onNuevaEn: (fecha: Date) => void
  conflictos: Set<number>
}

/** Mes: hasta 3 citas por día; el resto con "+N más" (abre el día). */
export const VistaMensual = ({ onIrADia, onVerCita, onNuevaEn, conflictos }: VistaMensualProps) => {
  const { citas, fechaActiva } = useAgendaStore()
  const ed = useEdicion('agenda')
  const dias = useMemo(() => gridMensual(fechaActiva), [fechaActiva])
  const mesActivo = fechaActiva.getMonth()

  const citasDe = (d: Date) => citas
    .filter(c => mismoDia(new Date(c.fechaInicio), d))
    .sort((a, b) => new Date(a.fechaInicio).getTime() - new Date(b.fechaInicio).getTime())

  return (
    <div className="flex h-full min-w-[700px] flex-col">
      <div className="grid grid-cols-7 border-b border-borde">
        {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => (
          <div key={d} className="py-2 text-center font-mono text-etiqueta uppercase text-texto-3">{d}</div>
        ))}
      </div>
      <div className="grid flex-1 grid-cols-7 grid-rows-6">
        {dias.map((d, i) => {
          const delDia = citasDe(d)
          const fueraMes = d.getMonth() !== mesActivo
          return (
            <div key={i} className={cn('flex min-h-[92px] flex-col gap-0.5 overflow-hidden border-b border-r border-borde p-1', fueraMes && 'opacity-40')}>
              <button type="button" onClick={() => onIrADia(d)}
                className={cn('flex h-6 w-6 items-center justify-center self-start rounded-full text-[12px] transition-colors',
                  esHoy(d) ? 'bg-acento font-semibold text-superficie' : 'text-texto-2 hover:bg-superficie-suave')}>
                {d.getDate()}
              </button>
              <div className="flex flex-col gap-0.5 overflow-hidden">
                {delDia.slice(0, 3).map(c => (
                  <CitaCard key={c.id} cita={c} compacta enConflicto={conflictos.has(c.id)} onClick={e => { e.stopPropagation(); onVerCita(c) }} />
                ))}
                {delDia.length > 3 && (
                  <button type="button" onClick={() => onIrADia(d)} className="pl-1 text-left text-[11px] text-texto-3 hover:text-texto">+{delDia.length - 3} más</button>
                )}
                {delDia.length === 0 && !fueraMes && (
                  <button type="button" onClick={() => { const f = new Date(d); f.setHours(9, 0, 0, 0); onNuevaEn(f) }} {...ed}
                    className="pl-1 text-left text-[11px] text-transparent hover:text-texto-3 disabled:cursor-not-allowed">+ cita</button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
