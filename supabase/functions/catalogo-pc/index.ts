// Catálogo online y mayorista: lo que usa Velora en la PC (token de licencia + id_equipo, como reservas-pc).
// POST { token, id_equipo, accion, ... } →
//   estado · guardar { catalogo_activo?, catalogo_config?, catalogo_portada_url?, mayorista_activo?, mayorista_config? }
//   publicar { categorias?, productos?, variantes?, promos?, cupones?, listas?, listas_precios? } (cada lista reemplaza la anterior)
//   subir_imagen { tipo: producto|portada_catalogo, ext } → { subida_url, url }
//   traer { cursor } → pedidos que cambiaron (con datos del cliente e ítems)
//   pedido_estado { id, estado, motivo? } · pago { id, estado: pagado|rechazado } · comprobante { id } → link de 10 min
//   pasar_a_venta { id, venta_uid }
//   mayoristas · mayorista_guardar {...} · mayorista_clave { id } → { clave } (se ve una sola vez) · mayorista_baja { id } · mayorista_desbloquear { id }
//   estadisticas { desde, hasta } · avisame · avisame_marcar { ids }
import bcrypt from 'npm:bcryptjs@2.4.3'
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { verificarEquipo } from '../_shared/equipo.ts'
import { SITIO_CATALOGO, configCatalogo, configMayorista, resolverPagoPedido } from '../_shared/catalogo.ts'

type DB = ReturnType<typeof clienteServicio>
type Error = 'datos_invalidos' | 'no_encontrado' | 'demasiado' | 'sin_direccion' | 'cuit_repetido'
const ESTADO: Record<Error, number> = { datos_invalidos: 400, no_encontrado: 404, demasiado: 413, sin_direccion: 409, cuit_repetido: 409 }
const fallo = (e: Error, extra: Record<string, unknown> = {}) => responder({ ok: false, error: e, ...extra }, ESTADO[e])
const UID = /^[A-Za-z0-9_.:-]{1,64}$/
const CAMPOS = 'id, slug, nombre, nombre_publico, logo_url, portada_url, catalogo_portada_url, color, catalogo_activo, catalogo_config, mayorista_activo, mayorista_config'
const MAX: Record<string, number> = { categorias: 300, productos: 20000, variantes: 40000, promos: 300, cupones: 500, listas: 50, listas_precios: 100000 }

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

function urlPropia(v: unknown, localId: string): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const base = `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/locales-publico/${localId}/`
  return typeof v === 'string' && v.startsWith(base) && v.length < 400 ? v : undefined
}

function validarPublicar(c: Record<string, unknown>, localId: string): Record<string, unknown> | Error {
  const datos: Record<string, unknown> = {}
  for (const k of Object.keys(MAX)) {
    const v = c[k]
    if (v === undefined) continue
    if (!Array.isArray(v)) return 'datos_invalidos'
    if (v.length > MAX[k]) return 'demasiado'
    for (const x of v as Record<string, unknown>[]) {
      if (!x || typeof x !== 'object') return 'datos_invalidos'
      if (k === 'cupones') { if (!texto(x.codigo, 30) || !['pct', 'monto', 'envio'].includes(String(x.tipo))) return 'datos_invalidos'; continue }
      if (k === 'listas_precios') { if (!UID.test(String(x.lista_uid)) || !UID.test(String(x.producto_uid)) || !Number.isInteger(x.precio)) return 'datos_invalidos'; continue }
      if (!UID.test(String(x.uid)) || !texto(x.nombre, 120)) return 'datos_invalidos'
      if (k === 'productos') {
        if (!Number.isInteger(x.precio) || (x.precio as number) < 0) return 'datos_invalidos'
        if (Array.isArray(x.fotos)) x.fotos = (x.fotos as unknown[]).map(f => urlPropia(f, localId)).filter(Boolean).slice(0, 10)
      }
      if (k === 'promos' && !['nxm', 'pct', 'precio_cantidad', 'combo', 'segunda'].includes(String(x.tipo))) return 'datos_invalidos'
      if (k === 'variantes' && !UID.test(String(x.producto_uid))) return 'datos_invalidos'
    }
    datos[k] = v
  }
  return datos
}

