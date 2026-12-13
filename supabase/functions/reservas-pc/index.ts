// Reservas online: lo que usa Velora en la PC. Mismo control que la sincronización: token de licencia
// firmado + id_equipo + PC vinculada + licencia activa. El local es el de la PC (multi-local) o el
// único de la licencia (1 PC; si no existe, se crea con el nombre que manda la PC).
// POST { token, id_equipo, accion, ... } →
//   estado        { nombre? }                       → { local } (ficha, dirección, reglas, url)
//   guardar_local { local: {...} }                  → { local }      'slug_ocupado' si la dirección ya es de otro
//   publicar      { servicios?, profesionales?, jornadas?, ocupado? } → reemplaza lo que venga
//   subir_imagen  { tipo: logo|portada|equipo, ext } → { subida_url, url } (PUT de la imagen a subida_url)
//   traer         { cursor }                        → { reservas, cursor_nuevo, hay_mas } (con datos del cliente)
//   marcar        { id, cita_uid?, estado? }        → atendida | no_vino | cancelada (por el local)
//   mover         { id, inicio, fin, profesional_uid? } → el local cambió el horario (el cliente lo ve en su link)
//   nuevo_link    { id }                            → { url } link "Mi turno" nuevo (el anterior deja de andar)
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { verificarEquipo } from '../_shared/equipo.ts'
import { SITIO_RESERVAS, hashToken, nuevoToken, vencerPendientes } from '../_shared/reservas.ts'

type DB = ReturnType<typeof clienteServicio>
type Error = 'datos_invalidos' | 'slug_ocupado' | 'no_encontrado' | 'demasiado' | 'ocupado'
const ESTADO: Record<Error, number> = { datos_invalidos: 400, slug_ocupado: 409, no_encontrado: 404, demasiado: 413, ocupado: 409 }
const fallo = (e: Error, extra: Record<string, unknown> = {}) => responder({ ok: false, error: e, ...extra }, ESTADO[e])

const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const COLOR = /^#[0-9A-Fa-f]{6}$/
const UID = /^[A-Za-z0-9_.:-]{1,64}$/
const BUCKET = 'locales-publico'
const CAMPOS = 'id, slug, nombre, nombre_publico, direccion, logo_url, portada_url, color, whatsapp, horario_texto, reservas_activas, reservas_config, publicado_en'

async function localDeLaPc(db: DB, licenciaId: number, dispositivoId: number, nombre: string | null) {
  const { data: d } = await db.from('dispositivos').select('local_id').eq('id', dispositivoId).maybeSingle()
  if (d?.local_id) {
    const { data } = await db.from('locales').select(CAMPOS).eq('id', d.local_id).maybeSingle()
    if (data) return data
  }
  const { data: ls, error } = await db.from('locales').select(CAMPOS).eq('licencia_id', licenciaId).is('archivado_en', null).order('creado_en').limit(1)
  if (error) throw error
  if (ls?.length) return ls[0]
  const { data: nuevo, error: e2 } = await db.from('locales').insert({ licencia_id: licenciaId, nombre: nombre ?? 'Mi local' }).select(CAMPOS).single()
  if (e2) throw e2
  return nuevo
}

const conUrl = (l: Record<string, unknown>) => ({ ...l, url: l.slug ? `${SITIO_RESERVAS}/${l.slug}` : null })

function urlPropia(v: unknown, localId: string): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const base = `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/${BUCKET}/${localId}/`
  return typeof v === 'string' && v.startsWith(base) && v.length < 400 ? v : undefined
}

// ── Validación de lo que se publica ─────────────────────────────────────────
const ent = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

