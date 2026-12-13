// Estado del servicio (sitio web: velorasistema.com.ar/estado).
//
// GET  → resumen público: { ok, revisado_en, general, servicios, historial, incidentes }
// POST { chequear: true } → lo llama pg_cron cada 5 minutos (también sirve un GET).
//
// Cada vez que la llaman, si el último chequeo tiene más de 4 minutos, revisa los 3 servicios:
//   - Licencias y activación: POST validar { solo_config: true } (no registra eventos ni cuenta intentos).
//   - Sincronización: la función sync responde y la tabla sync_filas se puede leer.
//   - Actualizaciones: la función actualizaciones responde y la tabla versiones se puede leer.
// Guarda el resultado en estado_chequeos y abre o cierra incidentes en estado_incidentes.
// No expone datos de comercios: solo estados, tiempos y fechas.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL_BASE = Deno.env.get('SUPABASE_URL')!
const CLAVE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(URL_BASE, CLAVE, { auth: { persistSession: false, autoRefreshToken: false } })

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

type Estado = 'operativo' | 'lento' | 'caido'
interface Servicio { id: string; nombre: string; descripcion: string; fn: string; tabla: string }

const SERVICIOS: Servicio[] = [
  { id: 'sincronizacion', nombre: 'Sincronización entre equipos', descripcion: 'Stock, ventas y clientes entre cajas y locales', fn: 'sync', tabla: 'sync_filas' },
  { id: 'licencias', nombre: 'Licencias y activación', descripcion: 'Activar Velora y renovar tu licencia', fn: 'validar', tabla: 'licencias' },
  { id: 'actualizaciones', nombre: 'Actualizaciones', descripcion: 'Descarga automática de versiones nuevas', fn: 'actualizaciones', tabla: 'versiones' },
]

const CADA_MS = 4 * 60 * 1000
const LIMITE_MS = 8000
const LENTO_MS = 3000
const DIAS = 90

function responder(cuerpo: unknown, cache = 'public, max-age=60'): Response {
  return new Response(JSON.stringify(cuerpo), {
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': cache },
  })
}

async function conLimite<T>(f: (s: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), LIMITE_MS)
  try { return await f(ctrl.signal) } finally { clearTimeout(t) }
}

async function revisar(s: Servicio): Promise<{ estado: Estado; ms: number }> {
  const inicio = performance.now()
  try {
    let funcionOk: boolean
    if (s.id === 'licencias') {
      funcionOk = await conLimite(async signal => {
        const r = await fetch(`${URL_BASE}/functions/v1/validar`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ solo_config: true }), signal,
        })
        const j = await r.json().catch(() => null)
        return r.ok && j?.ok === true
      })
    } else {
      funcionOk = await conLimite(async signal => {
        const r = await fetch(`${URL_BASE}/functions/v1/${s.fn}`, { method: 'OPTIONS', signal })
        await r.body?.cancel()
        return r.status < 500
      })
    }
    const { error } = await conLimite(signal => db.from(s.tabla).select('*', { head: true }).limit(1).abortSignal(signal))
    const ms = Math.round(performance.now() - inicio)
    if (!funcionOk || error) return { estado: 'caido', ms }
    return { estado: ms > LENTO_MS ? 'lento' : 'operativo', ms }
  } catch {
    return { estado: 'caido', ms: Math.round(performance.now() - inicio) }
  }
}

async function chequearSiToca(): Promise<void> {
  const { data: ultimo } = await db.from('estado_chequeos').select('creado_en').order('creado_en', { ascending: false }).limit(1).maybeSingle()
  if (ultimo && Date.now() - new Date(ultimo.creado_en).getTime() < CADA_MS) return

  const resultados = await Promise.all(SERVICIOS.map(async s => ({ servicio: s.id, ...(await revisar(s)) })))
  await db.from('estado_chequeos').insert(resultados)

  const { data: abiertos } = await db.from('estado_incidentes').select('id, servicio, estado').is('hasta', null)
  for (const r of resultados) {
    const abierto = abiertos?.find(a => a.servicio === r.servicio)
    if (r.estado === 'operativo') {
      if (abierto) await db.from('estado_incidentes').update({ hasta: new Date().toISOString() }).eq('id', abierto.id)
    } else if (!abierto) {
      await db.from('estado_incidentes').insert({ servicio: r.servicio, estado: r.estado })
    } else if (abierto.estado === 'lento' && r.estado === 'caido') {
      await db.from('estado_incidentes').update({ estado: 'caido' }).eq('id', abierto.id)
    }
  }

  // Se guardan 91 días de chequeos.
  await db.from('estado_chequeos').delete().lt('creado_en', new Date(Date.now() - 91 * 86400000).toISOString())
}

function diaBA(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(fecha)
}

async function resumen() {
  const { data: ultimos } = await db.from('estado_chequeos').select('servicio, estado, ms, creado_en')
    .order('creado_en', { ascending: false }).limit(SERVICIOS.length * 2)
  const { data: dias } = await db.rpc('estado_historial', { dias: DIAS })
  const desde30 = new Date(Date.now() - 30 * 86400000).toISOString()
  const { data: incidentes } = await db.from('estado_incidentes').select('servicio, estado, desde, hasta')
    .or(`hasta.is.null,hasta.gte.${desde30}`).order('desde', { ascending: false }).limit(10)

  const hoy = new Date()
  const listaDias = Array.from({ length: DIAS }, (_, i) => diaBA(new Date(hoy.getTime() - (DIAS - 1 - i) * 86400000)))

  const servicios = SERVICIOS.map(s => {
    const u = ultimos?.find(x => x.servicio === s.id)
    const filas = (dias ?? []).filter((d: { servicio: string }) => d.servicio === s.id)
    let total = 0, caidos = 0
    const historial = listaDias.map(dia => {
      const f = filas.find((x: { dia: string }) => x.dia === dia)
      if (!f) return { dia, estado: 'sin_datos' }
      total += Number(f.chequeos); caidos += Number(f.caidos)
      const estado = Number(f.caidos) >= 3 ? 'caido' : (Number(f.caidos) > 0 || Number(f.lentos) > Number(f.chequeos) * 0.2) ? 'parcial' : 'operativo'
      return { dia, estado }
    })
    return {
      id: s.id, nombre: s.nombre, descripcion: s.descripcion,
      estado: (u?.estado ?? 'sin_datos') as Estado | 'sin_datos',
      ms: u?.ms ?? null,
      disponibilidad: total ? Math.round(((total - caidos) / total) * 1000) / 10 : null,
      historial,
    }
  })

  const estados = servicios.map(s => s.estado)
  const general = estados.includes('caido') ? 'caido' : estados.includes('lento') ? 'lento' : estados.includes('sin_datos') ? 'sin_datos' : 'operativo'
  return {
    ok: true,
    revisado_en: ultimos?.[0]?.creado_en ?? null,
    general,
    servicios,
    incidentes: (incidentes ?? []).map(i => ({ ...i, nombre: SERVICIOS.find(s => s.id === i.servicio)?.nombre ?? i.servicio })),
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'GET' && req.method !== 'POST') return responder({ ok: false, error: 'metodo' }, 'no-store')
  try {
    await chequearSiToca()
    return responder(await resumen())
  } catch (e) {
    console.error(e)
    return responder({ ok: false, error: 'error_interno' }, 'no-store')
  }
})
