import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { nivelActual } from '../autorizacion'
import { ejecutarScript, entero, enteroONull, textoSql } from '../finanzas/sql'
import { exigirLocalDelTurno, localParaTurnoNuevo, localVisto } from './localTurnos'
import { sqlDelLocal } from '../compartir'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useSessionStore } from '../../store/sessionStore'
import { sincronizarPronto } from '../../sync/motor'
import { listarServicios, type Servicio } from './servicios'
import { aHora, aMinutos, jornadas, listarBloqueos, listarProfesionales, type Bloqueo, type Rango } from './profesionales'
import { cambioDeHorarios } from './cambiosAgenda'

// Turnos de la agenda (39b). Un turno es una cita (tabla `citas`) con estado, servicios, quién
// atiende, recurso y seña. Las citas de antes son turnos sin servicio y siguen igual (con su OT).
//   Reservado → Confirmado → Llegó → En atención → Cobrado, o No vino / Cancelado (con motivo).
// Las fechas se guardan como hasta ahora: hora local sin Z ('2026-11-28T14:00:00').

export type EstadoTurno = 'reservado' | 'confirmado' | 'llego' | 'en_atencion' | 'cobrado' | 'no_vino' | 'cancelado'
export type OrigenTurno = 'mostrador' | 'whatsapp' | 'online'

export const PASOS: EstadoTurno[] = ['reservado', 'confirmado', 'llego', 'en_atencion', 'cobrado']
export const ETIQUETA_ESTADO: Record<EstadoTurno, string> = {
  reservado: 'Reservado', confirmado: 'Confirmado', llego: 'Llegó', en_atencion: 'En atención', cobrado: 'Cobrado', no_vino: 'No vino', cancelado: 'Cancelado',
}

export interface ServicioTurno {
  id: number
  servicioId: number | null
  empleadoId: number | null
  nombre: string
  duracionMin: number
  preparacionMin: number
  precio: number
}

export interface SenaTurno {
  id: number
  monto: number
  forma: string
  estado: 'pendiente' | 'esperando' | 'pagada' | 'aplicada' | 'devuelta' | 'saldo' | 'retenida' | 'vencida'
  link: string | null
  venceEn: string | null
  referencia: string | null
  pagadaEn: string | null
}

export interface Turno {
  id: number
  titulo: string
  clienteId: number | null
  clienteNombre: string | null
  clienteTelefono: string | null
  empleadoId: number | null
  empleadoNombre: string | null
  otId: number | null
  inicio: string
  fin: string
  estado: EstadoTurno
  origen: OrigenTurno
  llegadaEn: string | null
  motivoCancelacion: string | null
  sobreturno: boolean
  serieId: string | null
  descripcion: string | null
  notaProfesional: string | null
  recursoId: number | null
  recursoNombre: string | null
  recursoDesde: string | null
  recursoHasta: string | null
  preparacionMin: number
  precio: number
  ventaPosId: number | null
  color: string
  servicios: ServicioTurno[]
  sena: SenaTurno | null
  /** 39c: nota técnica (fórmula, tiempos), para la ficha del cliente. */
  notaTecnica: string | null
  /** 42c: el turno es "el gratis" de esa tarjeta de sellos (no se pide seña; se marca con 🎁). */
  premioProgramaId: number | null
  /** 39d: el local del turno (null: cargado con 1 PC, se ve en todos). */
  localOrigen: string | null
  /** 48: el id de la reserva online que lo creó (null: cargado en el local). */
  reservaOnlineId: string | null
  /** Sin servicios: una cita de las de antes (o una cita suelta, como la de una OT). */
  esCita: boolean
}

