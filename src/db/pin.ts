import { getMasterDb } from './master'
import { hashPassword, verifyPassword, esBcrypt } from '../lib/crypto'
import { problemaDelPin } from '../lib/pin'
import { ErrorValidacion } from './acceso'

// PIN secreto de cada usuario (desde 2.7.0). Vive en velora_master.db, junto a la contraseña
// (usuarios_master): ahí está la identidad por DNI de todos, también la del dueño (que puede no
// tener una ficha de empleado con su DNI). Siempre con bcrypt (Rust).
//
//  - pin_hash NULL + pin_debe_crear 0: usuario de antes de 2.7.0. Si su contraseña eran 4 a 6
//    números (el PIN del POS), al ingresarla en el teclado de PIN se guarda también como PIN.
//  - pin_debe_crear 1: le restablecieron el PIN (o es nuevo sin contraseña): crea uno al entrar.
//    Desde 2.8.0, para crearlo pone primero el código temporal de 6 números que se le mostró una
//    sola vez a quien restableció (codigo_pin_*: hash bcrypt, vence a las 24 horas, 5 intentos).
//    Así nadie que solo sepa su DNI puede elegirle el PIN.
//  - 5 PIN mal seguidos bloquean ese DNI 5 minutos (intentos_pin / bloqueado_hasta).

export const MAX_INTENTOS = 5
export const MINUTOS_BLOQUEO = 5
export const HORAS_CODIGO = 24
export const MAX_INTENTOS_CODIGO = 5

export interface EstadoPin {
  existe: boolean
  tienePin: boolean
  debeCrear: boolean
  /** Tiene un código temporal vigente para crear el PIN. */
  tieneCodigo: boolean
  /** ISO hasta cuándo está bloqueado por PIN mal, o null. */
  bloqueadoHasta: string | null
}

interface FilaPin {
  id: number; dni: string; nombre: string; password: string; pin_hash: string | null; pin_debe_crear: number | null; intentos_pin: number | null; bloqueado_hasta: string | null
  codigo_pin_hash: string | null; codigo_pin_vence: string | null; codigo_pin_intentos: number | null
}

async function fila(dni: string): Promise<FilaPin | null> {
  const db = await getMasterDb()
  const f = await db.select<FilaPin[]>(
    `SELECT id, dni, nombre, password, pin_hash, pin_debe_crear, intentos_pin, bloqueado_hasta, codigo_pin_hash, codigo_pin_vence, codigo_pin_intentos
     FROM usuarios_master WHERE dni = ?`, [dni])
  return f[0] ?? null
}

const codigoVigente = (f: FilaPin) => !!f.codigo_pin_hash && !!f.codigo_pin_vence && new Date(f.codigo_pin_vence).getTime() > Date.now()
const bloqueoVigente = (f: FilaPin) => (f.bloqueado_hasta && new Date(f.bloqueado_hasta).getTime() > Date.now() ? f.bloqueado_hasta : null)

export async function estadoPin(dni: string): Promise<EstadoPin> {
  const f = await fila(dni)
  if (!f) return { existe: false, tienePin: false, debeCrear: false, tieneCodigo: false, bloqueadoHasta: null }
  return { existe: true, tienePin: !!f.pin_hash, debeCrear: f.pin_debe_crear === 1, tieneCodigo: codigoVigente(f), bloqueadoHasta: bloqueoVigente(f) }
}

export type ResultadoPin =
  | { ok: true; migrado: boolean; /** El PIN migrado coincide con el de otra persona: tiene que crear uno. */ crearPin?: boolean }
  | { ok: false; motivo: 'bloqueado'; hasta: string }
  | { ok: false; motivo: 'incorrecto'; restantes: number; recienBloqueado: string | null }
  | { ok: false; motivo: 'sin_pin' }

/** Suma un intento fallido; al quinto bloquea 5 minutos. Devuelve hasta cuándo, si bloqueó. */
async function fallo(f: FilaPin): Promise<{ restantes: number; bloqueadoHasta: string | null }> {
  const db = await getMasterDb()
  const intentos = (f.intentos_pin ?? 0) + 1
  if (intentos >= MAX_INTENTOS) {
    const hasta = new Date(Date.now() + MINUTOS_BLOQUEO * 60000).toISOString()
    await db.execute('UPDATE usuarios_master SET intentos_pin = 0, bloqueado_hasta = ? WHERE id = ?', [hasta, f.id])
    return { restantes: 0, bloqueadoHasta: hasta }
  }
  await db.execute('UPDATE usuarios_master SET intentos_pin = ? WHERE id = ?', [intentos, f.id])
  return { restantes: MAX_INTENTOS - intentos, bloqueadoHasta: null }
}

