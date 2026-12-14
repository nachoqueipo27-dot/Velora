// Carta online: lo que usa Velora en la PC (token de licencia + id_equipo, como reservas-pc y catalogo-pc).
// POST { token, id_equipo, accion, ... } →
//   estado → configuración, link y el canal del timbre ("carta:<canal>", evento "cambio", sin datos)
//   guardar { carta_activa?, carta_config?, carta_portada_url? }
//   publicar { mod_grupos?, mod_opciones? }  (categorías y platos van por catalogo-pc publicar, con en_carta)
//   agotados { productos, opciones }          → lo agotado ahora (reemplaza la lista)
//   plano { salones, mesas }                  → { mesas: [{ uid, qr, url }] } · error mesa_abierta si se saca una abierta
//   mesas                                     → mesas con su QR, link y sesión
//   mesa_abrir { mesa_uid, personas?, mozo_uid?, mozo? } (también asigna el mozo a una abierta desde el QR)
//   mesa_cerrar { mesa_uid, venta_uid? }
//   traer { cursor }                          → sesiones, rondas (con platos), avisos y pagos que cambiaron
//   ronda_confirmar { id } · ronda_cambiar { id, items: [{ id, cantidad }], mensaje? } · ronda_rechazar { id, motivo }
//   ronda_servida { id } · aviso { id, estado, a_quien? } · pago { id, estado: pagado|cancelado }
//   comanda_listo { id } · comanda_servida { id }   (una comanda = una ronda en una estación)
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { verificarEquipo } from '../_shared/equipo.ts'
import { SITIO_CARTA, configCarta, localCartaPorId, marcarSiPagada, resolverPagosMesa } from '../_shared/carta.ts'

type DB = ReturnType<typeof clienteServicio>
type Error = 'datos_invalidos' | 'no_encontrado' | 'demasiado' | 'sin_direccion' | 'mesa_abierta' | 'no_disponible'
const ESTADO: Record<Error, number> = { datos_invalidos: 400, no_encontrado: 404, demasiado: 413, sin_direccion: 409, mesa_abierta: 409, no_disponible: 409 }
const fallo = (e: Error, extra: Record<string, unknown> = {}) => responder({ ok: false, error: e, ...extra }, ESTADO[e])
const UID = /^[A-Za-z0-9_.:-]{1,64}$/
const CAMPOS = 'id, licencia_id, slug, nombre, nombre_publico, logo_url, portada_url, carta_portada_url, color, carta_activa, carta_config, carta_canal'
const LOTE = 200

async function localDeLaPc(db: DB, licenciaId: number, dispositivoId: number) {
  const { data: d } = await db.from('dispositivos').select('local_id').eq('id', dispositivoId).maybeSingle()
  if (d?.local_id) {
    const { data } = await db.from('locales').select(CAMPOS).eq('id', d.local_id).maybeSingle()
    if (data) return data
  }
  const { data: ls, error } = await db.from('locales').select(CAMPOS).eq('licencia_id', licenciaId).is('archivado_en', null).order('creado_en').limit(1)
  if (error) throw error
  if (ls?.length) return ls[0]
  const { data: nuevo, error: e2 } = await db.from('locales').insert({ licencia_id: licenciaId, nombre: 'Mi local' }).select(CAMPOS).single()
  if (e2) throw e2
  return nuevo
}

