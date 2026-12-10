import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { SIN_PROFESIONAL, columnaDe, empleadoAlSoltar, useAgendaTurnos } from '../../../store/agendaTurnosStore'
import { huecosDelDia } from '../../../lib/agenda/huecos'
import { aHora, type Rango } from '../../../lib/agenda/profesionales'
import { conflictosDe, enFecha, local, minutosDe, sumarMin, duracion, type Turno } from '../../../lib/agenda/turnos'
import { textoDuracion } from '../../../lib/agenda/servicios'
import { AvatarPro, EstadoChip, MarcaNueva, estiloTurno, hora, rayado, serviciosDe, useArrastre, type Arrastre } from './comun'

// Agenda → Día por profesional (AgendaDia.dc.html): una columna por profesional, franjas de 15 min
// (configurables), lo que no se puede reservar rayado, los huecos libres punteados (se tocan para
// cargar un turno), la línea de "ahora" y las tarjetas que se arrastran o se estiran.
// 39e: la columna "Sin profesional" (id 0) tiene las citas de antes y los turnos sin profesional.

const PX_HORA = 72

export interface CambioTurno { inicio: string; empleadoId: number | null; duracionMin?: number }

export const VistaDia = ({ onElegir, onNuevoEn, onMover }: {
  onElegir: (t: Turno) => void
  onNuevoEn: (empleadoId: number, inicio: string) => void
  onMover: (t: Turno, c: CambioTurno) => void
}) => {
  const { pros, columnas, turnos, jornadas, fecha, config, seleccionado, gestiona } = useAgendaTurnos()
  const dia = local(fecha).slice(0, 10)
  const ini = config.desde * 60, fin = config.hasta * 60
  const pxMin = PX_HORA / 60
  const y = (m: number) => (m - ini) * pxMin
  const delDia = useMemo(() => turnos.filter(t => t.inicio.slice(0, 10) === dia), [turnos, dia])
  const js = jornadas[dia]
  const [arr, setArr] = useState<Arrastre | null>(null)
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => { const i = setInterval(() => setAhora(new Date()), 60000); return () => clearInterval(i) }, [])
  const esHoy = local(ahora).slice(0, 10) === dia
  const minAhora = ahora.getHours() * 60 + ahora.getMinutes()

  const arrastre = useArrastre({
    pxPorMin: pxMin, franja: config.franja,
    destinoEn: (x, yy) => {
      const el = document.elementsFromPoint(x, yy).find(e => (e as HTMLElement).dataset?.pro) as HTMLElement | undefined
      return el ? Number(el.dataset.pro) : null
    },
    onCambio: setArr,
    onSoltar: a => {
      const t = a.turno
      if (a.modo === 'estirar') onMover(t, { inicio: t.inicio, empleadoId: t.empleadoId, duracionMin: Math.max(config.franja, duracion(t) + a.dMin) })
      else onMover(t, { inicio: sumarMin(t.inicio, a.dMin), empleadoId: empleadoAlSoltar(t, a.destino, pros) })
    },
  })

  // Vista previa del arrastre: dónde queda y si choca (en rojo).
  const previa = useMemo(() => {
    if (!arr) return null
    const t = arr.turno
    const inicio = arr.modo === 'mover' ? sumarMin(t.inicio, arr.dMin) : t.inicio
    const dur = arr.modo === 'estirar' ? Math.max(config.franja, duracion(t) + arr.dMin) : duracion(t)
    const columna = arr.modo === 'mover' ? (arr.destino ?? columnaDe(t, pros)) : columnaDe(t, pros)
    const pro = arr.modo === 'mover' ? empleadoAlSoltar(t, arr.destino, pros) : t.empleadoId
    const rec = t.recursoDesde && t.recursoHasta ? { desde: Math.round((new Date(t.recursoDesde).getTime() - new Date(t.inicio).getTime()) / 60000), hasta: Math.round((new Date(t.recursoHasta).getTime() - new Date(t.inicio).getTime()) / 60000) } : null
    const choca = conflictosDe({ inicio, duracionMin: dur, preparacionMin: t.preparacionMin, empleadoId: pro, recursoId: t.recursoId, recurso: rec, excluir: t.id }, delDia, pro ? js?.get(pro) : undefined).length > 0
    return { id: t.id, inicio, dur, pro: columna, choca }
  }, [arr, delDia, js, config.franja, pros])

  const horas = Array.from({ length: config.hasta - config.desde }, (_, i) => config.desde + i)
  const lineas = Array.from({ length: Math.round((fin - ini) / config.franja) }, (_, i) => ini + i * config.franja)
  const alto = (fin - ini) * pxMin

  return (
    <div className="flex min-w-max flex-col">
      {/* Cabecera: un profesional por columna */}
      <div className="sticky top-0 z-20 flex border-b border-borde bg-superficie">
        <div className="w-14 shrink-0" />
        {columnas.map(p => {
          const n = delDia.filter(t => columnaDe(t, pros) === p.id && t.estado !== 'cancelado').length
          return (
            <div key={p.id} className="flex min-w-[200px] flex-1 items-center gap-2.5 border-l border-borde px-3 py-2.5">
              <AvatarPro nombre={p.nombre} color={p.color} />
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-semibold">{p.nombre}</div>
                <div className="truncate text-[11.5px] text-texto-3">{js?.get(p.id)?.texto ?? (p.id === SIN_PROFESIONAL ? 'Citas y turnos sin profesional' : '—')} · {n} turno{n === 1 ? '' : 's'}</div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="relative flex" style={{ height: alto }}>
        {/* Horas */}
        <div className="relative w-14 shrink-0">
          {horas.map(h => <span key={h} className="absolute right-2 -translate-y-1/2 font-mono text-[11px] text-texto-3" style={{ top: y(h * 60) }}>{h}:00</span>)}
        </div>

        {columnas.map(p => {
          const j = js?.get(p.id)
          const suyos = delDia.filter(t => columnaDe(t, pros) === p.id && t.estado !== 'cancelado')
          const libres: Rango[] = j ? huecosDelDia(j.trabaja, suyos, 30).filter(r => !esHoy || r.hasta > minAhora) : []
          return (
            <div key={p.id} data-pro={p.id} className="relative min-w-[200px] flex-1 border-l border-borde">
              {lineas.map(m => <div key={m} className="absolute inset-x-0" style={{ top: y(m), borderTop: `1px solid ${m % 60 === 0 ? tokens.colores.borde : tokens.agenda.lineas}` }} />)}
              {(j?.no ?? []).map((b, i) => (
                <div key={i} className="absolute inset-x-0 flex items-start px-2.5 pt-1.5" style={{ top: y(Math.max(ini, b.desde)), height: (Math.min(fin, b.hasta) - Math.max(ini, b.desde)) * pxMin, background: rayado }}>
                  <span className="text-[11px] font-medium text-texto-3">{b.texto}</span>
                </div>
              ))}
              {gestiona && libres.map((l, i) => {
                const desde = esHoy ? Math.max(l.desde, Math.ceil(minAhora / config.franja) * config.franja) : l.desde
                if (l.hasta - desde < 15) return null
                return (
                  <button key={i} type="button" onClick={() => onNuevoEn(p.id, enFecha(dia, desde))}
                    className="absolute inset-x-1.5 flex items-center justify-center rounded-[10px] text-[12px] font-medium"
                    style={{ top: y(desde) + 2, height: (l.hasta - desde) * pxMin - 4, border: `1.5px dashed ${tokens.agenda.libre.borde}`, background: tokens.agenda.libre.fondo, color: tokens.agenda.libre.texto }}>
                    Libre · {textoDuracion(l.hasta - desde)}
                  </button>
                )
              })}
              {suyos.map(t => {
                const enArrastre = previa?.id === t.id
                const a = minutosDe(t.inicio)
                const dur = duracion(t)
                const est = estiloTurno(t, pros, seleccionado === t.id)
                const alto = Math.max(18, dur * pxMin - 4)
                const largo = dur >= 45
                return (
                  <button key={t.id} type="button" aria-label={`${t.clienteNombre ?? t.titulo}, ${serviciosDe(t)}, ${hora(t.inicio)}`}
                    onPointerDown={e => gestiona && arrastre.empezar(e, t, 'mover')}
                    onClick={() => { if (!arrastre.fueArrastre()) onElegir(t) }}
                    className={cn('absolute inset-x-1.5 flex flex-col overflow-hidden rounded-[10px] border-solid text-left', largo ? 'justify-start px-2.5 py-2' : 'justify-center px-2.5', enArrastre && 'opacity-40')}
                    style={{ top: y(a) + 2, height: alto, background: est.background, borderColor: est.borderColor, borderWidth: est.borderWidth, color: est.color, touchAction: 'none' }}>
                    {largo ? (
                      <>
                        <span className="flex items-center justify-between gap-1.5">
                          <span className="font-mono text-[11px]">{hora(t.inicio)} – {hora(t.fin)}</span>
                          <span className="flex items-center gap-1"><MarcaNueva id={t.id} />{!t.esCita && <EstadoChip estado={t.estado} />}</span>
                        </span>
                        <span className={cn('mt-1 truncate text-[13px] font-semibold', t.estado === 'no_vino' && 'line-through')}>{t.clienteNombre ?? t.titulo}</span>
                        <span className="flex items-center gap-1.5 truncate text-[12px]" style={{ color: tokens.colores.texto2 }}>
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: est.punto }} />{serviciosDe(t)}
                        </span>
                      </>
                    ) : (
                      <span className="flex items-center gap-1 truncate text-[12px]"><MarcaNueva id={t.id} /><span className="truncate"><span className="font-mono">{hora(t.inicio)}</span> <strong className="font-semibold">{t.clienteNombre ?? t.titulo}</strong> · {serviciosDe(t)}</span></span>
                    )}
                    {gestiona && <span aria-hidden onPointerDown={e => arrastre.empezar(e, t, 'estirar')} className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />}
                  </button>
                )
              })}
              {previa && previa.pro === p.id && (
                <div className="pointer-events-none absolute inset-x-1.5 z-10 rounded-[10px] border-2 border-dashed px-2.5 py-1 text-[11px] font-medium"
                  style={{ top: y(minutosDe(previa.inicio)) + 2, height: previa.dur * pxMin - 4, borderColor: previa.choca ? tokens.colores.error : tokens.colores.texto, color: previa.choca ? tokens.colores.error : tokens.colores.texto, background: tokens.colores.superficie + 'CC' }}>
                  {hora(previa.inicio)} – {aHora(minutosDe(previa.inicio) + previa.dur)}{previa.choca ? ' · se pisa' : ''}
                </div>
              )}
            </div>
          )
        })}

        {esHoy && minAhora >= ini && minAhora <= fin && (
          <div className="pointer-events-none absolute right-0 z-10 flex items-center" style={{ top: y(minAhora), left: 48 }}>
            <span className="rounded-pastilla px-1.5 py-[1px] font-mono text-[10px] font-semibold text-white" style={{ background: tokens.agenda.ahora }}>Ahora · {aHora(minAhora)}</span>
            <span className="h-[2px] flex-1" style={{ background: tokens.agenda.ahora }} />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-5 border-t border-borde px-4 py-2.5 text-[12px] text-texto-2">
        <span className="flex items-center gap-2"><span className="h-3 w-5 rounded-[3px]" style={{ background: rayado }} />Fuera de horario, descanso o bloqueo</span>
        <span className="flex items-center gap-2"><span className="h-3 w-5 rounded-[3px]" style={{ border: `1.5px dashed ${tokens.agenda.libre.borde}`, background: tokens.agenda.libre.fondo }} />Hueco libre: tocalo para cargar un turno</span>
      </div>
    </div>
  )
}
