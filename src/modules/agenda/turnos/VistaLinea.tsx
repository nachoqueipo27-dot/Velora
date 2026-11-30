import { useState } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { columnaDe, empleadoAlSoltar, useAgendaTurnos, ocupacionDia } from '../../../store/agendaTurnosStore'
import { duracion, local, minutosDe, ocupa, sumarMin, type Turno } from '../../../lib/agenda/turnos'
import { AvatarPro, estiloTurno, hora, nombreCorto, rayado, serviciosDe, useArrastre, type Arrastre } from './comun'
import type { CambioTurno } from './VistaDia'

// Agenda → Línea de tiempo (AgendaLinea.dc.html): profesionales y recursos en filas, las horas a
// lo ancho. Sirve con muchos profesionales o cuando los recursos son el cuello de botella.

export type Mostrar = 'ambos' | 'pros' | 'rec'
const PX_HORA = 110

export const VistaLinea = ({ mostrar, onElegir, onMover }: { mostrar: Mostrar; onElegir: (t: Turno) => void; onMover: (t: Turno, c: CambioTurno) => void }) => {
  const { pros, columnas, recursos, turnos, jornadas, fecha, config, gestiona } = useAgendaTurnos()
  const dia = local(fecha).slice(0, 10)
  const ini = config.desde * 60, fin = config.hasta * 60
  const pxMin = PX_HORA / 60
  const x = (m: number) => (m - ini) * pxMin
  const delDia = turnos.filter(t => t.inicio.slice(0, 10) === dia && t.estado !== 'cancelado')
  const js = jornadas[dia]
  const [arr, setArr] = useState<Arrastre | null>(null)
  const arrastre = useArrastre({
    pxPorMin: pxMin, franja: config.franja, eje: 'x',
    destinoEn: (cx, cy) => {
      const el = document.elementsFromPoint(cx, cy).find(e => (e as HTMLElement).dataset?.pro) as HTMLElement | undefined
      return el ? Number(el.dataset.pro) : null
    },
    onCambio: setArr,
    onSoltar: a => {
      const t = a.turno
      if (a.modo === 'estirar') onMover(t, { inicio: t.inicio, empleadoId: t.empleadoId, duracionMin: Math.max(config.franja, duracion(t) + a.dMin) })
      else onMover(t, { inicio: sumarMin(t.inicio, a.dMin), empleadoId: empleadoAlSoltar(t, a.destino, pros) })
    },
  })
  const horas = Array.from({ length: config.hasta - config.desde }, (_, i) => config.desde + i)
  const ancho = (fin - ini) * pxMin

  const tarjeta = (t: Turno, deRecurso = false) => {
    const est = estiloTurno(t, pros)
    const desde = deRecurso && t.recursoDesde ? minutosDe(t.recursoDesde) : minutosDe(t.inicio)
    const hasta = deRecurso && t.recursoHasta ? minutosDe(t.recursoHasta) : minutosDe(t.inicio) + duracion(t)
    return (
      <button key={`${deRecurso ? 'r' : 'p'}${t.id}`} type="button" title={`${t.clienteNombre ?? t.titulo} · ${serviciosDe(t)} · ${hora(t.inicio)}`}
        onPointerDown={e => gestiona && !deRecurso && arrastre.empezar(e, t, 'mover')} onClick={() => { if (!arrastre.fueArrastre()) onElegir(t) }}
        className={cn('absolute bottom-1.5 top-1.5 flex flex-col justify-center overflow-hidden rounded-[8px] border-solid px-2 text-left', arr?.turno.id === t.id && !deRecurso && 'opacity-40', ['cobrado', 'no_vino'].includes(t.estado) && 'opacity-75')}
        style={{ left: x(desde) + 2, width: Math.max(16, (hasta - desde) * pxMin - 4), background: est.background, borderColor: est.borderColor, borderWidth: 1, color: est.color, touchAction: 'none' }}>
        <span className="truncate text-[12px] font-semibold">{nombreCorto(t.clienteNombre) || t.titulo}</span>
        <span className="truncate text-[11px]" style={{ color: tokens.colores.texto2 }}>{deRecurso ? `${serviciosDe(t)} · ${nombreCorto(t.empleadoNombre)}` : serviciosDe(t)}</span>
        {gestiona && !deRecurso && <span aria-hidden onPointerDown={e => arrastre.empezar(e, t, 'estirar')} className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" />}
      </button>
    )
  }

  const Titulo = ({ texto }: { texto: string }) => <div className="sticky left-0 border-b border-borde bg-superficie-suave px-3 py-1.5 font-mono text-etiqueta uppercase text-texto-3">{texto}</div>

  return (
    <div className="min-w-max">
      <div className="sticky top-0 z-20 flex border-b border-borde bg-superficie">
        <div className="sticky left-0 z-10 w-56 shrink-0 bg-superficie px-3 py-2 text-[12px] text-texto-3">{pros.length} profesionales · {recursos.length} recursos</div>
        <div className="relative h-8" style={{ width: ancho }}>
          {horas.map(h => <span key={h} className="absolute top-2 font-mono text-[11px] text-texto-3" style={{ left: x(h * 60) + 4 }}>{h}:00</span>)}
        </div>
      </div>
      {mostrar !== 'rec' && <>
        {mostrar === 'ambos' && <Titulo texto="Profesionales" />}
        {columnas.map(p => {
          const j = js?.get(p.id)
          const suyos = delDia.filter(t => columnaDe(t, pros) === p.id)
          const o = ocupacionDia(dia, suyos, j ? new Map([[p.id, j]]) : undefined)
          return (
            <div key={p.id} className="flex border-b border-borde">
              <div className="sticky left-0 z-10 flex w-56 shrink-0 items-center gap-2.5 bg-superficie px-3 py-2">
                <AvatarPro nombre={p.nombre} color={p.color} tam={30} />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold">{p.nombre}</div>
                  <div className="truncate text-[11px] text-texto-3">{o.turnos} turno{o.turnos === 1 ? '' : 's'}{o.pct !== null ? ` · ${o.pct} % de ocupación` : ''}</div>
                </div>
              </div>
              <div data-pro={p.id} className="relative h-16" style={{ width: ancho }}>
                {horas.map(h => <div key={h} className="absolute inset-y-0" style={{ left: x(h * 60), borderLeft: `1px solid ${tokens.agenda.lineas}` }} />)}
                {(j?.no ?? []).map((b, i) => (
                  <div key={i} className="absolute inset-y-0 flex items-center px-2 text-[11px] font-medium text-texto-3" style={{ left: x(Math.max(ini, b.desde)), width: (Math.min(fin, b.hasta) - Math.max(ini, b.desde)) * pxMin, background: rayado }}>{b.texto}</div>
                ))}
                {suyos.map(t => tarjeta(t))}
                {arr && arr.modo === 'mover' && (arr.destino ?? columnaDe(arr.turno, pros)) === p.id && (
                  <div className="pointer-events-none absolute bottom-1.5 top-1.5 rounded-[8px] border-2 border-dashed border-texto" style={{ left: x(minutosDe(arr.turno.inicio) + arr.dMin) + 2, width: duracion(arr.turno) * pxMin - 4 }} />
                )}
              </div>
            </div>
          )
        })}
      </>}
      {mostrar !== 'pros' && <>
        {mostrar === 'ambos' && <Titulo texto="Recursos" />}
        {recursos.length === 0 && <p className="px-3 py-4 text-[13px] text-texto-3">No hay recursos cargados. Se agregan en Configuración → Agenda.</p>}
        {recursos.map(r => {
          const usos = delDia.filter(t => t.recursoId === r.id && ocupa(t))
          return (
            <div key={r.id} className="flex border-b border-borde">
              <div className="sticky left-0 z-10 flex w-56 shrink-0 items-center gap-2.5 bg-superficie px-3 py-2">
                <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-superficie-suave text-[11px] font-semibold text-texto-2">{r.nombre.slice(0, 2).toUpperCase()}</span>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold">{r.nombre}</div>
                  <div className="truncate text-[11px] text-texto-3">{r.tipo || 'Recurso'} · {usos.length} uso{usos.length === 1 ? '' : 's'}</div>
                </div>
              </div>
              <div className="relative h-16" style={{ width: ancho }}>
                {horas.map(h => <div key={h} className="absolute inset-y-0" style={{ left: x(h * 60), borderLeft: `1px solid ${tokens.agenda.lineas}` }} />)}
                {usos.map(t => tarjeta(t, true))}
              </div>
            </div>
          )
        })}
      </>}
      <p className="px-3 py-3 text-[12px] text-texto-3">Útil con muchos profesionales o cuando los recursos (camilla, sillón de lavado, equipo láser) son el cuello de botella: se ve de un vistazo qué está libre a cada hora.</p>
    </div>
  )
}