async function acierto(f: FilaPin) {
  const db = await getMasterDb()
  if ((f.intentos_pin ?? 0) > 0 || f.bloqueado_hasta) await db.execute('UPDATE usuarios_master SET intentos_pin = 0, bloqueado_hasta = NULL WHERE id = ?', [f.id])
}

/**
 * Verifica el PIN de un DNI (ingreso, desbloqueo o autorización). Sin PIN propio todavía, el
 * PIN del POS de antes era la contraseña: si coincide y son 4 a 6 números, queda como PIN.
 */
export async function verificarPin(dni: string, pin: string): Promise<ResultadoPin> {
  const f = await fila(dni)
  if (!f) return { ok: false, motivo: 'incorrecto', restantes: MAX_INTENTOS, recienBloqueado: null }
  const hasta = bloqueoVigente(f)
  if (hasta) return { ok: false, motivo: 'bloqueado', hasta }
  if (!f.pin_hash) {
    if (f.pin_debe_crear === 1) return { ok: false, motivo: 'sin_pin' }
    // Migración: el PIN del POS era la contraseña.
    if (/^\d{4,6}$/.test(pin) && esBcrypt(f.password) && await verifyPassword(pin, f.password)) {
      const db = await getMasterDb()
      await acierto(f)
      if (await pinDeOtro(dni, pin)) {
        await db.execute('UPDATE usuarios_master SET pin_debe_crear = 1 WHERE id = ?', [f.id])
        return { ok: true, migrado: false, crearPin: true }
      }
      await db.execute('UPDATE usuarios_master SET pin_hash = ?, pin_debe_crear = 0 WHERE id = ?', [await hashPassword(pin), f.id])
      return { ok: true, migrado: true }
    }
    const r = await fallo(f)
    return { ok: false, motivo: 'incorrecto', restantes: r.restantes, recienBloqueado: r.bloqueadoHasta }
  }
  if (await verifyPassword(pin, f.pin_hash)) { await acierto(f); return { ok: true, migrado: false } }
  const r = await fallo(f)
  return { ok: false, motivo: 'incorrecto', restantes: r.restantes, recienBloqueado: r.bloqueadoHasta }
}

/** Guarda el PIN que eligió la persona: reglas de 4 a 6 números y distinto del de los demás. */
export async function guardarPin(dni: string, pin: string): Promise<void> {
  const problema = problemaDelPin(pin)
  if (problema) throw new ErrorValidacion(problema)
  // Dos personas con el mismo PIN: la autorización no sabría quién es.
  if (await pinDeOtro(dni, pin)) throw new ErrorValidacion('Elegí otro PIN.')
  const db = await getMasterDb()
  await db.execute(
    `UPDATE usuarios_master SET pin_hash = ?, pin_debe_crear = 0, intentos_pin = 0, bloqueado_hasta = NULL,
       codigo_pin_hash = NULL, codigo_pin_vence = NULL, codigo_pin_intentos = 0 WHERE dni = ?`, [await hashPassword(pin), dni])
}

/** ¿Otra persona ya tiene ese PIN? (se compara contra los hashes, uno por uno) */
async function pinDeOtro(dni: string, pin: string): Promise<boolean> {
  const db = await getMasterDb()
  const otros = await db.select<{ pin_hash: string }[]>('SELECT pin_hash FROM usuarios_master WHERE dni <> ? AND pin_hash IS NOT NULL', [dni])
  for (const o of otros) if (await verifyPassword(pin, o.pin_hash)) return true
  return false
}

/** 6 números al azar (32 bits % 10^6: el sesgo es despreciable). */
function codigoAlAzar(): string {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
}

/** Guarda el hash de un código nuevo (anula el anterior) y lo devuelve para mostrarlo una vez. */
async function emitirCodigo(dni: string): Promise<string> {
  const codigo = codigoAlAzar()
  const vence = new Date(Date.now() + HORAS_CODIGO * 3600000).toISOString()
  const db = await getMasterDb()
  await db.execute('UPDATE usuarios_master SET codigo_pin_hash = ?, codigo_pin_vence = ?, codigo_pin_intentos = 0 WHERE dni = ?',
    [await hashPassword(codigo), vence, dni])
  return codigo
}

