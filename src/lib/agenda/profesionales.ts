import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { ejecutarScript, entero, enteroONull, textoSql } from '../finanzas/sql'
import { LOCAL_ORIGEN, leerInfoCajas } from '../miCaja'
import { colorAgenda, type TipoComision } from './servicios'
import { localVisto } from './localTurnos'
import { avisarCambioAgenda, cambioDeHorarios } from './cambiosAgenda'

// Profesionales y recursos de la agenda (39b). Un profesional es un empleado con la marca
// "Atiende turnos": su horario y sus ausencias salen de Empleados (horarios fijos, turnos y
// ausencias), sin duplicar nada. Acá van sus descansos por día, los bloqueos puntuales
// ("Trámite de 10 a 11"), su color y orden en la agenda, la comisión general y qué servicios hace.

export interface Profesional {
  id: number
  nombre: string
  color: string
  orden: number
  /** % general de comisión (null = sin comisión general). */
  comisionPct: number | null
  /** Locales donde atiende (null = en todos / con 1 PC). */
  locales: string[] | null
  /** Servicios que hace (ids de productos de tipo servicio). */
  servicios: number[]
}

/** Un rango de minutos del día [desde, hasta). */
export interface Rango { desde: number; hasta: number }
export interface NoDisponible extends Rango { tipo: 'fuera' | 'descanso' | 'bloqueo' | 'ausencia'; texto: string; bloqueoId?: number }

