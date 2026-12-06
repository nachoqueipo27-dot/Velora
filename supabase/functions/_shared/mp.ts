// Código común de las Edge Functions de Mercado Pago (desde 3.0.0).
//  - Cada pedido de la app trae el token de licencia firmado (Ed25519, del 14) y el id_equipo:
//    se verifica la firma, que la PC siga vinculada, que la licencia esté activa y el soporte al día.
//  - Los tokens OAuth del comercio se guardan cifrados con AES-GCM (secreto MP_TOKEN_KEY) y se
//    renuevan antes de vencer.
//  - mpFetch: llamadas a la API con reintentos ante 429.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { normalizarEquipo, responder, sincroniza } from './licencias.ts'

export const MP_API = 'https://api.mercadopago.com'
export const URL_FUNCIONES = `${Deno.env.get('SUPABASE_URL')}/functions/v1`
export const REDIRECCION = `${URL_FUNCIONES}/mp-oauth-callback`

// La misma clave pública que la app usa para verificar los tokens.
const CLAVE_PUBLICA_HEX = '20a90e4fd87dc10dbc80283a7c75ef54f7b9dd48bc896423aa08252f6fb993f4'

export type ErrorMP =
  | 'licencia_invalida' | 'sin_soporte' | 'mp_no_conectado' | 'mp_error' | 'ya_usado' | 'no_encontrado'
  | 'no_cancelable' | 'datos_invalidos' | 'demasiados_intentos' | 'sin_sucursal' | 'direccion_rechazada'
  /** 3.8.0: otra caja de la licencia espera ese monto desde antes (hay que confirmar a mano). */
  | 'otra_caja'

const ESTADO: Record<ErrorMP, number> = {
  licencia_invalida: 401, sin_soporte: 402, mp_no_conectado: 409, mp_error: 502, ya_usado: 409,
  no_encontrado: 404, no_cancelable: 409, datos_invalidos: 400, demasiados_intentos: 429, sin_sucursal: 409, direccion_rechazada: 400,
  otra_caja: 409,
}

export function errorMP(error: ErrorMP, extra: Record<string, unknown> = {}): Response {
  return responder({ ok: false, error, ...extra }, ESTADO[error])
}

// ── Bytes ────────────────────────────────────────────────────────────────────

const hexABytes = (h: string) => Uint8Array.from(h.match(/../g)!.map(b => parseInt(b, 16)))
function b64urlABytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0))
}
const bytesAB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const b64ABytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
export const aHex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')

// ── Licencia ─────────────────────────────────────────────────────────────────

let clavePublica: Promise<CryptoKey> | null = null
const publica = () => (clavePublica ??= crypto.subtle.importKey('raw', hexABytes(CLAVE_PUBLICA_HEX), { name: 'Ed25519' }, false, ['verify']))

export interface Comercio { licenciaId: number; idEquipo: string }

/** La PC que pide (multi-local, desde 3.8.0): para la caja de Mercado Pago y las esperas. */
export interface PcMP { dispositivoId: number; localId: string | null; nroCaja: number | null; multilocal: boolean }

export async function pcDelComercio(db: SupabaseClient, c: Comercio): Promise<PcMP> {
  const [{ data: d, error: e1 }, { data: l, error: e2 }] = await Promise.all([
    db.from('dispositivos').select('*').eq('licencia_id', c.licenciaId).eq('id_equipo', c.idEquipo).is('desvinculado_en', null).limit(1).maybeSingle(),
    db.from('licencias').select('tipo, sync_aceptado_en').eq('id', c.licenciaId).maybeSingle(),
  ])
  if (e1) throw e1
  if (e2) throw e2
  return { dispositivoId: d?.id ?? 0, localId: d?.local_id ?? null, nroCaja: d?.nro_caja ?? null, multilocal: !!l && sincroniza(l) && !!d?.local_id }
}

