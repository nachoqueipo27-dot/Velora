import { listarBloqueos, jornadas, type Profesional, type Rango } from './profesionales'
import { cargarTurnos, conflictosDe, enFecha, local, ocupa, type PlanTurno, type Turno } from './turnos'

// Primeros huecos libres (39b, TurnoNuevo.dc.html): respetan el horario de cada profesional, sus
// descansos, bloqueos y ausencias, los turnos que ya tiene (con su limpieza) y el recurso que usa
// el servicio. Arrancan en la franja de la grilla o justo cuando termina el turno anterior.

export interface Hueco { inicio: string; empleadoId: number }

const fechaDe = (d: Date) => local(d).slice(0, 10)

/** Los que pueden hacer todos los servicios elegidos. */
export const puedenHacer = (pros: Profesional[], servicioIds: number[]) =>
  pros.filter(p => servicioIds.every(id => p.servicios.includes(id)))

/**
 * Los primeros `cantidad` huecos desde `desde` (hasta `dias` días), para la combinación de
 * servicios (`plan`) con uno de los `pros`. `franja`: el paso de la grilla (minutos).
 */
export async function primerosHuecos(o: { plan: PlanTurno; pros: Profesional[]; desde: Date; cantidad?: number; dias?: number; franja?: number; excluir?: number | null }): Promise<Hueco[]> {
  const cantidad = o.cantidad ?? 5, dias = o.dias ?? 21, paso = o.franja ?? 15
  if (!o.pros.length) return []
  const res: Hueco[] = []
  const d0 = new Date(o.desde); d0.setHours(0, 0, 0, 0)
  const hasta = new Date(d0); hasta.setDate(hasta.getDate() + dias - 1)
  // Una sola lectura para todo el período.
  const [turnos, bloqueos] = await Promise.all([cargarTurnos(fechaDe(d0), fechaDe(hasta)), listarBloqueos(fechaDe(d0), fechaDe(hasta))])
  const ahora = o.desde.getTime()
  for (let i = 0; i < dias && res.length < cantidad; i++) {
    const dia = new Date(d0); dia.setDate(dia.getDate() + i)
    const fecha = fechaDe(dia)
    const js = await jornadas(o.pros.map(p => p.id), fecha, bloqueos, { desde: 0, hasta: 1440 })
    const delDia = turnos.filter(t => t.inicio.slice(0, 10) === fecha)
    const delDiaQueVale: { inicio: string; empleadoId: number; min: number; orden: number }[] = []
    for (const p of o.pros) {
      const j = js.get(p.id)
      if (!j) continue
      for (const min of candidatos(j.trabaja, delDia.filter(t => t.empleadoId === p.id && ocupa(t)), paso)) {
        const inicio = enFecha(fecha, min)
        if (new Date(inicio).getTime() < ahora) continue
        const c = conflictosDe({ inicio, duracionMin: o.plan.duracionMin, preparacionMin: o.plan.preparacionMin, empleadoId: p.id, recursoId: o.plan.recursoId, recurso: o.plan.recurso, excluir: o.excluir }, delDia, j)
        if (c.length) continue
        delDiaQueVale.push({ inicio, empleadoId: p.id, min, orden: p.orden })
        break // el primero de cada profesional en el día
      }
    }
    delDiaQueVale.sort((a, b) => a.min - b.min || a.orden - b.orden)
    for (const h of delDiaQueVale) { if (res.length < cantidad) res.push({ inicio: h.inicio, empleadoId: h.empleadoId }) }
  }
  return res
}

/** Inicios posibles: cada franja dentro del horario y el final de cada turno (con su limpieza). */
function candidatos(trabaja: Rango[], turnos: Turno[], paso: number): number[] {
  const s = new Set<number>()
  for (const r of trabaja) {
    s.add(r.desde)
    for (let m = Math.ceil(r.desde / paso) * paso; m < r.hasta; m += paso) s.add(m)
  }
  for (const t of turnos) {
    const d = new Date(t.fin)
    s.add(d.getHours() * 60 + d.getMinutes() + t.preparacionMin)
  }
  return [...s].sort((a, b) => a - b)
}

/** Huecos libres de un profesional en un día (para la vista Día): rangos sin turnos dentro de su horario. */
export function huecosDelDia(trabaja: Rango[], turnos: Turno[], minimo = 30): Rango[] {
  let libres = trabaja
  for (const t of turnos.filter(ocupa)) {
    const a = new Date(t.inicio), b = new Date(t.fin)
    const q = { desde: a.getHours() * 60 + a.getMinutes(), hasta: b.getHours() * 60 + b.getMinutes() + t.preparacionMin }
    libres = libres.flatMap(r => (q.hasta <= r.desde || q.desde >= r.hasta) ? [r]
      : [...(q.desde > r.desde ? [{ desde: r.desde, hasta: q.desde }] : []), ...(q.hasta < r.hasta ? [{ desde: q.hasta, hasta: r.hasta }] : [])])
  }
  return libres.filter(r => r.hasta - r.desde >= minimo)
}
