// Mercado Libre simulado (42): publicaciones (con variaciones y Full), búsqueda por scan, multiget,
// órdenes, packs, costos de envío y el OAuth (el access token vence; el refresh es de un solo uso),
// con las mismas rutas y formatos que la API real.
import { ML_API, type Http } from '../../../supabase/functions/_shared/conectores-core'
import type { LlamadaSim } from './tiendanube'

export class MercadoLibreSim {
  usuario = '468424240'
  access = 'ML-A1'
  refresh = 'ML-R1'
  private n = 1
  items = new Map<string, any>()
  ordenes = new Map<string, any>()
  packs = new Map<string, string[]>()
  envios = new Map<string, number>()
  llamadas: LlamadaSim[] = []
  renovaciones = 0

  item(id: string, i: { titulo: string; sku?: string; gtin?: string; stock: number; precio?: number; estado?: 'active' | 'paused'; full?: boolean; variaciones?: { id: number; sku?: string; stock: number; valor: string }[] }) {
    this.items.set(id, {
      id, title: i.titulo, price: i.precio ?? 1000, available_quantity: i.stock, status: i.estado ?? 'active', permalink: `https://articulo.mercadolibre.com.ar/${id}`,
      seller_custom_field: i.sku ?? null, attributes: i.gtin ? [{ id: 'GTIN', value_name: i.gtin }] : [],
      shipping: { logistic_type: i.full ? 'fulfillment' : 'cross_docking' },
      variations: (i.variaciones ?? []).map(v => ({ id: v.id, available_quantity: v.stock, price: i.precio ?? 1000, seller_custom_field: v.sku ?? null, attribute_combinations: [{ id: 'COLOR', value_name: v.valor }], attributes: [] })),
    })
  }

  orden(o: { id: number; pack?: number; status: string; items: { item: string; variacion?: number; cantidad: number; precio: number; fee: number; titulo: string }[]; envio?: number; costoEnvio?: number; reembolsada?: boolean }) {
    this.ordenes.set(String(o.id), {
      id: o.id, pack_id: o.pack ?? null, status: o.status, date_created: '2026-12-10T14:28:00.000-03:00', date_closed: '2026-12-10T14:28:30.000-03:00',
      order_items: o.items.map(i => ({ item: { id: i.item, variation_id: i.variacion ?? null, title: i.titulo, seller_sku: null }, quantity: i.cantidad, unit_price: i.precio, sale_fee: i.fee })),
      total_amount: o.items.reduce((t, i) => t + i.precio * i.cantidad, 0),
      buyer: { id: 55, nickname: 'COMPRADOR55', first_name: 'Ana', last_name: 'Pérez' },
      payments: [{ status: o.reembolsada ? 'refunded' : o.status === 'paid' ? 'approved' : 'pending' }],
      shipping: o.envio ? { id: o.envio } : null,
    })
    if (o.pack) this.packs.set(String(o.pack), [...(this.packs.get(String(o.pack)) ?? []).filter(x => x !== String(o.id)), String(o.id)])
    if (o.envio && o.costoEnvio !== undefined) this.envios.set(String(o.envio), o.costoEnvio)
  }

  cambios = () => this.llamadas.filter(l => l.metodo !== 'GET' && !l.ruta.startsWith('/oauth'))

  /** El token vence (para probar la renovación). */
  vencerToken() { this.access = `vencido-${this.access}` }

  http: Http = async (url, init = {}) => {
    const metodo = init.method ?? 'GET'
    const resp = (status: number, cuerpo: unknown) => ({ status, ok: status < 400, texto: JSON.stringify(cuerpo), header: () => null })
    const u = new URL(url)
    const base = new URL(ML_API).pathname.replace(/\/$/, '')
    const ruta = u.pathname.slice(base.length)
    if (ruta === '/oauth/token' && metodo === 'POST') {
      const d = new URLSearchParams(init.body ?? '')
      if (d.get('grant_type') !== 'refresh_token' || d.get('refresh_token') !== this.refresh) return resp(400, { error: 'invalid_grant' })
      this.n++
      this.renovaciones++
      this.access = `ML-A${this.n}`
      this.refresh = `ML-R${this.n}`
      return resp(200, { access_token: this.access, refresh_token: this.refresh, expires_in: 21600, user_id: Number(this.usuario) })
    }
    if (init.headers?.Authorization !== `Bearer ${this.access}`) return resp(401, { message: 'invalid access token', status: 401 })
    const cuerpo = init.body ? JSON.parse(init.body) : null
    if (metodo !== 'GET') this.llamadas.push({ metodo, ruta, cuerpo })
    let m: RegExpMatchArray | null
    if ((m = ruta.match(/^\/users\/(\d+)\/items\/search$/))) {
      const estado = u.searchParams.get('status')
      const ids = [...this.items.values()].filter(i => i.status === estado).map(i => i.id)
      if (u.searchParams.get('search_type') !== 'scan') return resp(200, { results: ids.slice(0, 1), paging: { total: ids.length } })
      return resp(200, u.searchParams.get('scroll_id') ? { results: [], scroll_id: null, paging: { total: ids.length } } : { results: ids, scroll_id: 'scroll-1', paging: { total: ids.length } })
    }
    if (ruta === '/items' && metodo === 'GET') {
      return resp(200, (u.searchParams.get('ids') ?? '').split(',').map(id => (this.items.has(id) ? { code: 200, body: this.items.get(id) } : { code: 404, body: null })))
    }
    if ((m = ruta.match(/^\/items\/([A-Z0-9]+)$/))) {
      const it = this.items.get(m[1])
      if (!it) return resp(404, { message: 'not found' })
      if (metodo === 'PUT') {
        if ('available_quantity' in cuerpo) { it.available_quantity = cuerpo.available_quantity; if (cuerpo.available_quantity === 0) it.status = 'paused' }
        if ('price' in cuerpo) it.price = cuerpo.price
        if ('status' in cuerpo) it.status = cuerpo.status
      }
      return resp(200, it)
    }
    if ((m = ruta.match(/^\/items\/([A-Z0-9]+)\/variations\/(\d+)$/)) && metodo === 'PUT') {
      const v = this.items.get(m[1])?.variations.find((x: any) => String(x.id) === m![2])
      if (!v) return resp(404, { message: 'not found' })
      if ('available_quantity' in cuerpo) v.available_quantity = cuerpo.available_quantity
      if ('price' in cuerpo) v.price = cuerpo.price
      return resp(200, v)
    }
    if ((m = ruta.match(/^\/orders\/(\d+)$/))) { const o = this.ordenes.get(m[1]); return o ? resp(200, o) : resp(404, { message: 'not found' }) }
    if ((m = ruta.match(/^\/packs\/(\d+)$/))) return resp(200, { id: Number(m[1]), orders: (this.packs.get(m[1]) ?? []).map(id => ({ id: Number(id) })) })
    if ((m = ruta.match(/^\/shipments\/(\d+)\/costs$/))) return resp(200, { senders: [{ cost: this.envios.get(m[1]) ?? 0 }] })
    if (ruta === '/orders/search') return resp(200, { results: [...this.ordenes.values()] })
    return resp(404, { message: 'not found', ruta })
  }
}