/** Verifica token de licencia + id_equipo + PC vinculada + licencia activa + soporte al día. */
export async function verificarComercio(db: SupabaseClient, cuerpo: Record<string, unknown> | null): Promise<Comercio | Response> {
  const idEquipo = normalizarEquipo(cuerpo?.id_equipo)
  const token = typeof cuerpo?.token === 'string' ? cuerpo.token : ''
  const [tramo, firma, sobra] = token.split('.')
  if (!idEquipo || !tramo || !firma || sobra !== undefined) return errorMP('licencia_invalida')
  let contenido: { v?: number; licencia_id?: number; id_equipo?: string; tipo?: string }
  try {
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, await publica(), b64urlABytes(firma), new TextEncoder().encode(tramo))
    if (!ok) return errorMP('licencia_invalida')
    contenido = JSON.parse(new TextDecoder().decode(b64urlABytes(tramo)))
  } catch { return errorMP('licencia_invalida') }
  if (contenido.v !== 1 || contenido.tipo || contenido.id_equipo !== idEquipo || typeof contenido.licencia_id !== 'number') return errorMP('licencia_invalida')

  const { data: lic, error } = await db.from('licencias').select('id, estado, soporte_hasta').eq('id', contenido.licencia_id).maybeSingle()
  if (error) throw error
  if (!lic || lic.estado !== 'activa') return errorMP('licencia_invalida')
  const { data: disp, error: e2 } = await db.from('dispositivos').select('id').eq('licencia_id', lic.id).eq('id_equipo', idEquipo)
    .is('desvinculado_en', null).limit(1).maybeSingle()
  if (e2) throw e2
  if (!disp) return errorMP('licencia_invalida')
  const hoy = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
  if (!lic.soporte_hasta || lic.soporte_hasta < hoy) return errorMP('sin_soporte')
  return { licenciaId: lic.id, idEquipo }
}

// ── Cifrado de tokens y estado firmado ───────────────────────────────────────

let claveAes: Promise<CryptoKey> | null = null
function aes(): Promise<CryptoKey> {
  claveAes ??= (async () => {
    const hex = Deno.env.get('MP_TOKEN_KEY')
    if (!hex || hex.length !== 64) throw new Error('Falta el secreto MP_TOKEN_KEY')
    return crypto.subtle.importKey('raw', hexABytes(hex), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  })()
  return claveAes
}

export async function cifrar(texto: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(), new TextEncoder().encode(texto)))
  return `${bytesAB64(iv)}.${bytesAB64(c)}`
}

export async function descifrar(cif: string): Promise<string> {
  const [iv, c] = cif.split('.')
  const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ABytes(iv) }, await aes(), b64ABytes(c))
  return new TextDecoder().decode(p)
}

async function hmac(datos: string): Promise<string> {
  const hex = Deno.env.get('MP_TOKEN_KEY') ?? ''
  const k = await crypto.subtle.importKey('raw', hexABytes(hex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return aHex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(datos)))
}

/** state del OAuth: licencia + vencimiento, firmado (no se puede inventar ni reusar después). */
export async function firmarEstado(licenciaId: number): Promise<string> {
  const datos = `${licenciaId}.${Date.now() + 15 * 60_000}.${aHex(crypto.getRandomValues(new Uint8Array(8)))}`
  return `${datos}.${await hmac(datos)}`
}

export async function verificarEstado(state: string): Promise<number | null> {
  const partes = state.split('.')
  if (partes.length !== 4) return null
  const [lic, vence, azar, firma] = partes
  if ((await hmac(`${lic}.${vence}.${azar}`)) !== firma) return null
  if (Number(vence) < Date.now()) return null
  return Number(lic) || null
}

// ── API de Mercado Pago ──────────────────────────────────────────────────────

export class ErrorApiMP extends Error {
  constructor(public status: number, public cuerpo: unknown) { super(`Mercado Pago respondió ${status}`) }
}

