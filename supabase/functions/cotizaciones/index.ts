// POST { desde?: 'YYYY-MM-DD', desde_ipc?: 'YYYY-MM' }
//   → { ok, cotizaciones: [{ fecha, casa, compra, venta }], ipc: [{ mes, indice }], actualizado_el }
// Dólar oficial, MEP y blue por día (api.argentinadatos.com) e IPC nacional mensual, nivel
// general (API de Series de Tiempo de datos.gob.ar). Se guarda todo en Supabase y se actualiza
// como mucho una vez por día: si ya se actualizó hoy, responde de lo guardado.
// Devuelve solo desde `desde` (incluido: el último día puede haber cambiado) y desde `desde_ipc`.
// Son datos públicos: no pide licencia.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { clienteServicio, ipDe, leerCuerpo, responder, responderError, servir } from '../_shared/licencias.ts'

const MAX_PEDIDOS_POR_HORA = 30
const ESPERA_FUENTE_MS = 20000
const REINTENTO_MS = 30 * 60 * 1000
const MAX_FILAS = 20000

/** argentinadatos → nombre de la casa en Velora. */
const CASAS: [string, string][] = [['oficial', 'oficial'], ['bolsa', 'mep'], ['blue', 'blue']]
const URL_DOLAR = 'https://api.argentinadatos.com/v1/cotizaciones/dolares/'
/** IPC Nacional, nivel general, base dic 2016 (INDEC). */
const SERIE_IPC = '148.3_INIVELNAL_DICI_M_26'
const URL_IPC = `https://apis.datos.gob.ar/series/api/series/?ids=${SERIE_IPC}&limit=1000&format=json&metadata=none`

const FECHA = /^\d{4}-\d{2}-\d{2}$/
const MES = /^\d{4}-\d{2}$/

/** Hoy en Argentina (UTC−3). */
const hoyAr = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)

async function traer(url: string): Promise<unknown> {
  const control = new AbortController()
  const espera = setTimeout(() => control.abort(), ESPERA_FUENTE_MS)
  try {
    const r = await fetch(url, { signal: control.signal, headers: { Accept: 'application/json' } })
    if (!r.ok) throw new Error(`${url} respondió ${r.status}`)
    return await r.json()
  } finally {
    clearTimeout(espera)
  }
}

async function guardar(db: SupabaseClient, tabla: string, filas: Record<string, unknown>[], conflicto: string) {
  for (let i = 0; i < filas.length; i += 1000) {
    const { error } = await db.from(tabla).upsert(filas.slice(i, i + 1000), { onConflict: conflicto })
    if (error) throw error
  }
}

interface FilaDolar { fecha: string; compra?: unknown; venta: number }

async function actualizarDolar(db: SupabaseClient) {
  for (const [origen, casa] of CASAS) {
    const { data: ultima, error } = await db.from('cotizaciones').select('fecha').eq('casa', casa)
      .order('fecha', { ascending: false }).limit(1).maybeSingle()
    if (error) throw error
    const lista = await traer(URL_DOLAR + origen)
    if (!Array.isArray(lista)) throw new Error(`Formato inesperado del dólar ${origen}`)
    const filas = (lista as unknown[])
      .filter((f): f is FilaDolar => {
        const x = f as Partial<FilaDolar> | null
        return !!x && typeof x.fecha === 'string' && FECHA.test(x.fecha) && typeof x.venta === 'number' && x.venta > 0
      })
      .filter(f => !ultima || f.fecha >= ultima.fecha)
      .map(f => ({ fecha: f.fecha, casa, compra: typeof f.compra === 'number' ? f.compra : null, venta: f.venta }))
    await guardar(db, 'cotizaciones', filas, 'fecha,casa')
  }
}

async function actualizarIpc(db: SupabaseClient) {
  const r = await traer(URL_IPC) as { data?: unknown }
  if (!Array.isArray(r?.data)) throw new Error('Formato inesperado del IPC')
  const filas = (r.data as unknown[])
    .filter((f): f is [string, number] => Array.isArray(f) && typeof f[0] === 'string' && typeof f[1] === 'number' && f[1] > 0)
    .map(([fecha, indice]) => ({ mes: fecha.slice(0, 7), indice }))
    .filter(f => MES.test(f.mes))
  await guardar(db, 'ipc', filas, 'mes')
}

/** Una vez por día por fuente; si falló, reintenta recién a los 30 minutos. */
async function actualizarSiHaceFalta(db: SupabaseClient, fuente: string, actualizar: (db: SupabaseClient) => Promise<void>) {
  const hoy = hoyAr()
  const { data: f, error } = await db.from('fuentes_publicas').select('*').eq('fuente', fuente).maybeSingle()
  if (error) throw error
  if (f?.actualizado_el === hoy) return
  if (f?.intentado_en && Date.now() - new Date(f.intentado_en).getTime() < REINTENTO_MS) return
  await db.from('fuentes_publicas').upsert({ fuente, actualizado_el: f?.actualizado_el ?? null, intentado_en: new Date().toISOString(), error: null })
  try {
    await actualizar(db)
    await db.from('fuentes_publicas').update({ actualizado_el: hoy, error: null }).eq('fuente', fuente)
  } catch (e) {
    // Sin la fuente se responde con lo guardado.
    console.error(fuente, e)
    await db.from('fuentes_publicas').update({ error: String(e instanceof Error ? e.message : e).slice(0, 300) }).eq('fuente', fuente)
  }
}

async function demasiadosPedidos(db: SupabaseClient, ip: string): Promise<boolean> {
  const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count, error } = await db.from('pedidos_cotizaciones').select('id', { count: 'exact', head: true })
    .eq('ip', ip).gte('creado_en', desde)
  if (error) throw error
  return (count ?? 0) >= MAX_PEDIDOS_POR_HORA
}

servir(async req => {
  const db = clienteServicio()
  const ip = ipDe(req)
  if (await demasiadosPedidos(db, ip)) return responderError('demasiados_intentos')
  await db.from('pedidos_cotizaciones').insert({ ip })

  const cuerpo = (await leerCuerpo(req)) ?? {}
  const desde = typeof cuerpo.desde === 'string' && FECHA.test(cuerpo.desde) ? cuerpo.desde : null
  const desdeIpc = typeof cuerpo.desde_ipc === 'string' && MES.test(cuerpo.desde_ipc) ? cuerpo.desde_ipc : null
  if ((cuerpo.desde != null && !desde) || (cuerpo.desde_ipc != null && !desdeIpc)) return responderError('datos_invalidos')

  await actualizarSiHaceFalta(db, 'dolar', actualizarDolar)
  await actualizarSiHaceFalta(db, 'ipc', actualizarIpc)

  // Sin `desde`: los últimos 30 días.
  const inicio = desde ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const cotizaciones: unknown[] = []
  for (let i = 0; i < MAX_FILAS; i += 1000) {
    const { data, error } = await db.from('cotizaciones').select('fecha, casa, compra, venta')
      .gte('fecha', inicio).order('fecha').order('casa').range(i, i + 999)
    if (error) throw error
    cotizaciones.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  let consulta = db.from('ipc').select('mes, indice').order('mes')
  if (desdeIpc) consulta = consulta.gte('mes', desdeIpc)
  const { data: ipc, error } = await consulta
  if (error) throw error

  const { data: fuente } = await db.from('fuentes_publicas').select('actualizado_el').eq('fuente', 'dolar').maybeSingle()
  return responder({ ok: true, cotizaciones, ipc: ipc ?? [], actualizado_el: fuente?.actualizado_el ?? null })
})