/** Date → '2026-11-28T14:00:00' (hora local, sin Z, como se guardan las citas). */
export function local(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`
}
/** Fecha 'YYYY-MM-DD' + minutos del día → ISO local. */
export const enFecha = (fecha: string, min: number) => local(new Date(new Date(`${fecha}T00:00:00`).getTime() + min * 60000))
export const minutosDe = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes() }
export const sumarMin = (iso: string, min: number) => local(new Date(new Date(iso).getTime() + min * 60000))
export const duracion = (t: Pick<Turno, 'inicio' | 'fin'>) => Math.round((new Date(t.fin).getTime() - new Date(t.inicio).getTime()) / 60000)

/** ¿Ocupa la agenda? (no vino y cancelado liberan el horario). */
export const ocupa = (t: Pick<Turno, 'estado'>) => t.estado !== 'cancelado' && t.estado !== 'no_vino'

const usuario = () => useSessionStore.getState().usuario?.nombre ?? useAuthGlobalStore.getState().usuario?.nombre ?? 'Administrador'

/**
 * Turnos de esas fechas. `local` (39d): los de ese local; null o sin pasar, los de todos (para los
 * choques: un profesional que atiende en dos locales no puede estar en los dos a la vez).
 */
export async function cargarTurnos(desdeFecha: string, hastaFecha: string, delLocal: string | null = null): Promise<Turno[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT c.*, cl.nombre AS cliente_nombre, cl.telefono AS cliente_telefono, e.nombre AS empleado_nombre, r.nombre AS recurso_nombre
       FROM citas c LEFT JOIN clientes cl ON cl.id = c.cliente_id LEFT JOIN empleados e ON e.id = c.empleado_id
       LEFT JOIN recursos_agenda r ON r.id = c.recurso_id
      WHERE substr(c.fecha_inicio, 1, 10) BETWEEN ? AND ? AND ${await sqlDelLocal('turnos', delLocal, 'c')} ORDER BY c.fecha_inicio`, [desdeFecha, hastaFecha])
  if (!filas.length) return []
  const ids = filas.map(f => entero(f.id, 'cita')).join(', ')
  const servicios = await db.select<any[]>(`SELECT * FROM cita_servicios WHERE cita_id IN (${ids}) ORDER BY orden, id`)
  const senas = await db.select<any[]>(`SELECT * FROM senas_turno WHERE cita_id IN (${ids}) ORDER BY id`)
  return filas.map(f => mapTurno(f, servicios.filter(s => s.cita_id === f.id), senas.filter(s => s.cita_id === f.id).slice(-1)[0] ?? null))
}

export async function cargarTurno(id: number): Promise<Turno | null> {
  const db = await getDb()
  const [f] = await db.select<any[]>(
    `SELECT c.*, cl.nombre AS cliente_nombre, cl.telefono AS cliente_telefono, e.nombre AS empleado_nombre, r.nombre AS recurso_nombre
       FROM citas c LEFT JOIN clientes cl ON cl.id = c.cliente_id LEFT JOIN empleados e ON e.id = c.empleado_id
       LEFT JOIN recursos_agenda r ON r.id = c.recurso_id WHERE c.id = ?`, [id])
  if (!f) return null
  const servicios = await db.select<any[]>('SELECT * FROM cita_servicios WHERE cita_id = ? ORDER BY orden, id', [id])
  const senas = await db.select<any[]>('SELECT * FROM senas_turno WHERE cita_id = ? ORDER BY id', [id])
  return mapTurno(f, servicios, senas.slice(-1)[0] ?? null)
}

