import { useState } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { columnaDe, diasDeVista, empleadoAlSoltar, ocupacionDia, useAgendaTurnos } from '../../../store/agendaTurnosStore'
import { colorAgenda } from '../../../lib/agenda/servicios'
import { duracion, local, minutosDe, sumarMin, type Turno } from '../../../lib/agenda/turnos'
import { estiloTurno, hora, nombreCorto, rayado, serviciosDe, useArrastre, type Arrastre } from './comun'
import type { CambioTurno } from './VistaDia'

// Agenda → Semana (AgendaSemana.dc.html): 7 días con un carril por profesional dentro de cada día,
// la cantidad de turnos y la ocupación de cada día. Los días sin atención se ven rayados como
// "Cerrado". Se arrastra un turno a otra hora, otro día u otro profesional.

const PX_HORA = 60
const DIAS = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB']

export const VistaSemana = ({ onElegir, onMover }: { onElegir: (t: Turno) => void; onMover: (t: Turno, c: CambioTurno) => void }) => {
  const { pros, columnas, turnos, jornadas, fecha, config, filtroPro, gestiona } = useAgendaTurnos()
  const dias = diasDeVista('semana', fecha, config.primerDia)
  const visibles = filtroPro === 'todos' ? columnas : columnas.filter(p => p.id === filtroPro)
  const ini = config.desde * 60, fin = config.hasta * 60
  const pxMin = PX_HORA / 60
  const hoy = local(new Date()).slice(0, 10)
  const [arr, setArr] = useState<Arrastre | null>(null)

  const arrastre = useArrastre({
    pxPorMin: pxMin, franja: config.franja,
    destinoEn: (x, y) => {
      const el = document.elementsFromPoint(x, y).find(e => (e as HTMLElement).dataset?.carril) as HTMLElement | undefined
      return el ? Number(el.dataset.carril) : null
    },
    onCambio: setArr,
    onSoltar: a => {
      const t = a.turno
      if (a.modo === 'estirar') { onMover(t, { inicio: t.inicio, empleadoId: t.empleadoId, duracionMin: Math.max(config.franja, duracion(t) + a.dMin) }); return }
      // El carril es día × 100000 + profesional.
      const d = a.destino !== null ? Math.floor(a.destino / 100000) : null
      const pro = empleadoAlSoltar(t, a.destino !== null ? a.destino % 100000 : null, pros)
      let inicio = sumarMin(t.inicio, a.dMin)
      if (d !== null) inicio = `${local(dias[d]).slice(0, 10)}${inicio.slice(10)}`
      onMover(t, { inicio, empleadoId: pro })
    },
  })

  const horas = Array.from({ length: config.hasta - config.desde }, (_, i) => config.desde + i)
  // Cerrado: nadie trabaja ese día y no hay turnos (39e: los de "Sin profesional" no quedan tapados).
  const estaCerrado = (f: string) => !visibles.some(p => (jornadas[f]?.get(p.id)?.trabaja.length ?? 0) > 0)
    && !turnos.some(t => t.inicio.slice(0, 10) === f && t.estado !== 'cancelado' && visibles.some(p => p.id === columnaDe(t, pros)))

  return (
    <div className="flex min-w-max flex-col">
      <div className="flex flex-wrap gap-4 px-1 pb-3 text-[12px] text-texto-2">
        {visibles.map(p => (
          <span key={p.id} className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px]" style={{ background: colorAgenda(p.color).fondo, border: `1px solid ${colorAgenda(p.color).borde}` }} />{nombreCorto(p.nombre)}
          </span>
        ))}
      </div>
      <div className="sticky top-0 z-20 flex border-b border-borde bg-superficie">
        <div className="w-12 shrink-0" />
        {dias.map(d => {
          const f = local(d).slice(0, 10)
          const o = ocupacionDia(f, turnos.filter(t => filtroPro === 'todos' || columnaDe(t, pros) === filtroPro), jornadas[f])
          const cerrado = estaCerrado(f)
          const esHoy = f === hoy
          return (
            <div key={f} className="flex min-w-[150px] flex-1 items-center justify-between gap-2 border-l border-borde px-2.5 py-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-texto-3">{DIAS[d.getDay()]}</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-semibold" style={esHoy ? { background: tokens.colores.acento, color: '#FFFFFF' } : undefined}>{d.getDate()}</span>
              </div>
              <div className="text-right text-[11px] leading-tight">
                <div className="text-texto-2">{cerrado ? 'Cerrado' : `${o.turnos} turno${o.turnos === 1 ? '' : 's'}`}</div>
                {!cerrado && o.pct !== null && <div className="font-mono font-medium" style={{ color: o.pct > 85 ? tokens.colores.acento : undefined }}>{o.pct} %</div>}
              </div>
            </div>
          )
        })}
      </div>
      <div className="relative flex" style={{ height: (fin - ini) * pxMin }}>
        <div className="relative w-12 shrink-0">
          {horas.map(h => <span key={h} className="absolute right-2 -translate-y-1/2 font-mono text-[10.5px] text-texto-3" style={{ top: (h * 60 - ini) * pxMin }}>{h}:00</span>)}
        </div>
        {dias.map((d, di) => {
          const f = local(d).slice(0, 10)
          const cerrado = estaCerrado(f)
          return (
            <div key={f} className="relative flex min-w-[150px] flex-1 border-l border-borde" style={f === hoy ? { background: tokens.agenda.libre.fondo } : undefined}>
              {horas.map(h => <div key={h} className="absolute inset-x-0" style={{ top: (h * 60 - ini) * pxMin, borderTop: `1px solid ${tokens.agenda.lineas}` }} />)}
              {cerrado && <div className="absolute inset-0 flex items-start justify-center pt-4 text-[12px] font-medium text-texto-3" style={{ background: rayado }}>Cerrado</div>}
              {!cerrado && visibles.map(p => (
                <div key={p.id} data-carril={di * 100000 + p.id} className="relative flex-1">
                  {turnos.filter(t => t.inicio.slice(0, 10) === f && columnaDe(t, pros) === p.id && t.estado !== 'cancelado').map(t => {
                    const est = estiloTurno(t, pros)
                    const top = (minutosDe(t.inicio) - ini) * pxMin
                    return (
                      <button key={t.id} type="button" title={`${hora(t.inicio)} · ${t.clienteNombre ?? t.titulo} con ${nombreCorto(p.nombre)} · ${serviciosDe(t)}`}
                        onPointerDown={e => gestiona && arrastre.empezar(e, t, 'mover')} onClick={() => { if (!arrastre.fueArrastre()) onElegir(t) }}
                        className={cn('absolute inset-x-[2px] flex flex-col items-start overflow-hidden rounded-[6px] border-solid px-[5px] py-[3px] text-left', arr?.turno.id === t.id && 'opacity-40')}
                        style={{ top: top + 1, height: Math.max(14, duracion(t) * pxMin - 3), background: est.background, borderColor: est.borderColor, borderWidth: 1, color: est.color, touchAction: 'none' }}>
                        <span className="font-mono text-[10px] leading-tight">{hora(t.inicio)}</span>
                        <span className="w-full truncate text-[11px] font-medium leading-tight">{t.clienteNombre ?? t.titulo}</span>
                        {gestiona && <span aria-hidden onPointerDown={e => arrastre.empezar(e, t, 'estirar')} className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" />}
                      </button>
                    )
                  })}
                  {arr && arr.modo === 'mover' && arr.destino === di * 100000 + p.id && (
                    <div className="pointer-events-none absolute inset-x-[2px] rounded-[6px] border-2 border-dashed border-texto"
                      style={{ top: (minutosDe(arr.turno.inicio) + arr.dMin - ini) * pxMin + 1, height: duracion(arr.turno) * pxMin - 3 }} />
                  )}
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
