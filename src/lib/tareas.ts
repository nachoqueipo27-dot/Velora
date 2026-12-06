import { getDb } from '../db'
import { localVisto } from './agenda/localTurnos'
import { sqlDelLocal } from './compartir'
import { local } from './agenda/turnos'

// Tareas de hoy (45, Inicio.dc.html): lo que hay que hacer en el día, con responsable opcional.
//  - Viajan a todas las PCs (alcance 'licencia'); local_origen dice de qué local son y el Inicio
//    filtra por local en la consulta, con su alcance (como los turnos). Sin local: se ven en todos.
//  - El Cajero ve las suyas y las sin responsable; el dueño y el encargado, todas.
//  - Las no hechas de días anteriores siguen apareciendo arriba ("de ayer" o la fecha); si se
//    tildan hoy, quedan tachadas hasta que termina el día.

export interface Tarea {
  id: number
  texto: string
  empleadoId: number | null
  responsable: string | null
  fecha: string
  hecha: boolean
  hechaPor: string | null
  /** De un día anterior (sin hacer, o tildada hoy). */
  atrasada: boolean
}

export interface QuienMira { esAdminGeneral?: boolean; rol?: string | null; empleadoId?: number | null; nombre?: string | null }

const ROLES_TODAS = ['admin_master', 'admin', 'administrador', 'encargado', 'encargada', 'supervisor']
/** Dueño y encargado ven todas; el resto, las suyas y las sin responsable. */
export const veTodasLasTareas = (u: QuienMira | null | undefined) => !!u && (!!u.esAdminGeneral || ROLES_TODAS.includes((u.rol ?? '').trim().toLowerCase()))

export const hoyTareas = (d = new Date()) => local(d).slice(0, 10)
const MAX_TEXTO = 200

/** "de ayer" o "3/12" para una tarea atrasada. */
export function cuandoAtrasada(fecha: string, hoy = hoyTareas()): string {
  const ayer = hoyTareas(new Date(new Date(`${hoy}T12:00:00`).getTime() - 86400000))
  if (fecha === ayer) return 'de ayer'
  const [, m, d] = fecha.split('-')
  return `del ${Number(d)}/${Number(m)}`
}

/** Las tareas de hoy y las atrasadas sin hacer, del alcance de Inicio y de quien mira. */
export async function listarTareas(u: QuienMira | null, hoy = hoyTareas()): Promise<Tarea[]> {
  const db = await getDb()
  // 46: las del local que se mira y, si comparte las tareas, las de los locales que también las comparten.
  const delLocal = await sqlDelLocal('tareas', await localVisto('inicio'), 't')
  const todas = veTodasLasTareas(u)
  const quien = todas ? '1' : '(t.empleado_id IS NULL OR t.empleado_id = ?)'
  // Una atrasada que se tildó hoy sigue a la vista (tachada) hasta que termina el día.
  const desde = new Date(`${hoy}T00:00:00`).toISOString()
  const filas = await db.select<any[]>(
    `SELECT t.*, e.nombre AS responsable FROM tareas t LEFT JOIN empleados e ON e.id = t.empleado_id
      WHERE (t.fecha = ? OR (t.fecha < ? AND (t.hecha = 0 OR t.hecha_en >= ?))) AND ${delLocal} AND ${quien}
      ORDER BY CASE WHEN t.fecha < ? THEN 0 ELSE 1 END, t.fecha, t.id`,
    [hoy, hoy, desde, ...(todas ? [] : [u?.empleadoId ?? -1]), hoy])
  return filas.map(f => ({
    id: f.id, texto: f.texto, empleadoId: f.empleado_id ?? null, responsable: f.responsable ?? null, fecha: f.fecha,
    hecha: f.hecha === 1, hechaPor: f.hecha_por ?? null, atrasada: f.fecha < hoy,
  }))
}

/** Una tarea nueva para hoy, en el local que se mira en el Inicio (sin local con 1 PC o "Todos"). */
export async function crearTarea(texto: string, empleadoId: number | null, u: QuienMira | null): Promise<number> {
  const t = texto.trim().slice(0, MAX_TEXTO)
  if (!t) throw new Error('Escribí la tarea.')
  // El Cajero solo se carga tareas a sí mismo (o sin responsable).
  const resp = veTodasLasTareas(u) ? empleadoId : (empleadoId && empleadoId === u?.empleadoId ? empleadoId : null)
  const db = await getDb()
  const ahora = new Date().toISOString()
  const r = await db.execute(
    `INSERT INTO tareas (texto, empleado_id, fecha, hecha, local_origen, creado_por, creado_en, actualizado_en) VALUES (?, ?, ?, 0, ?, ?, ?, ?)`,
    [t, resp, hoyTareas(), await localVisto('inicio'), u?.nombre ?? null, ahora, ahora])
  return Number(r.lastInsertId)
}

/** Tildar o destildar. */
export async function marcarTarea(id: number, hecha: boolean, u: QuienMira | null): Promise<void> {
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute(`UPDATE tareas SET hecha = ?, hecha_por = ?, hecha_en = ?, actualizado_en = ? WHERE id = ?`,
    [hecha ? 1 : 0, hecha ? (u?.nombre ?? null) : null, hecha ? ahora : null, ahora, id])
}