function mapTurno(f: any, servicios: any[], s: any | null): Turno {
  const estado = (Object.keys(ETIQUETA_ESTADO).includes(f.estado) ? f.estado : 'reservado') as EstadoTurno
  return {
    id: f.id, titulo: f.titulo, clienteId: f.cliente_id ?? null, clienteNombre: f.cliente_nombre ?? null, clienteTelefono: f.cliente_telefono ?? null,
    empleadoId: f.empleado_id ?? null, empleadoNombre: f.empleado_nombre ?? null, otId: f.ot_id ?? null,
    inicio: f.fecha_inicio, fin: f.fecha_fin, estado, origen: (f.origen ?? 'mostrador') as OrigenTurno,
    llegadaEn: f.llegada_en ?? null, motivoCancelacion: f.motivo_cancelacion ?? null, sobreturno: f.sobreturno === 1, serieId: f.serie_id ?? null,
    descripcion: f.descripcion ?? null, notaProfesional: f.nota_profesional ?? null,
    recursoId: f.recurso_id ?? null, recursoNombre: f.recurso_nombre ?? null, recursoDesde: f.recurso_desde ?? null, recursoHasta: f.recurso_hasta ?? null,
    preparacionMin: f.preparacion_min ?? 0, precio: f.precio ?? 0, ventaPosId: f.venta_pos_id ?? null, color: f.color ?? '#4A7FA5',
    servicios: servicios.map(x => ({ id: x.id, servicioId: x.servicio_id ?? null, empleadoId: x.empleado_id ?? null, nombre: x.nombre, duracionMin: x.duracion_min, preparacionMin: x.preparacion_min ?? 0, precio: x.precio ?? 0 })),
    sena: s ? { id: s.id, monto: s.monto, forma: s.forma, estado: s.estado, link: s.link ?? null, venceEn: s.vence_en ?? null, referencia: s.referencia ?? null, pagadaEn: s.pagada_en ?? null } : null,
    esCita: servicios.length === 0,
    notaTecnica: f.nota_tecnica ?? null,
    premioProgramaId: f.premio_programa_id ?? null,
    localOrigen: f.local_origen ?? null,
    reservaOnlineId: f.reserva_online_id ?? null,
  }
}

// ── Armar un turno a partir de los servicios elegidos ─────────────────────────

export interface PlanTurno {
  duracionMin: number
  /** Limpieza después (la mayor de los servicios). */
  preparacionMin: number
  precio: number
  recursoId: number | null
  /** Minutos desde el inicio del turno en que usa el recurso. */
  recurso: Rango | null
  titulo: string
  color: string
  partes: { servicioId: number; nombre: string; duracionMin: number; preparacionMin: number; precio: number }[]
}

/** Duración, limpieza, precio y recurso de una combinación de servicios (en orden). */
export function planDe(servicios: Servicio[]): PlanTurno {
  let t = 0
  let recursoId: number | null = null
  let recurso: Rango | null = null
  for (const s of servicios) {
    if (s.recursoId && recursoId === null) {
      recursoId = s.recursoId
      recurso = s.recursoDesdeMin !== null && s.recursoMin
        ? { desde: t + s.recursoDesdeMin, hasta: t + s.recursoDesdeMin + s.recursoMin }
        : { desde: t, hasta: t + s.duracion }
    }
    t += s.duracion
  }
  return {
    duracionMin: t || 30,
    preparacionMin: Math.max(0, ...servicios.map(s => s.preparacionMin)),
    precio: servicios.reduce((a, s) => a + s.precio, 0),
    recursoId, recurso,
    titulo: servicios.map(s => s.nombre).join(' + ') || 'Turno',
    color: servicios[0]?.color ?? 'azul',
    partes: servicios.map(s => ({ servicioId: s.id, nombre: s.nombre, duracionMin: s.duracion, preparacionMin: s.preparacionMin, precio: s.precio })),
  }
}

// ── Conflictos (para huecos, mover y sobreturnos) ─────────────────────────────

export interface Conflicto { tipo: 'turno' | 'horario' | 'recurso'; texto: string }

/**
 * Qué choca si el turno ocupa [inicio, inicio + duración + limpieza) con ese profesional y,
 * si usa un recurso, el recurso en su parte. `turnos` = los del día (se ignora `excluir`).
 */
