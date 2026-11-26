import { useEffect, useRef } from 'react'
import { cn } from '../../lib/utils'
import { useAgendaStore } from '../../store/agendaStore'
import { diasSemana, esHoy, nombreDiaCorto } from '../../lib/fecha'
import { posicionarCitas } from './layout'
import { CitaCard } from './components/CitaCard'
import type { Cita } from '../../types/agenda'

interface VistaSemanalProps {
  onNuevaEn: (fecha: Date) => void
  onVerCita: (c: Cita) => void
  conflictos: Set<number>
}

const MIN_INI = 8 * 60   // 08:00
const MIN_FIN = 20 * 60  // 20:00
const HORAS = Array.from({ length: (MIN_FIN - MIN_INI) / 60 }, (_, i) => 8 + i)
const ALTO_HORA = 56

/** Semana (Agenda.dc.html): una columna por día; las citas que se pisan van lado a lado. */
export const VistaSemanal = ({ onNuevaEn, onVerCita, conflictos }: VistaSemanalProps) => {
  const { citas, fechaActiva } = useAgendaStore()
  const dias = diasSemana(fechaActiva)
  const scrollRef = useRef<HTMLDivElement>(null)
  const altoTotal = HORAS.length * ALTO_HORA

  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0 }, [])

  return (
    <div className="flex h-full min-w-[760px] flex-col">
      <div className="flex border-b border-borde pl-[52px]">
        {dias.map((d, i) => (
          <div key={i} className="flex-1 px-2 py-2 text-center">
            <div className="font-mono text-etiqueta uppercase text-texto-3">{nombreDiaCorto(d)}</div>
            <div className={cn('mt-0.5 text-[18px] font-semibold', esHoy(d) ? 'text-acento-texto' : 'text-texto')}>{d.getDate()}</div>
          </div>
        ))}
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="relative flex" style={{ height: altoTotal }}>
          <div className="relative w-[52px] shrink-0">
            {HORAS.map((h, i) => (
              <div key={h} className="absolute left-0 pt-1 font-mono text-[11px] text-texto-3" style={{ top: i * ALTO_HORA }}>{h}</div>
            ))}
          </div>
          {dias.map((d, di) => {
            const posiciones = posicionarCitas(citas, d, MIN_INI, MIN_FIN)
            return (
              <div key={di} className={cn('relative flex-1 border-l border-borde', esHoy(d) && 'bg-fondo')}>
                {HORAS.map((h, i) => (
                  <div key={h} onClick={() => { const f = new Date(d); f.setHours(h, 0, 0, 0); onNuevaEn(f) }}
                    className="absolute left-0 right-0 cursor-pointer border-t border-borde/60 hover:bg-superficie-suave/50"
                    style={{ top: i * ALTO_HORA, height: ALTO_HORA }} />
                ))}
                {posiciones.map(p => (
                  <CitaCard key={p.cita.id} cita={p.cita} onClick={() => onVerCita(p.cita)} enConflicto={conflictos.has(p.cita.id)}
                    className="absolute z-10"
                    style={{ top: `${p.topPct}%`, height: `calc(${p.heightPct}% - 2px)`, left: `calc(${(p.col / p.cols) * 100}% + 2px)`, width: `calc(${100 / p.cols}% - 4px)` }} />
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
