// Catálogo online y mayorista: lo que usa catalogo.velorasistema.com.ar (sin login, con la clave pública).
// POST { accion, slug, sesion?, ... }  (sesion = la del mayorista; con ella se ven sus precios)
//   local        → ficha, configuración pública, categorías, destacados, cantidad de productos
//                  (con mayorista: true y sin sesión → solo la ficha, para la pantalla de ingreso)
//   productos    { q?, categoria?, con_stock?, promo?, desde?, hasta?, orden?, pagina? } → página de 24
//   producto     { uid } → detalle con variantes y promo
//   cotizar      { items, cupon?, entrega?, zona? } → el carrito calculado en el servidor
//   pedir        { items, cupon?, entrega, zona?, direccion?, pago, nombre, whatsapp, email?, doc?, observaciones? }
//   pedido       { token } → seguimiento
//   comprobante  { token, ext } → link para subir el comprobante · comprobante_listo { token }
//   avisame      { uid, variante?, contacto } · visita
//   mayorista_ingresar { cuit, clave, recordar? } → { sesion } · mayorista_salir { sesion }
import bcrypt from 'npm:bcryptjs@2.4.3'
import { clienteServicio, ipDe, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import {
  type ItemPedido, type LocalCat, type Producto, type Variante, SITIO_CATALOGO, configCatalogo, configMayorista, contextoPrecios,
  cotizar, crearLinkPago, cuitEnmascarado, disponible, etiquetaPromo, fichaPublica, hashToken, linkPendiente, localPorId, localPorSlug,
  mayoristaDeSesion, nuevoToken, precioPara, promosActivas, reservado, resolverPagoPedido, stockPublico,
} from '../_shared/catalogo.ts'

type Error = 'datos_invalidos' | 'no_encontrado' | 'demasiados_intentos' | 'no_disponible' | 'sin_stock' | 'minimo' | 'mp_error' | 'clave_incorrecta' | 'bloqueado' | 'sesion'
const ESTADO: Record<Error, number> = {
  datos_invalidos: 400, no_encontrado: 404, demasiados_intentos: 429, no_disponible: 409, sin_stock: 409, minimo: 409, mp_error: 502,
  clave_incorrecta: 403, bloqueado: 429, sesion: 401,
}
const fallo = (e: Error, extra: Record<string, unknown> = {}) => responder({ ok: false, error: e, ...extra }, ESTADO[e])
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const POR_PAGINA = 24
type DB = ReturnType<typeof clienteServicio>

function items(v: unknown): ItemPedido[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 100) return null
  const r: ItemPedido[] = []
  for (const x of v) {
    const o = x as Record<string, unknown>
    const uid = texto(o?.uid, 64), cant = Number(o?.cantidad)
    if (!uid || !Number.isFinite(cant) || cant <= 0 || cant > 9999) return null
    r.push({ uid, variante: texto(o?.variante, 64), cantidad: cant })
  }
  return r
}

function tarjeta(p: Producto, precio: number, promo: string | null, disp: number | null, modoStock: ReturnType<typeof configCatalogo>['stock']) {
  return { uid: p.uid, nombre: p.nombre, foto: p.fotos?.[0] ?? null, precio, precio_antes: p.precio_antes, detalle: p.unidad ?? null,
    promo, ...stockPublico(disp, modoStock), destacado: p.destacado }
}

