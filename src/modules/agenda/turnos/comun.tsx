import { useRef } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { colorAgenda, iniciales } from '../../../lib/agenda/servicios'
import { aHora } from '../../../lib/agenda/profesionales'
import { ETIQUETA_ESTADO, minutosDe, type EstadoTurno, type Turno } from '../../../lib/agenda/turnos'
import type { Profesional } from '../../../lib/agenda/profesionales'
import { useReservasOnline } from '../../../lib/agenda/reservasOnline'

// Piezas comunes de las vistas de turnos (39b): estado, avatar, colores y arrastrar.

export const hora = (iso: string) => aHora(minutosDe(iso))

/** 48: el turno llegó por las reservas online y nadie lo abrió todavía. */
export const MarcaNueva = ({ id }: { id: number }) => {
  const nueva = useReservasOnline(s => s.nuevas.includes(id))
  return nueva ? <span className="shrink-0 rounded-pastilla bg-acento px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.04em] text-superficie">Nueva</span> : null
}

export const EstadoChip = ({ estado, grande, texto }: { estado: EstadoTurno; grande?: boolean; texto?: string }) => {
  const c = tokens.agenda.estados[estado]
  return (
    <span style={{ background: c.fondo, color: c.texto }}
      className={cn('whitespace-nowrap rounded-pastilla font-medium', grande ? 'px-2.5 py-1 text-[12px]' : 'px-[7px] py-[2px] text-[10.5px]')}>
      {texto ?? ETIQUETA_ESTADO[estado]}
    </span>
  )
}

export const AvatarPro = ({ nombre, color, tam = 32 }: { nombre: string; color: string; tam?: number }) => {
  const c = colorAgenda(color)
  return (
    <span title={nombre} style={{ background: c.fondo, color: c.texto, width: tam, height: tam, fontSize: tam * 0.36 }}
      className="flex shrink-0 items-center justify-center rounded-full font-semibold">{iniciales(nombre)}</span>
  )
}

/** Colores de la tarjeta de un turno: el de su primer servicio (o el del profesional), apagado si terminó. */
export function estiloTurno(t: Turno, pros: Profesional[], seleccionado = false, conflicto = false) {
  const c = colorAgenda(t.esCita ? (pros.find(p => p.id === t.empleadoId)?.color ?? 'pizarra') : t.color)
  const terminado = t.estado === 'cobrado'
  const falto = t.estado === 'no_vino' || t.estado === 'cancelado'
  const r = tokens.agenda.rayado
  return {
    background: falto ? `repeating-linear-gradient(135deg, ${r.b} 0 6px, ${tokens.agenda.libre.fondo} 6px 12px)` : terminado ? tokens.agenda.hecho.fondo : c.fondo,
    borderColor: conflicto ? tokens.colores.error : seleccionado ? tokens.colores.texto : falto ? tokens.colores.bordeFuerte : terminado ? tokens.agenda.hecho.borde : c.borde,
    borderWidth: seleccionado || conflicto ? 2 : 1,
    color: terminado || falto ? tokens.colores.texto2 : tokens.colores.texto,
    punto: c.punto,
  }
}

/** Rayado de lo que no se puede reservar. */
export const rayado = `repeating-linear-gradient(135deg, ${tokens.agenda.rayado.a} 0 6px, ${tokens.agenda.rayado.b} 6px 12px)`

export const nombreCorto = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] ?? ''

/** Texto de los servicios del turno ("Color + corte"), o el título de la cita. */
// 42c: 🎁 = el turno es "el gratis" de la tarjeta de sellos de la clienta (el premio se usa al cobrar).
export const serviciosDe = (t: Turno) => (t.premioProgramaId ? '🎁 ' : '') + (t.servicios.length ? t.servicios.map(s => s.nombre).join(' + ') : t.titulo)

// ── Arrastrar para mover o estirar ────────────────────────────────────────────

export interface Arrastre { turno: Turno; modo: 'mover' | 'estirar'; dMin: number; destino: number | null }

/**
 * Arrastrar una tarjeta (mover de hora y, si `destinoEn` lo dice, de profesional) o su borde de
 * abajo (estirar la duración). `pxPorMin` convierte el desplazamiento en minutos de la franja.
 */
export function useArrastre(o: {
  pxPorMin: number
  franja: number
  /** El profesional bajo el puntero (columna o fila), o null si no cambia. */
  destinoEn?: (x: number, y: number) => number | null
  eje?: 'y' | 'x'
  onCambio: (a: Arrastre | null) => void
  onSoltar: (a: Arrastre) => void
}) {
  const estado = useRef<{ a: Arrastre; x0: number; y0: number; movio: boolean } | null>(null)
  const empezar = (e: React.PointerEvent, turno: Turno, modo: 'mover' | 'estirar') => {
    if (e.button !== 0) return
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    estado.current = { a: { turno, modo, dMin: 0, destino: null }, x0: e.clientX, y0: e.clientY, movio: false }
    const mover = (ev: PointerEvent) => {
      const s = estado.current; if (!s) return
      const d = (o.eje === 'x' ? ev.clientX - s.x0 : ev.clientY - s.y0) / o.pxPorMin
      const dMin = Math.round(d / o.franja) * o.franja
      const destino = s.a.modo === 'mover' && o.destinoEn ? o.destinoEn(ev.clientX, ev.clientY) : null
      if (Math.abs(ev.clientX - s.x0) + Math.abs(ev.clientY - s.y0) > 4) s.movio = true
      if (dMin !== s.a.dMin || destino !== s.a.destino) { s.a = { ...s.a, dMin, destino }; o.onCambio(s.a) }
    }
    const soltar = () => {
      el.removeEventListener('pointermove', mover); el.removeEventListener('pointerup', soltar); el.removeEventListener('pointercancel', soltar)
      const s = estado.current; estado.current = null
      o.onCambio(null)
      if (s && s.movio && (s.a.dMin !== 0 || (s.a.destino !== null && s.a.destino !== s.a.turno.empleadoId))) o.onSoltar(s.a)
    }
    el.addEventListener('pointermove', mover); el.addEventListener('pointerup', soltar); el.addEventListener('pointercancel', soltar)
  }
  /** Después de arrastrar, el click no abre el turno. */
  const fueArrastre = () => !!estado.current?.movio
  return { empezar, fueArrastre }
}
