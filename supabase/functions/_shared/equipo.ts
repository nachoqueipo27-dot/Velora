// Multi-local (desde 3.6.0): verificación de la PC que llama a presencia y dispositivos.
// Token de licencia firmado (Ed25519) + id_equipo igual al del token + licencia activa + PC
// todavía vinculada. No pide el soporte al día (la presencia y los dispositivos son de la licencia).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import bcrypt from 'npm:bcryptjs@2.4.3'
import { normalizarEquipo, responder, sincroniza } from './licencias.ts'

// La misma clave pública que la app usa para verificar los tokens.
const CLAVE_PUBLICA_HEX = '20a90e4fd87dc10dbc80283a7c75ef54f7b9dd48bc896423aa08252f6fb993f4'

const hexABytes = (h: string) => Uint8Array.from(h.match(/../g)!.map(b => parseInt(b, 16)))
function b64urlABytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0))
}
let clavePublica: Promise<CryptoKey> | null = null
const publica = () => (clavePublica ??= crypto.subtle.importKey('raw', hexABytes(CLAVE_PUBLICA_HEX), { name: 'Ed25519' }, false, ['verify']))

export type ErrorEquipo = 'licencia_invalida' | 'desvinculado' | 'no_multilocal' | 'datos_invalidos' | 'no_encontrado' | 'local_con_equipos' | 'es_esta_pc'
  | 'pin_incorrecto' | 'pin_bloqueado' | 'sin_datos_dueno'

const ESTADO: Record<ErrorEquipo, number> = {
  licencia_invalida: 401, desvinculado: 403, no_multilocal: 409, datos_invalidos: 400, no_encontrado: 404, local_con_equipos: 409, es_esta_pc: 409,
  pin_incorrecto: 403, pin_bloqueado: 429, sin_datos_dueno: 409,
}

export const errorEquipo = (error: ErrorEquipo, extra: Record<string, unknown> = {}) =>
  responder({ ok: false, error, ...extra }, ESTADO[error])

// ── PIN del dueño (desde 3.7.0) ──────────────────────────────────────────────
// Las acciones que cambian algo en Dispositivos piden DNI y PIN del dueño. Se verifican con bcrypt
// contra el usuario dueño que sube la sincronización (tabla 'usuarios_master' de sync_filas).
// 5 PIN mal en 5 minutos bloquean ese DNI 5 minutos (también en el servidor).

const MAX_FALLOS_PIN = 5
const MINUTOS_BLOQUEO_PIN = 5

async function hashDni(dni: string): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('velora-dni:' + dni)))
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
}

/** null si el DNI y el PIN son del dueño; si no, la respuesta de error. */
export async function verificarPinDueno(db: SupabaseClient, e: Equipo, dniCrudo: unknown, pinCrudo: unknown, ip: string): Promise<Response | null> {
  const dni = typeof dniCrudo === 'string' ? dniCrudo.replace(/\D/g, '').slice(0, 12) : ''
  const pin = typeof pinCrudo === 'string' ? pinCrudo.replace(/\D/g, '').slice(0, 8) : ''
  if (!dni || pin.length < 4) return errorEquipo('pin_incorrecto')
  const dniHash = await hashDni(dni)
  const desde = new Date(Date.now() - MINUTOS_BLOQUEO_PIN * 60_000).toISOString()
  const { count, error } = await db.from('eventos_licencia').select('id', { count: 'exact', head: true })
    .eq('licencia_id', e.licenciaId).eq('tipo', 'fallo_pin_dueno').eq('detalle->>dni', dniHash).gte('creado_en', desde)
  if (error) throw error
  if ((count ?? 0) >= MAX_FALLOS_PIN) return errorEquipo('pin_bloqueado', { minutos: MINUTOS_BLOQUEO_PIN })

  const { data: usuarios, error: e2 } = await db.from('sync_filas').select('datos')
    .eq('licencia_id', e.licenciaId).eq('tabla', 'usuarios_master').eq('borrado', false)
  if (e2) throw e2
  if (!usuarios?.length) return errorEquipo('sin_datos_dueno')
  const dueno = usuarios.map(u => u.datos as Record<string, unknown>).find(u => u.dni === dni && u.rol === 'admin_master')
  const hash = typeof dueno?.pin_hash === 'string' ? dueno.pin_hash.replace(/^\$2[by]\$/, () => '$2a$') : ''
  if (hash && bcrypt.compareSync(pin, hash)) return null
  await db.from('eventos_licencia').insert({ licencia_id: e.licenciaId, tipo: 'fallo_pin_dueno', ip, detalle: { dni: dniHash, desde: e.idEquipo.slice(0, 8) } })
  return errorEquipo('pin_incorrecto', { restantes: Math.max(0, MAX_FALLOS_PIN - (count ?? 0) - 1) })
}

export interface Equipo {
  licenciaId: number
  idEquipo: string
  dispositivoId: number
  multilocal: boolean
  maxEquipos: number
  claveFinal: string
}

export async function verificarEquipo(db: SupabaseClient, cuerpo: Record<string, unknown> | null): Promise<Equipo | Response> {
  const idEquipo = normalizarEquipo(cuerpo?.id_equipo)
  const token = typeof cuerpo?.token === 'string' ? cuerpo.token : ''
  const [tramo, firma, sobra] = token.split('.')
  if (!idEquipo || !tramo || !firma || sobra !== undefined) return errorEquipo('licencia_invalida')
  let contenido: { v?: number; licencia_id?: number; id_equipo?: string; tipo?: string }
  try {
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, await publica(), b64urlABytes(firma), new TextEncoder().encode(tramo))
    if (!ok) return errorEquipo('licencia_invalida')
    contenido = JSON.parse(new TextDecoder().decode(b64urlABytes(tramo)))
  } catch { return errorEquipo('licencia_invalida') }
  // `tipo` lo llevan los tokens de desbloqueo: no sirven acá.
  if (contenido.v !== 1 || contenido.tipo || contenido.id_equipo !== idEquipo || typeof contenido.licencia_id !== 'number') return errorEquipo('licencia_invalida')

  const { data: lic, error } = await db.from('licencias').select('id, clave, estado, tipo, max_equipos, sync_aceptado_en').eq('id', contenido.licencia_id).maybeSingle()
  if (error) throw error
  if (!lic || lic.estado !== 'activa') return errorEquipo('licencia_invalida')
  const { data: disp, error: e2 } = await db.from('dispositivos').select('id').eq('licencia_id', lic.id).eq('id_equipo', idEquipo)
    .is('desvinculado_en', null).limit(1).maybeSingle()
  if (e2) throw e2
  if (!disp) return errorEquipo('desvinculado')
  return {
    licenciaId: lic.id, idEquipo, dispositivoId: disp.id, multilocal: sincroniza(lic),
    maxEquipos: lic.max_equipos ?? 1, claveFinal: String(lic.clave).slice(-4),
  }
}
