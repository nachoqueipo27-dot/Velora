// Actualizaciones de Velora (41). Los instaladores están en el bucket privado `instaladores` y
// solo los reciben las licencias con el soporte al día.
//
// GET ?target=windows&arch=x86_64&current_version=4.0.0
//   Headers: x-velora-token (token de licencia) y x-velora-equipo (id de la PC).
//   Lo llama el actualizador de Tauri (tauri-plugin-updater).
//   → 204 si no hay versión nueva para esta PC, si el soporte venció o si no es Windows.
//   → 200 con el JSON del actualizador de Tauri v2:
//       { version, notes, pub_date, platforms: { "windows-x86_64": { signature, url } } }
//     `url` es un link firmado del bucket que vence en 1 h.
//   Registra en eventos_licencia la versión ofrecida.
//
// POST { token, id_equipo, current_version } (la pantalla Configuración → Actualizar sistema)
//   → { ok, soporte_vigente, soporte_hasta, disponible: { version, notas, fecha } | null,
//       versiones: [{ version, notas, fecha }] }   (las publicadas, de la más nueva a la más vieja)
//   El 204 no lleva cuerpo (el actualizador lo toma como "no hay"): el estado va por acá.
//
// Qué versión le toca: la más alta mayor que current_version que esté 'publicada', o en 'prueba'
// si la licencia está en licencias_prueba. 'borrador' y 'frenada' no se ofrecen nunca.
import { clienteServicio, ipDe, registrarEvento, responder } from '../_shared/licencias.ts'
import { verificarEquipo } from '../_shared/equipo.ts'
import { compararVersiones, notasTexto, versionPara, type FilaVersion } from '../_shared/versiones.ts'

const VENCE_LINK_SEGUNDOS = 60 * 60
const PLATAFORMA = 'windows-x86_64'
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info, x-velora-token, x-velora-equipo',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

type Version = FilaVersion

const hoyAR = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'GET' && req.method !== 'POST') return new Response(null, { status: 405, headers: CORS })
  try {
    const db = clienteServicio()
    const url = new URL(req.url)
    const esPost = req.method === 'POST'
    let cuerpo: Record<string, unknown> | null = null
    if (esPost) { try { cuerpo = await req.json() } catch { cuerpo = null } }
    const credenciales = esPost
      ? cuerpo
      : { token: req.headers.get('x-velora-token') ?? '', id_equipo: req.headers.get('x-velora-equipo') ?? '' }
    const actual = String((esPost ? cuerpo?.current_version : url.searchParams.get('current_version')) ?? '').trim()

    const e = await verificarEquipo(db, credenciales)
    if (e instanceof Response) return esPost ? e : new Response(null, { status: 204, headers: CORS })

    const { data: lic, error: e1 } = await db.from('licencias').select('soporte_hasta').eq('id', e.licenciaId).maybeSingle()
    if (e1) throw e1
    const soporteHasta: string | null = lic?.soporte_hasta ?? null
    const soporteVigente = !!soporteHasta && soporteHasta >= hoyAR()

    const { data, error: e2 } = await db.from('versiones').select('version, notas, fecha, archivo, firma, estado, licencias_prueba')
      .in('estado', ['prueba', 'publicada'])
    if (e2) throw e2
    const todas = (data ?? []) as Version[]
    const proxima = versionPara(todas, e.licenciaId, actual)

    if (esPost) {
      return new Response(JSON.stringify({
        ok: true, soporte_vigente: soporteVigente, soporte_hasta: soporteHasta,
        disponible: proxima ? { version: proxima.version, notas: proxima.notas, fecha: proxima.fecha } : null,
        versiones: todas.filter(v => v.estado === 'publicada').sort((a, b) => compararVersiones(b.version, a.version)).slice(0, 12)
          .map(v => ({ version: v.version, notas: v.notas, fecha: v.fecha })),
      }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
    }

    // GET (el actualizador): sin soporte, sin versión o sin instalador para esta plataforma → 204.
    const plataforma = `${url.searchParams.get('target') ?? ''}-${url.searchParams.get('arch') ?? ''}`
    if (!soporteVigente || !proxima || plataforma !== PLATAFORMA) {
      if (proxima && !soporteVigente) {
        await registrarEvento(db, { licencia_id: e.licenciaId, tipo: 'actualizacion_sin_soporte', ip: ipDe(req), detalle: { version: proxima.version, desde: actual, id_equipo: e.idEquipo.slice(0, 8) } })
      }
      return new Response(null, { status: 204, headers: CORS })
    }
    const { data: firmado, error: e3 } = await db.storage.from('instaladores').createSignedUrl(proxima.archivo, VENCE_LINK_SEGUNDOS)
    if (e3 || !firmado?.signedUrl) throw e3 ?? new Error('No se pudo firmar el link del instalador')
    await registrarEvento(db, { licencia_id: e.licenciaId, tipo: 'actualizacion_ofrecida', ip: ipDe(req), detalle: { version: proxima.version, desde: actual, estado: proxima.estado, id_equipo: e.idEquipo.slice(0, 8) } })
    return responder({
      version: proxima.version,
      notes: notasTexto(proxima),
      pub_date: new Date(proxima.fecha).toISOString(),
      platforms: { [PLATAFORMA]: { signature: proxima.firma, url: firmado.signedUrl } },
    })
  } catch (err) {
    console.error(err)
    // Ante un error, el actualizador no ofrece nada (no rompe la app); la pantalla ve el error.
    return req.method === 'POST' ? responder({ ok: false, error: 'error_interno' }, 500) : new Response(null, { status: 204, headers: CORS })
  }
})
