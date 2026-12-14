// Catálogo online y mayorista (catalogo.velorasistema.com.ar): configuración, precios, promos, stock
// disponible, cálculo del carrito (siempre en el servidor) y cobro con Mercado Pago.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { aMonto, cuentaConToken, mpFetch } from './mp.ts'

export const SITIO_CATALOGO = 'https://catalogo.velorasistema.com.ar'
type DB = SupabaseClient

// ── Utilidades ──────────────────────────────────────────────────────────────
export const fechaAR = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10)
export function nuevoToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function hashToken(t: string, sal = 'velora-pedido:'): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sal + t)))
  return Array.from(h, x => x.toString(16).padStart(2, '0')).join('')
}
const num = (v: unknown, def: number, min: number, max: number) => {
  const k = Number(v)
  return Number.isFinite(k) ? Math.min(max, Math.max(min, k)) : def
}
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>

// ── Configuración ───────────────────────────────────────────────────────────
export interface Zona { uid: string; nombre: string; costo: number; demora: string | null; gratis_desde: number | null }
export interface ConfigCatalogo {
  modo: 'mostrar' | 'whatsapp' | 'carrito'
  retiro: boolean; retiro_listo_min: number | null; envio: boolean; zonas: Zona[]
  pagos: { mp: boolean; transferencia: boolean; al_retirar: boolean }
  transferencia: { alias: string | null; cbu: string | null; titular: string | null }
  stock: 'cantidad' | 'estado' | 'ocultar'
  reserva_horas: number; minutos_pago: number
  avisame: boolean; cupones: boolean; puntos: boolean
  whatsapp: string | null
}
export function configCatalogo(c: unknown): ConfigCatalogo {
  const x = obj(c), p = obj(x.pagos), t = obj(x.transferencia)
  const zonas = Array.isArray(x.zonas) ? x.zonas.slice(0, 30).map((z, i) => {
    const o = obj(z)
    return { uid: String(o.uid ?? `z${i}`), nombre: String(o.nombre ?? 'Zona').slice(0, 60), costo: Math.round(num(o.costo, 0, 0, 1e10)),
      demora: o.demora ? String(o.demora).trim().slice(0, 40) || null : null,
      gratis_desde: o.gratis_desde == null ? null : Math.round(num(o.gratis_desde, 0, 0, 1e12)) }
  }) : []
  return {
    modo: ['mostrar', 'whatsapp', 'carrito'].includes(String(x.modo)) ? x.modo as ConfigCatalogo['modo'] : 'carrito',
    retiro: x.retiro !== false, retiro_listo_min: x.retiro_listo_min == null || x.retiro_listo_min === '' ? null : Math.round(num(x.retiro_listo_min, 0, 0, 10080)),
    envio: x.envio === true && zonas.length > 0, zonas,
    pagos: { mp: p.mp !== false, transferencia: p.transferencia === true, al_retirar: p.al_retirar !== false },
    transferencia: { alias: t.alias ? String(t.alias).slice(0, 40) : null, cbu: t.cbu ? String(t.cbu).replace(/\D/g, '').slice(0, 22) : null, titular: t.titular ? String(t.titular).slice(0, 80) : null },
    stock: ['cantidad', 'estado', 'ocultar'].includes(String(x.stock)) ? x.stock as ConfigCatalogo['stock'] : 'estado',
    reserva_horas: num(x.reserva_horas, 24, 1, 168), minutos_pago: num(x.minutos_pago, 30, 10, 120),
    avisame: x.avisame !== false, cupones: x.cupones !== false, puntos: x.puntos === true,
    whatsapp: x.whatsapp ? String(x.whatsapp).replace(/\D/g, '').slice(0, 15) : null,
  }
}
export interface ConfigMayorista {
  precios: 'pct' | 'lista'; pct: number; lista_uid: string | null
  mas_iva: boolean; iva_pct: number
  minimo_tipo: 'monto' | 'unidades' | null; minimo_valor: number
  retiro: boolean; flete: boolean
  pagos: { transferencia: boolean; al_retirar: boolean }
}
export function configMayorista(c: unknown): ConfigMayorista {
  const x = obj(c), p = obj(x.pagos)
  return {
    precios: x.precios === 'lista' ? 'lista' : 'pct', pct: num(x.pct, 20, 0, 90), lista_uid: x.lista_uid ? String(x.lista_uid) : null,
    mas_iva: x.mas_iva !== false, iva_pct: num(x.iva_pct, 21, 0, 50),
    minimo_tipo: x.minimo_tipo === 'monto' || x.minimo_tipo === 'unidades' ? x.minimo_tipo : null, minimo_valor: num(x.minimo_valor, 0, 0, 1e12),
    retiro: x.retiro !== false, flete: x.flete !== false,
    pagos: { transferencia: p.transferencia !== false, al_retirar: p.al_retirar !== false },
  }
}

