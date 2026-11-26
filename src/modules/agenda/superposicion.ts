import { horaDe, nombreDia } from '../../lib/fecha'
import type { Cita } from '../../types/agenda'

// Citas del mismo empleado que se pisan (para el aviso de Agenda.dc.html y para marcarlas).

export interface Superposicion {
  empleado: string
  inicio: Date
  /** "jueves 26 entre las 12:00 y las 12:30" */
  cuando: string
  ids: [number, number]
}

export function superposiciones(citas: Cita[]): Superposicion[] {
  const porEmpleado = new Map<number, Cita[]>()
  for (const c of citas) {
    if (c.empleadoId == null) continue
    const l = porEmpleado.get(c.empleadoId) ?? []
    l.push(c)
    porEmpleado.set(c.empleadoId, l)
  }
  const res: Superposicion[] = []
  for (const lista of porEmpleado.values()) {
    const orden = [...lista].sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio))
    for (let i = 0; i < orden.length; i++) {
      for (let j = i + 1; j < orden.length; j++) {
        const a = orden[i], b = orden[j]
        if (b.fechaInicio >= a.fechaFin) break // ordenadas por inicio: las siguientes tampoco se pisan con a
        const desde = new Date(b.fechaInicio)
        const hasta = new Date(Math.min(new Date(a.fechaFin).getTime(), new Date(b.fechaFin).getTime()))
        res.push({
          empleado: a.empleadoNombre ?? 'Un empleado', inicio: desde, ids: [a.id, b.id],
          cuando: `${nombreDia(desde).toLowerCase()} ${desde.getDate()} entre las ${horaDe(desde.toISOString())} y las ${horaDe(hasta.toISOString())}`,
        })
      }
    }
  }
  return res.sort((x, y) => x.inicio.getTime() - y.inicio.getTime())
}

/** Ids de las citas que se pisan con otra del mismo empleado. */
export const idsEnConflicto = (s: Superposicion[]) => new Set(s.flatMap(x => x.ids))
