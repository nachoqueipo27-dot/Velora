// Código común de las Edge Functions de licencias (activar, validar, desvincular, desbloquear).
// Corren con la clave de servicio: son lo único que lee y escribe las tablas de licencias.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

/** Códigos de error fijos: la app los traduce a español. */
export type CodigoError =
  | 'clave_invalida'
  | 'licencia_revocada'
  | 'licencia_suspendida'
  | 'limite_equipos'
  | 'demasiados_intentos'
  | 'datos_invalidos'
  | 'codigo_invalido'
  | 'error_interno'

const MAX_FALLOS_POR_HORA = 10
const FORMATO_CLAVE = /^VLRA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/
const FORMATO_EQUIPO = /^[0-9a-f]{64}$/

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function responder(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

const ESTADO_HTTP: Record<CodigoError, number> = {
  clave_invalida: 404,
  licencia_revocada: 403,
  licencia_suspendida: 403,
  limite_equipos: 409,
  demasiados_intentos: 429,
  datos_invalidos: 400,
  codigo_invalido: 403,
  error_interno: 500,
}

export function responderError(error: CodigoError, extra: Record<string, unknown> = {}): Response {
  return responder({ ok: false, error, ...extra }, ESTADO_HTTP[error])
}

export function clienteServicio(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')
  const clave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !clave) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY')
  return createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } })
}

export function ipDe(req: Request): string {
  const reenviada = req.headers.get('x-forwarded-for')
  return (reenviada?.split(',')[0] ?? req.headers.get('x-real-ip') ?? 'desconocida').trim()
}

/** Lee el cuerpo JSON. Devuelve null si no es un objeto. */
export async function leerCuerpo(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const c = await req.json()
    return c && typeof c === 'object' && !Array.isArray(c) ? c as Record<string, unknown> : null
  } catch {
    return null
  }
}

export const texto = (v: unknown, max = 200): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null

export function normalizarClave(v: unknown): string | null {
  const c = texto(v, 40)?.toUpperCase() ?? null
  return c && FORMATO_CLAVE.test(c) ? c : null
}

export function normalizarEquipo(v: unknown): string | null {
  const e = texto(v, 80)?.toLowerCase() ?? null
  return e && FORMATO_EQUIPO.test(e) ? e : null
}

/** true si esta IP ya tuvo demasiados intentos fallidos en la última hora. */
export async function demasiadosIntentos(db: SupabaseClient, ip: string): Promise<boolean> {
  const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count, error } = await db
    .from('eventos_licencia')
    .select('id', { count: 'exact', head: true })
    .eq('ip', ip)
    .like('tipo', 'fallo_%')
    .gte('creado_en', desde)
  if (error) throw error
  return (count ?? 0) >= MAX_FALLOS_POR_HORA
}

export async function registrarEvento(
  db: SupabaseClient,
  ev: { licencia_id?: number | null; tipo: string; detalle?: Record<string, unknown>; ip: string },
): Promise<void> {
  const { error } = await db.from('eventos_licencia').insert({
    licencia_id: ev.licencia_id ?? null,
    tipo: ev.tipo,
    detalle: ev.detalle ?? {},
    ip: ev.ip,
  })
  if (error) console.error('registrarEvento', error)
}

/** alias_pago, titular_pago y whatsapp_soporte (lo que la app puede mostrar). */
export async function configPublica(db: SupabaseClient): Promise<Record<string, string>> {
  const { data, error } = await db.from('config_publica').select('clave, valor')
  if (error) throw error
  return Object.fromEntries((data ?? []).map(f => [f.clave, f.valor ?? '']))
}