// ── Local ───────────────────────────────────────────────────────────────────
export interface LocalCat {
  id: string; licencia_id: number; slug: string; nombre: string; nombre_publico: string | null; direccion: string | null
  logo_url: string | null; portada_url: string | null; catalogo_portada_url: string | null; color: string | null
  whatsapp: string | null; horario_texto: string | null
  catalogo_activo: boolean; catalogo_config: unknown; mayorista_activo: boolean; mayorista_config: unknown
}
const CAMPOS_LOCAL = 'id, licencia_id, slug, nombre, nombre_publico, direccion, logo_url, portada_url, catalogo_portada_url, color, whatsapp, horario_texto, catalogo_activo, catalogo_config, mayorista_activo, mayorista_config'

export async function localPorSlug(db: DB, slug: string, parte: 'catalogo' | 'mayorista'): Promise<LocalCat | null> {
  const { data, error } = await db.from('locales').select(`${CAMPOS_LOCAL}, archivado_en, licencias(estado, tipo, vence)`).eq('slug', slug).maybeSingle()
  if (error) throw error
  if (!data || data.archivado_en) return null
  if (parte === 'catalogo' ? !data.catalogo_activo : !data.mayorista_activo) return null
  const lic = data.licencias as unknown as { estado: string; tipo: string | null; vence: string | null } | null
  if (!lic || lic.estado !== 'activa') return null
  if (lic.tipo === 'mensual' && lic.vence && lic.vence < fechaAR(new Date())) return null
  return data as unknown as LocalCat
}
export async function localPorId(db: DB, id: string): Promise<LocalCat | null> {
  const { data, error } = await db.from('locales').select(CAMPOS_LOCAL).eq('id', id).maybeSingle()
  if (error) throw error
  return data as LocalCat | null
}
export function fichaPublica(l: LocalCat) {
  return {
    slug: l.slug, nombre: l.nombre_publico || l.nombre, direccion: l.direccion, logo_url: l.logo_url,
    portada_url: l.catalogo_portada_url || l.portada_url, color: l.color, whatsapp: l.whatsapp, horario_texto: l.horario_texto,
  }
}

// ── Mayorista ───────────────────────────────────────────────────────────────
export interface Mayorista {
  id: string; local_id: string; razon_social: string; cuit: string; lista_uid: string | null
  minimo_tipo: string | null; minimo_valor: number | null
}
export async function mayoristaDeSesion(db: DB, localId: string, token: unknown): Promise<Mayorista | null> {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
  const { data } = await db.from('mayorista_sesiones').select('vence, mayoristas(id, local_id, razon_social, cuit, lista_uid, minimo_tipo, minimo_valor, activo)')
    .eq('token_hash', await hashToken(token, 'velora-mayorista:')).maybeSingle()
  const m = data?.mayoristas as unknown as (Mayorista & { activo: boolean }) | null
  if (!data || !m || !m.activo || m.local_id !== localId || Date.parse(data.vence) < Date.now()) return null
  return m
}
export const cuitEnmascarado = (c: string) => c.length === 11 ? `${c.slice(0, 2)}-****${c.slice(6, 10)}-${c.slice(10)}` : '****'

