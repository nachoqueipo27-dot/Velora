// Conectores de tiendas online (42): Tiendanube y Mercado Libre. Este archivo es PURO (sin Deno, sin
// base de datos): las Edge Functions le pasan `fetch` y las pruebas (scripts/sync/simuladores) un
// simulador de cada API. Así lo que se prueba sin cuentas reales es el mismo código que corre en
// Supabase.
//
//  - normalizar*: llevan las órdenes, productos y publicaciones de cada plataforma a una forma común
//    (la que entiende la PC: src/lib/conectores/tipos.ts). Montos en CENTAVOS.
//  - catalogo*, publicar*, orden*: las llamadas a cada API (con reintentos ante 429).
//  - asegurarTokenML: el access token de Mercado Libre vence a las 6 h; se renueva con el refresh
//    token, sin que nadie intervenga.

export type TipoConector = 'tiendanube' | 'mercadolibre'

export interface FilaCatalogo {
  externo: string
  /** Variante (Tiendanube) o variación (Mercado Libre); '' si no tiene. */
  variante: string
  nombre: string
  sku: string | null
  codigo: string | null
  /** null = sin control de stock en la plataforma. */
  stock: number | null
  precio: number | null
  estado: 'activo' | 'pausado'
  url: string | null
  /** Mercado Libre Full: el stock lo maneja Mercado Libre. */
  full: boolean
  /** El título parece un pack, combo o kit. */
  pack: boolean
}

export interface ItemOrden { externo: string; variante: string; sku: string | null; nombre: string; cantidad: number; precioUnitario: number }
export type EstadoOrden = 'pagada' | 'pendiente' | 'cancelada' | 'devuelta'
export interface OrdenOnline {
  externo: string
  numero: string
  estado: EstadoOrden
  fecha: string
  items: ItemOrden[]
  /** Lo cobrado por los productos (sin el envío que pagó el comprador), en centavos. */
  total: number
  /** Comisión que informa la plataforma (null = no la informa). */
  comision: number | null
  /** Envío a cargo del vendedor. */
  envio: number
  cliente: { externo: string | null; nombre: string; documento: string | null; email: string | null; telefono: string | null } | null
}

export interface CambioOnline {
  clave: string
  externo: string
  variante: string
  stock?: number
  precio?: number
  pausar?: boolean
  reactivar?: boolean
}
export interface ResultadoCambio { clave: string; ok: boolean; error?: string; estadoOnline?: 'activo' | 'pausado' }

// ── HTTP ─────────────────────────────────────────────────────────────────────

export interface RespuestaHttp { status: number; ok: boolean; texto: string; header: (n: string) => string | null }
export type Http = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<RespuestaHttp>

/** Http con el fetch del entorno (Deno o Node). */
export const httpFetch: Http = async (url, init) => {
  const r = await fetch(url, init)
  return { status: r.status, ok: r.ok, texto: await r.text(), header: n => r.headers.get(n) }
}

export class ErrorApi extends Error {
  constructor(public status: number, public cuerpo: unknown) { super(`La API respondió ${status}`) }
}

const dormir = (ms: number) => new Promise(ok => setTimeout(ok, ms))

/** Pide y parsea JSON; ante 429 espera (Retry-After / x-rate-limit-reset o 1-2-4 s) y reintenta 3 veces. */
async function pedirJson<T = any>(http: Http, url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}, pausa429 = 1000): Promise<{ datos: T; header: (n: string) => string | null }> {
  for (let intento = 0; ; intento++) {
    const r = await http(url, init)
    if (r.status === 429 && intento < 3) {
      const reset = Number(r.header('retry-after')) * 1000 || Number(r.header('x-rate-limit-reset')) || pausa429 * 2 ** intento
      await dormir(Math.min(reset, 5000))
      continue
    }
    let cuerpo: unknown = null
    try { cuerpo = r.texto ? JSON.parse(r.texto) : null } catch { cuerpo = r.texto }
    if (!r.ok) throw new ErrorApi(r.status, cuerpo)
    return { datos: cuerpo as T, header: r.header }
  }
}

// ── Utilidades ───────────────────────────────────────────────────────────────

export const aCentavos = (v: unknown): number => Math.round(Number(v ?? 0) * 100) || 0
const txt = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim())
const PACK = /\b(pack|combo|kit|set)\b|\bx\s?\d{1,3}\b|\b\d{1,3}\s?(u|un|unid|unidades)\b/i
export const parecePack = (titulo: string) => PACK.test(titulo)