/** "Restablecer PIN": lo borra, obliga a crear uno nuevo y devuelve el código temporal. */
export async function restablecerPin(dni: string): Promise<string> {
  const db = await getMasterDb()
  await db.execute('UPDATE usuarios_master SET pin_hash = NULL, pin_debe_crear = 1, intentos_pin = 0, bloqueado_hasta = NULL WHERE dni = ?', [dni])
  return emitirCodigo(dni)
}

/** Usuario nuevo sin PIN: crea el suyo al primer ingreso, con el código que se devuelve. */
export async function marcarDebeCrearPin(dni: string): Promise<string | null> {
  const f = await fila(dni)
  if (!f || f.pin_hash) return null
  const db = await getMasterDb()
  await db.execute('UPDATE usuarios_master SET pin_debe_crear = 1 WHERE dni = ?', [dni])
  return emitirCodigo(dni)
}

/** Código nuevo para quien todavía tiene que crear su PIN (sin tocar nada más). */
export async function generarCodigoPin(dni: string): Promise<string> {
  const f = await fila(dni)
  if (!f || f.pin_hash || f.pin_debe_crear !== 1) throw new ErrorValidacion('Esa persona ya tiene PIN.')
  return emitirCodigo(dni)
}

/** DNI de quienes tienen que crear su PIN y no tienen un código vigente. */
export async function dnisSinCodigoPin(): Promise<string[]> {
  const db = await getMasterDb()
  const filas = await db.select<{ dni: string; codigo_pin_hash: string | null; codigo_pin_vence: string | null }[]>(
    'SELECT dni, codigo_pin_hash, codigo_pin_vence FROM usuarios_master WHERE dni IS NOT NULL AND pin_hash IS NULL AND pin_debe_crear = 1')
  return filas.filter(f => !(f.codigo_pin_hash && f.codigo_pin_vence && new Date(f.codigo_pin_vence).getTime() > Date.now())).map(f => f.dni)
}

export type ResultadoCodigo =
  | { ok: true }
  | { ok: false; motivo: 'sin_codigo' | 'vencido' | 'agotado' }
  | { ok: false; motivo: 'incorrecto'; restantes: number }

/** Verifica el código temporal. Vencido o 5 veces mal: deja de valer (hay que restablecer de nuevo). */
export async function verificarCodigoPin(dni: string, codigo: string): Promise<ResultadoCodigo> {
  const f = await fila(dni)
  if (!f || !f.codigo_pin_hash || !f.codigo_pin_vence) return { ok: false, motivo: 'sin_codigo' }
  const db = await getMasterDb()
  const anular = () => db.execute('UPDATE usuarios_master SET codigo_pin_hash = NULL, codigo_pin_vence = NULL, codigo_pin_intentos = 0 WHERE id = ?', [f.id])
  if (new Date(f.codigo_pin_vence).getTime() <= Date.now()) { await anular(); return { ok: false, motivo: 'vencido' } }
  if (/^\d{6}$/.test(codigo) && await verifyPassword(codigo, f.codigo_pin_hash)) return { ok: true }
  const intentos = (f.codigo_pin_intentos ?? 0) + 1
  if (intentos >= MAX_INTENTOS_CODIGO) { await anular(); return { ok: false, motivo: 'agotado' } }
  await db.execute('UPDATE usuarios_master SET codigo_pin_intentos = ? WHERE id = ?', [intentos, f.id])
  return { ok: false, motivo: 'incorrecto', restantes: MAX_INTENTOS_CODIGO - intentos }
}

// ── Contraseña del día (dueño y encargados) ──────────────────────────────────
// Después del PIN, la contraseña se pide solo la primera vez del día en esta PC (o después de
// cerrar sesión). La fecha vive en velora_master.db de esta PC.

const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export async function claveVerificadaHoy(dni: string): Promise<boolean> {
  const db = await getMasterDb()
  const f = await db.select<{ fecha: string }[]>('SELECT fecha FROM ingresos_clave WHERE dni = ?', [dni])
  return f[0]?.fecha === hoy()
}

export async function registrarClaveHoy(dni: string): Promise<void> {
  const db = await getMasterDb()
  await db.execute('INSERT INTO ingresos_clave (dni, fecha) VALUES (?, ?) ON CONFLICT(dni) DO UPDATE SET fecha = excluded.fecha', [dni, hoy()])
}

/** Cerrar sesión: la próxima vez vuelve a pedir la contraseña. */
export async function olvidarClaveHoy(dni: string): Promise<void> {
  const db = await getMasterDb()
  await db.execute('DELETE FROM ingresos_clave WHERE dni = ?', [dni])
}