// ── Productos, precios y stock ──────────────────────────────────────────────
export interface Producto {
  uid: string; nombre: string; descripcion: string | null; categoria_uid: string | null; precio: number; precio_antes: number | null
  fotos: string[]; etiquetas: string[]; destacado: number | null; stock: number | null; stock_otros: unknown
  vendidos: number; alta: string | null; codigo_barras: string | null; unidad: string | null; orden: number
}
export interface Variante { uid: string; producto_uid: string; grupo: string | null; nombre: string; precio: number | null; stock: number | null; orden: number }
export interface Promo { uid: string; nombre: string; tipo: string; datos: Record<string, unknown>; productos: string[]; categorias: string[]; en_mayorista: boolean }

/** Lo reservado por pedidos activos que todavía no pasaron a venta: producto|variante → cantidad. */
export async function reservado(db: DB, localId: string): Promise<Map<string, number>> {
  const ahora = new Date().toISOString()
  const { data, error } = await db.from('pedidos_online').select('estado, retiene_hasta, reserva_hasta, pedidos_online_items(producto_uid, variante_uid, cantidad)')
    .eq('local_id', localId).in('estado', ['esperando_pago', 'nuevo', 'en_preparacion', 'listo']).is('venta_uid', null)
  if (error) throw error
  const m = new Map<string, number>()
  for (const p of data ?? []) {
    if (p.estado === 'esperando_pago' && p.retiene_hasta && p.retiene_hasta < ahora) continue
    if (p.reserva_hasta && p.reserva_hasta < ahora) continue
    for (const i of (p.pedidos_online_items ?? []) as { producto_uid: string; variante_uid: string | null; cantidad: number }[]) {
      const k = `${i.producto_uid}|${i.variante_uid ?? ''}`
      m.set(k, (m.get(k) ?? 0) + Number(i.cantidad))
    }
  }
  return m
}
export const disponible = (stock: number | null, res: Map<string, number>, uid: string, variante?: string | null) =>
  stock == null ? null : Math.max(0, Number(stock) - (res.get(`${uid}|${variante ?? ''}`) ?? 0))

/** Cómo se muestra el stock según la configuración (nunca la cantidad si el dueño no quiere). */
export function stockPublico(d: number | null, modo: ConfigCatalogo['stock']) {
  if (d == null) return { hay: true, cantidad: null }
  return { hay: d > 0, cantidad: modo === 'cantidad' ? d : null }
}

export interface Precios { mayorista: Mayorista | null; cfgM: ConfigMayorista | null; lista: Map<string, number> | null; soloLista: boolean }
export async function contextoPrecios(db: DB, local: LocalCat, m: Mayorista | null): Promise<Precios> {
  if (!m) return { mayorista: null, cfgM: null, lista: null, soloLista: false }
  const cfgM = configMayorista(local.mayorista_config)
  const listaUid = cfgM.precios === 'lista' ? (m.lista_uid ?? cfgM.lista_uid) : null
  if (!listaUid) return { mayorista: m, cfgM, lista: null, soloLista: false }
  const [{ data: l }, { data: ps }] = await Promise.all([
    db.from('online_listas').select('solo_estos').eq('local_id', local.id).eq('uid', listaUid).maybeSingle(),
    db.from('online_listas_precios').select('producto_uid, precio').eq('local_id', local.id).eq('lista_uid', listaUid),
  ])
  return { mayorista: m, cfgM, lista: new Map((ps ?? []).map(p => [p.producto_uid, Number(p.precio)])), soloLista: !!l?.solo_estos }
}
/** Precio unitario (centavos) para este comprador; null = no lo puede ver. */
export function precioPara(p: Producto, v: Variante | null, c: Precios): number | null {
  const base = Number(v?.precio ?? p.precio)
  if (!c.mayorista || !c.cfgM) return base
  if (c.lista) {
    const lp = c.lista.get(p.uid)
    if (lp != null) return lp
    if (c.soloLista) return null
  }
  return Math.round(base * (1 - c.cfgM.pct / 100))
}

