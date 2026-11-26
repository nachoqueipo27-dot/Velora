import { useEffect, useRef } from 'react'
import { cn } from '../../lib/utils'
import { useAgendaStore } from '../../store/agendaStore'
import { diasSemana, esHoy, minutosDelDia, mismoDia, nombreDiaCorto } from '../../lib/fecha'
import { useNegocioStore, HORARIO_POR_DEFECTO } from '../../store/negocioStore'
import { posicionarCitas } from './layout'
import { CitaCard } from './components/CitaCard'
import type { Cita } from '../../types/agenda'

interface VistaSemanalProps {
  onNuevaEn: (fecha: Date) => void
  onVerCita: (c: Cita) => void
  conflictos: Set<number>
}

const ALTO_HORA = 56
const aMinutos = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h || 0) * 60 + (m || 0) }

/** Semana (Agenda.dc.html): una columna por día; las citas que se pisan van lado a lado. */
export const VistaSemanal = ({ onNuevaEn, onVerCita, conflictos }: VistaSemanalProps) => {
  const { citas, fechaActiva } = useAgendaStore()
  const horario = useNegocioStore(s => s.datos.horario) ?? HORARIO_POR_DEFECTO
  const scrollRef = useRef<HTMLDivElement>(null)

  // Días y horas del local (Configuración → Datos del negocio). Un día cerrado aparece igual si
  // tiene citas; una cita fuera del horario agrega horas, con una hora de margen.
  const semana = diasSemana(fechaActiva)
  const citasDe = (d: Date) => citas.filter(c => mismoDia(new Date(c.fechaInicio), d))
  const abiertos = horario.dias.length ? horario.dias : [0, 1, 2, 3, 4, 5, 6]
  const dias = semana.filter(d => abiertos.includes(d.getDay()) || citasDe(d).length > 0)
  const enSemana = dias.flatMap(citasDe)
  let minIni = Math.floor(aMinutos(horario.desde) / 60) * 60
  let minFin = Math.ceil(aMinutos(horario.hasta) / 60) * 60
  if (minFin <= minIni) { minIni = 9 * 60; minFin = 18 * 60 }
  const primera = Math.min(...enSemana.map(c => minutosDelDia(c.fechaInicio)))
  const ultima = Math.max(...enSemana.map(c => { const f = minutosDelDia(c.fechaFin); return f === 0 ? 1440 : f }))
  if (primera < minIni) minIni = Math.max(0, Math.floor(primera / 60) * 60 - 60)
  if (ultima > minFin) minFin = Math.min(1440, Math.ceil(ultima / 60) * 60 + 60)
  const HORAS = Array.from({ length: (minFin - minIni) / 60 }, (_, i) => minIni / 60 + i)
  const MIN_INI = minIni, MIN_FIN = minFin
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