/** "13:30" → 810. */
export const aMinutos = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h || 0) * 60 + (m || 0) }
/** 810 → "13:30". */
export const aHora = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')}`
/** 810 → "13:30" con dos dígitos en la hora (para los inputs). */
export const aHoraInput = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`

const leerLocales = (v: string | null): string[] | null => {
  if (!v) return null
  try { const l = JSON.parse(v); return Array.isArray(l) && l.length ? l.map(String) : null } catch { return null }
}

/**
 * Los que atienden turnos (activos), en su orden. Con multi-local, solo los de este local
 * (o los que no tienen local asignado). `local` (39d): los de ese local (null = de todos).
 */
export async function listarProfesionales(o: { todosLosLocales?: boolean; local?: string | null } = {}): Promise<Profesional[]> {
  const db = await getDb()
  const filas = await db.select<{ id: number; nombre: string; color_agenda: string | null; orden_agenda: number | null; comision_pct: number | null; locales_agenda: string | null }[]>(
    `SELECT id, nombre, color_agenda, orden_agenda, comision_pct, locales_agenda FROM empleados
      WHERE COALESCE(activo, 1) = 1 AND COALESCE(atiende_turnos, 0) = 1 ORDER BY COALESCE(orden_agenda, 9999), nombre`)
  if (!filas.length) return []
  const sp = await db.select<{ empleado_id: number; servicio_id: number }[]>(
    `SELECT sp.empleado_id, sp.servicio_id FROM servicio_profesionales sp JOIN productos p ON p.id = sp.servicio_id WHERE p.tipo = 'servicio' AND COALESCE(p.activo, 1) = 1`)
  const info = o.todosLosLocales || o.local !== undefined ? null : await leerInfoCajas().catch(() => null)
  const miLocal = o.local !== undefined ? o.local : info && info.yo !== 'local' ? info.localId : null
  return filas
    .map((f, i) => ({
      id: f.id, nombre: f.nombre, color: colorAgenda(f.color_agenda ?? ['terracota', 'azul', 'verde', 'violeta', 'ocre', 'rosa', 'pizarra'][i % 7]).id,
      orden: f.orden_agenda ?? i, comisionPct: f.comision_pct, locales: leerLocales(f.locales_agenda),
      servicios: sp.filter(s => s.empleado_id === f.id).map(s => s.servicio_id),
    }))
    .filter(p => !miLocal || !p.locales || p.locales.includes(miLocal))
}

/** ¿Hay alguien que atienda turnos? Sin profesionales, la agenda se ve como siempre (citas). */
export async function hayProfesionales(): Promise<boolean> {
  return (await listarProfesionales({ local: await localVisto('agenda') })).length > 0
}

export interface DatosProfesional {
  atiende: boolean
  color: string
  orden: number | null
  comisionPct: number | null
  locales: string[] | null
  /** Servicios que hace, con su comisión propia (o 'general'). */
  servicios: { servicioId: number; comisionTipo: TipoComision; comisionValor: number }[]
  /** Descansos por día de la semana (0 = domingo). */
  descansos: { diaSemana: number; desde: string; hasta: string }[]
}

export async function datosProfesional(empleadoId: number): Promise<DatosProfesional> {
  const db = await getDb()
  const [e] = await db.select<{ atiende_turnos: number | null; color_agenda: string | null; orden_agenda: number | null; comision_pct: number | null; locales_agenda: string | null }[]>(
    'SELECT atiende_turnos, color_agenda, orden_agenda, comision_pct, locales_agenda FROM empleados WHERE id = ?', [empleadoId])
  const sp = await db.select<{ servicio_id: number; comision_tipo: string; comision_valor: number }[]>(
    'SELECT servicio_id, comision_tipo, comision_valor FROM servicio_profesionales WHERE empleado_id = ?', [empleadoId])
  const ds = await db.select<{ dia_semana: number; desde: string; hasta: string }[]>(
    'SELECT dia_semana, desde, hasta FROM agenda_descansos WHERE empleado_id = ? ORDER BY dia_semana, desde', [empleadoId])
  return {
    atiende: (e?.atiende_turnos ?? 0) === 1, color: colorAgenda(e?.color_agenda).id, orden: e?.orden_agenda ?? null,
    comisionPct: e?.comision_pct ?? null, locales: leerLocales(e?.locales_agenda ?? null),
    servicios: sp.map(s => ({ servicioId: s.servicio_id, comisionTipo: (['general', 'pct', 'fijo'].includes(s.comision_tipo) ? s.comision_tipo : 'general') as TipoComision, comisionValor: s.comision_valor })),
    descansos: ds.map(d => ({ diaSemana: d.dia_semana, desde: d.desde, hasta: d.hasta })),
  }
}

const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/

/** Guarda la parte "agenda" de la ficha del empleado (en una transacción). */
export async function guardarProfesional(empleadoId: number, nombre: string, d: DatosProfesional): Promise<void> {
  exigirEditar('empleados')
  if (d.comisionPct !== null && (d.comisionPct < 0 || d.comisionPct > 100)) throw new Error('La comisión va de 0 a 100 %.')
  for (const x of d.descansos) {
    if (!HHMM.test(x.desde) || !HHMM.test(x.hasta) || aMinutos(x.hasta) <= aMinutos(x.desde)) throw new Error('Revisá los horarios de los descansos.')
  }
  const db = await getDb()
  const id = entero(empleadoId, 'empleado')
  const previos = await db.select<{ id: number; servicio_id: number }[]>('SELECT id, servicio_id FROM servicio_profesionales WHERE empleado_id = ?', [empleadoId])
  const nuevos = new Map(d.servicios.map(s => [s.servicioId, s]))
  const s: string[] = [
    `UPDATE empleados SET atiende_turnos = ${d.atiende ? 1 : 0}, color_agenda = ${textoSql(d.color)}, orden_agenda = ${enteroONull(d.orden, 'orden')},
       comision_pct = ${d.comisionPct === null ? 'NULL' : Number(d.comisionPct)}, locales_agenda = ${textoSql(d.locales?.length ? JSON.stringify(d.locales) : null)},
       actualizado_en = ${textoSql(new Date().toISOString())} WHERE id = ${id};`,
    // Los descansos se reescriben (son pocos); los servicios, sin perder el uid de los que siguen.
    `DELETE FROM agenda_descansos WHERE empleado_id = ${id};`,
    ...d.descansos.map(x => `INSERT INTO agenda_descansos (empleado_id, dia_semana, desde, hasta) VALUES (${id}, ${entero(x.diaSemana, 'día')}, ${textoSql(x.desde)}, ${textoSql(x.hasta)});`),
    ...previos.filter(p => !nuevos.has(p.servicio_id)).map(p => `DELETE FROM servicio_profesionales WHERE id = ${entero(p.id, 'id')};`),
    ...d.servicios.map(x => {
      const ya = previos.find(p => p.servicio_id === x.servicioId)
      const v = x.comisionTipo === 'general' ? 0 : Math.max(0, Number(x.comisionValor) || 0)
      return ya
        ? `UPDATE servicio_profesionales SET comision_tipo = ${textoSql(x.comisionTipo)}, comision_valor = ${v} WHERE id = ${entero(ya.id, 'id')};`
        : `INSERT INTO servicio_profesionales (servicio_id, empleado_id, comision_tipo, comision_valor) VALUES (${entero(x.servicioId, 'servicio')}, ${id}, ${textoSql(x.comisionTipo)}, ${v});`
    }),
  ]
  await ejecutarScript(db, s)
  await registrarActividad({ modulo: 'Empleados', accion: 'Editó la agenda de un profesional', detalle: nombre, entidadTipo: 'empleado', entidadId: empleadoId })
  avisarCambioAgenda('servicios', 'profesionales', 'jornadas', 'ocupado')
}

// ── Bloqueos puntuales ────────────────────────────────────────────────────────

export interface Bloqueo { id: number; empleadoId: number | null; recursoId: number | null; inicio: string; fin: string; motivo: string }

export async function listarBloqueos(desdeFecha: string, hastaFecha: string): Promise<Bloqueo[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; empleado_id: number | null; recurso_id: number | null; inicio: string; fin: string; motivo: string | null }[]>(
    `SELECT id, empleado_id, recurso_id, inicio, fin, motivo FROM agenda_bloqueos WHERE substr(fin, 1, 10) >= ? AND substr(inicio, 1, 10) <= ? ORDER BY inicio`,
    [desdeFecha, hastaFecha])
  return f.map(x => ({ id: x.id, empleadoId: x.empleado_id, recursoId: x.recurso_id, inicio: x.inicio, fin: x.fin, motivo: x.motivo ?? 'Bloqueado' }))
}

export async function crearBloqueo(b: Omit<Bloqueo, 'id'>): Promise<void> {
  exigirEditar('agenda')
  if (!b.empleadoId && !b.recursoId) throw new Error('Elegí el profesional o el recurso.')
  if (b.fin <= b.inicio) throw new Error('El bloqueo tiene que terminar después de empezar.')
  const db = await getDb()
  await db.execute(`INSERT INTO agenda_bloqueos (empleado_id, recurso_id, inicio, fin, motivo, creado_en, local_origen) VALUES (?, ?, ?, ?, ?, ?, ${LOCAL_ORIGEN})`,
    [b.empleadoId, b.recursoId, b.inicio, b.fin, b.motivo.trim() || 'Bloqueado', new Date().toISOString()])
  cambioDeHorarios()
}

export async function borrarBloqueo(id: number): Promise<void> {
  exigirEditar('agenda')
  const db = await getDb()
  await db.execute('DELETE FROM agenda_bloqueos WHERE id = ?', [id])
  cambioDeHorarios()
}

// ── Recursos ──────────────────────────────────────────────────────────────────

export interface Recurso { id: number; nombre: string; tipo: string; local: string | null; activo: boolean; orden: number }

export async function listarRecursosAgenda(o: { inactivos?: boolean; todosLosLocales?: boolean; local?: string | null } = {}): Promise<Recurso[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; tipo: string | null; local_recurso: string | null; activo: number; orden: number }[]>(
    `SELECT id, nombre, tipo, local_recurso, activo, orden FROM recursos_agenda ${o.inactivos ? '' : 'WHERE activo = 1'} ORDER BY orden, nombre`)
  const info = o.todosLosLocales || o.local !== undefined ? null : await leerInfoCajas().catch(() => null)
  const miLocal = o.local !== undefined ? o.local : info && info.yo !== 'local' ? info.localId : null
  return f.map(x => ({ id: x.id, nombre: x.nombre, tipo: x.tipo ?? '', local: x.local_recurso, activo: x.activo === 1, orden: x.orden }))
    .filter(r => !miLocal || !r.local || r.local === miLocal)
}

export async function guardarRecurso(r: { id?: number; nombre: string; tipo: string; local: string | null; activo: boolean }): Promise<void> {
  exigirEditar('configuracion')
  if (!r.nombre.trim()) throw new Error('Poné el nombre del recurso.')
  const db = await getDb()
  if (r.id) {
    await db.execute('UPDATE recursos_agenda SET nombre = ?, tipo = ?, local_recurso = ?, activo = ? WHERE id = ?', [r.nombre.trim(), r.tipo.trim() || null, r.local, r.activo ? 1 : 0, r.id])
  } else {
    await db.execute(`INSERT INTO recursos_agenda (nombre, tipo, local_recurso, activo, orden, creado_en)
      VALUES (?, ?, ?, 1, COALESCE((SELECT MAX(orden) + 1 FROM recursos_agenda), 0), ?)`, [r.nombre.trim(), r.tipo.trim() || null, r.local, new Date().toISOString()])
  }
}

// ── Disponibilidad de un día ──────────────────────────────────────────────────

export interface Jornada {
  /** Cuándo trabaja ese día (vacío = no trabaja). */
  trabaja: Rango[]
  /** Lo que no se puede reservar dentro del horario visible: fuera de horario, descansos, bloqueos, ausencias. */
  no: NoDisponible[]
  /** "9:00 a 19:00" o "No trabaja". */
  texto: string
}

const restar = (base: Rango[], quitar: Rango[]): Rango[] => {
  let r = base
  for (const q of quitar) {
    r = r.flatMap(b => (q.hasta <= b.desde || q.desde >= b.hasta) ? [b]
      : [...(q.desde > b.desde ? [{ desde: b.desde, hasta: q.desde }] : []), ...(q.hasta < b.hasta ? [{ desde: q.hasta, hasta: b.hasta }] : [])])
  }
  return r
}

/** El rango "13:00-14:00" (o "13:00 a 14:00") de una ausencia por horas; null = el día entero. */
function rangoAusencia(t: string): Rango | null {
  const m = /(\d{1,2}:\d{2})\s*(?:-|–|a)\s*(\d{1,2}:\d{2})/.exec(t ?? '')
  if (!m) return null
  const r = { desde: aMinutos(m[1]), hasta: aMinutos(m[2]) }
  return r.hasta > r.desde ? r : null
}

/**
 * La jornada de cada profesional en una fecha ('YYYY-MM-DD'): su horario (fijo o por turno, de
 * Empleados) menos los descansos, los bloqueos y las ausencias. `visible` es el horario que se
 * muestra en la grilla, para marcar "Fuera de horario".
 */
export async function jornadas(empleadoIds: number[], fecha: string, bloqueos: Bloqueo[], visible: Rango): Promise<Map<number, Jornada>> {
  const res = new Map<number, Jornada>()
  if (!empleadoIds.length) return res
  const db = await getDb()
  const lista = empleadoIds.map(i => entero(i, 'empleado')).join(', ')
  const dia = new Date(`${fecha}T12:00:00`).getDay()
  const tipos = await db.select<{ id: number; tipo_horario: string | null }[]>(`SELECT id, tipo_horario FROM empleados WHERE id IN (${lista})`)
  const fijos = await db.select<{ empleado_id: number; entrada: string | null; salida: string | null; laborable: number }[]>(
    `SELECT empleado_id, entrada, salida, laborable FROM horarios_fijos WHERE empleado_id IN (${lista}) AND dia_semana = ?`, [dia])
  const porTurno = await db.select<{ empleado_id: number; entrada: string; salida: string }[]>(
    `SELECT a.empleado_id, t.entrada, t.salida FROM asignacion_turnos a JOIN turnos t ON t.id = a.turno_id
      WHERE a.empleado_id IN (${lista}) AND substr(a.desde, 1, 10) <= ? AND (a.hasta IS NULL OR substr(a.hasta, 1, 10) >= ?) ORDER BY a.desde`, [fecha, fecha])
  const descansos = await db.select<{ empleado_id: number; desde: string; hasta: string }[]>(
    `SELECT empleado_id, desde, hasta FROM agenda_descansos WHERE empleado_id IN (${lista}) AND dia_semana = ?`, [dia])
  const ausencias = await db.select<{ empleado_id: number; tipo: string; horario_afectado: string }[]>(
    `SELECT empleado_id, tipo, horario_afectado FROM ausencias WHERE empleado_id IN (${lista}) AND fecha_inicio <= ? AND fecha_fin >= ?`, [fecha, fecha])
  for (const id of empleadoIds) {
    const tipo = tipos.find(t => t.id === id)?.tipo_horario ?? 'fijo'
    let trabaja: Rango[] = []
    if (tipo === 'turno') {
      const t = porTurno.filter(x => x.empleado_id === id).slice(-1)[0]
      if (t) trabaja = [{ desde: aMinutos(t.entrada), hasta: aMinutos(t.salida) || 1440 }]
    } else {
      const h = fijos.find(x => x.empleado_id === id)
      if (h && h.laborable === 1 && h.entrada && h.salida) trabaja = [{ desde: aMinutos(h.entrada), hasta: aMinutos(h.salida) || 1440 }]
    }
    trabaja = trabaja.filter(r => r.hasta > r.desde)
    const texto = trabaja.length ? trabaja.map(r => `${aHora(r.desde)} a ${aHora(r.hasta)}`).join(' y ') : 'No trabaja'
    const no: NoDisponible[] = []
    // Fuera de horario (dentro de lo visible).
    for (const r of restar([visible], trabaja)) {
      no.push({ ...r, tipo: 'fuera', texto: trabaja.length && r.hasta === trabaja[0].desde ? `Entra a las ${aHora(trabaja[0].desde)}` : trabaja.length ? 'Fuera de horario' : 'No trabaja' })
    }
    for (const d of descansos.filter(x => x.empleado_id === id)) no.push({ desde: aMinutos(d.desde), hasta: aMinutos(d.hasta), tipo: 'descanso', texto: 'Descanso' })
    for (const b of bloqueos.filter(x => x.empleadoId === id)) {
      const ini = b.inicio.slice(0, 10) < fecha ? 0 : aMinutos(b.inicio.slice(11, 16))
      const fin = b.fin.slice(0, 10) > fecha ? 1440 : aMinutos(b.fin.slice(11, 16))
      if (fin > ini) no.push({ desde: ini, hasta: fin, tipo: 'bloqueo', texto: b.motivo, bloqueoId: b.id })
    }
    for (const a of ausencias.filter(x => x.empleado_id === id)) {
      const r = rangoAusencia(a.horario_afectado) ?? { desde: 0, hasta: 1440 }
      no.push({ ...r, tipo: 'ausencia', texto: a.tipo ? a.tipo.charAt(0).toUpperCase() + a.tipo.slice(1).replace(/_/g, ' ') : 'Ausente' })
    }
    const libre = restar(trabaja, no.filter(n => n.tipo !== 'fuera'))
    res.set(id, { trabaja: libre, no: no.filter(n => n.hasta > visible.desde && n.desde < visible.hasta), texto })
  }
  return res
}