export async function promosActivas(db: DB, localId: string, mayorista: boolean): Promise<Promo[]> {
  const hoy = fechaAR(new Date())
  const { data, error } = await db.from('online_promos').select('uid, nombre, tipo, datos, productos, categorias, desde, hasta, en_mayorista').eq('local_id', localId)
  if (error) throw error
  return ((data ?? []) as (Promo & { desde: string | null; hasta: string | null })[])
    .filter(p => (!p.desde || p.desde <= hoy) && (!p.hasta || p.hasta >= hoy) && (!mayorista || p.en_mayorista))
}
const aplica = (pr: Promo, p: Producto) =>
  (!pr.productos.length && !pr.categorias.length) || pr.productos.includes(p.uid) || (!!p.categoria_uid && pr.categorias.includes(p.categoria_uid))

/** Texto corto de la promo de un producto, para mostrar en la tarjeta. */
export function etiquetaPromo(pr: Promo[], p: Producto): string | null {
  const x = pr.find(q => q.tipo !== 'combo' && aplica(q, p))
  if (!x) return null
  const d = x.datos as Record<string, number>
  if (x.tipo === 'nxm') return `${d.lleva}x${d.paga}`
  if (x.tipo === 'pct') return `${d.pct}% off`
  if (x.tipo === 'precio_cantidad') return `Desde ${d.desde} u.`
  if (x.tipo === 'segunda') return `2da al ${d.pct}%`
  return x.nombre
}

// ── Carrito ─────────────────────────────────────────────────────────────────
export interface ItemPedido { uid: string; variante?: string | null; cantidad: number }
export interface Linea {
  producto_uid: string; variante_uid: string | null; nombre: string; variante: string | null; foto: string | null
  cantidad: number; precio: number; bruto: number; descuento: number; total: number; promo: string | null; disponible: number | null; error: string | null
}
export interface Cotizacion {
  lineas: Linea[]; subtotal: number; descuento: number; cupon: { codigo: string; descuento: number } | null; cupon_error: string | null
  envio: number; envio_gratis: boolean; iva: number; total: number; unidades: number
  promos: { nombre: string; descuento: number }[]; pistas: string[]
  minimo: { tipo: string; valor: number; falta: number } | null; errores: string[]
}