function validar(c: Record<string, unknown>, localId: string): Record<string, unknown> | Error {
  const datos: Record<string, unknown> = {}
  const lista = (k: string, max: number) => {
    const v = c[k]
    if (v === undefined) return undefined
    if (!Array.isArray(v)) return 'datos_invalidos' as Error
    if (v.length > max) return 'demasiado' as Error
    return v as Record<string, unknown>[]
  }
  const s = lista('servicios', 400)
  if (typeof s === 'string') return s
  if (s) {
    for (const x of s) {
      if (!UID.test(String(x.uid)) || !texto(x.nombre, 80) || !ent(x.duracion_min, 5, 720)) return 'datos_invalidos'
      if (x.sena_tipo && !['no', 'pct', 'fijo', 'total'].includes(String(x.sena_tipo))) return 'datos_invalidos'
    }
    datos.servicios = s.map(x => ({
      uid: String(x.uid), nombre: texto(x.nombre, 80), categoria: texto(x.categoria, 40), descripcion: texto(x.descripcion, 200),
      duracion_min: x.duracion_min, preparacion_min: ent(x.preparacion_min, 0, 240) ? x.preparacion_min : 0,
      precio: ent(x.precio, 0, 1e12) ? x.precio : 0, sena_tipo: x.sena_tipo ?? 'no', sena_valor: Number(x.sena_valor) || 0,
      popular: x.popular === true, orden: ent(x.orden, -1e6, 1e6) ? x.orden : 0,
    }))
  }
  const p = lista('profesionales', 80)
  if (typeof p === 'string') return p
  if (p) {
    for (const x of p) if (!UID.test(String(x.uid)) || !texto(x.nombre, 60)) return 'datos_invalidos'
    datos.profesionales = p.map(x => ({
      uid: String(x.uid), nombre: texto(x.nombre, 60), rol: texto(x.rol, 60), foto_url: urlPropia(x.foto_url, localId) ?? null,
      orden: ent(x.orden, -1e6, 1e6) ? x.orden : 0,
      servicios: Array.isArray(x.servicios) ? x.servicios.map(String).filter(u => UID.test(u)).slice(0, 400) : [],
    }))
  }
  const j = lista('jornadas', 15000)
  if (typeof j === 'string') return j
  if (j) {
    for (const x of j) {
      if (!UID.test(String(x.profesional_uid)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(x.fecha)) || !ent(x.desde_min, 0, 1440) || !ent(x.hasta_min, 0, 1440) || (x.desde_min as number) >= (x.hasta_min as number)) return 'datos_invalidos'
    }
    datos.jornadas = j.map(x => ({ profesional_uid: String(x.profesional_uid), fecha: x.fecha, desde_min: x.desde_min, hasta_min: x.hasta_min }))
  }
  const o = lista('ocupado', 15000)
  if (typeof o === 'string') return o
  if (o) {
    for (const x of o) {
      const a = Date.parse(String(x.inicio)), b = Date.parse(String(x.fin))
      if (!UID.test(String(x.profesional_uid)) || Number.isNaN(a) || Number.isNaN(b) || b <= a) return 'datos_invalidos'
    }
    datos.ocupado = o.map(x => ({ profesional_uid: String(x.profesional_uid), inicio: x.inicio, fin: x.fin }))
  }
  return datos
}

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const e = await verificarEquipo(db, cuerpo)
  if (e instanceof Response) return e
  const accion = texto(cuerpo?.accion, 20)
  const local = await localDeLaPc(db, e.licenciaId, e.dispositivoId, texto(cuerpo?.nombre, 80))

  if (accion === 'estado') return responder({ ok: true, local: conUrl(local) })

  if (accion === 'guardar_local') {
    const l = (cuerpo?.local ?? {}) as Record<string, unknown>
    const cambio: Record<string, unknown> = {}
    if (l.slug !== undefined) {
      const slug = texto(l.slug, 40)?.toLowerCase() ?? null
      if (slug && !SLUG.test(slug)) return fallo('datos_invalidos', { campo: 'slug' })
      cambio.slug = slug
    }
    if (l.color !== undefined) {
      if (l.color !== null && !COLOR.test(String(l.color))) return fallo('datos_invalidos', { campo: 'color' })
      cambio.color = l.color
    }
    for (const [k, max] of [['nombre_publico', 80], ['direccion', 120], ['horario_texto', 80]] as const) {
      if (l[k] !== undefined) cambio[k] = texto(l[k], max)
    }
    if (l.whatsapp !== undefined) {
      const w = String(l.whatsapp ?? '').replace(/\D/g, '')
      cambio.whatsapp = w.length >= 8 && w.length <= 15 ? w : null
    }
    for (const k of ['logo_url', 'portada_url'] as const) {
      const u = urlPropia(l[k], local.id)
      if (l[k] !== undefined && u === undefined) return fallo('datos_invalidos', { campo: k })
      if (u !== undefined) cambio[k] = u
    }
    if (typeof l.reservas_activas === 'boolean') cambio.reservas_activas = l.reservas_activas
    if (l.reservas_config && typeof l.reservas_config === 'object') cambio.reservas_config = l.reservas_config
    if (cambio.reservas_activas === true && !(cambio.slug ?? local.slug)) return fallo('datos_invalidos', { campo: 'slug' })
    cambio.publicado_en = new Date().toISOString()
    const { data, error } = await db.from('locales').update(cambio).eq('id', local.id).select(CAMPOS).single()
    if (error) {
      if (error.code === '23505') return fallo('slug_ocupado')
      if (error.code === '23514') return fallo('datos_invalidos')
      throw error
    }
    return responder({ ok: true, local: conUrl(data) })
  }

  if (accion === 'publicar') {
    const datos = validar(cuerpo ?? {}, local.id)
    if (typeof datos === 'string') return fallo(datos)
    if (!Object.keys(datos).length) return fallo('datos_invalidos')
    const { error } = await db.rpc('reservas_publicar', { p_local: local.id, p_datos: datos })
    if (error) throw error
    await db.from('locales').update({ publicado_en: new Date().toISOString() }).eq('id', local.id)
    return responder({ ok: true })
  }

  if (accion === 'subir_imagen') {
    const tipo = texto(cuerpo?.tipo, 10)
    const ext = texto(cuerpo?.ext, 5)?.toLowerCase()
    if (!tipo || !['logo', 'portada', 'equipo'].includes(tipo) || !ext || !['webp', 'jpg', 'png'].includes(ext)) return fallo('datos_invalidos')
    const azar = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('')
    const ruta = `${local.id}/${tipo}-${azar}.${ext}`
    const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(ruta)
    if (error) throw error
    const url = db.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl
    return responder({ ok: true, subida_url: data.signedUrl, url })
  }

  if (accion === 'traer') {
    await vencerPendientes(db, { id: local.id, licencia_id: e.licenciaId })
    // Datos del cliente: se borran a los 60 días del turno.
    await db.from('reservas').update({ cliente_nombre: null, cliente_whatsapp: null, nota: null, ip: null })
      .eq('local_id', local.id).lt('fin', new Date(Date.now() - 60 * 86_400_000).toISOString()).not('cliente_whatsapp', 'is', null)
    const cursor = Math.max(0, Math.floor(Number(cuerpo?.cursor) || 0))
    const { data, error } = await db.from('reservas')
      .select('id, servicio_uid, servicio_nombre, duracion_min, preparacion_min, precio, profesional_uid, profesional_nombre, inicio, fin, cliente_nombre, cliente_whatsapp, nota, estado, sena_monto, sena_estado, mp_payment_id, cancelada_en, cancelada_por, reprogramaciones, cita_uid, cambio, creado_en')
      .eq('local_id', local.id).gt('cambio', cursor).neq('estado', 'esperando_pago').order('cambio').limit(201)
    if (error) throw error
    const lote = (data ?? []).slice(0, 200)
    return responder({
      ok: true, reservas: lote.map(r => ({ ...r, cambio: Number(r.cambio), precio: Number(r.precio), sena_monto: Number(r.sena_monto) })),
      cursor_nuevo: lote.length ? Number(lote[lote.length - 1].cambio) : cursor, hay_mas: (data ?? []).length > 200,
    })
  }

  if (accion === 'marcar') {
    const id = texto(cuerpo?.id, 40)
    if (!id) return fallo('datos_invalidos')
    const cambio: Record<string, unknown> = {}
    const cita = texto(cuerpo?.cita_uid, 64)
    if (cita) cambio.cita_uid = cita
    const estado = texto(cuerpo?.estado, 12)
    if (estado) {
      if (!['atendida', 'no_vino', 'cancelada'].includes(estado)) return fallo('datos_invalidos')
      cambio.estado = estado
      if (estado === 'cancelada') Object.assign(cambio, { cancelada_por: 'local', cancelada_en: new Date().toISOString() })
    }
    if (!Object.keys(cambio).length) return fallo('datos_invalidos')
    const { data, error } = await db.from('reservas').update(cambio).eq('id', id).eq('local_id', local.id).select('id')
    if (error) throw error
    if (!data?.length) return fallo('no_encontrado')
    return responder({ ok: true })
  }

  if (accion === 'mover') {
    const id = texto(cuerpo?.id, 40)
    const ini = Date.parse(String(cuerpo?.inicio)), fin = Date.parse(String(cuerpo?.fin))
    const pro = texto(cuerpo?.profesional_uid, 64)
    if (!id || Number.isNaN(ini) || Number.isNaN(fin) || fin <= ini || (pro && !UID.test(pro))) return fallo('datos_invalidos')
    const cambio: Record<string, unknown> = { inicio: new Date(ini).toISOString(), fin: new Date(fin).toISOString() }
    if (pro) {
      const { data: p } = await db.from('reservas_profesionales').select('nombre').eq('local_id', local.id).eq('uid', pro).maybeSingle()
      cambio.profesional_uid = pro
      const nombre = p?.nombre ?? texto(cuerpo?.profesional_nombre, 60)
      if (nombre) cambio.profesional_nombre = nombre
    }
    const { data, error } = await db.from('reservas').update(cambio).eq('id', id).eq('local_id', local.id).eq('estado', 'confirmada').select('id')
    if (error) {
      if (error.code === '23P01') return fallo('ocupado')
      throw error
    }
    if (!data?.length) return fallo('no_encontrado')
    return responder({ ok: true })
  }

  if (accion === 'nuevo_link') {
    const id = texto(cuerpo?.id, 40)
    if (!id || !local.slug) return fallo('datos_invalidos')
    const token = nuevoToken()
    const { data, error } = await db.from('reservas').update({ token_hash: await hashToken(token) })
      .eq('id', id).eq('local_id', local.id).in('estado', ['confirmada', 'esperando_pago']).select('id')
    if (error) throw error
    if (!data?.length) return fallo('no_encontrado')
    return responder({ ok: true, url: `${SITIO_RESERVAS}/${local.slug}/t/${token}` })
  }

  return fallo('datos_invalidos')
})