async function pedidoPorToken(db: DB, token: unknown) {
  const t = texto(token, 64)
  if (!t || !/^[A-Za-z0-9_-]{20,64}$/.test(t)) return null
  const { data } = await db.from('pedidos_online').select('*, pedidos_online_items(*)').eq('token_hash', await hashToken(t)).maybeSingle()
  return data
}

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  if (!cuerpo) return fallo('datos_invalidos')
  const accion = texto(cuerpo.accion, 24)
  const ip = ipDe(req)

  // ── Seguimiento y comprobante (con el link del pedido) ──
  if (accion === 'pedido' || accion === 'comprobante' || accion === 'comprobante_listo') {
    const p = await pedidoPorToken(db, cuerpo.token)
    if (!p) return fallo('no_encontrado')
    const local = await localPorId(db, p.local_id)
    if (!local) return fallo('no_encontrado')
    if (p.estado === 'esperando_pago') p.estado = await resolverPagoPedido(db, local.licencia_id, p)
    if (accion === 'pedido') {
      const cfg = configCatalogo(local.catalogo_config)
      const pago_url = p.estado === 'esperando_pago' && p.mp_ref ? await linkPendiente(db, local.licencia_id, p.mp_ref).catch(() => null) : null
      return responder({
        ok: true, local: fichaPublica(local),
        pedido: {
          numero: p.numero, canal: p.canal, estado: p.estado, creado_en: p.creado_en, actualizado_en: p.actualizado_en,
          entrega: p.entrega, zona: p.zona, direccion: p.direccion, pago: p.pago, pago_estado: p.pago_estado, pago_url,
          comprobante: !!p.comprobante_path, motivo: p.motivo,
          transferencia: p.pago === 'transferencia' ? cfg.transferencia : null,
          nombre: String(p.cliente_nombre ?? '').split(' ')[0] || null,
          subtotal: Number(p.subtotal), descuento: Number(p.descuento), envio: Number(p.envio), iva: Number(p.iva), total: Number(p.total),
          promos: p.promos, cupon: p.cupon, observaciones: p.observaciones,
          items: (p.pedidos_online_items ?? []).map((i: Record<string, unknown>) => ({ nombre: i.nombre, variante: i.variante, cantidad: Number(i.cantidad), precio: Number(i.precio), total: Number(i.total), promo: i.promo })),
        },
      })
    }
    if (p.pago !== 'transferencia' || ['cancelado', 'entregado'].includes(p.estado)) return fallo('no_disponible')
    if (accion === 'comprobante') {
      const ext = texto(cuerpo.ext, 5)?.toLowerCase()
      if (!ext || !['webp', 'jpg', 'png', 'pdf'].includes(ext)) return fallo('datos_invalidos')
      const ruta = `${local.id}/${p.id}-${nuevoToken().slice(0, 8)}.${ext}`
      const { data, error } = await db.storage.from('comprobantes').createSignedUploadUrl(ruta)
      if (error) throw error
      await db.from('pedidos_online').update({ comprobante_path: ruta }).eq('id', p.id)
      return responder({ ok: true, subida_url: data.signedUrl })
    }
    if (!p.comprobante_path) return fallo('datos_invalidos')
    await db.from('pedidos_online').update({ pago_estado: 'informado' }).eq('id', p.id).eq('pago_estado', 'pendiente')
    return responder({ ok: true })
  }

  // ── Con la dirección del local ──
  const slug = texto(cuerpo.slug, 40)?.toLowerCase()
  if (!slug || !SLUG.test(slug)) return fallo('no_encontrado')
  const esMayorista = cuerpo.sesion !== undefined || accion?.startsWith('mayorista_') || cuerpo.mayorista === true
  const local: LocalCat | null = await localPorSlug(db, slug, esMayorista ? 'mayorista' : 'catalogo')
  if (!local) return fallo('no_encontrado')
  const cfg = configCatalogo(local.catalogo_config)

  if (accion === 'mayorista_ingresar') {
    const cuit = String(cuerpo.cuit ?? '').replace(/\D/g, '')
    const clave = String(cuerpo.clave ?? '').trim().toUpperCase()
    if (cuit.length !== 11 || clave.length < 4 || clave.length > 20) return fallo('datos_invalidos')
    const { data: m } = await db.from('mayoristas').select('id, clave_hash, fallos, bloqueado_hasta, activo, razon_social')
      .eq('local_id', local.id).eq('cuit', cuit).maybeSingle()
    if (m?.bloqueado_hasta && Date.parse(m.bloqueado_hasta) > Date.now()) {
      return fallo('bloqueado', { minutos: Math.ceil((Date.parse(m.bloqueado_hasta) - Date.now()) / 60000) })
    }
    if (!m || !m.activo || !m.clave_hash || !bcrypt.compareSync(clave, m.clave_hash)) {
      if (m) {
        const fallos = Number(m.fallos) + 1
        await db.from('mayoristas').update(fallos >= 5 ? { fallos: 0, bloqueado_hasta: new Date(Date.now() + 15 * 60000).toISOString() } : { fallos }).eq('id', m.id)
        if (fallos >= 5) return fallo('bloqueado', { minutos: 15 })
        return fallo('clave_incorrecta', { restantes: 5 - fallos })
      }
      return fallo('clave_incorrecta')
    }
    const token = nuevoToken()
    const dias = cuerpo.recordar === true ? 30 : 0.5
    await db.from('mayorista_sesiones').delete().lt('vence', new Date().toISOString())
    await db.from('mayorista_sesiones').insert({ token_hash: await hashToken(token, 'velora-mayorista:'), mayorista_id: m.id, vence: new Date(Date.now() + dias * 86_400_000).toISOString() })
    await db.from('mayoristas').update({ fallos: 0, bloqueado_hasta: null, ultimo_ingreso: new Date().toISOString() }).eq('id', m.id)
    return responder({ ok: true, sesion: token, comercio: m.razon_social })
  }
  if (accion === 'mayorista_salir') {
    if (typeof cuerpo.sesion === 'string') await db.from('mayorista_sesiones').delete().eq('token_hash', await hashToken(cuerpo.sesion, 'velora-mayorista:'))
    return responder({ ok: true })
  }

  const may = esMayorista ? await mayoristaDeSesion(db, local.id, cuerpo.sesion) : null
  // Pantalla de ingreso del mayorista: solo la ficha del local (sirve aunque el catálogo común esté apagado).
  if (esMayorista && !may && accion === 'local' && cuerpo.sesion === undefined) return responder({ ok: true, local: fichaPublica(local), solo_ficha: true })
  if (esMayorista && !may) return fallo('sesion')
  const ctx = await contextoPrecios(db, local, may)
  const cfgM = may ? configMayorista(local.mayorista_config) : null

  if (accion === 'visita') { await db.rpc('online_sumar', { p_local: local.id, p_tipo: may ? 'visita_mayorista' : 'visita', p_ref: '' }); return responder({ ok: true }) }

  if (accion === 'local') {
    const [{ data: cats }, { data: dest }, { count }, promos, res] = await Promise.all([
      db.from('online_categorias').select('uid, nombre, orden').eq('local_id', local.id).eq('en_catalogo', true).order('orden'),
      db.from('online_productos').select('*').eq('local_id', local.id).eq('en_catalogo', true).not('destacado', 'is', null).order('destacado').limit(8),
      db.from('online_productos').select('uid', { count: 'exact', head: true }).eq('local_id', local.id).eq('en_catalogo', true),
      promosActivas(db, local.id, !!may), reservado(db, local.id),
    ])
    const destacados = ((dest ?? []) as Producto[]).map(p => {
      const precio = precioPara(p, null, ctx)
      const d = disponible(p.stock, res, p.uid)
      return precio == null || (cfg.stock === 'ocultar' && d === 0) ? null : tarjeta(p, precio, etiquetaPromo(promos, p), d, cfg.stock)
    }).filter(Boolean)
    const { data: mp } = await db.from('mp_cuentas').select('id').eq('licencia_id', local.licencia_id).limit(1).maybeSingle()
    return responder({
      ok: true, local: fichaPublica(local), productos: count ?? 0, categorias: cats ?? [], destacados,
      config: may && cfgM ? {
        mayorista: true, comercio: may.razon_social, cuit: cuitEnmascarado(may.cuit), mas_iva: cfgM.mas_iva, iva_pct: cfgM.iva_pct,
        minimo: { tipo: may.minimo_tipo ?? cfgM.minimo_tipo, valor: Number(may.minimo_valor ?? cfgM.minimo_valor) || 0 },
        retiro: cfgM.retiro, flete: cfgM.flete, pagos: cfgM.pagos, transferencia: cfg.transferencia,
      } : {
        mayorista: false, modo: cfg.modo, retiro: cfg.retiro, retiro_listo_min: cfg.retiro_listo_min, envio: cfg.envio, zonas: cfg.zonas,
        pagos: { ...cfg.pagos, mp: cfg.pagos.mp && !!mp }, transferencia: cfg.transferencia, stock: cfg.stock,
        avisame: cfg.avisame, cupones: cfg.cupones, puntos: cfg.puntos, mayorista_activo: local.mayorista_activo,
        reserva_horas: cfg.reserva_horas, minutos_pago: cfg.minutos_pago,
      },
    })
  }

  if (accion === 'productos') {
    const q = texto(cuerpo.q, 60)
    const pagina = Math.max(0, Math.min(200, Math.floor(Number(cuerpo.pagina) || 0)))
    let consulta = db.from('online_productos').select('*').eq('local_id', local.id).eq('en_catalogo', true)
    const cat = texto(cuerpo.categoria, 64)
    if (cat) consulta = consulta.eq('categoria_uid', cat)
    if (q) {
      const s = q.replace(/[%,()]/g, ' ')
      consulta = consulta.or(`nombre.ilike.%${s}%,descripcion.ilike.%${s}%,codigo_barras.eq.${s.replace(/\s/g, '')}`)
    }
    const { data, error } = await consulta.limit(2000)
    if (error) throw error
    const [promos, res] = await Promise.all([promosActivas(db, local.id, !!may), reservado(db, local.id)])
    const desde = Number(cuerpo.desde) || 0, hasta = Number(cuerpo.hasta) || 0
    let lista = ((data ?? []) as Producto[]).map(p => ({ p, precio: precioPara(p, null, ctx), d: disponible(p.stock, res, p.uid), promo: etiquetaPromo(promos, p) }))
      .filter(x => x.precio != null)
      .filter(x => !(cfg.stock === 'ocultar' && x.d === 0))
      .filter(x => !(cuerpo.con_stock === true && x.d === 0))
      .filter(x => !(cuerpo.promo === true && !x.promo && !x.p.precio_antes))
      .filter(x => (!desde || x.precio! >= desde) && (!hasta || x.precio! <= hasta))
    const orden = texto(cuerpo.orden, 20) ?? 'vendidos'
    const cmp: Record<string, (a: typeof lista[0], b: typeof lista[0]) => number> = {
      vendidos: (a, b) => b.p.vendidos - a.p.vendidos || a.p.orden - b.p.orden,
      menor: (a, b) => a.precio! - b.precio!, mayor: (a, b) => b.precio! - a.precio!,
      az: (a, b) => a.p.nombre.localeCompare(b.p.nombre, 'es'),
      nuevos: (a, b) => Date.parse(b.p.alta ?? '1970-01-01') - Date.parse(a.p.alta ?? '1970-01-01'),
    }
    lista = lista.sort(cmp[orden] ?? cmp.vendidos)
    if (q && !lista.length) await db.rpc('online_sumar', { p_local: local.id, p_tipo: 'busqueda_sin_resultado', p_ref: q.toLowerCase() })
    return responder({
      ok: true, total: lista.length, pagina, por_pagina: POR_PAGINA,
      productos: lista.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA).map(x => tarjeta(x.p, x.precio!, x.promo, x.d, cfg.stock)),
    })
  }

  if (accion === 'producto') {
    const uid = texto(cuerpo.uid, 64)
    if (!uid) return fallo('datos_invalidos')
    const [{ data: p }, { data: vs }, { data: cats }, promos, res] = await Promise.all([
      db.from('online_productos').select('*').eq('local_id', local.id).eq('en_catalogo', true).eq('uid', uid).maybeSingle(),
      db.from('online_variantes').select('*').eq('local_id', local.id).eq('producto_uid', uid).order('orden'),
      db.from('online_categorias').select('uid, nombre').eq('local_id', local.id),
      promosActivas(db, local.id, !!may), reservado(db, local.id),
    ])
    if (!p) return fallo('no_encontrado')
    const prod = p as Producto
    const precio = precioPara(prod, null, ctx)
    if (precio == null) return fallo('no_encontrado')
    const d = disponible(prod.stock, res, prod.uid)
    await db.rpc('online_sumar', { p_local: local.id, p_tipo: 'vista', p_ref: prod.uid })
    if (d === 0) await db.rpc('online_sumar', { p_local: local.id, p_tipo: 'sin_stock', p_ref: prod.uid })
    return responder({
      ok: true,
      producto: {
        ...tarjeta(prod, precio, etiquetaPromo(promos, prod), d, cfg.stock), fotos: prod.fotos, descripcion: prod.descripcion,
        codigo_barras: prod.codigo_barras, categoria: (cats ?? []).find(c => c.uid === prod.categoria_uid)?.nombre ?? null,
        otros_locales: prod.stock_otros ?? null,
        variantes: ((vs ?? []) as Variante[]).map(v => ({ uid: v.uid, grupo: v.grupo, nombre: v.nombre, precio: precioPara(prod, v, ctx),
          ...stockPublico(disponible(v.stock, res, prod.uid, v.uid), cfg.stock) })),
      },
    })
  }

  if (accion === 'avisame') {
    const uid = texto(cuerpo.uid, 64)
    const contacto = String(cuerpo.contacto ?? '').trim().slice(0, 120)
    const tel = contacto.replace(/\D/g, '')
    const ok = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contacto) || (tel.length >= 8 && tel.length <= 15)
    if (!uid || !ok || !cfg.avisame) return fallo('datos_invalidos')
    const { count } = await db.from('avisame').select('id', { count: 'exact', head: true }).eq('local_id', local.id).gte('creado_en', new Date(Date.now() - 3_600_000).toISOString())
    if ((count ?? 0) > 200) return fallo('demasiados_intentos')
    await db.from('avisame').upsert({ local_id: local.id, producto_uid: uid, variante_uid: texto(cuerpo.variante, 64), contacto: contacto.includes('@') ? contacto.toLowerCase() : tel },
      { onConflict: 'local_id,producto_uid,contacto', ignoreDuplicates: true })
    return responder({ ok: true })
  }

  if (accion === 'cotizar' || accion === 'pedir') {
    const its = items(cuerpo.items)
    if (!its) return fallo('datos_invalidos')
    if (!may && cfg.modo === 'mostrar') return fallo('no_disponible')
    const entrega = texto(cuerpo.entrega, 10) ?? 'retiro'
    const c = await cotizar(db, local, ctx, its, { cupon: texto(cuerpo.cupon, 30), entrega, zona: texto(cuerpo.zona, 40) })
    if (accion === 'cotizar') return responder({ ok: true, carrito: c })

    // pedir
    const { count } = await db.from('pedidos_online').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('creado_en', new Date(Date.now() - 3_600_000).toISOString())
    if ((count ?? 0) >= 10) return fallo('demasiados_intentos')
    if (c.errores.includes('sin_stock')) return fallo('sin_stock', { carrito: c })
    if (c.errores.includes('minimo')) return fallo('minimo', { carrito: c })
    if (c.errores.length) return fallo('datos_invalidos', { carrito: c })
    const nombre = texto(cuerpo.nombre, 80)
    const whatsapp = String(cuerpo.whatsapp ?? '').replace(/\D/g, '')
    const email = texto(cuerpo.email, 120)
    if (!nombre || nombre.length < 2 || whatsapp.length < 8 || whatsapp.length > 15 || (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) return fallo('datos_invalidos', { campo: 'datos' })
    const pago = texto(cuerpo.pago, 15) ?? (cfg.modo === 'whatsapp' ? 'al_retirar' : '')
    const permitidos = may && cfgM ? cfgM.pagos as Record<string, boolean> : cfg.pagos as Record<string, boolean>
    const entregas: Record<string, boolean> = may && cfgM ? { retiro: cfgM.retiro, flete: cfgM.flete } : { retiro: cfg.retiro, envio: cfg.envio }
    if (!entregas[entrega]) return fallo('datos_invalidos', { campo: 'entrega' })
    const canal = may ? 'mayorista' : cfg.modo === 'whatsapp' ? 'whatsapp' : 'catalogo'
    if (canal !== 'whatsapp' && !permitidos[pago]) return fallo('datos_invalidos', { campo: 'pago' })
    const direccion = texto(cuerpo.direccion, 200)
    if (entrega === 'envio' && !direccion) return fallo('datos_invalidos', { campo: 'direccion' })

    const token = nuevoToken()
    const conMP = pago === 'mp' && canal === 'catalogo'
    const retiene = conMP ? new Date(Date.now() + cfg.minutos_pago * 60000).toISOString() : null
    const { data: r, error } = await db.rpc('pedido_crear', {
      p_pedido: {
        local_id: local.id, canal, estado: conMP ? 'esperando_pago' : 'nuevo', mayorista_id: may?.id ?? '',
        cliente_nombre: nombre, cliente_whatsapp: whatsapp, cliente_email: email, cliente_doc: texto(String(cuerpo.doc ?? '').replace(/[^\d-]/g, ''), 13),
        entrega, zona: entrega === 'envio' ? cfg.zonas.find(z => z.uid === texto(cuerpo.zona, 40))?.nombre ?? null : null, direccion,
        pago: canal === 'whatsapp' ? null : pago, cupon: c.cupon?.codigo ?? null,
        subtotal: c.subtotal, descuento: c.descuento, envio: c.envio, iva: c.iva, total: c.total,
        promos: [...c.promos, ...(c.cupon ? [{ nombre: `Cupón ${c.cupon.codigo}`, descuento: c.cupon.descuento }] : [])],
        observaciones: texto(cuerpo.observaciones, 300), token_hash: await hashToken(token),
        reserva_hasta: new Date(Date.now() + cfg.reserva_horas * 3_600_000).toISOString(), retiene_hasta: retiene, ip,
      },
      p_items: c.lineas.map(l => ({ producto_uid: l.producto_uid, variante_uid: l.variante_uid ?? '', nombre: l.nombre, variante: l.variante ?? '',
        cantidad: l.cantidad, precio: l.precio, total: l.total, promo: l.promo ?? '' })),
    })
    if (error) throw error
    const fila = (r as { id: string; numero: number }[])[0]
    await db.rpc('online_sumar', { p_local: local.id, p_tipo: 'pedido', p_ref: canal })
    const seguir = `${SITIO_CATALOGO}/${local.slug}/p/${token}`
    let pago_url: string | null = null, whatsapp_url: string | null = null
    if (conMP) {
      const ref = 'p' + fila.id.replace(/-/g, '')
      try {
        pago_url = await crearLinkPago(db, { licenciaId: local.licencia_id, ref, monto: c.total, titulo: `Pedido #${fila.numero} · ${fichaPublica(local).nombre}`, vence: retiene!, volverA: `${seguir}?pago=1` })
        await db.from('pedidos_online').update({ mp_ref: ref }).eq('id', fila.id)
      } catch (e) {
        console.error('mp', e)
        await db.from('pedidos_online').update({ estado: 'cancelado', motivo: 'No se pudo generar el pago' }).eq('id', fila.id)
        return fallo('mp_error')
      }
    }
    if (canal === 'whatsapp' && (cfg.whatsapp || local.whatsapp)) {
      const lineas = c.lineas.map(l => `• ${l.cantidad} × ${l.nombre}${l.variante ? ` (${l.variante})` : ''}`).join('\n')
      const msg = `Hola! Te hago el pedido #${fila.numero}:\n${lineas}\nTotal: $ ${(c.total / 100).toLocaleString('es-AR')}\nEntrega: ${entrega === 'envio' ? 'envío' : 'retiro'}\nSeguimiento: ${seguir}`
      whatsapp_url = `https://wa.me/${cfg.whatsapp || local.whatsapp}?text=${encodeURIComponent(msg)}`
    }
    return responder({ ok: true, numero: fila.numero, token, seguimiento: seguir, estado: conMP ? 'esperando_pago' : 'nuevo', pago_url, whatsapp_url })
  }

  return fallo('datos_invalidos')
})