// ── Tiendanube ───────────────────────────────────────────────────────────────

export const TN_API = 'https://api.tiendanube.com/v1'
export const TN_EVENTOS_WEBHOOK = ['order/created', 'order/paid', 'order/cancelled', 'order/updated', 'product/created', 'product/updated', 'product/deleted', 'app/uninstalled']

export interface ClienteTN { http: Http; tienda: string; token: string; agente: string; pausa?: number }

const tnHeaders = (c: ClienteTN) => ({ Authentication: `bearer ${c.token}`, 'User-Agent': c.agente, 'Content-Type': 'application/json' })
const tn = <T = any>(c: ClienteTN, ruta: string, init: { method?: string; body?: unknown } = {}) =>
  pedirJson<T>(c.http, `${TN_API}/${c.tienda}${ruta}`, { method: init.method ?? 'GET', headers: tnHeaders(c), body: init.body === undefined ? undefined : JSON.stringify(init.body) }, c.pausa ?? 1000)

/** El nombre de Tiendanube viene por idioma: { es: '…' }. */
const nombreTN = (n: unknown): string => (typeof n === 'string' ? n : (n as any)?.es ?? (n as any)?.pt ?? Object.values((n as object) ?? {})[0] ?? '') as string

export function normalizarProductoTN(p: any): FilaCatalogo[] {
  const nombre = nombreTN(p?.name)
  const variantes: any[] = Array.isArray(p?.variants) && p.variants.length ? p.variants : []
  return variantes.map(v => {
    const valores = (Array.isArray(v?.values) ? v.values : []).map(nombreTN).filter(Boolean).join(' · ')
    return {
      externo: String(p.id), variante: String(v.id), nombre: valores ? `${nombre} · ${valores}` : nombre,
      sku: txt(v?.sku), codigo: txt(v?.barcode),
      stock: v?.stock === null || v?.stock === undefined || v?.stock_management === false ? null : Number(v.stock),
      precio: v?.price != null ? aCentavos(v.price) : null,
      estado: p?.published === false ? 'pausado' : 'activo',
      url: txt(p?.canonical_url), full: false, pack: parecePack(nombre),
    }
  })
}

export function normalizarOrdenTN(o: any): OrdenOnline {
  const pago = String(o?.payment_status ?? '')
  const estado: EstadoOrden = pago === 'refunded' ? 'devuelta'
    : o?.status === 'cancelled' || pago === 'voided' ? 'cancelada'
    : pago === 'paid' ? 'pagada' : 'pendiente'
  const items: ItemOrden[] = (Array.isArray(o?.products) ? o.products : []).map((p: any) => ({
    externo: String(p.product_id), variante: String(p.variant_id ?? ''), sku: txt(p.sku), nombre: String(p.name ?? 'Producto online'),
    cantidad: Number(p.quantity ?? 1), precioUnitario: aCentavos(p.price),
  }))
  const envioCliente = aCentavos(o?.shipping_cost_customer)
  const c = o?.customer
  return {
    externo: String(o.id), numero: String(o.number ?? o.id), estado,
    fecha: String(o?.paid_at ?? o?.created_at ?? new Date().toISOString()),
    items, total: Math.max(0, aCentavos(o?.total) - envioCliente), comision: null, envio: aCentavos(o?.shipping_cost_owner),
    cliente: c ? { externo: c.id != null ? String(c.id) : null, nombre: String(c.name ?? 'Cliente Tiendanube'), documento: txt(c.identification), email: txt(c.email), telefono: txt(c.phone) } : null,
  }
}

/** Una página del catálogo. cursor = número de página (1 si no viene). */
export async function catalogoTN(c: ClienteTN, cursor: string | null): Promise<{ filas: FilaCatalogo[]; cursor: string | null; total: number }> {
  const pagina = Math.max(1, Number(cursor) || 1)
  const porPagina = 50
  const r = await tn<any[]>(c, `/products?page=${pagina}&per_page=${porPagina}&fields=id,name,variants,published,canonical_url`)
  const total = Number(r.header('x-total-count')) || (r.datos?.length ?? 0)
  const filas = (r.datos ?? []).flatMap(normalizarProductoTN)
  return { filas, cursor: pagina * porPagina < total ? String(pagina + 1) : null, total }
}

export async function ordenTN(c: ClienteTN, id: string): Promise<OrdenOnline> {
  return normalizarOrdenTN((await tn(c, `/orders/${encodeURIComponent(id)}`)).datos)
}