function urlPropia(v: unknown, localId: string): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const base = `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/locales-publico/${localId}/`
  return typeof v === 'string' && v.startsWith(base) && v.length < 400 ? v : undefined
}
const lista = (v: unknown, max: number) => Array.isArray(v) && v.length <= max ? v as Record<string, unknown>[] : null
const n = (v: unknown) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : NaN)

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const e = await verificarEquipo(db, cuerpo)
  if (e instanceof Response) return e
  const accion = texto(cuerpo?.accion, 24)
  const local = await localDeLaPc(db, e.licenciaId, e.dispositivoId)
  const urlMesa = (qr: string) => local.slug ? `${SITIO_CARTA}/${local.slug}/m/${qr}` : null

  if (accion === 'estado') {
    const { carta_canal, ...resto } = local
    return responder({ ok: true, local: { ...resto, carta_config: configCarta(local.carta_config), url: local.slug ? `${SITIO_CARTA}/${local.slug}` : null },
      timbre: { canal: 'carta:' + carta_canal, evento: 'cambio' } })
  }

  if (accion === 'guardar') {
    const cambio: Record<string, unknown> = {}
    if (typeof cuerpo?.carta_activa === 'boolean') cambio.carta_activa = cuerpo.carta_activa
    if (cuerpo?.carta_config && typeof cuerpo.carta_config === 'object') cambio.carta_config = configCarta(cuerpo.carta_config)
    const portada = urlPropia(cuerpo?.carta_portada_url, local.id)
    if (cuerpo?.carta_portada_url !== undefined && portada === undefined) return fallo('datos_invalidos', { campo: 'carta_portada_url' })
    if (portada !== undefined) cambio.carta_portada_url = portada
    if (cambio.carta_activa && !local.slug) return fallo('sin_direccion')
    if (!Object.keys(cambio).length) return fallo('datos_invalidos')
    const { data, error } = await db.from('locales').update(cambio).eq('id', local.id).select(CAMPOS).single()
    if (error) throw error
    const { carta_canal: _c, ...resto } = data
    return responder({ ok: true, local: resto })
  }

  if (accion === 'publicar') {
    const datos: Record<string, unknown> = {}
    const g = cuerpo?.mod_grupos, o = cuerpo?.mod_opciones
    if (g !== undefined) {
      const l = lista(g, 500)
      if (!l) return fallo('demasiado')
      if (l.some(x => !UID.test(String(x?.uid)) || !texto(x?.nombre, 60) || !['elegir', 'agregar', 'sacar', undefined].includes(x?.tipo as string)
        || !Number.isInteger(x?.minimo ?? 0) || !Number.isInteger(x?.maximo ?? 1))) return fallo('datos_invalidos')
      datos.mod_grupos = l
    }
    if (o !== undefined) {
      const l = lista(o, 3000)
      if (!l) return fallo('demasiado')
      if (l.some(x => !UID.test(String(x?.uid)) || !UID.test(String(x?.grupo_uid)) || !texto(x?.nombre, 60) || !Number.isInteger(x?.precio ?? 0))) return fallo('datos_invalidos')
      datos.mod_opciones = l
    }
    if (!Object.keys(datos).length) return fallo('datos_invalidos')
    const { error } = await db.rpc('online_publicar_carta', { p_local: local.id, p_datos: datos })
    if (error) throw error
    return responder({ ok: true })
  }

  if (accion === 'agotados') {
    const p = lista(cuerpo?.productos ?? [], 5000), o = lista(cuerpo?.opciones ?? [], 5000)
    if (!p || !o) return fallo('datos_invalidos')
    const { error } = await db.rpc('online_agotados', { p_local: local.id, p_productos: p.map(String), p_opciones: o.map(String) })
    if (error) throw error
    return responder({ ok: true })
  }

  if (accion === 'plano') {
    const salones = lista(cuerpo?.salones, 30), mesas = lista(cuerpo?.mesas, 500)
    if (!salones || !mesas) return fallo('datos_invalidos')
    if (salones.some(s => !UID.test(String(s?.uid)) || !texto(s?.nombre, 40))) return fallo('datos_invalidos', { campo: 'salones' })
    const nums = new Set<string>()
    for (const m of mesas) {
      if (!UID.test(String(m?.uid)) || !texto(String(m?.numero ?? ''), 10)) return fallo('datos_invalidos', { campo: 'mesas' })
      if (['x', 'y', 'w', 'h', 'rot', 'personas'].some(k => Number.isNaN(n(m[k])))) return fallo('datos_invalidos', { campo: 'mesas' })
      const k = `${m.salon_uid ?? ''}|${String(m.numero).trim()}`
      if (nums.has(k)) return fallo('datos_invalidos', { campo: 'numero_repetido', numero: m.numero })
      nums.add(k)
    }
    const { data, error } = await db.rpc('carta_publicar_plano', { p_local: local.id, p_salones: salones, p_mesas: mesas.map(m => ({ ...m, numero: String(m.numero).trim() })) })
    if (error) throw error
    if (Array.isArray(data) && data.length) return fallo('mesa_abierta', { mesas: data })
    const { data: ms } = await db.from('mesas').select('uid, qr').eq('local_id', local.id).eq('baja', false)
    return responder({ ok: true, mesas: (ms ?? []).map(m => ({ uid: m.uid, qr: m.qr, url: urlMesa(m.qr) })) })
  }

  if (accion === 'mesas') {
    const [{ data: ms }, { data: ss }, { data: sal }] = await Promise.all([
      db.from('mesas').select('id, uid, qr, salon_uid, numero, personas, forma, x, y, w, h, rot').eq('local_id', local.id).eq('baja', false),
      db.from('mesa_sesiones').select('id, mesa_id, estado, abierta_por, personas, mozo_uid, mozo, abierta_en').eq('local_id', local.id).neq('estado', 'cerrada'),
      db.from('salones').select('uid, nombre, orden, ancho, alto, lugares').eq('local_id', local.id).order('orden'),
    ])
    const porMesa = new Map((ss ?? []).map(s => [s.mesa_id, s]))
    return responder({ ok: true, salones: sal ?? [],
      mesas: (ms ?? []).map(({ id, ...m }) => ({ ...m, url: urlMesa(m.qr), sesion: porMesa.get(id) ?? null })) })
  }

  const mesaPorUid = async (uid: unknown) => {
    const u = texto(uid, 64)
    if (!u) return null
    const { data } = await db.from('mesas').select('id, uid, numero').eq('local_id', local.id).eq('uid', u).eq('baja', false).maybeSingle()
    return data
  }

  if (accion === 'mesa_abrir') {
    const mesa = await mesaPorUid(cuerpo?.mesa_uid)
    if (!mesa) return fallo('no_encontrado')
    const personas = cuerpo?.personas == null ? null : Math.floor(Number(cuerpo.personas))
    if (personas !== null && (!Number.isInteger(personas) || personas < 1 || personas > 60)) return fallo('datos_invalidos')
    const datos = { ...(personas ? { personas } : {}), mozo_uid: texto(cuerpo?.mozo_uid, 64), mozo: texto(cuerpo?.mozo, 40) }
    const { data: ya } = await db.from('mesa_sesiones').select('id').eq('mesa_id', mesa.id).neq('estado', 'cerrada').maybeSingle()
    if (ya) {
      await db.from('mesa_sesiones').update(datos).eq('id', ya.id)
      return responder({ ok: true, sesion: ya.id })
    }
    const { data, error } = await db.from('mesa_sesiones').insert({ local_id: local.id, mesa_id: mesa.id, abierta_por: 'pc', ...datos }).select('id').single()
    if (error) throw error
    return responder({ ok: true, sesion: data.id })
  }

  if (accion === 'mesa_cerrar') {
    const mesa = await mesaPorUid(cuerpo?.mesa_uid)
    if (!mesa) return fallo('no_encontrado')
    const { data } = await db.from('mesa_sesiones').update({ estado: 'cerrada', cerrada_en: new Date().toISOString(), venta_uid: texto(cuerpo?.venta_uid, 64) })
      .eq('mesa_id', mesa.id).neq('estado', 'cerrada').select('id')
    if (data?.length) {
      await db.from('mesa_pagos').update({ estado: 'cancelado' }).eq('sesion_id', data[0].id).eq('estado', 'pendiente')
      await db.from('mesa_avisos').update({ estado: 'atendido', atendido_en: new Date().toISOString() }).eq('sesion_id', data[0].id).in('estado', ['nuevo', 'avisado', 'mas_tarde'])
    }
    return responder({ ok: true, cerrada: !!data?.length })
  }

  if (accion === 'traer') {
    // Mercado Pago de las mesas con pagos pendientes, y limpieza: sesiones cerradas hace más de 30 días.
    const { data: pend } = await db.from('mesa_pagos').select('sesion_id').eq('local_id', local.id).eq('estado', 'pendiente').eq('medio', 'mp').limit(20)
    const lc = await localCartaPorId(db, local.id)
    if (lc) {
      for (const sid of new Set((pend ?? []).map(p => p.sesion_id))) {
        const { data: s } = await db.from('mesa_sesiones').select('id, mesa_id, estado').eq('id', sid).maybeSingle()
        if (s && s.estado !== 'cerrada') await resolverPagosMesa(db, lc, s)
      }
    }
    await db.from('mesa_sesiones').delete().eq('local_id', local.id).eq('estado', 'cerrada').lt('cerrada_en', new Date(Date.now() - 30 * 86_400_000).toISOString())

    const cursor = Math.max(0, Math.floor(Number(cuerpo?.cursor) || 0))
    const [ss, rs, av, pg, cm] = await Promise.all([
      db.from('mesa_sesiones').select('id, mesa_id, estado, abierta_por, personas, mozo_uid, mozo, observaciones, venta_uid, abierta_en, cerrada_en, cambio, mesas(uid, numero, salon_uid), mesa_comensales(id, nombre)')
        .eq('local_id', local.id).gt('cambio', cursor).order('cambio').limit(LOTE),
      db.from('mesa_rondas').select('id, sesion_id, numero, estado, observaciones, mensaje, motivo, enviada_en, confirmada_en, servida_en, cambio, mesa_items(id, comensal_id, producto_uid, nombre, opciones, observacion, sector, cantidad, pedida, precio, total)')
        .eq('local_id', local.id).gt('cambio', cursor).neq('estado', 'abierta').order('cambio').limit(LOTE),
      db.from('mesa_avisos').select('id, mesa_id, sesion_id, comensal_id, tipo, motivo, estado, a_quien, creado_en, atendido_en, cambio, mesas(uid, numero, salon_uid)')
        .eq('local_id', local.id).gt('cambio', cursor).order('cambio').limit(LOTE),
      db.from('mesa_pagos').select('id, sesion_id, comensal_id, nombre, modo, partes, monto, propina, total, medio, estado, mp_payment_id, creado_en, pagado_en, cambio')
        .eq('local_id', local.id).gt('cambio', cursor).order('cambio').limit(LOTE),
      db.from('mesa_comandas').select('id, sesion_id, ronda_id, estacion, estado, pedida_en, en_estacion_desde, listo_en, servido_en, cambio')
        .eq('local_id', local.id).gt('cambio', cursor).order('cambio').limit(LOTE),
    ])
    for (const r of [ss, rs, av, pg, cm]) if (r.error) throw r.error
    // Si alguna lista llegó llena, el cursor nuevo es el menor de sus últimos, y se recorta el resto hasta ahí.
    const llenas = [ss.data!, rs.data!, av.data!, pg.data!, cm.data!].filter(l => l.length === LOTE)
    const tope = llenas.length ? Math.min(...llenas.map(l => Number(l[l.length - 1].cambio))) : Infinity
    const hasta = <T extends { cambio: unknown }>(l: T[]) => l.filter(x => Number(x.cambio) <= tope).map(x => ({ ...x, cambio: Number(x.cambio) }))
    const todos = [...hasta(ss.data!), ...hasta(rs.data!), ...hasta(av.data!), ...hasta(pg.data!), ...hasta(cm.data!)]
    // Las rondas abiertas no viajan (todavía se están armando), pero su cambio también mueve el cursor.
    const { data: ab } = await db.from('mesa_rondas').select('cambio').eq('local_id', local.id).gt('cambio', cursor).eq('estado', 'abierta').order('cambio', { ascending: false }).limit(1)
    const maxAbierta = ab?.length ? Number(ab[0].cambio) : 0
    const cursor_nuevo = Math.max(cursor, ...todos.map(x => x.cambio), Number.isFinite(tope) ? 0 : maxAbierta)
    return responder({
      ok: true, ahora: new Date().toISOString(), cursor_nuevo, hay_mas: llenas.length > 0,
      sesiones: hasta(ss.data!), rondas: hasta(rs.data!), avisos: hasta(av.data!), pagos: hasta(pg.data!), comandas: hasta(cm.data!),
    })
  }

  const id = texto(cuerpo?.id, 40)
  const rondaDelLocal = async () => {
    if (!id) return null
    const { data } = await db.from('mesa_rondas').select('id, estado, sesion_id').eq('id', id).eq('local_id', local.id).maybeSingle()
    return data
  }

  if (accion === 'ronda_confirmar' || accion === 'ronda_servida') {
    const r = await rondaDelLocal()
    if (!r) return fallo('no_encontrado')
    const ahora = new Date().toISOString()
    const [de, a, campo] = accion === 'ronda_confirmar' ? ['enviada', 'en_cocina', 'confirmada_en'] : ['en_cocina', 'servida', 'servida_en']
    const { data } = await db.from('mesa_rondas').update({ estado: a, [campo]: ahora }).eq('id', r.id).eq('estado', de).select('id')
    return data?.length ? responder({ ok: true }) : fallo('no_disponible', { estado: r.estado })
  }

  if (accion === 'ronda_cambiar') {
    const r = await rondaDelLocal()
    if (!r) return fallo('no_encontrado')
    if (r.estado !== 'enviada' && r.estado !== 'en_cocina') return fallo('no_disponible', { estado: r.estado })
    const items = lista(cuerpo?.items, 300)
    if (!items || !items.length) return fallo('datos_invalidos')
    const { data: actuales } = await db.from('mesa_items').select('id, cantidad, pedida, precio').eq('ronda_id', r.id)
    const porId = new Map((actuales ?? []).map(i => [Number(i.id), i]))
    for (const x of items) {
      const it = porId.get(Number(x?.id)), q = Math.floor(Number(x?.cantidad))
      if (!it || !Number.isInteger(q) || q < 0 || q > 99) return fallo('datos_invalidos')
      if (q === Number(it.cantidad)) continue
      await db.from('mesa_items').update({ cantidad: q, total: Number(it.precio) * q, pedida: it.pedida ?? it.cantidad }).eq('id', it.id)
    }
    const ahora = new Date().toISOString()
    await db.from('mesa_rondas').update({ mensaje: texto(cuerpo?.mensaje, 200), ...(r.estado === 'enviada' ? { estado: 'en_cocina', confirmada_en: ahora } : {}) }).eq('id', r.id)
    await db.rpc('comandas_sincronizar', { p_ronda: r.id })     // una estación que quedó sin platos se va
    return responder({ ok: true })
  }

  if (accion === 'ronda_rechazar') {
    const r = await rondaDelLocal()
    if (!r) return fallo('no_encontrado')
    const motivo = texto(cuerpo?.motivo, 200)
    if (!motivo) return fallo('datos_invalidos')
    const { data } = await db.from('mesa_rondas').update({ estado: 'rechazada', motivo }).eq('id', r.id).eq('estado', 'enviada').select('id')
    return data?.length ? responder({ ok: true }) : fallo('no_disponible', { estado: r.estado })
  }

  if (accion === 'comanda_listo' || accion === 'comanda_servida') {
    if (!id) return fallo('datos_invalidos')
    const ahora = new Date().toISOString()
    const { data: c } = await db.from('mesa_comandas').select('id, estado, listo_en').eq('id', id).eq('local_id', local.id).maybeSingle()
    if (!c) return fallo('no_encontrado')
    const listo = accion === 'comanda_listo'
    const desde = listo ? ['en_estacion'] : ['en_estacion', 'listo']
    if (!desde.includes(c.estado)) return fallo('no_disponible', { estado: c.estado })
    const { data } = await db.from('mesa_comandas').update(listo ? { estado: 'listo', listo_en: ahora } : { estado: 'servido', servido_en: ahora, listo_en: c.listo_en ?? ahora })
      .eq('id', c.id).in('estado', desde).select('id')
    return data?.length ? responder({ ok: true }) : fallo('no_disponible')
  }

  if (accion === 'aviso') {
    const avisoId = Number(cuerpo?.id)
    const estado = texto(cuerpo?.estado, 12)
    if (!Number.isInteger(avisoId) || !estado || !['avisado', 'atendido', 'mas_tarde'].includes(estado)) return fallo('datos_invalidos')
    const { data } = await db.from('mesa_avisos').update({ estado, a_quien: texto(cuerpo?.a_quien, 40), ...(estado === 'atendido' ? { atendido_en: new Date().toISOString() } : {}) })
      .eq('id', avisoId).eq('local_id', local.id).select('id')
    return data?.length ? responder({ ok: true }) : fallo('no_encontrado')
  }

  if (accion === 'pago') {
    const estado = texto(cuerpo?.estado, 10)
    if (!id || !estado || !['pagado', 'cancelado'].includes(estado)) return fallo('datos_invalidos')
    const { data } = await db.from('mesa_pagos').update({ estado, ...(estado === 'pagado' ? { pagado_en: new Date().toISOString() } : {}) })
      .eq('id', id).eq('local_id', local.id).eq('estado', 'pendiente').select('sesion_id')
    if (!data?.length) return fallo('no_disponible')
    if (estado === 'pagado') {
      const lc = await localCartaPorId(db, local.id)
      const { data: s } = await db.from('mesa_sesiones').select('id, mesa_id, estado').eq('id', data[0].sesion_id).maybeSingle()
      if (lc && s) await marcarSiPagada(db, lc, s)
    }
    return responder({ ok: true })
  }

  return fallo('datos_invalidos')
})
