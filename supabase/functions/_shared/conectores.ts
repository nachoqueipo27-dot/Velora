// Conectores (42): lo que las Edge Functions comparten con la base. Las cuentas del comercio están
// en conectores_cuentas con los tokens cifrados (AES-GCM, el mismo secreto MP_TOKEN_KEY de Mercado
// Pago). Lo que llega por webhook o notificación queda en conectores_eventos (una fila por orden o
// producto, con su último estado) hasta que la PC que procesa el conector la lee y la confirma.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { cifrar, descifrar } from './mp.ts'
import {
  asegurarTokenML, httpFetch, pedirTokensML, type ClienteML, type ClienteTN, type TipoConector, type TokensML,
} from './conectores-core.ts'

export const URL_FUNCIONES = `${Deno.env.get('SUPABASE_URL')}/functions/v1`
export const REDIRECCION_ML = `${URL_FUNCIONES}/ml-callback`
/** Tiendanube pide un User-Agent con el nombre de la app y un contacto. */
export const AGENTE_TN = Deno.env.get('TN_USER_AGENT') || 'Velora POS'

export interface CuentaConector {
  id: number; licencia_id: number; tipo: TipoConector; cuenta_externa: string; nombre: string | null; url: string | null
  access_token_cif: string; refresh_token_cif: string | null; expires_at: string | null; conectado_en: string
}

export const esTipo = (v: unknown): v is TipoConector => v === 'tiendanube' || v === 'mercadolibre'

export async function leerCuenta(db: SupabaseClient, licenciaId: number, tipo: TipoConector): Promise<CuentaConector | null> {
  const { data, error } = await db.from('conectores_cuentas').select('*').eq('licencia_id', licenciaId).eq('tipo', tipo).maybeSingle()
  if (error) throw error
  return data as CuentaConector | null
}

/** Las cuentas de una tienda o un usuario externo (un webhook trae el store_id o el user_id). */
export async function cuentasDeExterna(db: SupabaseClient, tipo: TipoConector, externa: string): Promise<CuentaConector[]> {
  const { data, error } = await db.from('conectores_cuentas').select('*').eq('tipo', tipo).eq('cuenta_externa', externa)
  if (error) throw error
  return (data ?? []) as CuentaConector[]
}

export async function guardarCuenta(db: SupabaseClient, f: {
  licencia_id: number; tipo: TipoConector; cuenta_externa: string; nombre: string | null; url: string | null
  access_token: string; refresh_token?: string | null; expires_in?: number | null; scopes?: string | null
}) {
  const fila = {
    licencia_id: f.licencia_id, tipo: f.tipo, cuenta_externa: f.cuenta_externa, nombre: f.nombre, url: f.url, scopes: f.scopes ?? null,
    access_token_cif: await cifrar(f.access_token), refresh_token_cif: f.refresh_token ? await cifrar(f.refresh_token) : null,
    expires_at: f.expires_in ? new Date(Date.now() + f.expires_in * 1000).toISOString() : null,
    conectado_en: new Date().toISOString(), actualizado_en: new Date().toISOString(),
  }
  const { error } = await db.from('conectores_cuentas').upsert(fila, { onConflict: 'licencia_id,tipo' })
  if (error) throw error
}

async function guardarTokensML(db: SupabaseClient, id: number, t: TokensML) {
  const { error } = await db.from('conectores_cuentas').update({
    access_token_cif: await cifrar(t.access_token),
    ...(t.refresh_token ? { refresh_token_cif: await cifrar(t.refresh_token) } : {}),
    expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
    actualizado_en: new Date().toISOString(),
  }).eq('id', id)
  if (error) throw error
}

const credML = () => ({ client_id: Deno.env.get('ML_CLIENT_ID') ?? '', client_secret: Deno.env.get('ML_CLIENT_SECRET') ?? '' })
export const tokensML = (datos: Record<string, string>) => pedirTokensML(httpFetch, { ...credML(), ...datos })

/** El cliente de la API de la cuenta, con el token vigente (Mercado Libre lo renueva si hace falta). */
export async function clienteDe(db: SupabaseClient, cuenta: CuentaConector): Promise<{ tn?: ClienteTN; ml?: ClienteML }> {
  const access = await descifrar(cuenta.access_token_cif)
  if (cuenta.tipo === 'tiendanube') return { tn: { http: httpFetch, tienda: cuenta.cuenta_externa, token: access, agente: AGENTE_TN } }
  const aCuenta = async (c: CuentaConector) => ({
    access: await descifrar(c.access_token_cif), refresh: c.refresh_token_cif ? await descifrar(c.refresh_token_cif) : null,
    vence: c.expires_at ? new Date(c.expires_at).getTime() : null,
  })
  const token = await asegurarTokenML({
    cuenta: { access, refresh: cuenta.refresh_token_cif ? await descifrar(cuenta.refresh_token_cif) : null, vence: cuenta.expires_at ? new Date(cuenta.expires_at).getTime() : null },
    ahora: Date.now(),
    renovar: refresh => tokensML({ grant_type: 'refresh_token', refresh_token: refresh }),
    guardar: t => guardarTokensML(db, cuenta.id, t),
    releer: async () => { const { data } = await db.from('conectores_cuentas').select('*').eq('id', cuenta.id).maybeSingle(); return data ? aCuenta(data as CuentaConector) : null },
  })
  return { ml: { http: httpFetch, token, usuario: cuenta.cuenta_externa } }
}

/** Guarda (o actualiza) el último estado de una orden, un producto o la cuenta, para que la PC lo lea. */
export async function guardarEvento(db: SupabaseClient, e: { licencia_id: number; tipo: TipoConector; recurso: 'orden' | 'producto' | 'cuenta'; externo: string; datos: unknown }) {
  const { error } = await db.from('conectores_eventos').upsert({
    licencia_id: e.licencia_id, tipo: e.tipo, recurso: e.recurso, externo: e.externo, datos: e.datos,
    version: new Date().toISOString(), procesado_en: null,
  }, { onConflict: 'licencia_id,tipo,recurso,externo' })
  if (error) throw error
}

/** Responde rápido y sigue en segundo plano (las plataformas esperan la respuesta en pocos segundos). */
export function enSegundoPlano(p: Promise<unknown>): Promise<unknown> | null {
  const er = (globalThis as any).EdgeRuntime
  if (er?.waitUntil) { er.waitUntil(p); return null }
  return p
}
