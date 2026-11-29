import { useState } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { diasDeVista, ocupacionDia, useAgendaTurnos } from '../../../store/agendaTurnosStore'
import { colorAgenda } from '../../../lib/agenda/servicios'
import { local, ocupa, type Turno } from '../../../lib/agenda/turnos'
import { Boton, panel } from '../../../components/ui/kit'
import { hora, nombreCorto, serviciosDe } from './comun'

// Agenda → Mes (AgendaMes.dc.html): la ocupación de cada día, 2 turnos con "+N más", el panel del
// día elegido y "Abrir el día por profesional".

const SEMANA_L = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const SEMANA_D = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export const VistaMes = ({ onElegir }: { onElegir: (t: Turno) => void }) => {
  const { turnos, jornadas, fecha, config, pros, irA } = useAgendaTurnos()
  const dias = diasDeVista('mes', fecha, config.primerDia)
  const hoy = local(new Date()).slice(0, 10)
  const [sel, setSel] = useState(() => (local(fecha).slice(0, 7) === hoy.slice(0, 7) ? hoy : local(new Date(fecha.getFullYear(), fecha.getMonth(), 1, 12)).slice(0, 10)))
  const delSel = turnos.filter(t => t.inicio.slice(0, 10) === sel && t.estado !== 'cancelado')
  const dSel = new Date(`${sel}T12:00:00`)
  const oSel = ocupacionDia(sel, turnos, jornadas[sel])

  return (
    <div className="grid min-h-0 grid-cols-[1fr_320px] gap-4">
      <div className="min-w-0">
        <div className="grid grid-cols-7 border-b border-borde">
          {(config.primerDia === 1 ? SEMANA_L : SEMANA_D).map(s => <div key={s} className="px-2 py-2 font-mono text-[11px] uppercase text-texto-3">{s}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {dias.map(d => {
            const f = local(d).slice(0, 10)
            const fuera = d.getMonth() !== fecha.getMonth()
            const ts = fuera ? [] : turnos.filter(t => t.inicio.slice(0, 10) === f && ocupa(t))
            const o = ocupacionDia(f, turnos, jornadas[f])
            const cerrado = !fuera && pros.length > 0 && !pros.some(p => (jornadas[f]?.get(p.id)?.trabaja.length ?? 0) > 0)
            const elegido = f === sel
            return (
              <button key={f} type="button" disabled={fuera} onClick={() => setSel(f)} aria-label={`${d.getDate()} de ${MESES[d.getMonth()]}, ${ts.length} turnos`}
                className={cn('flex min-h-[118px] flex-col gap-1 border-b border-r border-borde p-2 text-left', fuera && 'text-texto-3')}
                style={{ background: elegido ? tokens.agenda.libre.fondo : cerrado ? tokens.agenda.rayado.b : undefined, boxShadow: elegido ? `inset 0 0 0 2px ${tokens.colores.acento}` : undefined }}>
                <span className="flex items-center justify-between">
                  <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-[13px] font-semibold" style={f === hoy ? { background: tokens.colores.acento, color: '#FFFFFF' } : undefined}>{d.getDate()}</span>
                  {!fuera && o.pct !== null && ts.length > 0 && <span className="font-mono text-[11px] font-medium" style={{ color: o.pct > 85 ? tokens.colores.acento : undefined }}>{o.pct} %</span>}
                </span>
                <span className="text-[11px] text-texto-3">{ts.length ? `${ts.length} turno${ts.length === 1 ? '' : 's'}` : cerrado ? 'Cerrado' : ''}</span>
                {ts.slice(0, 2).map(t => (
                  <span key={t.id} className="flex items-center gap-1.5 truncate text-[11.5px]">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colorAgenda(t.color).punto }} />
                    <span className="font-mono">{hora(t.inicio)}</span> {nombreCorto(t.clienteNombre) || t.titulo}
                  </span>
                ))}
                {ts.length > 2 && <span className="text-[11px] font-medium text-texto-2">+{ts.length - 2} más</span>}
              </button>
            )
          })}
        </div>
      </div>
      <aside aria-label="Día elegido" className={cn(panel, 'flex h-fit flex-col gap-3 p-4')}>
        <div className="font-mono text-etiqueta uppercase text-texto-3">Día elegido</div>
        <div>
          <div className="text-titulo font-semibold first-letter:uppercase">{DIAS[dSel.getDay()]} {dSel.getDate()} de {MESES[dSel.getMonth()]}</div>
          <div className="text-[12px] text-texto-2">{delSel.length} turno{delSel.length === 1 ? '' : 's'}{oSel.pct !== null ? ` · ocupación ${oSel.pct} %` : ''}</div>
        </div>
        <div className="flex max-h-[420px] flex-col overflow-y-auto">
          {delSel.length === 0 && <p className="py-3 text-[13px] text-texto-3">Sin turnos.</p>}
          {delSel.map(t => (
            <button key={t.id} type="button" onClick={() => onElegir(t)} className="flex items-baseline gap-2.5 border-t border-borde py-2 text-left text-[12.5px] first:border-0 hover:bg-superficie-suave">
              <span className="w-11 shrink-0 font-mono text-texto-2">{hora(t.inicio)}</span>
              <span className="min-w-0 flex-1 truncate"><strong className="font-semibold">{t.clienteNombre ?? t.titulo}</strong> · {serviciosDe(t)}</span>
              <span className="shrink-0 text-[11.5px] text-texto-3">{nombreCorto(t.empleadoNombre)}</span>
            </button>
          ))}
        </div>
        <Boton onClick={() => irA(dSel, 'dia')}>Abrir el día por profesional</Boton>
      </aside>
    </div>
  )
}
