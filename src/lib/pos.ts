import { getDb } from '../db'

// Datos del Punto de venta para mostrar (no cambian cómo se vende).

/** Productos más vendidos (por cantidad) en los últimos `dias` días, de mayor a menor. */
export async function masVendidos(dias = 7, limite = 24): Promise<number[]> {
  const db = await getDb()
  const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const filas = await db.select<{ producto_id: number }[]>(
    `SELECT i.producto_id, SUM(i.cantidad) AS cantidad
     FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id JOIN productos p ON p.id = i.producto_id
     WHERE substr(v.fecha, 1, 10) >= ? GROUP BY i.producto_id ORDER BY cantidad DESC LIMIT ?`, [desde, limite])
  return filas.map(f => f.producto_id)
}

/** El número que va a tener la próxima venta (el mismo cálculo que hace confirmarVenta). */
export async function proximoNumeroVenta(): Promise<number> {
  const db = await getDb()
  const f = await db.select<{ max: number | null }[]>('SELECT MAX(numero) AS max FROM ventas_pos')
  return (f[0]?.max ?? 0) + 1
}
