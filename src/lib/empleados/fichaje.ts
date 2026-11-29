import { getDb } from '../../db'
import { esDueno } from '../../db/master'
import { minutosEntre, minutosAHoras } from '../time'
import { deMiCaja } from '../miCaja'

// Fichaje automático (desde 2.7.0). La tabla fichajes ya existía (2.5.0) pero nadie fichaba:
//  - Entrar con el PIN (primera vez del día, o de nuevo después de "Terminar mi turno") registra
//    la entrada. Sin fichaje abierto hoy se abre uno.
//  - "Terminar mi turno" registra la salida y las horas trabajadas.
//  - Un fichaje sin salida queda "Salida sin registrar" si ya es otro día, si pasó el horario del
//    local o si se hizo el cierre de caja: el encargado lo corrige en Empleados.
// fecha 'YYYY-MM-DD' y entrada/salida 'HH:MM', en hora local.
// Multi-local (3.8.0): el fichaje abierto que se cierra es el de esta caja.

const CLAVE_ACTIVO = 'fichaje_activo'

export const fechaLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const horaLocal = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/** Horas entre entrada y salida (si salió después de medianoche, cuenta hasta el día siguiente). */
export function horasEntre(entrada: string, salida: string): number {
  let min = minutosEntre(entrada, salida)
  if (min < 0) min += 24 * 60
  return minutosAHoras(min)
}

export async function fichajeActivo(): Promise<boolean> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_ACTIVO])
  return f[0]?.valor !== '0'
}

/** "Fichar al entrar con el PIN": solo el dueño lo cambia. */
export async function guardarFichajeActivo(activo: boolean, actorDni: string | null): Promise<void> {
  if (!actorDni || !(await esDueno(actorDni))) throw new Error('Solo el dueño puede cambiar el fichaje.')
  const db = await getDb()
  await db.execute(
    `INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [CLAVE_ACTIVO, activo ? '1' : '0'])
}

/** Fichaje abierto (sin salida) de hoy, si hay. */
export async function fichajeAbiertoHoy(empleadoId: number): Promise<{ id: number; entrada: string } | null> {
  const db = await getDb()
  const f = await db.select<{ id: number; entrada: string }[]>(
    `SELECT id, entrada FROM fichajes WHERE empleado_id = ? AND fecha = ? AND entrada IS NOT NULL AND salida IS NULL AND ${deMiCaja()} ORDER BY id DESC LIMIT 1`,
    [empleadoId, fechaLocal()])
  return f[0] ?? null
}

/** Al entrar con el PIN: registra la entrada si no tiene un fichaje abierto hoy. Devuelve la hora, si fichó. */
export async function ficharEntrada(empleadoId: number): Promise<string | null> {
  if (!(await fichajeActivo())) return null
  if (await fichajeAbiertoHoy(empleadoId)) return null
  const ahora = new Date()
  const db = await getDb()
  await db.execute('INSERT INTO fichajes (empleado_id, fecha, entrada, creado_en) VALUES (?, ?, ?, ?)',
    [empleadoId, fechaLocal(ahora), horaLocal(ahora), ahora.toISOString()])
  return horaLocal(ahora)
}

/** "Terminar mi turno": registra la salida del fichaje abierto de hoy. Devuelve la hora, si había uno. */
export async function ficharSalida(empleadoId: number): Promise<string | null> {
  const abierto = await fichajeAbiertoHoy(empleadoId)
  if (!abierto) return null
  const salida = horaLocal()
  const db = await getDb()
  await db.execute('UPDATE fichajes SET salida = ?, horas_trabajadas = ? WHERE id = ?',
    [salida, horasEntre(abierto.entrada, salida), abierto.id])
  return salida
}

export interface FichajeDelDia {
  id: number
  empleadoId: number
  nombre: string
  entrada: string | null
  salida: string | null
}

/** Fichajes de hoy de todo el equipo (para Empleados). */
export async function fichajesDeHoy(): Promise<FichajeDelDia[]> {
  const db = await getDb()
  const filas = await db.select<{ id: number; empleado_id: number; nombre: string | null; entrada: string | null; salida: string | null }[]>(
    `SELECT f.id, f.empleado_id, e.nombre, f.entrada, f.salida FROM fichajes f LEFT JOIN empleados e ON e.id = f.empleado_id
     WHERE f.fecha = ? ORDER BY f.entrada, f.id`, [fechaLocal()])
  return filas.map(f => ({ id: f.id, empleadoId: f.empleado_id, nombre: f.nombre ?? `#${f.empleado_id}`, entrada: f.entrada, salida: f.salida }))
}

/** ¿Ya se hizo el cierre de caja de hoy? (cierres_caja usa la fecha como la Caja) */
export async function cajaCerradaHoy(): Promise<boolean> {
  const db = await getDb()
  const f = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM cierres_caja WHERE fecha = ? AND ${deMiCaja()}`, [new Date().toISOString().split('T')[0]])
  return (f[0]?.n ?? 0) > 0
}

/**
 * Fichaje sin salida que ya debería tenerla: de otro día, de hoy pasado el horario del local
 * (`cierreLocal` 'HH:MM', null si hoy no abre) o de hoy con la caja ya cerrada.
 */
export function salidaSinRegistrar(f: { fecha: string; entrada: string | null; salida: string | null },
  contexto: { cierreLocal: string | null; cajaCerrada: boolean }): boolean {
  if (!f.entrada || f.salida) return false
  const hoy = fechaLocal()
  if (f.fecha.slice(0, 10) < hoy) return true
  if (f.fecha.slice(0, 10) > hoy) return false
  if (contexto.cajaCerrada) return true
  return contexto.cierreLocal !== null && horaLocal() > contexto.cierreLocal
}

/** Fichajes sin salida de todo el equipo (para encontrar las "Salida sin registrar"). */
export async function fichajesSinSalida(): Promise<(FichajeDelDia & { fecha: string })[]> {
  const db = await getDb()
  const filas = await db.select<{ id: number; empleado_id: number; nombre: string | null; fecha: string; entrada: string | null }[]>(
    `SELECT f.id, f.empleado_id, e.nombre, f.fecha, f.entrada FROM fichajes f LEFT JOIN empleados e ON e.id = f.empleado_id
     WHERE f.entrada IS NOT NULL AND f.salida IS NULL ORDER BY f.fecha DESC, f.entrada`)
  return filas.map(f => ({ id: f.id, empleadoId: f.empleado_id, nombre: f.nombre ?? `#${f.empleado_id}`, fecha: f.fecha, entrada: f.entrada, salida: null }))
}