export async function cotizar(db: DB, local: LocalCat, c: Precios, items: ItemPedido[], o: {
  cupon?: string | null; entrega?: string | null; zona?: string | null
}): Promise<Cotizacion> {
  const cfg = configCatalogo(local.catalogo_config)
  const uids = [...new Set(items.map(i => i.uid))].slice(0, 100)
  const [{ data: ps }, { data: vs }, promos, res] = await Promise.all([
    db.from('online_productos').select('*').eq('local_id', local.id).eq('en_catalogo', true).in('uid', uids),
    db.from('online_variantes').select('*').eq('local_id', local.id).in('producto_uid', uids),
    promosActivas(db, local.id, !!c.mayorista),
    reservado(db, local.id),
  ])
  const prod = new Map(((ps ?? []) as Producto[]).map(p => [p.uid, p]))
  const vars = new Map(((vs ?? []) as Variante[]).map(v => [v.uid, v]))
  const lineas: Linea[] = []
  const errores: string[] = []
  // Juntar la misma combinación producto + variante.
  const junto = new Map<string, ItemPedido>()
  for (const i of items) {
    const k = `${i.uid}|${i.variante ?? ''}`
    const q = Math.max(0, Math.min(9999, Number(i.cantidad) || 0))
    if (!q) continue
    junto.set(k, { uid: i.uid, variante: i.variante ?? null, cantidad: (junto.get(k)?.cantidad ?? 0) + q })
  }
  for (const i of junto.values()) {
    const p = prod.get(i.uid)
    const v = i.variante ? vars.get(i.variante) ?? null : null
    if (!p || (i.variante && (!v || v.producto_uid !== p.uid))) { errores.push('producto_no_disponible'); continue }
    const precio = precioPara(p, v, c)
    if (precio == null) { errores.push('producto_no_disponible'); continue }
    const disp = disponible(v ? v.stock : p.stock, res, p.uid, v?.uid)
    const error = disp != null && i.cantidad > disp ? 'sin_stock' : null
    if (error) errores.push('sin_stock')
    lineas.push({ producto_uid: p.uid, variante_uid: v?.uid ?? null, nombre: p.nombre, variante: v ? `${v.grupo ? v.grupo + ' ' : ''}${v.nombre}` : null,
      foto: p.fotos?.[0] ?? null, cantidad: i.cantidad, precio, bruto: precio * i.cantidad, descuento: 0, total: precio * i.cantidad,
      promo: null, disponible: disp, error })
  }
  // Promos por línea (la mejor de cada una).
  const aplicadas: { nombre: string; descuento: number }[] = []
  const pistas: string[] = []
  for (const l of lineas) {
    const p = prod.get(l.producto_uid)!
    let mejor = 0, cual: Promo | null = null
    for (const pr of promos) {
      if (pr.tipo === 'combo' || !aplica(pr, p)) continue
      const d = pr.datos as Record<string, number>
      let desc = 0
      if (pr.tipo === 'nxm' && d.lleva > d.paga && d.paga > 0) {
        desc = Math.floor(l.cantidad / d.lleva) * (d.lleva - d.paga) * l.precio
        const resto = l.cantidad % d.lleva
        if (resto > 0) pistas.push(`Sumá ${d.lleva - resto} más de ${l.nombre} y llevás ${d.lleva}x${d.paga}`)
      }
      if (pr.tipo === 'segunda' && Number(d.pct) >= 0 && Number(d.pct) < 100) {
        const pares = Math.floor(l.cantidad / 2)
        desc = Math.round(pares * l.precio * (100 - Number(d.pct)) / 100)
        if (l.cantidad % 2 === 1) pistas.push(`Sumá 1 más de ${l.nombre} y la 2da sale al ${d.pct}%`)
      }
      if (pr.tipo === 'pct') desc = Math.round(l.bruto * Math.min(90, Number(d.pct) || 0) / 100)
      if (pr.tipo === 'precio_cantidad' && l.cantidad >= Number(d.desde) && Number(d.precio) < l.precio) desc = (l.precio - Number(d.precio)) * l.cantidad
      if (desc > mejor) { mejor = desc; cual = pr }
    }
    if (cual) { l.descuento = mejor; l.total = l.bruto - mejor; l.promo = cual.nombre; aplicadas.push({ nombre: cual.nombre, descuento: mejor }) }
  }
  // Combos, sobre las líneas que no tuvieron promo.
  for (const pr of promos.filter(x => x.tipo === 'combo')) {
    const its = (Array.isArray(pr.datos.items) ? pr.datos.items : []) as { uid: string; cantidad: number }[]
    const precio = Number(pr.datos.precio) || 0
    if (!its.length || !precio) continue
    const ls = its.map(it => ({ it, l: lineas.find(l => l.producto_uid === it.uid && !l.promo) }))
    if (ls.some(x => !x.l)) continue
    const veces = Math.min(...ls.map(x => Math.floor(x.l!.cantidad / Math.max(1, x.it.cantidad))))
    if (veces < 1) continue
    const normal = ls.reduce((t, x) => t + x.l!.precio * x.it.cantidad, 0)
    const desc = (normal - precio) * veces
    if (desc <= 0) continue
    // El descuento se reparte en proporción a cada línea.
    let resto = desc
    ls.forEach((x, k) => {
      const parte = k === ls.length - 1 ? resto : Math.round(desc * (x.l!.precio * x.it.cantidad) / normal)
      x.l!.descuento += parte; x.l!.total -= parte; x.l!.promo = pr.nombre; resto -= parte
    })
    aplicadas.push({ nombre: pr.nombre, descuento: desc })
  }
  const subtotal = lineas.reduce((t, l) => t + l.bruto, 0)
  let descuento = lineas.reduce((t, l) => t + l.descuento, 0)
  const unidades = lineas.reduce((t, l) => t + l.cantidad, 0)
  // Cupón.
  let cupon: Cotizacion['cupon'] = null, cupon_error: string | null = null, envioGratisCupon = false
  const codigo = o.cupon ? String(o.cupon).trim().toUpperCase().slice(0, 30) : null
  if (codigo && cfg.cupones && !c.mayorista) {
    const { data: cu } = await db.from('online_cupones').select('*').eq('local_id', local.id).eq('codigo', codigo).maybeSingle()
    if (!cu || (cu.vence && cu.vence < fechaAR(new Date()))) cupon_error = 'El cupón no existe o ya venció'
    else if (subtotal - descuento < Number(cu.minimo)) cupon_error = 'No llegás al mínimo del cupón'
    else {
      let usado = 0
      if (cu.usos_max != null) {
        const { count } = await db.from('pedidos_online').select('id', { count: 'exact', head: true }).eq('local_id', local.id).eq('cupon', codigo).neq('estado', 'cancelado')
        usado = count ?? 0
      }
      if (cu.usos_max != null && usado >= cu.usos_max) cupon_error = 'El cupón ya se usó todas las veces'
      else if (cu.tipo === 'envio') { envioGratisCupon = true; cupon = { codigo, descuento: 0 } }
      else {
        const base = subtotal - descuento
        const d = cu.tipo === 'pct' ? Math.round(base * Math.min(100, Number(cu.valor)) / 100) : Math.min(base, Math.round(Number(cu.valor)))
        cupon = { codigo, descuento: d }; descuento += d
      }
    }
  }
  // Envío.
  let envio = 0, envio_gratis = false
  if (o.entrega === 'envio' && !c.mayorista) {
    const z = cfg.zonas.find(z => z.uid === o.zona)
    if (!z) errores.push('zona')
    else {
      envio_gratis = envioGratisCupon || (z.gratis_desde != null && subtotal - descuento >= z.gratis_desde)
      envio = envio_gratis ? 0 : z.costo
    }
  }
  // IVA (mayorista con precios + IVA).
  const neto = subtotal - descuento
  const iva = c.mayorista && c.cfgM?.mas_iva ? Math.round(neto * c.cfgM.iva_pct / 100) : 0
  // Mínimo del mayorista.
  let minimo: Cotizacion['minimo'] = null
  if (c.mayorista && c.cfgM) {
    const tipo = c.mayorista.minimo_tipo ?? c.cfgM.minimo_tipo
    const valor = Number(c.mayorista.minimo_valor ?? c.cfgM.minimo_valor) || 0
    if (tipo && valor > 0) {
      const llevo = tipo === 'monto' ? neto : unidades
      minimo = { tipo, valor, falta: Math.max(0, valor - llevo) }
      if (minimo.falta > 0) errores.push('minimo')
    }
  }
  if (!lineas.length) errores.push('vacio')
  return { lineas, subtotal, descuento, cupon, cupon_error, envio, envio_gratis, iva, total: neto + envio + iva, unidades,
    promos: aplicadas, pistas: [...new Set(pistas)].slice(0, 2), minimo, errores: [...new Set(errores)] }
}