export function conflictosDe(c: { inicio: string; duracionMin: number; preparacionMin: number; empleadoId: number | null; recursoId: number | null; recurso: Rango | null; excluir?: number | null },
  turnos: Turno[], jornada: { trabaja: Rango[] } | undefined): Conflicto[] {
  const res: Conflicto[] = []
  const ini = new Date(c.inicio).getTime()
  const fin = ini + (c.duracionMin + c.preparacionMin) * 60000
  const dia = c.inicio.slice(0, 10)
  const otros = turnos.filter(t => t.id !== c.excluir && ocupa(t) && t.inicio.slice(0, 10) === dia)
  if (c.empleadoId) {
    const pisa = otros.find(t => t.empleadoId === c.empleadoId
      && new Date(t.inicio).getTime() < fin && new Date(t.fin).getTime() + t.preparacionMin * 60000 > ini)
    if (pisa) res.push({ tipo: 'turno', texto: `Se pisa con el turno de ${pisa.clienteNombre ?? pisa.titulo} (${aHora(minutosDe(pisa.inicio))}).` })
    if (jornada) {
      const a = minutosDe(c.inicio), b = a + c.duracionMin
      if (!jornada.trabaja.some(r => r.desde <= a && r.hasta >= b)) res.push({ tipo: 'horario', texto: 'Queda fuera del horario del profesional (o en un descanso o bloqueo).' })
    }
  }
  if (c.recursoId && c.recurso) {
    const ri = ini + c.recurso.desde * 60000, rf = ini + c.recurso.hasta * 60000
    const usa = otros.find(t => t.recursoId === c.recursoId && t.recursoDesde && t.recursoHasta
      && new Date(t.recursoDesde).getTime() < rf && new Date(t.recursoHasta).getTime() > ri)
    if (usa) res.push({ tipo: 'recurso', texto: `${usa.recursoNombre ?? 'El recurso'} está ocupado a esa hora (turno de ${usa.clienteNombre ?? usa.titulo}).` })
  }
  return res
}

/** Turnos y jornadas de un día, para chequear conflictos. */
export async function contextoDelDia(fecha: string, empleadoIds: number[]) {
  const [turnos, bloqueos] = await Promise.all([cargarTurnos(fecha, fecha), listarBloqueos(fecha, fecha)])
  const js = await jornadas(empleadoIds, fecha, bloqueos, { desde: 0, hasta: 1440 })
  return { turnos, bloqueos, jornadas: js }
}

/**
 * ¿Este usuario gestiona la agenda (carga, mueve y cancela turnos de cualquiera)? 39e: sin
 * profesionales la agenda es la de citas de siempre: la gestiona quien puede editar la Agenda
 * (el cajero que cargaba citas sigue cargándolas).
 */
export async function gestionaAgenda(): Promise<boolean> {
  const u = useAuthGlobalStore.getState().usuario
  if (u?.esAdminGeneral) return true
  try { if ((await nivelActual('gestionar_agenda')) === 'puede') return true } catch { /* sin permiso */ }
  try { return (await listarProfesionales({ todosLosLocales: true })).length === 0 } catch { return false }
}
/** El empleado de la sesión (para "sus propios turnos"). */
export const miEmpleadoId = () => useAuthGlobalStore.getState().usuario?.empleadoId ?? null

async function exigirGestion(t?: { empleadoId: number | null; localOrigen?: string | null } | null) {
  if (t) await exigirLocalDelTurno(t) // 39d: un turno de otro local se cambia desde ese local
  exigirEditar('agenda')
  if (await gestionaAgenda()) return
  if (t && t.empleadoId && t.empleadoId === miEmpleadoId()) return
  throw new Error('Tu rol no puede gestionar la agenda: solo cambiás el estado de tus turnos.')
}

// ── Crear, editar, mover ──────────────────────────────────────────────────────

export interface Repetir { cadaSemanas: number; veces?: number; hasta?: string }

export interface DatosTurno {
  clienteId: number | null
  titulo?: string
  servicioIds: number[]
  empleadoId: number | null
  inicio: string
  descripcion?: string
  notaProfesional?: string
  origen?: OrigenTurno
  repetir?: Repetir | null
  sobreturno?: boolean
  otId?: number | null
  /** 39d: el local del turno (sin pasar, el del selector de la Agenda; solo el dueño elige otro). */
  local?: string | null
  /** 39e: sin servicios (solo título, como las citas de antes), cuánto dura. */
  duracionMin?: number
  /** 42c: el turno es "el gratis" de esa tarjeta de sellos (solo el primero de una serie). */
  premioProgramaId?: number | null
}