/** fetch a la API con el token; ante 429 espera (Retry-After o 1-2-4 s) y reintenta. */
export async function mpFetch<T = any>(token: string | null, ruta: string, init: RequestInit & { idempotencia?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> ?? {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  if (init.idempotencia) headers['X-Idempotency-Key'] = init.idempotencia
  for (let intento = 0; ; intento++) {
    const r = await fetch(ruta.startsWith('http') ? ruta : `${MP_API}${ruta}`, { ...init, headers })
    if (r.status === 429 && intento < 3) {
      const espera = Number(r.headers.get('retry-after')) * 1000 || 1000 * 2 ** intento
      await new Promise(ok => setTimeout(ok, Math.min(espera, 5000)))
      continue
    }
    const texto = await r.text()
    let cuerpo: unknown = null
    try { cuerpo = texto ? JSON.parse(texto) : null } catch { cuerpo = texto }
    if (!r.ok) throw new ErrorApiMP(r.status, cuerpo)
    return cuerpo as T
  }
}

export interface CuentaMP {
  id: number; licencia_id: number; mp_user_id: string; nickname: string | null; email: string | null
  access_token_cif: string; refresh_token_cif: string | null; expires_at: string | null
  store_id: string | null; pos_id: string | null; external_pos_id: string | null; alias: string | null; conectado_en: string
}

/** Canjea el código o renueva: devuelve los tokens. */
export async function pedirTokens(datos: Record<string, string>) {
  return mpFetch<{ access_token: string; refresh_token?: string; expires_in?: number; user_id: number }>(null, '/oauth/token', {
    method: 'POST',
    body: JSON.stringify({ client_id: Deno.env.get('MP_CLIENT_ID'), client_secret: Deno.env.get('MP_CLIENT_SECRET'), ...datos }),
  })
}

export async function guardarTokens(db: SupabaseClient, cuentaId: number, t: { access_token: string; refresh_token?: string; expires_in?: number }) {
  const { error } = await db.from('mp_cuentas').update({
    access_token_cif: await cifrar(t.access_token),
    ...(t.refresh_token ? { refresh_token_cif: await cifrar(t.refresh_token) } : {}),
    expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
    actualizado_en: new Date().toISOString(),
  }).eq('id', cuentaId)
  if (error) throw error
}

/** La cuenta del comercio con un access token vigente (lo renueva si vence en menos de 30 min). */
export async function cuentaConToken(db: SupabaseClient, filtro: { licenciaId?: number; mpUserId?: string }): Promise<{ cuenta: CuentaMP; token: string } | null> {
  let q = db.from('mp_cuentas').select('*')
  q = filtro.licenciaId ? q.eq('licencia_id', filtro.licenciaId) : q.eq('mp_user_id', filtro.mpUserId!)
  const { data, error } = await q.limit(1).maybeSingle()
  if (error) throw error
  if (!data) return null
  const cuenta = data as CuentaMP
  let token = await descifrar(cuenta.access_token_cif)
  const vence = cuenta.expires_at ? new Date(cuenta.expires_at).getTime() : Infinity
  if (cuenta.refresh_token_cif && vence - Date.now() < 30 * 60_000) {
    const t = await pedirTokens({ grant_type: 'refresh_token', refresh_token: await descifrar(cuenta.refresh_token_cif) })
    await guardarTokens(db, cuenta.id, t)
    token = t.access_token
  }
  return { cuenta, token }
}

/** Centavos ↔ el string de la API ("102.00"). */
export const aMonto = (centavos: number) => (centavos / 100).toFixed(2)
export const aCentavosMP = (v: unknown) => Math.round(Number(v ?? 0) * 100)

/** Nombre del pagador de un pago (si Mercado Pago lo informa). Nunca el email: los datos de quien
 *  paga son solo para conciliar (desde 3.2.0). */
export function nombrePagador(p: any): string | null {
  const n = [p?.payer?.first_name, p?.payer?.last_name].filter(Boolean).join(' ').trim()
  return n && !n.includes('@') ? n : null
}

/** CUIL/CUIT del pagador enmascarado (20-****5678-3), para conciliar sin guardarlo entero. */
export function cuilEnmascarado(p: any): string | null {
  const n = String(p?.payer?.identification?.number ?? '').replace(/\D/g, '')
  return n.length === 11 ? `${n.slice(0, 2)}-****${n.slice(6, 10)}-${n.slice(10)}` : null
}

/** Comisión total del pago (fee_details), en centavos. */
export const comisionDe = (p: any) => aCentavosMP((p?.fee_details ?? []).reduce((t: number, f: any) => t + Number(f?.amount ?? 0), 0))