export async function productoTN(c: ClienteTN, id: string): Promise<FilaCatalogo[]> {
  return normalizarProductoTN((await tn(c, `/products/${encodeURIComponent(id)}`)).datos)
}

export async function ordenesRecientesTN(c: ClienteTN, desde: string): Promise<OrdenOnline[]> {
  const r = await tn<any[]>(c, `/orders?created_at_min=${encodeURIComponent(desde)}&per_page=50`)
  return (r.datos ?? []).map(normalizarOrdenTN)
}

/** Publica stock, precio y pausa de cada variante. Sigue con las demás si una falla. */
export async function publicarTN(c: ClienteTN, cambios: CambioOnline[], espera = 350): Promise<ResultadoCambio[]> {
  const res: ResultadoCambio[] = []
  for (const k of cambios) {
    try {
      const cuerpo: Record<string, unknown> = {}
      if (k.stock !== undefined) cuerpo.stock = Math.max(0, Math.floor(k.stock))
      if (k.precio !== undefined) cuerpo.price = (k.precio / 100).toFixed(2)
      if (Object.keys(cuerpo).length) { await tn(c, `/products/${k.externo}/variants/${k.variante}`, { method: 'PUT', body: cuerpo }); await dormir(espera) }
      let estadoOnline: 'activo' | 'pausado' | undefined
      if (k.pausar || k.reactivar) {
        await tn(c, `/products/${k.externo}`, { method: 'PUT', body: { published: !k.pausar } })
        estadoOnline = k.pausar ? 'pausado' : 'activo'
        await dormir(espera)
      }
      res.push({ clave: k.clave, ok: true, estadoOnline })
    } catch (e) {
      res.push({ clave: k.clave, ok: false, error: e instanceof ErrorApi ? `Tiendanube respondió ${e.status}` : String(e) })
    }
  }
  return res
}

/** HMAC del webhook de Tiendanube: x-linkedstore-hmac-sha256 = HMAC-SHA256(cuerpo, client secret) en hex. */
export async function firmaTNValida(cuerpo: string, firma: string | null, secreto: string): Promise<boolean> {
  if (!firma || !secreto) return false
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const hex = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(cuerpo))), b => b.toString(16).padStart(2, '0')).join('')
  // Comparación de largo fijo.
  const a = firma.trim().toLowerCase()
  if (a.length !== hex.length) return false
  let d = 0
  for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ a.charCodeAt(i)
  return d === 0
}

// ── Mercado Libre ────────────────────────────────────────────────────────────

export const ML_API = 'https://api.mercadolibre.com'
export interface ClienteML { http: Http; token: string; usuario: string; pausa?: number }

