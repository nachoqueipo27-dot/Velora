// Carta online: lo que usa carta.velorasistema.com.ar (sin login, con la clave pública).
// Con la dirección del local:
//   local { slug }                           → ficha, configuración pública, categorías, platos y modificadores
//   mesa { slug, qr, comensal? }             → la mesa, su sesión, quiénes están, rondas y cuenta (con comensal, lo propio)
//   unirse { slug, qr, nombre, personas? }   → { comensal } (abre la mesa libre si el local lo permite)
//   llegamos { slug, qr }                    → avisa al mozo que llegaron a una mesa libre
//   llevar { slug, items, nombre, whatsapp, observaciones? } → pedido para llevar, pago con Mercado Pago
// Con el comensal (token que guarda el celular):
//   agregar { comensal, plato, opciones?, observacion?, cantidad? } · cambiar { comensal, item, cantidad?, observacion? }
//   otra_igual { comensal, item } · observacion_mesa { comensal, texto } · enviar { comensal }
//   llamar { comensal, motivo } · pedir_cuenta { comensal }
//   pagar { comensal, modo, partes?, monto?, propina_pct?, propina_monto?, medio } → { pago_url? }
import { clienteServicio, ipDe, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { crearLinkPago, hashToken, linkPendiente, nuevoToken } from '../_shared/catalogo.ts'
import {
  type Division, type LocalCarta, type Plato, SITIO_CARTA, abiertoAhora, configCarta, cuentaMesa, estadoHorario, fichaCarta, horarios,
  localCartaPorId, localCartaPorSlug, modificadores, precioPlato, resolverPagosMesa,
} from '../_shared/carta.ts'

type Error = 'datos_invalidos' | 'no_encontrado' | 'demasiados_intentos' | 'no_disponible' | 'mesa_libre' | 'mesa_cerrada'
  | 'agotado' | 'opciones' | 'fuera_de_horario' | 'vacio' | 'mp_error' | 'comensal'
const ESTADO: Record<Error, number> = {
  datos_invalidos: 400, no_encontrado: 404, demasiados_intentos: 429, no_disponible: 409, mesa_libre: 409, mesa_cerrada: 409,
  agotado: 409, opciones: 400, fuera_de_horario: 409, vacio: 409, mp_error: 502, comensal: 401,
}
const fallo = (e: Error, extra: Record<string, unknown> = {}) => responder({ ok: false, error: e, ...extra }, ESTADO[e])
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const QR = /^[0-9A-F]{10}$/
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/
const SAL = 'velora-comensal:'
type DB = ReturnType<typeof clienteServicio>
type Sesion = { id: string; local_id: string; mesa_id: string; estado: string; abierta_por: string; personas: number | null; mozo: string | null; observaciones: string | null; canal: string; abierta_en: string }
const CAMPOS_SESION = 'id, local_id, mesa_id, estado, abierta_por, personas, mozo, observaciones, canal, abierta_en'

const desde = (min: number) => new Date(Date.now() - min * 60_000).toISOString()

async function mesaPorQr(db: DB, local: LocalCarta, qr: unknown) {
  const q = texto(qr, 12)?.toUpperCase()
  if (!q || !QR.test(q)) return null
  const { data } = await db.from('mesas').select('id, uid, numero, salon_uid, personas, baja, local_id').eq('qr', q).maybeSingle()
  if (!data || data.baja || data.local_id !== local.id) return null
  const { data: s } = await db.from('salones').select('nombre').eq('local_id', local.id).eq('uid', data.salon_uid ?? '').maybeSingle()
  return { ...data, salon: s?.nombre ?? null }
}
async function sesionAbierta(db: DB, mesaId: string): Promise<Sesion | null> {
  const { data } = await db.from('mesa_sesiones').select(CAMPOS_SESION).eq('mesa_id', mesaId).neq('estado', 'cerrada').maybeSingle()
  return data as Sesion | null
}

/** El comensal por su token, con su sesión, su mesa y el local. */
async function comensalDe(db: DB, token: unknown) {
  if (typeof token !== 'string' || !TOKEN.test(token)) return null
  const { data: c } = await db.from('mesa_comensales').select('id, nombre, sesion_id').eq('token_hash', await hashToken(token, SAL)).maybeSingle()
  if (!c) return null
  const { data: s } = await db.from('mesa_sesiones').select(CAMPOS_SESION).eq('id', c.sesion_id).maybeSingle()
  if (!s) return null
  const local = await localCartaPorId(db, s.local_id)
  if (!local) return null
  return { comensal: { id: c.id as string, nombre: c.nombre as string }, sesion: s as Sesion, local }
}

async function platoPorUid(db: DB, localId: string, uid: unknown): Promise<Plato | null> {
  const u = texto(uid, 64)
  if (!u) return null
  const { data } = await db.from('online_productos').select('uid, nombre, nombre_en, precio, categoria_uid, sector, grupos, agotado, en_carta')
    .eq('local_id', localId).eq('uid', u).eq('en_carta', true).maybeSingle()
  return data ? { ...data, precio: Number(data.precio) } as Plato : null
}

/** Un plato se puede pedir si su categoría está en horario (o no tiene horario). */
async function categoriaEnHorario(db: DB, localId: string, cat: string | null): Promise<boolean> {
  if (!cat) return true
  const { data } = await db.from('online_categorias').select('horario').eq('local_id', localId).eq('uid', cat).maybeSingle()
  return abiertoAhora(horarios(data?.horario))
}

/** Lo que ve la mesa: rondas con sus platos (de quién es cada cosa), avisos y la cuenta. */
async function vistaMesa(db: DB, local: LocalCarta, sesion: Sesion, yo: string | null) {
  const estaciones = new Map(configCarta(local.carta_config).estaciones.map(e => [e.uid, e.nombre]))
  const [{ data: cs }, { data: rs }, { data: av }, cuenta, { data: pagos }, { data: cms }] = await Promise.all([
    db.from('mesa_comensales').select('id, nombre, creado_en').eq('sesion_id', sesion.id).order('creado_en'),
    db.from('mesa_rondas').select('id, numero, estado, observaciones, mensaje, motivo, enviada_en, confirmada_en, servida_en, mesa_items(id, comensal_id, producto_uid, nombre, opciones, observacion, sector, cantidad, pedida, precio, total)')
      .eq('sesion_id', sesion.id).order('numero'),
    db.from('mesa_avisos').select('tipo, estado, creado_en').eq('sesion_id', sesion.id).in('tipo', ['mozo', 'cuenta', 'pagar_en_mesa']).order('creado_en', { ascending: false }).limit(5),
    cuentaMesa(db, sesion.id),
    db.from('mesa_pagos').select('id, comensal_id, nombre, modo, monto, propina, total, medio, estado, mp_ref, vence, creado_en').eq('sesion_id', sesion.id).neq('estado', 'cancelado').order('creado_en'),
    db.from('mesa_comandas').select('ronda_id, estacion, estado, pedida_en, en_estacion_desde, listo_en, servido_en').eq('sesion_id', sesion.id).neq('estado', 'rechazada'),
  ])
  const nombres = new Map((cs ?? []).map(c => [c.id, c.nombre]))
  const ultimo = (t: string) => (av ?? []).find(a => a.tipo === t) ?? null
  const mozo = ultimo('mozo')
  let mi_pago_url: string | null = null
  const miPend = (pagos ?? []).find(p => p.comensal_id === yo && p.estado === 'pendiente' && p.medio === 'mp' && p.mp_ref && (!p.vence || Date.parse(p.vence) > Date.now()))
  if (miPend) mi_pago_url = await linkPendiente(db, local.licencia_id, miPend.mp_ref!).catch(() => null)
  return {
    sesion: { estado: sesion.estado, personas: sesion.personas, mozo: sesion.mozo, observaciones: sesion.observaciones, abierta_en: sesion.abierta_en },
    comensales: (cs ?? []).map(c => ({ id: c.id, nombre: c.nombre, yo: c.id === yo })),
    rondas: (rs ?? []).map(r => ({
      numero: r.numero, estado: r.estado, observaciones: r.observaciones, mensaje: r.mensaje, motivo: r.motivo,
      enviada_en: r.enviada_en, confirmada_en: r.confirmada_en, servida_en: r.servida_en,
      comandas: (cms ?? []).filter(c => c.ronda_id === r.id).map(({ ronda_id: _r, ...c }) => ({ ...c, nombre: estaciones.get(c.estacion) ?? c.estacion })),
      items: ((r.mesa_items ?? []) as Record<string, unknown>[]).sort((a, b) => Number(a.id) - Number(b.id)).map(i => ({
        id: Number(i.id), plato: i.producto_uid, nombre: i.nombre, opciones: i.opciones, observacion: i.observacion,
        estacion: (i.sector as string | null) || 'cocina',
        cantidad: Number(i.cantidad), pedida: i.pedida == null ? null : Number(i.pedida), precio: Number(i.precio), total: Number(i.total),
        de: i.comensal_id ? nombres.get(i.comensal_id as string) ?? 'Alguien' : 'La mesa', mio: !!yo && i.comensal_id === yo,
      })),
    })),
    mozo_llamado: mozo && Date.parse(mozo.creado_en) > Date.now() - 30 * 60_000 ? { estado: mozo.estado, en: mozo.creado_en } : null,
    cuenta_pedida: !!ultimo('cuenta'),
    cuenta: {
      total: cuenta.total, pagado: cuenta.pagado, en_proceso: cuenta.en_proceso, falta: cuenta.falta,
      por_persona: cuenta.por_persona.map(p => ({ ...p, yo: !!yo && p.comensal_id === yo })),
      items: cuenta.items.map(i => ({ ...i, de: i.comensal_id ? nombres.get(i.comensal_id) ?? 'Alguien' : 'La mesa', mio: !!yo && i.comensal_id === yo })),
      pagos: (pagos ?? []).map(p => ({ nombre: p.nombre, modo: p.modo, monto: Number(p.monto), propina: Number(p.propina), medio: p.medio, estado: p.estado, mio: !!yo && p.comensal_id === yo })),
      mi_pago_url,
    },
  }
}

async function avisar(db: DB, local: LocalCarta, mesaId: string, sesionId: string | null, comensalId: string | null, tipo: string, motivo: string | null = null) {
  const { error } = await db.from('mesa_avisos').insert({ local_id: local.id, mesa_id: mesaId, sesion_id: sesionId, comensal_id: comensalId, tipo, motivo })
  if (error) throw error
}

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  if (!cuerpo) return fallo('datos_invalidos')
  const accion = texto(cuerpo.accion, 24)
  const ip = ipDe(req)

  // ── Acciones del comensal (con su token) ──
  if (cuerpo.comensal !== undefined && accion !== 'mesa') {
    const ctx = await comensalDe(db, cuerpo.comensal)
    if (!ctx) return fallo('comensal')
    const { comensal, sesion, local } = ctx
    const cfg = configCarta(local.carta_config)
    if (sesion.estado === 'cerrada') return fallo('mesa_cerrada')
    const pedidosAbiertos = cfg.pedidos.activo && abiertoAhora(cfg.horarios)

    if (accion === 'agregar' || accion === 'cambiar' || accion === 'otra_igual' || accion === 'enviar' || accion === 'observacion_mesa') {
      if (!cfg.pedidos.activo) return fallo('no_disponible')
      if (!pedidosAbiertos) return fallo('fuera_de_horario')
      if (sesion.estado !== 'abierta') return fallo('no_disponible')
    }

    if (accion === 'agregar' || accion === 'otra_igual') {
      let plato: Plato | null, opcionesIds: unknown, observacion: string | null, cantidad: number
      if (accion === 'otra_igual') {
        if (!cfg.pedidos.otra_igual) return fallo('no_disponible')
        const itemId = Number(cuerpo.item)
        if (!Number.isInteger(itemId)) return fallo('datos_invalidos')
        const { data: it } = await db.from('mesa_items').select('producto_uid, opciones, observacion, sesion_id').eq('id', itemId).maybeSingle()
        if (!it || it.sesion_id !== sesion.id) return fallo('no_encontrado')
        plato = await platoPorUid(db, local.id, it.producto_uid)
        if (!plato) return fallo('agotado')
        // vuelve a validar las mismas opciones por nombre (pueden haber cambiado de precio o agotarse)
        const { grupos, opciones } = await modificadores(db, local.id, plato.grupos)
        const elegidas = (it.opciones ?? []) as { nombre: string; grupo: string }[]
        opcionesIds = elegidas.map(e => opciones.find(o => o.nombre === e.nombre && grupos.find(g => g.uid === o.grupo_uid)?.nombre === e.grupo)?.uid ?? '?')
        observacion = it.observacion
        cantidad = 1
      } else {
        plato = await platoPorUid(db, local.id, cuerpo.plato)
        if (!plato) return fallo('no_encontrado')
        opcionesIds = cuerpo.opciones
        observacion = cfg.pedidos.observaciones ? texto(cuerpo.observacion, 140) : null
        cantidad = Math.floor(Number(cuerpo.cantidad ?? 1))
        if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 30) return fallo('datos_invalidos')
      }
      if (!(await categoriaEnHorario(db, local.id, plato.categoria_uid))) return fallo('fuera_de_horario')
      const pr = await precioPlato(db, local.id, plato, opcionesIds)
      if (!pr.ok) return pr.error === 'agotado' ? fallo('agotado') : fallo('opciones', pr.falta ? { falta: pr.falta } : {})
      const { count } = await db.from('mesa_items').select('id', { count: 'exact', head: true }).eq('sesion_id', sesion.id)
      if ((count ?? 0) >= 300) return fallo('demasiados_intentos')
      const { data: rondaId, error: e1 } = await db.rpc('mesa_ronda_abierta', { p_sesion: sesion.id })
      if (e1) throw e1
      const { data: nuevo, error } = await db.from('mesa_items').insert({
        ronda_id: rondaId, sesion_id: sesion.id, comensal_id: comensal.id, producto_uid: plato.uid, nombre: plato.nombre,
        opciones: pr.opciones, observacion, sector: plato.sector, cantidad, precio: pr.precio, total: pr.precio * cantidad,
      }).select('id').single()
      if (error) throw error
      return responder({ ok: true, item: nuevo.id, precio: pr.precio })
    }

    if (accion === 'cambiar') {
      const itemId = Number(cuerpo.item)
      if (!Number.isInteger(itemId)) return fallo('datos_invalidos')
      const { data: it } = await db.from('mesa_items').select('id, precio, comensal_id, sesion_id, mesa_rondas(estado)').eq('id', itemId).maybeSingle()
      const ronda = it?.mesa_rondas as unknown as { estado: string } | null
      if (!it || it.sesion_id !== sesion.id) return fallo('no_encontrado')
      if (it.comensal_id !== comensal.id || ronda?.estado !== 'abierta') return fallo('no_disponible')   // lo de los demás no se cambia
      const cambio: Record<string, unknown> = {}
      if (cuerpo.cantidad !== undefined) {
        const q = Math.floor(Number(cuerpo.cantidad))
        if (!Number.isInteger(q) || q < 0 || q > 30) return fallo('datos_invalidos')
        if (q === 0) {
          await db.from('mesa_items').delete().eq('id', itemId)
          return responder({ ok: true })
        }
        cambio.cantidad = q
        cambio.total = Number(it.precio) * q
      }
      if (cuerpo.observacion !== undefined && cfg.pedidos.observaciones) cambio.observacion = texto(cuerpo.observacion, 140)
      if (!Object.keys(cambio).length) return fallo('datos_invalidos')
      await db.from('mesa_items').update(cambio).eq('id', itemId)
      return responder({ ok: true })
    }

    if (accion === 'observacion_mesa') {
      if (!cfg.pedidos.observaciones) return fallo('no_disponible')
      await db.from('mesa_sesiones').update({ observaciones: texto(cuerpo.texto, 300) }).eq('id', sesion.id)
      return responder({ ok: true })
    }

    if (accion === 'enviar') {
      const { data: r } = await db.from('mesa_rondas').select('id, numero, mesa_items(id, cantidad)').eq('sesion_id', sesion.id).eq('estado', 'abierta').maybeSingle()
      const items = (r?.mesa_items ?? []) as { id: number; cantidad: number }[]
      if (!r || !items.some(i => Number(i.cantidad) > 0)) return fallo('vacio')
      const ahora = new Date().toISOString()
      const directo = !cfg.pedidos.mozo_confirma
      const { data, error } = await db.from('mesa_rondas').update({
        estado: directo ? 'en_cocina' : 'enviada', enviada_en: ahora, ...(directo ? { confirmada_en: ahora } : {}),
        observaciones: sesion.observaciones,
      }).eq('id', r.id).eq('estado', 'abierta').select('id')
      if (error) throw error
      if (!data?.length) return fallo('no_disponible')
      if (sesion.observaciones) await db.from('mesa_sesiones').update({ observaciones: null }).eq('id', sesion.id)
      return responder({ ok: true, ronda: r.numero, estado: directo ? 'en_cocina' : 'enviada' })
    }

    if (accion === 'llamar') {
      if (!cfg.mozo.activo) return fallo('no_disponible')
      const motivo = texto(cuerpo.motivo, 40)
      if (!motivo || !cfg.mozo.motivos.includes(motivo)) return fallo('datos_invalidos')
      const { count } = await db.from('mesa_avisos').select('id', { count: 'exact', head: true })
        .eq('sesion_id', sesion.id).eq('tipo', 'mozo').eq('estado', 'nuevo').gte('creado_en', desde(2))
      if ((count ?? 0) > 0) return responder({ ok: true, repetido: true })     // ya está avisado
      await avisar(db, local, sesion.mesa_id, sesion.id, comensal.id, 'mozo', motivo)
      return responder({ ok: true })
    }

    if (accion === 'pedir_cuenta') {
      if (!cfg.cuenta.activa) return fallo('no_disponible')
      if (sesion.estado === 'abierta') {
        await db.from('mesa_sesiones').update({ estado: 'cuenta' }).eq('id', sesion.id).eq('estado', 'abierta')
        await avisar(db, local, sesion.mesa_id, sesion.id, comensal.id, 'cuenta')
      }
      return responder({ ok: true })
    }

    if (accion === 'pagar') {
      if (!cfg.cuenta.activa) return fallo('no_disponible')
      if (sesion.estado === 'pagada') return fallo('no_disponible')
      const modo = texto(cuerpo.modo, 10) as Division | null
      const medio = texto(cuerpo.medio, 5)
      if (!modo || !cfg.cuenta.modos[modo] || !medio || !['mp', 'mesa'].includes(medio) || !cfg.cuenta.pagos[medio as 'mp' | 'mesa']) return fallo('datos_invalidos')
      const { count: recientes } = await db.from('mesa_pagos').select('id', { count: 'exact', head: true }).eq('sesion_id', sesion.id).gte('creado_en', desde(10))
      if ((recientes ?? 0) >= 20) return fallo('demasiados_intentos')
      // cancela un pago propio pendiente (cambió de idea)
      await db.from('mesa_pagos').update({ estado: 'cancelado' }).eq('sesion_id', sesion.id).eq('comensal_id', comensal.id).eq('estado', 'pendiente')
      const c = await cuentaMesa(db, sesion.id)
      const libre = Math.max(0, c.falta - c.en_proceso)
      let monto = 0, partes: number | null = null
      if (modo === 'todo') monto = libre
      if (modo === 'iguales') {
        partes = Math.floor(Number(cuerpo.partes))
        if (!Number.isInteger(partes) || partes < 2 || partes > 30) return fallo('datos_invalidos')
        monto = Math.min(libre, Math.ceil(c.total / partes))
      }
      if (modo === 'lo_suyo') {
        const mio = c.por_persona.find(p => p.comensal_id === comensal.id)
        monto = Math.min(libre, Math.max(0, (mio?.total ?? 0) - (mio?.pagado ?? 0)))
      }
      if (modo === 'monto') {
        monto = Math.round(Number(cuerpo.monto))
        if (!Number.isInteger(monto) || monto <= 0) return fallo('datos_invalidos')
        if (monto > libre) return fallo('datos_invalidos', { campo: 'monto', maximo: libre })
      }
      if (monto <= 0) return fallo('vacio')
      let propina = 0
      if (cuerpo.propina_monto !== undefined && cuerpo.propina_monto !== null) {
        if (!cfg.cuenta.propina.otro) return fallo('datos_invalidos')
        propina = Math.round(Number(cuerpo.propina_monto))
        if (!Number.isInteger(propina) || propina < 0 || propina > monto) return fallo('datos_invalidos', { campo: 'propina' })
      } else {
        const pct = Number(cuerpo.propina_pct ?? 0)
        if (!cfg.cuenta.propina.opciones.includes(pct) && pct !== 0) return fallo('datos_invalidos', { campo: 'propina' })
        propina = Math.round(monto * pct / 100)
      }
      const total = monto + propina
      const vence = medio === 'mp' ? new Date(Date.now() + 30 * 60_000).toISOString() : null
      const { data: pago, error } = await db.from('mesa_pagos').insert({
        local_id: local.id, sesion_id: sesion.id, comensal_id: comensal.id, nombre: comensal.nombre, modo, partes, monto, propina, total, medio, vence,
      }).select('id').single()
      if (error) throw error
      if (medio === 'mesa') {
        await avisar(db, local, sesion.mesa_id, sesion.id, comensal.id, 'pagar_en_mesa', `${comensal.nombre} paga en la mesa`)
        return responder({ ok: true, monto, propina, total })
      }
      const ref = 'm' + String(pago.id).replace(/-/g, '')
      const { data: mesa } = await db.from('mesas').select('numero, qr').eq('id', sesion.mesa_id).maybeSingle()
      try {
        const pago_url = await crearLinkPago(db, { licenciaId: local.licencia_id, ref, monto: total, titulo: `Mesa ${mesa?.numero ?? ''} · ${fichaCarta(local).nombre}`,
          vence: vence!, volverA: `${SITIO_CARTA}/${local.slug}/m/${mesa?.qr ?? ''}?pago=1` })
        await db.from('mesa_pagos').update({ mp_ref: ref }).eq('id', pago.id)
        return responder({ ok: true, monto, propina, total, pago_url })
      } catch (e) {
        console.error('mp', e)
        await db.from('mesa_pagos').update({ estado: 'cancelado' }).eq('id', pago.id)
        return fallo('mp_error')
      }
    }

    return fallo('datos_invalidos')
  }

  // ── Con la dirección del local ──
  const slug = texto(cuerpo.slug, 40)?.toLowerCase()
  if (!slug || !SLUG.test(slug)) return fallo('no_encontrado')
  const local = await localCartaPorSlug(db, slug)
  if (!local) return fallo('no_encontrado')
  const cfg = configCarta(local.carta_config)
  const enHorario = abiertoAhora(cfg.horarios)

  if (accion === 'local') {
    if (!enHorario && !cfg.ver_fuera_horario) return responder({ ok: true, local: fichaCarta(local), cerrado: true, horario: estadoHorario(cfg.horarios), horarios: cfg.horarios })
    const [{ data: cats }, { data: platos }, mods, { data: mp }] = await Promise.all([
      db.from('online_categorias').select('uid, nombre, nombre_en, orden, horario').eq('local_id', local.id).eq('en_carta', true).order('orden'),
      db.from('online_productos').select('uid, nombre, nombre_en, descripcion, descripcion_en, categoria_uid, precio, precio_antes, fotos, etiquetas, destacado, grupos, agotado, orden')
        .eq('local_id', local.id).eq('en_carta', true).order('orden').limit(1000),
      modificadores(db, local.id),
      db.from('mp_cuentas').select('id').eq('licencia_id', local.licencia_id).limit(1).maybeSingle(),
    ])
    const categorias = (cats ?? []).map(c => ({ uid: c.uid, nombre: c.nombre, nombre_en: cfg.pedidos.ingles ? c.nombre_en : null, orden: c.orden,
      ahora: abiertoAhora(horarios(c.horario)), horario: estadoHorario(horarios(c.horario)) }))
    const usados = new Set<string>()
    const lista = (platos ?? []).filter(p => !(p.agotado && cfg.pedidos.agotados === 'ocultar')).map(p => {
      for (const g of p.grupos ?? []) usados.add(g)
      return {
        uid: p.uid, nombre: p.nombre, descripcion: p.descripcion, categoria: p.categoria_uid, precio: Number(p.precio),
        precio_antes: p.precio_antes == null ? null : Number(p.precio_antes), fotos: p.fotos, etiquetas: cfg.pedidos.dietas ? p.etiquetas : [],
        sugerido: cfg.pedidos.sugerencias && p.destacado != null ? p.destacado : null, grupos: p.grupos, agotado: p.agotado,
        ...(cfg.pedidos.ingles ? { nombre_en: p.nombre_en, descripcion_en: p.descripcion_en } : {}),
      }
    })
    await db.rpc('online_sumar', { p_local: local.id, p_tipo: 'visita_carta', p_ref: '' })
    return responder({
      ok: true, local: fichaCarta(local), en_horario: enHorario, horario: estadoHorario(cfg.horarios), horarios: cfg.horarios, categorias, platos: lista,
      grupos: mods.grupos.filter(g => usados.has(g.uid)).map(g => ({ uid: g.uid, nombre: g.nombre, nombre_en: cfg.pedidos.ingles ? g.nombre_en : null, tipo: g.tipo, minimo: g.minimo, maximo: g.maximo })),
      opciones: mods.opciones.filter(o => usados.has(o.grupo_uid) && !(o.agotado && cfg.pedidos.agotados === 'ocultar'))
        .map(o => ({ uid: o.uid, grupo: o.grupo_uid, nombre: o.nombre, nombre_en: cfg.pedidos.ingles ? o.nombre_en : null, precio: o.precio, agotado: o.agotado })),
      config: {
        pedidos: cfg.pedidos.activo, observaciones: cfg.pedidos.observaciones, otra_igual: cfg.pedidos.otra_igual, dietas: cfg.pedidos.dietas,
        ingles: cfg.pedidos.ingles, mozo: cfg.mozo.activo ? { motivos: cfg.mozo.motivos } : null, pedir_nombre: cfg.mesas.pedir_nombre,
        estaciones: cfg.estaciones.map(e => ({ uid: e.uid, nombre: e.nombre, amarillo: e.amarillo, rojo: e.rojo })),
        cronometro: cfg.cliente.cronometro, aviso_demora: cfg.cliente.aviso_demora,
        cliente_abre: cfg.mesas.cliente_abre,
        llevar: cfg.llevar.activo && !!mp ? { minutos: cfg.llevar.minutos } : null,
        cuenta: cfg.cuenta.activa ? {
          modos: (Object.keys(cfg.cuenta.modos) as Division[]).filter(k => cfg.cuenta.modos[k]), de_entrada: cfg.cuenta.de_entrada,
          propina: { opciones: cfg.cuenta.propina.opciones, sugerida: cfg.cuenta.propina.sugerida, otro: cfg.cuenta.propina.otro },
          pagos: { mp: cfg.cuenta.pagos.mp && !!mp, mesa: cfg.cuenta.pagos.mesa }, resena_url: cfg.cuenta.resena_url,
        } : null,
      },
    })
  }

  if (accion === 'mesa' || accion === 'unirse' || accion === 'llegamos') {
    const mesa = await mesaPorQr(db, local, cuerpo.qr)
    if (!mesa) return fallo('no_encontrado')
    let sesion = await sesionAbierta(db, mesa.id)
    const info = { numero: mesa.numero, salon: mesa.salon, personas: mesa.personas }

    if (accion === 'mesa') {
      let yo: string | null = null, canal: string | null = null
      if (cuerpo.comensal !== undefined) {
        const ctx = await comensalDe(db, cuerpo.comensal)
        if (ctx && ctx.sesion.mesa_id === mesa.id) {
          yo = ctx.comensal.id
          if (ctx.sesion.estado !== 'cerrada' && ctx.sesion.estado !== 'pagada') {
            ctx.sesion.estado = await resolverPagosMesa(db, local, ctx.sesion)
          }
          sesion = ctx.sesion                                   // también una ya cerrada: "¡Mesa pagada!"
          canal = 'mesa:' + ctx.sesion.canal
        }
      }
      if (!sesion) return responder({ ok: true, mesa: info, libre: true, en_horario: enHorario })
      if (!yo) {
        const { data: cs } = await db.from('mesa_comensales').select('nombre').eq('sesion_id', sesion.id).order('creado_en')
        return responder({ ok: true, mesa: info, libre: false, en_horario: enHorario, sesion: { estado: sesion.estado, mozo: sesion.mozo }, comensales: (cs ?? []).map(c => c.nombre) })
      }
      return responder({ ok: true, ahora: new Date().toISOString(), mesa: info, libre: false, en_horario: enHorario, yo, canal, ...(await vistaMesa(db, local, sesion, yo)) })
    }

    if (accion === 'llegamos') {
      if (sesion) return fallo('no_disponible')
      const { count } = await db.from('mesa_avisos').select('id', { count: 'exact', head: true }).eq('mesa_id', mesa.id).eq('tipo', 'llegamos').gte('creado_en', desde(5))
      if ((count ?? 0) === 0) await avisar(db, local, mesa.id, null, null, 'llegamos')
      return responder({ ok: true })
    }

    // unirse
    const nombre = texto(cuerpo.nombre, 30) ?? (cfg.mesas.pedir_nombre ? null : 'Invitado')
    if (!nombre || nombre.length < 2) return fallo('datos_invalidos', { campo: 'nombre' })
    const { count: intentos } = await db.from('mesa_comensales').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('creado_en', desde(60))
    if ((intentos ?? 0) >= 30) return fallo('demasiados_intentos')
    if (!sesion) {
      if (!cfg.mesas.cliente_abre) return fallo('mesa_libre')
      if (!enHorario) return fallo('fuera_de_horario')
      const personas = Math.floor(Number(cuerpo.personas))
      if (!Number.isInteger(personas) || personas < 1 || personas > 40) return fallo('datos_invalidos', { campo: 'personas' })
      const { data: nueva, error } = await db.from('mesa_sesiones').insert({ local_id: local.id, mesa_id: mesa.id, abierta_por: 'qr', personas })
        .select(CAMPOS_SESION).single()
      if (error) {
        if (error.code !== '23505') throw error
        sesion = await sesionAbierta(db, mesa.id)                // la abrió otro al mismo tiempo
        if (!sesion) return fallo('no_disponible')
      } else {
        sesion = nueva as Sesion
        await avisar(db, local, mesa.id, sesion.id, null, 'abrio', `Se abrió desde el QR · ${personas} ${personas === 1 ? 'persona' : 'personas'}`)
      }
    }
    if (sesion.estado !== 'abierta' && sesion.estado !== 'cuenta') return fallo('mesa_cerrada')
    const { count: yaHay } = await db.from('mesa_comensales').select('id', { count: 'exact', head: true }).eq('sesion_id', sesion.id)
    if ((yaHay ?? 0) >= 40) return fallo('demasiados_intentos')
    const token = nuevoToken()
    const { error } = await db.from('mesa_comensales').insert({ sesion_id: sesion.id, nombre, token_hash: await hashToken(token, SAL), ip })
    if (error) throw error
    return responder({ ok: true, comensal: token })
  }

  if (accion === 'llevar') {
    const { data: mp } = await db.from('mp_cuentas').select('id').eq('licencia_id', local.licencia_id).limit(1).maybeSingle()
    if (!cfg.llevar.activo || !mp) return fallo('no_disponible')
    if (!enHorario) return fallo('fuera_de_horario')
    const { count } = await db.from('pedidos_online').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('creado_en', desde(60))
    if ((count ?? 0) >= 10) return fallo('demasiados_intentos')
    if (!Array.isArray(cuerpo.items) || !cuerpo.items.length || cuerpo.items.length > 50) return fallo('datos_invalidos')
    const nombre = texto(cuerpo.nombre, 80)
    const whatsapp = String(cuerpo.whatsapp ?? '').replace(/\D/g, '')
    if (!nombre || nombre.length < 2 || whatsapp.length < 8 || whatsapp.length > 15) return fallo('datos_invalidos', { campo: 'datos' })
    const lineas: Record<string, unknown>[] = []
    let subtotal = 0
    for (const x of cuerpo.items as Record<string, unknown>[]) {
      const plato = await platoPorUid(db, local.id, x?.uid)
      const cantidad = Math.floor(Number(x?.cantidad ?? 1))
      if (!plato || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 30) return fallo('datos_invalidos')
      if (!(await categoriaEnHorario(db, local.id, plato.categoria_uid))) return fallo('fuera_de_horario')
      const pr = await precioPlato(db, local.id, plato, x?.opciones)
      if (!pr.ok) return pr.error === 'agotado' ? fallo('agotado', { plato: plato.uid }) : fallo('opciones', { plato: plato.uid, falta: pr.falta })
      subtotal += pr.precio * cantidad
      lineas.push({ producto_uid: plato.uid, nombre: plato.nombre, cantidad, precio: pr.precio, total: pr.precio * cantidad,
        opciones: pr.opciones, observacion: cfg.pedidos.observaciones ? texto(x?.observacion, 140) ?? '' : '' })
    }
    const token = nuevoToken()
    const retiene = new Date(Date.now() + 30 * 60_000).toISOString()
    const { data: r, error } = await db.rpc('pedido_crear', {
      p_pedido: {
        local_id: local.id, canal: 'carta_llevar', estado: 'esperando_pago', cliente_nombre: nombre, cliente_whatsapp: whatsapp,
        entrega: 'retiro', pago: 'mp', subtotal, descuento: 0, envio: 0, iva: 0, total: subtotal, promos: [],
        observaciones: texto(cuerpo.observaciones, 300), token_hash: await hashToken(token),
        reserva_hasta: new Date(Date.now() + 6 * 3_600_000).toISOString(), retiene_hasta: retiene, ip,
      },
      p_items: lineas,
    })
    if (error) throw error
    const fila = (r as { id: string; numero: number }[])[0]
    await db.rpc('online_sumar', { p_local: local.id, p_tipo: 'pedido', p_ref: 'carta_llevar' })
    const seguir = `${SITIO_CARTA}/${local.slug}/p/${token}`
    const ref = 'p' + fila.id.replace(/-/g, '')
    try {
      const pago_url = await crearLinkPago(db, { licenciaId: local.licencia_id, ref, monto: subtotal, titulo: `Pedido #${fila.numero} · ${fichaCarta(local).nombre}`, vence: retiene, volverA: `${seguir}?pago=1` })
      await db.from('pedidos_online').update({ mp_ref: ref }).eq('id', fila.id)
      return responder({ ok: true, numero: fila.numero, token, seguimiento: seguir, pago_url, listo_en: cfg.llevar.minutos })
    } catch (e) {
      console.error('mp', e)
      await db.from('pedidos_online').update({ estado: 'cancelado', motivo: 'No se pudo generar el pago' }).eq('id', fila.id)
      return fallo('mp_error')
    }
  }

  return fallo('datos_invalidos')
})