// ── Mercado Pago ────────────────────────────────────────────────────────────
/** Link de pago del pedido con la cuenta del comercio (misma referencia "sena-" que usa el webhook). */
export async function crearLinkPago(db: DB, o: { licenciaId: number; ref: string; monto: number; titulo: string; vence: string; volverA: string }): Promise<string> {
  const cc = await cuentaConToken(db, { licenciaId: o.licenciaId })
  if (!cc) throw new Error('sin_mp')
  const pref = await mpFetch<any>(cc.token, '/checkout/preferences', {
    method: 'POST', idempotencia: crypto.randomUUID(),
    body: JSON.stringify({
      items: [{ id: o.ref, title: o.titulo.slice(0, 120), quantity: 1, unit_price: Number(aMonto(o.monto)), currency_id: 'ARS' }],
      external_reference: `sena-${o.ref}`,
      expires: true, expiration_date_from: new Date().toISOString(), expiration_date_to: o.vence,
      notification_url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/mp-webhook?source_news=webhooks`,
      back_urls: { success: o.volverA, pending: o.volverA, failure: o.volverA }, auto_return: 'approved',
    }),
  })
  if (!pref?.id || !pref?.init_point) throw new Error('La preferencia no trajo el link')
  const { error } = await db.from('mp_cobros').insert({ licencia_id: o.licenciaId, tipo: 'link', preferencia_id: String(pref.id), monto: o.monto, estado: 'created', venta_ref: o.ref, vence: o.vence })
  if (error) throw error
  return pref.init_point
}
export async function buscarPago(db: DB, licenciaId: number, ref: string): Promise<string | null> {
  const { data } = await db.from('mp_cobros').select('payment_id').eq('licencia_id', licenciaId).eq('tipo', 'link').eq('venta_ref', ref).not('payment_id', 'is', null).limit(1).maybeSingle()
  if (data?.payment_id) return String(data.payment_id)
  const cc = await cuentaConToken(db, { licenciaId })
  if (!cc) return null
  const q = new URLSearchParams({ external_reference: `sena-${ref}`, status: 'approved', limit: '5' })
  const r = await mpFetch<any>(cc.token, `/v1/payments/search?${q}`)
  const p = (r?.results ?? []).find((x: any) => x?.status === 'approved')
  return p ? String(p.id) : null
}
export async function linkPendiente(db: DB, licenciaId: number, ref: string): Promise<string | null> {
  const { data } = await db.from('mp_cobros').select('preferencia_id').eq('licencia_id', licenciaId).eq('tipo', 'link').eq('venta_ref', ref).order('id', { ascending: false }).limit(1).maybeSingle()
  if (!data?.preferencia_id) return null
  const cc = await cuentaConToken(db, { licenciaId })
  if (!cc) return null
  const p = await mpFetch<any>(cc.token, `/checkout/preferences/${encodeURIComponent(data.preferencia_id)}`)
  return p?.init_point ?? null
}
/** Pone al día un pedido que espera el pago: lo confirma si se pagó o lo cancela si venció. */
export async function resolverPagoPedido(db: DB, licenciaId: number, p: { id: string; estado: string; mp_ref: string | null; retiene_hasta: string | null }): Promise<string> {
  if (p.estado !== 'esperando_pago' || !p.mp_ref) return p.estado
  let pago: string | null = null
  try { pago = await buscarPago(db, licenciaId, p.mp_ref) } catch (e) { console.error('buscarPago', e) }
  if (pago) {
    await db.from('pedidos_online').update({ estado: 'nuevo', pago_estado: 'pagado', mp_payment_id: pago, retiene_hasta: null }).eq('id', p.id).eq('estado', 'esperando_pago')
    await db.from('mp_cobros').update({ uso: 'pedido_online', payment_id: pago, estado: 'processed', actualizado: new Date().toISOString() })
      .eq('licencia_id', licenciaId).eq('tipo', 'link').eq('venta_ref', p.mp_ref)
    return 'nuevo'
  }
  if (p.retiene_hasta && Date.parse(p.retiene_hasta) < Date.now()) {
    await db.from('pedidos_online').update({ estado: 'cancelado', motivo: 'No se completó el pago', retiene_hasta: null }).eq('id', p.id).eq('estado', 'esperando_pago')
    return 'cancelado'
  }
  return 'esperando_pago'
}