const ml = <T = any>(c: ClienteML, ruta: string, init: { method?: string; body?: unknown } = {}) =>
  pedirJson<T>(c.http, ruta.startsWith('http') ? ruta : `${ML_API}${ruta}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }, c.pausa ?? 1000)

/** SKU de una publicación o variación: seller_custom_field o el atributo SELLER_SKU. */
function skuML(x: any): string | null {
  const attr = [...(x?.attributes ?? []), ...(x?.attribute_combinations ?? [])].find((a: any) => a?.id === 'SELLER_SKU')
  return txt(x?.seller_custom_field) ?? txt(attr?.value_name)
}
function gtinML(x: any): string | null {
  const a = (x?.attributes ?? []).find((a: any) => a?.id === 'GTIN')
  return txt(a?.value_name)
}

export function normalizarItemML(it: any): FilaCatalogo[] {
  const full = it?.shipping?.logistic_type === 'fulfillment'
  const estado: 'activo' | 'pausado' = it?.status === 'active' ? 'activo' : 'pausado'
  const base = { externo: String(it.id), url: txt(it?.permalink), full, estado, pack: parecePack(String(it?.title ?? '')) }
  const vars: any[] = Array.isArray(it?.variations) ? it.variations : []
  if (!vars.length) {
    return [{ ...base, variante: '', nombre: String(it?.title ?? ''), sku: skuML(it), codigo: gtinML(it), stock: it?.available_quantity ?? null, precio: it?.price != null ? aCentavos(it.price) : null }]
  }
  return vars.map(v => {
    const valores = (v?.attribute_combinations ?? []).map((a: any) => a?.value_name).filter(Boolean).join(' · ')
    return {
      ...base, variante: String(v.id), nombre: valores ? `${it.title} · ${valores}` : String(it.title ?? ''),
      sku: skuML(v) ?? skuML(it), codigo: gtinML(v) ?? gtinML(it), stock: v?.available_quantity ?? null,
      precio: v?.price != null ? aCentavos(v.price) : it?.price != null ? aCentavos(it.price) : null,
    }
  })
}

/**
 * Una orden de Mercado Libre, o las de un pack (carrito): todas juntas, una sola venta.
 * sale_fee es por unidad: la comisión es sale_fee × cantidad.
 */
export function normalizarOrdenML(ordenes: any[], envio = 0): OrdenOnline {
  const o = ordenes[0]
  const pack = o?.pack_id ? String(o.pack_id) : null
  const estados = ordenes.map(x => String(x?.status ?? ''))
  const reembolsada = (x: any) => Array.isArray(x?.payments) && x.payments.length > 0 && x.payments.every((p: any) => p?.status === 'refunded')
  const estado: EstadoOrden = ordenes.every(reembolsada) ? 'devuelta'
    : estados.every(s => s === 'cancelled') ? 'cancelada'
    : estados.every(s => s === 'paid' || s === 'partially_refunded') ? 'pagada' : 'pendiente'
  const items: ItemOrden[] = ordenes.flatMap(x => (x?.order_items ?? []).map((i: any) => ({
    externo: String(i?.item?.id), variante: i?.item?.variation_id ? String(i.item.variation_id) : '', sku: txt(i?.item?.seller_sku),
    nombre: String(i?.item?.title ?? 'Publicación'), cantidad: Number(i?.quantity ?? 1), precioUnitario: aCentavos(i?.unit_price),
  })))
  const comision = ordenes.reduce((t, x) => t + (x?.order_items ?? []).reduce((s: number, i: any) => s + aCentavos(i?.sale_fee) * Number(i?.quantity ?? 1), 0), 0)
  const b = o?.buyer
  return {
    externo: pack ? `pack-${pack}` : String(o.id), numero: pack ?? String(o.id), estado,
    fecha: String(o?.date_closed ?? o?.date_created ?? new Date().toISOString()),
    items, total: ordenes.reduce((t, x) => t + aCentavos(x?.total_amount), 0), comision, envio,
    cliente: b ? { externo: b.id != null ? String(b.id) : null, nombre: [b.first_name, b.last_name].filter(Boolean).join(' ').trim() || String(b.nickname ?? 'Cliente Mercado Libre'), documento: null, email: null, telefono: null } : null,
  }
}

const deAVeinte = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / 20) }, (_, i) => xs.slice(i * 20, i * 20 + 20))

/** Publicaciones activas y pausadas. cursor = JSON { estado, scroll }. */
export async function catalogoML(c: ClienteML, cursor: string | null): Promise<{ filas: FilaCatalogo[]; cursor: string | null; total: number }> {
  const cur: { estado: 'active' | 'paused'; scroll: string | null; total?: number } = cursor ? JSON.parse(cursor) : { estado: 'active', scroll: null }
  if (cur.total === undefined) {
    const [a, p] = await Promise.all(['active', 'paused'].map(s => ml(c, `/users/${c.usuario}/items/search?status=${s}&limit=1`)))
    cur.total = Number(a.datos?.paging?.total ?? 0) + Number(p.datos?.paging?.total ?? 0)
  }
  const r = await ml(c, `/users/${c.usuario}/items/search?status=${cur.estado}&search_type=scan&limit=50${cur.scroll ? `&scroll_id=${encodeURIComponent(cur.scroll)}` : ''}`)
  const ids: string[] = r.datos?.results ?? []
  const filas: FilaCatalogo[] = []
  for (const grupo of deAVeinte(ids)) {
    const m = await ml<any[]>(c, `/items?ids=${grupo.join(',')}&include_attributes=all`)
    for (const x of m.datos ?? []) if (x?.code === 200 && x.body) filas.push(...normalizarItemML(x.body))
  }
  let siguiente: string | null = null
  if (ids.length > 0 && r.datos?.scroll_id) siguiente = JSON.stringify({ estado: cur.estado, scroll: r.datos.scroll_id, total: cur.total })
  else if (cur.estado === 'active') siguiente = JSON.stringify({ estado: 'paused', scroll: null, total: cur.total })
  return { filas, cursor: siguiente, total: cur.total }
}

export async function itemML(c: ClienteML, id: string): Promise<FilaCatalogo[]> {
  return normalizarItemML((await ml(c, `/items/${encodeURIComponent(id)}?include_attributes=all`)).datos)
}

/** La orden (con las demás de su pack) y el envío a cargo del vendedor (si se puede saber). */
export async function ordenML(c: ClienteML, id: string): Promise<OrdenOnline> {
  const o = (await ml(c, `/orders/${encodeURIComponent(id)}`)).datos
  let ordenes = [o]
  if (o?.pack_id) {
    const p = (await ml(c, `/packs/${o.pack_id}`)).datos
    const ids: string[] = (p?.orders ?? []).map((x: any) => String(x.id))
    ordenes = await Promise.all(ids.map(async x => (x === String(o.id) ? o : (await ml(c, `/orders/${x}`)).datos)))
  }
  let envio = 0
  const envioId = o?.shipping?.id
  if (envioId) {
    try {
      const costos = (await ml(c, `/shipments/${envioId}/costs`)).datos
      envio = aCentavos(costos?.senders?.[0]?.cost)
    } catch { /* sin datos del envío: queda en 0 */ }
  }
  return normalizarOrdenML(ordenes, envio)
}

export async function ordenesRecientesML(c: ClienteML, desde: string): Promise<OrdenOnline[]> {
  const r = await ml(c, `/orders/search?seller=${c.usuario}&order.date_created.from=${encodeURIComponent(desde)}&sort=date_desc&limit=50`)
  const porClave = new Map<string, any[]>()
  for (const o of r.datos?.results ?? []) {
    const k = o?.pack_id ? `pack-${o.pack_id}` : String(o.id)
    porClave.set(k, [...(porClave.get(k) ?? []), o])
  }
  return [...porClave.values()].map(os => normalizarOrdenML(os))
}

/** Publica stock, precio y pausa. Con variaciones, cada una por su lado (sin tocar las demás). */
export async function publicarML(c: ClienteML, cambios: CambioOnline[]): Promise<ResultadoCambio[]> {
  const res: ResultadoCambio[] = []
  for (const k of cambios) {
    try {
      const ruta = k.variante ? `/items/${k.externo}/variations/${k.variante}` : `/items/${k.externo}`
      const cuerpo: Record<string, unknown> = {}
      if (k.stock !== undefined) cuerpo.available_quantity = Math.max(0, Math.floor(k.stock))
      if (k.precio !== undefined) cuerpo.price = k.precio / 100
      let estadoOnline: 'activo' | 'pausado' | undefined
      if (Object.keys(cuerpo).length) await ml(c, ruta, { method: 'PUT', body: cuerpo })
      if (k.pausar || k.reactivar) {
        const it = (await ml(c, `/items/${k.externo}`, { method: 'PUT', body: { status: k.pausar ? 'paused' : 'active' } })).datos
        estadoOnline = it?.status === 'active' ? 'activo' : 'pausado'
      }
      res.push({ clave: k.clave, ok: true, estadoOnline })
    } catch (e) {
      res.push({ clave: k.clave, ok: false, error: e instanceof ErrorApi ? `Mercado Libre respondió ${e.status}` : String(e) })
    }
  }
  return res
}

export interface TokensML { access_token: string; refresh_token?: string; expires_in?: number; user_id?: number }

/** Canjea el código o renueva (POST /oauth/token, form). */
export async function pedirTokensML(http: Http, datos: Record<string, string>): Promise<TokensML> {
  const r = await pedirJson<TokensML>(http, `${ML_API}/oauth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(datos).toString(),
  })
  return r.datos
}

export interface CuentaConToken { access: string; refresh: string | null; vence: number | null }

/**
 * El access token vigente: si vence en menos de 30 minutos, se renueva con el refresh token y se
 * guarda. Los refresh tokens de Mercado Libre son de un solo uso: si otro pedido ya lo renovó
 * (invalid_grant), se vuelve a leer la cuenta y se usa el nuevo.
 */
export async function asegurarTokenML(o: {
  cuenta: CuentaConToken; ahora: number
  renovar: (refresh: string) => Promise<TokensML>
  guardar: (t: TokensML) => Promise<void>
  releer: () => Promise<CuentaConToken | null>
}): Promise<string> {
  const { cuenta, ahora } = o
  if (!cuenta.refresh || cuenta.vence === null || cuenta.vence - ahora > 30 * 60_000) return cuenta.access
  try {
    const t = await o.renovar(cuenta.refresh)
    await o.guardar(t)
    return t.access_token
  } catch (e) {
    const otra = await o.releer()
    if (otra && otra.access !== cuenta.access && (otra.vence === null || otra.vence > ahora)) return otra.access
    throw e
  }
}
