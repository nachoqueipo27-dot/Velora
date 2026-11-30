import { getDb } from '../db'
import { proximoNumero } from './numeracion'

// Datos del Punto de venta para mostrar (no cambian cómo se vende).

/** Largo máximo de la descripción de una línea en el comprobante de ARCA (nombre + nota). */
export const LARGO_DESCRIPCION_FISCAL = 120

/**
 * El nombre de una línea con su nota ("Gaseosa — bien fría"), para el ticket y el comprobante. Desde
 * la 4.0 (43) la nota va en su propia columna (items_venta_pos.nota) y no en el nombre: los reportes
 * agrupan por nombre. Con `largo`, si no entra se corta la nota (el nombre del producto, nunca).
 */
export function nombreConNota(nombre: string, nota: string | null | undefined, largo?: number): string {
  const n = nota?.trim()
  if (!n) return nombre
  const completo = `${nombre} — ${n}`
  if (!largo || completo.length <= largo) return completo
  const lugar = largo - nombre.length - 4 // " — " y "…"
  return lugar > 0 ? `${nombre} — ${n.slice(0, lugar).trimEnd()}…` : nombre
}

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
  return proximoNumero(db, 'ventas_pos')
}
