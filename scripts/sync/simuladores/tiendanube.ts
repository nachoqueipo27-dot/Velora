// Tiendanube simulada (42): la API REST de una tienda (productos, variantes, órdenes) con las mismas
// rutas y formatos que la real, para probar los conectores sin cuenta. Guarda cada llamada que
// cambia algo, para contar cuántas veces se publicó.
import { TN_API, type Http } from '../../../supabase/functions/_shared/conectores-core'

export interface LlamadaSim { metodo: string; ruta: string; cuerpo: any }

export class TiendanubeSim {
  tienda = '777'
  token = 'TOKEN-TN'
  productos: any[] = []
  ordenes = new Map<string, any>()
  llamadas: LlamadaSim[] = []

  producto(id: number, nombre: string, variantes: { id: number; sku?: string; barcode?: string; stock: number | null; price?: string; values?: string[] }[], publicado = true) {
    this.productos.push({
      id, name: { es: nombre }, published: publicado, canonical_url: `https://almacen.mitiendanube.com/productos/${id}`,
      variants: variantes.map(v => ({ id: v.id, sku: v.sku ?? null, barcode: v.barcode ?? null, stock: v.stock, stock_management: v.stock !== null, price: v.price ?? '1000.00', values: (v.values ?? []).map(x => ({ es: x })) })),
    })
  }

  orden(o: { id: number; number: number; payment_status: string; status?: string; items: { product_id: number; variant_id: number; quantity: number; price: string; name: string }[]; cliente?: string; envioCliente?: string; envioVendedor?: string }) {
    const sub = o.items.reduce((t, i) => t + Number(i.price) * i.quantity, 0)
    this.ordenes.set(String(o.id), {
      id: o.id, number: o.number, payment_status: o.payment_status, status: o.status ?? 'open', created_at: '2026-12-10T14:30:00+0000', paid_at: o.payment_status === 'paid' ? '2026-12-10T14:31:00+0000' : null,
      products: o.items.map(i => ({ ...i, sku: null })), subtotal: sub.toFixed(2), total: (sub + Number(o.envioCliente ?? 0)).toFixed(2),
      shipping_cost_customer: o.envioCliente ?? '0.00', shipping_cost_owner: o.envioVendedor ?? '0.00',
      customer: o.cliente ? { id: 9, name: o.cliente, identification: '30111222', email: 'cliente@ejemplo.com', phone: '1155550000' } : null,
    })
  }

  cambios = () => this.llamadas.filter(l => l.metodo !== 'GET')
  variante = (vid: number) => this.productos.flatMap(p => p.variants).find((v: any) => v.id === vid)

  http: Http = async (url, init = {}) => {
    const metodo = init.method ?? 'GET'
    const resp = (status: number, cuerpo: unknown, headers: Record<string, string> = {}) =>
      ({ status, ok: status < 400, texto: JSON.stringify(cuerpo), header: (n: string) => headers[n.toLowerCase()] ?? null })
    if (init.headers?.Authentication !== `bearer ${this.token}`) return resp(401, { code: 401, message: 'Unauthorized' })
    const u = new URL(url)
    const base = `${new URL(TN_API).pathname}/${this.tienda}`
    const ruta = u.pathname.slice(base.length)
    const cuerpo = init.body ? JSON.parse(init.body) : null
    if (metodo !== 'GET') this.llamadas.push({ metodo, ruta, cuerpo })
    let m: RegExpMatchArray | null
    if (metodo === 'GET' && ruta === '/products') {
      const pag = Number(u.searchParams.get('page') ?? 1), por = Number(u.searchParams.get('per_page') ?? 30)
      return resp(200, this.productos.slice((pag - 1) * por, pag * por), { 'x-total-count': String(this.productos.length) })
    }
    if ((m = ruta.match(/^\/products\/(\d+)$/))) {
      const p = this.productos.find(x => String(x.id) === m![1])
      if (!p) return resp(404, { code: 404 })
      if (metodo === 'PUT' && cuerpo && 'published' in cuerpo) p.published = cuerpo.published
      return resp(200, p)
    }
    if ((m = ruta.match(/^\/products\/(\d+)\/variants\/(\d+)$/)) && metodo === 'PUT') {
      const v = this.variante(Number(m[2]))
      if (!v) return resp(404, { code: 404 })
      if ('stock' in cuerpo) v.stock = cuerpo.stock
      if ('price' in cuerpo) v.price = cuerpo.price
      return resp(200, v)
    }
    if ((m = ruta.match(/^\/orders\/(\d+)$/))) {
      const o = this.ordenes.get(m[1])
      return o ? resp(200, o) : resp(404, { code: 404 })
    }
    if (ruta === '/orders') return resp(200, [...this.ordenes.values()])
    return resp(404, { code: 404, ruta })
  }
}