export interface Licencia {
  id: number
  clave: string
  estado: 'activa' | 'suspendida' | 'revocada'
  /** 'completa' | 'fundador' | 'multilocal' (desde 3.6.0: hasta 4 PCs y locales) | 'mensual' (47). */
  tipo: string | null
  max_equipos: number | null
  soporte_hasta: string | null
  /** 47: último día de uso de la licencia mensual ('YYYY-MM-DD'); null en los planes de pago único. */
  vence: string | null
  /** 47: cuándo el dueño aceptó sincronizar (plan mensual con más de un dispositivo). */
  sync_aceptado_en: string | null
  clientes: { nombre_comercio: string } | null
}

export async function buscarLicencia(db: SupabaseClient, clave: string): Promise<Licencia | null> {
  const { data, error } = await db
    .from('licencias')
    .select('id, clave, estado, tipo, max_equipos, soporte_hasta, vence, sync_aceptado_en, clientes(nombre_comercio)')
    .eq('clave', clave)
    .maybeSingle()
  if (error) throw error
  return data as Licencia | null
}

/**
 * ¿La licencia sincroniza sus datos entre PCs? Multi-local, siempre. Mensual (47), recién cuando el
 * dueño vinculó el segundo dispositivo y aceptó el aviso; con 1 PC, todo queda local.
 */
export const sincroniza = (lic: { tipo: string | null; sync_aceptado_en?: string | null }) =>
  lic.tipo === 'multilocal' || (lic.tipo === 'mensual' && !!lic.sync_aceptado_en)

// ── Token firmado ────────────────────────────────────────────────────────────
// base64url(JSON) + "." + base64url(firma Ed25519 de los bytes del primer tramo).

function base64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

let clavePrivada: Promise<CryptoKey> | null = null
function obtenerClavePrivada(): Promise<CryptoKey> {
  clavePrivada ??= (async () => {
    const b64 = Deno.env.get('LICENCIA_CLAVE_PRIVADA')
    if (!b64) throw new Error('Falta el secreto LICENCIA_CLAVE_PRIVADA')
    const der = Uint8Array.from(atob(b64.trim()), c => c.charCodeAt(0))
    return crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign'])
  })()
  return clavePrivada
}

/** Firma cualquier contenido con la clave de las licencias (la app lo verifica con la pública). */
export async function firmarDatos(contenido: Record<string, unknown>): Promise<string> {
  const tramo = base64url(new TextEncoder().encode(JSON.stringify(contenido)))
  const firma = await crypto.subtle.sign({ name: 'Ed25519' }, await obtenerClavePrivada(), new TextEncoder().encode(tramo))
  return `${tramo}.${base64url(new Uint8Array(firma))}`
}

export async function firmarToken(lic: Licencia, idEquipo: string): Promise<string> {
  const contenido = {
    v: 1,
    licencia_id: lic.id,
    clave_final: lic.clave.slice(-4),
    comercio: lic.clientes?.nombre_comercio ?? '',
    id_equipo: idEquipo,
    soporte_hasta: lic.soporte_hasta,
    // Plan (desde 3.6.0): la app sabe si es multi-local sin preguntar. No se llama `tipo`: ese campo
    // marca los tokens de desbloqueo.
    // 47: el plan mensual con 1 PC es 'una_pc' (todo local) hasta que sincroniza.
    plan: sincroniza(lic) ? 'multilocal' : 'una_pc',
    max_equipos: lic.max_equipos ?? 1,
    // 47: cómo se paga y hasta cuándo, firmados: la app controla el vencimiento sin internet.
    plan_pago: lic.tipo === 'mensual' ? 'mensual' : 'unico',
    vence: lic.tipo === 'mensual' ? lic.vence : null,
    emitido: new Date().toISOString(),
  }
  return firmarDatos(contenido)
}

/** Envuelve el manejador: CORS, solo POST y errores inesperados como `error_interno`. */
export function servir(manejar: (req: Request) => Promise<Response>): void {
  Deno.serve(async req => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
    if (req.method !== 'POST') return responderError('datos_invalidos')
    try {
      return await manejar(req)
    } catch (e) {
      console.error(e)
      return responderError('error_interno')
    }
  })
}
