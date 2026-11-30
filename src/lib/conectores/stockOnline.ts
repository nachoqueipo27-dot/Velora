import { getDb } from '../../db'
import { stockPorMovimientos } from '../../sync/stock'
import { estaPc } from './datos'
import type { Conector } from './tipos'

// Conectores (42): qué stock se publica online. Velora es la dueña del stock: online se publica el
// del local elegido (o la suma de varios) menos el stock de seguridad, en unidades del vínculo (un
// pack de 3 publica stock / 3). Nunca negativo.

type Base = Awaited<ReturnType<typeof getDb>>

export const stockParaPublicar = (stock: number, seguridad: number, unidades = 1): number =>
  Math.max(0, Math.floor((stock - seguridad) / (unidades > 0 ? unidades : 1) + 1e-9))

/** Los locales cuyo stock publica el conector (por defecto, el de la PC que procesa). */
export async function localesDelConector(c: Conector, db?: Base): Promise<string[]> {
  return c.localesStock?.length ? c.localesStock : [(await estaPc(db)).localId]
}

/** Stock de un producto simple en esos locales (con 1 PC, el de siempre). */
async function stockSimple(db: Base, productoId: number, locales: string[], porMovimientos: boolean): Promise<number> {
  if (porMovimientos) {
    const [r] = await db.select<{ s: number }[]>(
      `SELECT COALESCE(SUM(cantidad), 0) AS s FROM stock_locales WHERE producto_id = ? AND local_id IN (${locales.map(() => '?').join(', ')})`, [productoId, ...locales])
    return Number(r?.s ?? 0)
  }
  const [r] = await db.select<{ stock: number }[]>('SELECT stock FROM productos WHERE id = ?', [productoId])
  return Number(r?.stock ?? 0)
}

/**
 * Stock del producto para el conector (antes de restar la seguridad). Un conjunto (combo) tiene lo
 * que alcanzan sus componentes. null si el producto no lleva stock (servicio, paquete) o no existe.
 */
export async function stockDelProducto(productoId: number, locales: string[], db?: Base): Promise<number | null> {
  const d = db ?? await getDb()
  const [p] = await d.select<{ tipo: string }[]>('SELECT tipo FROM productos WHERE id = ?', [productoId])
  if (!p || p.tipo === 'servicio' || p.tipo === 'paquete' || p.tipo === 'libre') return null
  const porMov = await stockPorMovimientos(d)
  if (p.tipo !== 'conjunto') return stockSimple(d, productoId, locales, porMov)
  const comps = await d.select<{ componente_id: number; cantidad: number }[]>('SELECT componente_id, cantidad FROM conjunto_componentes WHERE conjunto_id = ?', [productoId])
  if (!comps.length) return 0
  let min = Infinity
  for (const c of comps) min = Math.min(min, Math.floor((await stockSimple(d, c.componente_id, locales, porMov)) / (c.cantidad || 1) + 1e-9))
  return Number.isFinite(min) ? min : 0
}

/** Stock de seguridad del producto: el suyo, o el del conector. */
export async function seguridadDe(productoId: number, c: Conector, db?: Base): Promise<number> {
  const d = db ?? await getDb()
  const [r] = await d.select<{ s: number | null }[]>('SELECT stock_seguridad_online AS s FROM productos WHERE id = ?', [productoId])
  return r?.s ?? c.stockSeguridad
}