/** Las fechas de un turno repetido (la primera incluida; tope 52 veces). */
export function fechasRepetidas(inicio: string, r: Repetir | null | undefined): string[] {
  if (!r || r.cadaSemanas < 1) return [inicio]
  const res: string[] = []
  const max = Math.min(52, r.veces ?? 52)
  for (let i = 0; i < max; i++) {
    const d = new Date(inicio); d.setDate(d.getDate() + i * 7 * r.cadaSemanas)
    const iso = local(d)
    if (r.hasta && iso.slice(0, 10) > r.hasta) break
    res.push(iso)
  }
  return res
}

/** Crea el turno (o la serie, si se repite). Devuelve el id del primero. */
export async function crearTurno(d: DatosTurno): Promise<number> {
  // 39d: primero de qué local (una caja solo da turnos en el suyo), después el permiso.
  const lugar = textoSql(await localParaTurnoNuevo(d.local))
  await exigirGestion()
  const todos = await listarServicios()
  const servicios = d.servicioIds.map(id => todos.find(s => s.id === id)).filter((s): s is Servicio => !!s)
  if (!servicios.length && !d.titulo) throw new Error('Elegí al menos un servicio.')
  const plan = planDe(servicios)
  if (!servicios.length && d.duracionMin) plan.duracionMin = Math.max(5, Math.round(d.duracionMin))
  const db = await getDb()
  const ahora = new Date().toISOString()
  const fechas = fechasRepetidas(d.inicio, d.repetir)
  const serie = fechas.length > 1 ? crypto.randomUUID() : null
  let primero = 0
  for (const inicio of fechas) {
    const fin = sumarMin(inicio, plan.duracionMin)
    const rd = plan.recurso ? sumarMin(inicio, plan.recurso.desde) : null
    const rh = plan.recurso ? sumarMin(inicio, plan.recurso.hasta) : null
    const s: string[] = [
      `INSERT INTO citas (titulo, cliente_id, empleado_id, ot_id, fecha_inicio, fecha_fin, descripcion, color, creado_por, creado_en, actualizado_en, local_origen,
                          estado, origen, sobreturno, serie_id, nota_profesional, recurso_id, recurso_desde, recurso_hasta, preparacion_min, precio, premio_programa_id)
       VALUES (${textoSql(d.titulo?.trim() || plan.titulo)}, ${enteroONull(d.clienteId, 'cliente')}, ${enteroONull(d.empleadoId, 'profesional')}, ${enteroONull(d.otId ?? null, 'OT')},
               ${textoSql(inicio)}, ${textoSql(fin)}, ${textoSql(d.descripcion?.trim() || null)}, ${textoSql(plan.color)}, ${textoSql(usuario())}, ${textoSql(ahora)}, ${textoSql(ahora)}, ${lugar},
               'reservado', ${textoSql(d.origen ?? 'mostrador')}, ${d.sobreturno ? 1 : 0}, ${textoSql(serie)}, ${textoSql(d.notaProfesional?.trim() || null)},
               ${enteroONull(plan.recursoId, 'recurso')}, ${textoSql(rd)}, ${textoSql(rh)}, ${entero(plan.preparacionMin, 'limpieza')}, ${entero(plan.precio, 'precio')},
               ${primero ? 'NULL' : enteroONull(d.premioProgramaId ?? null, 'premio')});`,
      ...plan.partes.map((p, i) => `INSERT INTO cita_servicios (cita_id, servicio_id, empleado_id, nombre, duracion_min, preparacion_min, precio, orden, local_origen)
        VALUES ((SELECT MAX(id) FROM citas), ${entero(p.servicioId, 'servicio')}, ${enteroONull(d.empleadoId, 'profesional')}, ${textoSql(p.nombre)}, ${entero(p.duracionMin, 'duración')},
                ${entero(p.preparacionMin, 'limpieza')}, ${entero(p.precio, 'precio')}, ${i}, ${lugar});`),
    ]
    await ejecutarScript(db, s)
    if (!primero) primero = (await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM citas'))[0].id
  }
  await registrarActividad({ modulo: 'Agenda', accion: 'Cargó un turno', detalle: `${plan.titulo} · ${d.inicio.slice(0, 16).replace('T', ' ')}${fechas.length > 1 ? ` (se repite ${fechas.length} veces)` : ''}`, entidadTipo: 'cita', entidadId: primero })
  sincronizarPronto()
  cambioDeHorarios()
  return primero
}

/** Mueve el turno (otra hora, otro profesional o otra duración). `siguientes`: también los que siguen de la serie. */
export async function moverTurno(t: Turno, cambio: { inicio: string; empleadoId: number | null; duracionMin?: number; sobreturno?: boolean }, siguientes = false): Promise<void> {
  await exigirGestion(t)
  const db = await getDb()
  const delta = new Date(cambio.inicio).getTime() - new Date(t.inicio).getTime()
  const dur = cambio.duracionMin ?? duracion(t)
  const ahora = new Date().toISOString()
  const objetivo = siguientes && t.serieId
    ? (await db.select<{ id: number; fecha_inicio: string; fecha_fin: string; recurso_desde: string | null; recurso_hasta: string | null }[]>(
        `SELECT id, fecha_inicio, fecha_fin, recurso_desde, recurso_hasta FROM citas WHERE serie_id = ? AND fecha_inicio >= ? AND COALESCE(estado, 'reservado') NOT IN ('cobrado', 'cancelado', 'no_vino')`, [t.serieId, t.inicio]))
    : [{ id: t.id, fecha_inicio: t.inicio, fecha_fin: t.fin, recurso_desde: t.recursoDesde, recurso_hasta: t.recursoHasta }]
  const mover = (iso: string | null) => (iso ? local(new Date(new Date(iso).getTime() + delta)) : null)
  const s = objetivo.flatMap(o => {
    const ini = mover(o.fecha_inicio)!
    return [
      `UPDATE citas SET fecha_inicio = ${textoSql(ini)}, fecha_fin = ${textoSql(sumarMin(ini, dur))}, empleado_id = ${enteroONull(cambio.empleadoId, 'profesional')},
         recurso_desde = ${textoSql(mover(o.recurso_desde))}, recurso_hasta = ${textoSql(mover(o.recurso_hasta))},
         sobreturno = ${cambio.sobreturno ? 1 : 0}, actualizado_en = ${textoSql(ahora)} WHERE id = ${entero(o.id, 'turno')};`,
      `UPDATE cita_servicios SET empleado_id = ${enteroONull(cambio.empleadoId, 'profesional')} WHERE cita_id = ${entero(o.id, 'turno')};`,
    ]
  })
  await ejecutarScript(db, s)
  await registrarActividad({ modulo: 'Agenda', accion: 'Movió un turno', detalle: `${t.clienteNombre ?? t.titulo} · ${cambio.inicio.slice(0, 16).replace('T', ' ')}${cambio.sobreturno ? ' (sobreturno)' : ''}`, entidadTipo: 'cita', entidadId: t.id })
  sincronizarPronto()
  cambioDeHorarios()
}

/** Avanza o cambia el estado. Sin "Gestionar la agenda", solo en los turnos propios. */
export async function cambiarEstado(t: Turno, estado: EstadoTurno, motivo?: string): Promise<void> {
  await exigirGestion(t)
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute(
    `UPDATE citas SET estado = ?, llegada_en = CASE WHEN ? = 'llego' THEN COALESCE(llegada_en, ?) ELSE llegada_en END,
       atencion_en = CASE WHEN ? = 'en_atencion' THEN COALESCE(atencion_en, ?) ELSE atencion_en END,
       motivo_cancelacion = CASE WHEN ? IN ('cancelado', 'no_vino') THEN ? ELSE motivo_cancelacion END,
       cancelado_en = CASE WHEN ? = 'cancelado' THEN ? ELSE cancelado_en END, actualizado_en = ? WHERE id = ?`,
    [estado, estado, local(new Date()), estado, local(new Date()), estado, motivo ?? null, estado, ahora, ahora, t.id])
  await registrarActividad({ modulo: 'Agenda', accion: `Turno: ${ETIQUETA_ESTADO[estado]}`, detalle: `${t.clienteNombre ?? t.titulo}${motivo ? ` · ${motivo}` : ''}`, entidadTipo: 'cita', entidadId: t.id })
  sincronizarPronto()
  cambioDeHorarios()
}

/** El paso siguiente del avance (null en Cobrado, No vino y Cancelado). */
export function siguientePaso(e: EstadoTurno): EstadoTurno | null {
  const i = PASOS.indexOf(e)
  return i >= 0 && i < PASOS.length - 2 ? PASOS[i + 1] : null
}

/** ¿Ya pasó la tolerancia para marcar "No vino"? */
export const pasoTolerancia = (t: Turno, minutos: number) => ['reservado', 'confirmado'].includes(t.estado) && Date.now() > new Date(t.inicio).getTime() + minutos * 60000

export async function borrarTurno(t: Turno): Promise<void> {
  await exigirGestion(t)
  if (t.sena && ['pagada', 'esperando'].includes(t.sena.estado)) throw new Error('El turno tiene una seña: cancelalo y decidí qué hacer con ella.')
  const db = await getDb()
  await ejecutarScript(db, [
    `DELETE FROM cita_servicios WHERE cita_id = ${entero(t.id, 'turno')};`,
    `DELETE FROM senas_turno WHERE cita_id = ${entero(t.id, 'turno')} AND estado IN ('pendiente', 'vencida');`,
    `UPDATE lista_espera SET cita_id = NULL WHERE cita_id = ${entero(t.id, 'turno')};`,
    `DELETE FROM citas WHERE id = ${entero(t.id, 'turno')};`,
  ])
  await registrarActividad({ modulo: 'Agenda', accion: 'Borró un turno', detalle: t.clienteNombre ?? t.titulo, entidadTipo: 'cita', entidadId: t.id })
  sincronizarPronto()
  cambioDeHorarios()
}

/** Última visita del cliente (el último turno cobrado o pasado, antes de `antesDe`). */
export async function ultimaVisita(clienteId: number, antesDe: string): Promise<{ fecha: string; titulo: string } | null> {
  const db = await getDb()
  const [f] = await db.select<{ fecha_inicio: string; titulo: string }[]>(
    `SELECT fecha_inicio, titulo FROM citas WHERE cliente_id = ? AND fecha_inicio < ? AND COALESCE(estado, 'reservado') NOT IN ('cancelado', 'no_vino')
      ORDER BY fecha_inicio DESC LIMIT 1`, [clienteId, antesDe])
  return f ? { fecha: f.fecha_inicio, titulo: f.titulo } : null
}

/** "Hace 5 semanas", "Hace 3 días", "Ayer". */
export function haceCuanto(iso: string): string {
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
  if (dias <= 0) return 'Hoy'
  if (dias === 1) return 'Ayer'
  if (dias < 14) return `Hace ${dias} días`
  if (dias < 60) return `Hace ${Math.round(dias / 7)} semanas`
  return `Hace ${Math.round(dias / 30)} meses`
}

// ── Lista de espera ───────────────────────────────────────────────────────────

export interface EnEspera {
  id: number
  clienteId: number | null
  nombre: string
  telefono: string | null
  servicioId: number | null
  servicioNombre: string | null
  empleadoId: number | null
  empleadoNombre: string | null
  preferencia: string | null
  desdeFecha: string | null
  hastaFecha: string | null
  franjaDesde: string | null
  franjaHasta: string | null
}

/** La lista de espera del local que se mira (39d; null = todos). */
export async function listaDeEspera(delLocal: string | null = null): Promise<EnEspera[]> {
  const db = await getDb()
  const f = await db.select<any[]>(
    `SELECT l.*, p.nombre AS servicio_nombre, e.nombre AS empleado_nombre FROM lista_espera l
       LEFT JOIN productos p ON p.id = l.servicio_id LEFT JOIN empleados e ON e.id = l.empleado_id
      WHERE l.estado = 'esperando' AND (l.hasta_fecha IS NULL OR l.hasta_fecha >= ?) AND ${await sqlDelLocal('turnos', delLocal, 'l')} ORDER BY l.creado_en`, [local(new Date()).slice(0, 10)])
  return f.map(x => ({
    id: x.id, clienteId: x.cliente_id ?? null, nombre: x.nombre, telefono: x.telefono ?? null, servicioId: x.servicio_id ?? null, servicioNombre: x.servicio_nombre ?? null,
    empleadoId: x.empleado_id ?? null, empleadoNombre: x.empleado_nombre ?? null, preferencia: x.preferencia ?? null,
    desdeFecha: x.desde_fecha ?? null, hastaFecha: x.hasta_fecha ?? null, franjaDesde: x.franja_desde ?? null, franjaHasta: x.franja_hasta ?? null,
  }))
}

export async function sumarAEspera(e: Omit<EnEspera, 'id' | 'servicioNombre' | 'empleadoNombre'>): Promise<void> {
  exigirEditar('agenda')
  if (!e.nombre.trim()) throw new Error('Poné el nombre de quien espera.')
  const lugar = textoSql(await localParaTurnoNuevo())
  const db = await getDb()
  await db.execute(
    `INSERT INTO lista_espera (cliente_id, nombre, telefono, servicio_id, empleado_id, preferencia, desde_fecha, hasta_fecha, franja_desde, franja_hasta, estado, creado_en, local_origen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'esperando', ?, ${lugar})`,
    [e.clienteId, e.nombre.trim(), e.telefono?.trim() || null, e.servicioId, e.empleadoId, e.preferencia?.trim() || null, e.desdeFecha, e.hastaFecha, e.franjaDesde, e.franjaHasta, new Date().toISOString()])
}

export async function sacarDeEspera(id: number, citaId: number | null = null): Promise<void> {
  exigirEditar('agenda')
  const db = await getDb()
  await db.execute(`UPDATE lista_espera SET estado = ?, cita_id = ? WHERE id = ?`, [citaId ? 'asignado' : 'quitado', citaId, id])
}

/** ¿El hueco [ini, fin) del día cae en la franja que pidió? */
export function entraEnFranja(e: EnEspera, fecha: string, ini: number): boolean {
  if (e.desdeFecha && fecha < e.desdeFecha) return false
  if (e.hastaFecha && fecha > e.hastaFecha) return false
  if (e.franjaDesde && ini < aMinutos(e.franjaDesde)) return false
  if (e.franjaHasta && ini >= aMinutos(e.franjaHasta)) return false
  return true
}

export type { Bloqueo }

/** Para Inicio (39b): los turnos de hoy y el próximo ("15:30 · Ana · Corte con Lucía"). */
export async function resumenTurnosHoy(): Promise<{ cantidad: number; proximo: { hora: string; cliente: string; servicio: string; profesional: string } | null }> {
  const ahora = local(new Date())
  const hoy = ahora.slice(0, 10)
  const ts = (await cargarTurnos(hoy, hoy, await localVisto('inicio'))).filter(t => ocupa(t) && !t.esCita)
  const p = ts.find(t => t.inicio >= ahora && ['reservado', 'confirmado'].includes(t.estado))
  return {
    cantidad: ts.length,
    proximo: p ? { hora: aHora(minutosDe(p.inicio)), cliente: (p.clienteNombre ?? 'Sin cliente').split(' ')[0], servicio: p.servicios.map(s => s.nombre).join(' + ') || p.titulo, profesional: (p.empleadoNombre ?? '').split(' ')[0] } : null,
  }
}