const CLAVE_LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
function nuevaClave(): string {
  const b = crypto.getRandomValues(new Uint8Array(6))
  const n = Array.from(b.slice(0, 4), x => String(x % 10)).join('')
  return `${n}-${CLAVE_LETRAS[b[4] % CLAVE_LETRAS.length]}${CLAVE_LETRAS[b[5] % CLAVE_LETRAS.length]}`
}
function estadoMayorista(m: Record<string, unknown>) {
  if (!m.activo) return 'baja'
  if (m.bloqueado_hasta && Date.parse(String(m.bloqueado_hasta)) > Date.now()) return 'bloqueada'
  if (!m.clave_hash) return 'sin_clave'
  return m.ultimo_ingreso ? 'activa' : 'sin_usar'
}

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const e = await verificarEquipo(db, cuerpo)
  if (e instanceof Response) return e
  const accion = texto(cuerpo?.accion, 24)
  const local = await localDeLaPc(db, e.licenciaId, e.dispositivoId, texto(cuerpo?.nombre, 80))
  const id = texto(cuerpo?.id, 40)

  if (accion === 'estado') {
    return responder({ ok: true, local: { ...local, catalogo_config: configCatalogo(local.catalogo_config), mayorista_config: configMayorista(local.mayorista_config),
      url: local.slug ? `${SITIO_CATALOGO}/${local.slug}` : null, url_mayorista: local.slug ? `${SITIO_CATALOGO}/${local.slug}/mayorista` : null } })
  }

  if (accion === 'guardar') {
    const cambio: Record<string, unknown> = {}
    if (typeof cuerpo?.catalogo_activo === 'boolean') cambio.catalogo_activo = cuerpo.catalogo_activo
    if (typeof cuerpo?.mayorista_activo === 'boolean') cambio.mayorista_activo = cuerpo.mayorista_activo
    if (cuerpo?.catalogo_config && typeof cuerpo.catalogo_config === 'object') cambio.catalogo_config = configCatalogo(cuerpo.catalogo_config)
    if (cuerpo?.mayorista_config && typeof cuerpo.mayorista_config === 'object') cambio.mayorista_config = configMayorista(cuerpo.mayorista_config)
    const portada = urlPropia(cuerpo?.catalogo_portada_url, local.id)
    if (cuerpo?.catalogo_portada_url !== undefined && portada === undefined) return fallo('datos_invalidos', { campo: 'catalogo_portada_url' })
    if (portada !== undefined) cambio.catalogo_portada_url = portada
    if ((cambio.catalogo_activo || cambio.mayorista_activo) && !local.slug) return fallo('sin_direccion')
    if (!Object.keys(cambio).length) return fallo('datos_invalidos')
    const { data, error } = await db.from('locales').update(cambio).eq('id', local.id).select(CAMPOS).single()
    if (error) throw error
    return responder({ ok: true, local: data })
  }

  if (accion === 'publicar') {
    const datos = validarPublicar(cuerpo ?? {}, local.id)
    if (typeof datos === 'string') return fallo(datos)
    if (!Object.keys(datos).length) return fallo('datos_invalidos')
    const { error } = await db.rpc('online_publicar', { p_local: local.id, p_datos: datos })
    if (error) throw error
    return responder({ ok: true })
  }

  if (accion === 'subir_imagen') {
    const tipo = texto(cuerpo?.tipo, 20), ext = texto(cuerpo?.ext, 5)?.toLowerCase()
    if (!tipo || !['producto', 'portada_catalogo'].includes(tipo) || !ext || !['webp', 'jpg', 'png'].includes(ext)) return fallo('datos_invalidos')
    const azar = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('')
    const ruta = `${local.id}/${tipo}-${azar}.${ext}`
    const { data, error } = await db.storage.from('locales-publico').createSignedUploadUrl(ruta)
    if (error) throw error
    return responder({ ok: true, subida_url: data.signedUrl, url: db.storage.from('locales-publico').getPublicUrl(ruta).data.publicUrl })
  }

  if (accion === 'traer') {
    // Pagos con Mercado Pago que quedaron pendientes.
    const { data: esp } = await db.from('pedidos_online').select('id, estado, mp_ref, retiene_hasta').eq('local_id', local.id).eq('estado', 'esperando_pago').lt('retiene_hasta', new Date().toISOString()).limit(30)
    for (const p of esp ?? []) await resolverPagoPedido(db, e.licenciaId, p)
    // Limpieza: datos del cliente y comprobantes, 60 días después de terminado el pedido.
    const viejo = new Date(Date.now() - 60 * 86_400_000).toISOString()
    const { data: viejos } = await db.from('pedidos_online').select('id, comprobante_path').eq('local_id', local.id).in('estado', ['entregado', 'cancelado'])
      .lt('actualizado_en', viejo).not('cliente_whatsapp', 'is', null).limit(200)
    if (viejos?.length) {
      const rutas = viejos.map(v => v.comprobante_path).filter(Boolean) as string[]
      if (rutas.length) await db.storage.from('comprobantes').remove(rutas)
      await db.from('pedidos_online').update({ cliente_nombre: null, cliente_whatsapp: null, cliente_email: null, cliente_doc: null, direccion: null, comprobante_path: null, ip: null })
        .in('id', viejos.map(v => v.id))
    }
    const cursor = Math.max(0, Math.floor(Number(cuerpo?.cursor) || 0))
    const { data, error } = await db.from('pedidos_online').select('*, pedidos_online_items(*), mayoristas(razon_social, cuit, cliente_uid)')
      .eq('local_id', local.id).gt('cambio', cursor).neq('estado', 'esperando_pago').order('cambio').limit(101)
    if (error) throw error
    const lote = (data ?? []).slice(0, 100)
    return responder({
      ok: true, cursor_nuevo: lote.length ? Number(lote[lote.length - 1].cambio) : cursor, hay_mas: (data ?? []).length > 100,
      pedidos: lote.map(({ token_hash: _t, ip: _i, ...p }) => ({ ...p, cambio: Number(p.cambio) })),
    })
  }

  if (accion === 'pedido_estado') {
    const estado = texto(cuerpo?.estado, 20)
    if (!id || !estado || !['nuevo', 'en_preparacion', 'listo', 'entregado', 'cancelado'].includes(estado)) return fallo('datos_invalidos')
    const { data, error } = await db.from('pedidos_online').update({ estado, ...(estado === 'cancelado' ? { motivo: texto(cuerpo?.motivo, 200) } : {}) })
      .eq('id', id).eq('local_id', local.id).neq('estado', 'esperando_pago').select('id')
    if (error) throw error
    return data?.length ? responder({ ok: true }) : fallo('no_encontrado')
  }

  if (accion === 'pago') {
    const estado = texto(cuerpo?.estado, 12)
    if (!id || !estado || !['pagado', 'rechazado'].includes(estado)) return fallo('datos_invalidos')
    const { data, error } = await db.from('pedidos_online').update({ pago_estado: estado }).eq('id', id).eq('local_id', local.id).select('id')
    if (error) throw error
    return data?.length ? responder({ ok: true }) : fallo('no_encontrado')
  }

  if (accion === 'comprobante') {
    if (!id) return fallo('datos_invalidos')
    const { data: p } = await db.from('pedidos_online').select('comprobante_path').eq('id', id).eq('local_id', local.id).maybeSingle()
    if (!p?.comprobante_path) return fallo('no_encontrado')
    const { data, error } = await db.storage.from('comprobantes').createSignedUrl(p.comprobante_path, 600)
    if (error) throw error
    return responder({ ok: true, url: data.signedUrl })
  }

  if (accion === 'pasar_a_venta') {
    const venta = texto(cuerpo?.venta_uid, 64)
    if (!id || !venta) return fallo('datos_invalidos')
    const { data, error } = await db.from('pedidos_online').update({ venta_uid: venta }).eq('id', id).eq('local_id', local.id).select('id')
    if (error) throw error
    return data?.length ? responder({ ok: true }) : fallo('no_encontrado')
  }

  if (accion === 'mayoristas') {
    const { data, error } = await db.from('mayoristas').select('*').eq('local_id', local.id).order('razon_social')
    if (error) throw error
    return responder({ ok: true, mayoristas: (data ?? []).map(({ clave_hash: _c, ...m }) => ({ ...m, estado: estadoMayorista({ ...m, clave_hash: _c }) })) })
  }

  if (accion === 'mayorista_guardar') {
    const m = (cuerpo?.mayorista ?? {}) as Record<string, unknown>
    const cuit = String(m.cuit ?? '').replace(/\D/g, '')
    const razon = texto(m.razon_social, 120)
    if (cuit.length !== 11 || !razon) return fallo('datos_invalidos')
    const fila: Record<string, unknown> = {
      local_id: local.id, cuit, razon_social: razon, cliente_uid: texto(m.cliente_uid, 64), contacto_nombre: texto(m.contacto_nombre, 80),
      whatsapp: String(m.whatsapp ?? '').replace(/\D/g, '').slice(0, 15) || null, email: texto(m.email, 120),
      lista_uid: texto(m.lista_uid, 64), minimo_tipo: m.minimo_tipo === 'monto' || m.minimo_tipo === 'unidades' ? m.minimo_tipo : null,
      minimo_valor: m.minimo_valor == null ? null : Math.max(0, Number(m.minimo_valor) || 0),
    }
    const q = id ? db.from('mayoristas').update(fila).eq('id', id).eq('local_id', local.id) : db.from('mayoristas').insert(fila)
    const { data, error } = await q.select('id').single()
    if (error) { if (error.code === '23505') return fallo('cuit_repetido'); throw error }
    return responder({ ok: true, id: data.id })
  }

  if (accion === 'mayorista_clave') {
    if (!id) return fallo('datos_invalidos')
    const clave = nuevaClave()
    const { data, error } = await db.from('mayoristas').update({ clave_hash: bcrypt.hashSync(clave, 10), clave_creada_en: new Date().toISOString(), fallos: 0, bloqueado_hasta: null, activo: true })
      .eq('id', id).eq('local_id', local.id).select('id')
    if (error) throw error
    if (!data?.length) return fallo('no_encontrado')
    await db.from('mayorista_sesiones').delete().eq('mayorista_id', id)
    return responder({ ok: true, clave })
  }

  if (accion === 'mayorista_baja' || accion === 'mayorista_desbloquear') {
    if (!id) return fallo('datos_invalidos')
    const cambio = accion === 'mayorista_baja' ? { activo: false } : { fallos: 0, bloqueado_hasta: null }
    const { data, error } = await db.from('mayoristas').update(cambio).eq('id', id).eq('local_id', local.id).select('id')
    if (error) throw error
    if (!data?.length) return fallo('no_encontrado')
    if (accion === 'mayorista_baja') await db.from('mayorista_sesiones').delete().eq('mayorista_id', id)
    return responder({ ok: true })
  }

  if (accion === 'estadisticas') {
    const desde = texto(cuerpo?.desde, 10), hasta = texto(cuerpo?.hasta, 10)
    if (!desde || !hasta || !/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return fallo('datos_invalidos')
    const { data, error } = await db.from('online_estadisticas').select('fecha, tipo, ref, cantidad').eq('local_id', local.id).gte('fecha', desde).lte('fecha', hasta).limit(5000)
    if (error) throw error
    return responder({ ok: true, filas: data ?? [] })
  }

  if (accion === 'avisame') {
    const { data, error } = await db.from('avisame').select('id, producto_uid, variante_uid, contacto, creado_en').eq('local_id', local.id).is('avisado_en', null).order('creado_en').limit(1000)
    if (error) throw error
    return responder({ ok: true, avisame: data ?? [] })
  }
  if (accion === 'avisame_marcar') {
    const ids = Array.isArray(cuerpo?.ids) ? (cuerpo.ids as unknown[]).map(Number).filter(Number.isInteger).slice(0, 500) : []
    if (!ids.length) return fallo('datos_invalidos')
    await db.from('avisame').update({ avisado_en: new Date().toISOString() }).eq('local_id', local.id).in('id', ids)
    return responder({ ok: true })
  }

  return fallo('datos_invalidos')
})
