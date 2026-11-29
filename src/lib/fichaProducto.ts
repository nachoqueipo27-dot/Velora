import { BASE_CAJA } from './numeracion'
import { getDb } from '../db'
import { itemsDeVentas } from '../store/cajaStore'
import type { ItemVentaCaja } from '../types/caja'
import type { ModuleId } from '../store/navigationStore'

// Datos de la ficha del producto (Producto.dc.html) que no están en el store: historial de
// precios y costos, la última compra y de dónde viene cada movimiento de stock.

export interface CambioPrecio {
  id: number
  tipo: 'precio' | 'costo'
  anterior: number
  nuevo: number
  porcentaje: number | null
  motivo: string | null
  aplicadoPor: string
  fecha: string
}

export async function historialDePrecios(productoId: number): Promise<CambioPrecio[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT id, COALESCE(tipo, 'precio') AS tipo, precio_anterior, precio_nuevo, porcentaje, motivo, aplicado_por, fecha
     FROM historial_precios WHERE producto_id = ? ORDER BY fecha DESC, id DESC LIMIT 50`, [productoId])
  return filas.map(r => ({
    id: r.id, tipo: r.tipo === 'costo' ? 'costo' : 'precio', anterior: r.precio_anterior, nuevo: r.precio_nuevo,
    porcentaje: r.porcentaje ?? null, motivo: r.motivo ?? null, aplicadoPor: r.aplicado_por, fecha: r.fecha,
  }))
}

export interface UltimaCompra { proveedor: string; proveedorId: number; fecha: string; cantidad: number; costo: number }

/** La última recepción confirmada en la que entró este producto. */
export async function ultimaCompra(productoId: number): Promise<UltimaCompra | null> {
  const db = await getDb()
  const [f] = await db.select<any[]>(
    `SELECT pr.nombre, pr.id AS proveedor_id, r.confirmado_en, SUM(ir.cantidad) AS cantidad, MAX(ir.costo_cobrado) AS costo
     FROM items_recepcion ir JOIN recepciones r ON r.id = ir.recepcion_id JOIN proveedores pr ON pr.id = r.proveedor_id
     WHERE ir.producto_id = ? AND r.estado = 'confirmada' AND ir.cantidad > 0
     GROUP BY r.id ORDER BY r.confirmado_en DESC, r.id DESC LIMIT 1`, [productoId])
  return f ? { proveedor: f.nombre, proveedorId: f.proveedor_id, fecha: f.confirmado_en, cantidad: f.cantidad, costo: f.costo ?? 0 } : null
}

/** De dónde viene un movimiento de stock, según su motivo ("Venta POS #012", "Ingreso #0003"…). */
export type OrigenStock =
  | { tipo: 'venta'; numero: number }
  | { tipo: 'ingreso' }
  | { tipo: 'recepcion' }
  | { tipo: 'modulo'; modulo: ModuleId; texto: string }
  | { tipo: 'ajuste' }

export function origenDelMotivo(motivo: string | null): OrigenStock {
  const m = motivo ?? ''
  // "Venta POS #142" (1 PC) o "Venta POS #2-000142" (caja 2, multi-local).
  const venta = /^Venta POS #(?:(\d)-)?(\d+)/.exec(m)
  if (venta) return { tipo: 'venta', numero: (venta[1] ? Number(venta[1]) * BASE_CAJA : 0) + Number(venta[2]) }
  if (/^Ingreso #/.test(m)) return { tipo: 'ingreso' }
  if (/^Recepción #/.test(m)) return { tipo: 'recepcion' }
  if (/^Devolución #/.test(m)) return { tipo: 'modulo', modulo: 'devoluciones', texto: 'Ver devoluciones' }
  if (/^OT #/.test(m)) return { tipo: 'modulo', modulo: 'ordenes-trabajo', texto: 'Ver órdenes de trabajo' }
  return { tipo: 'ajuste' }
}

export interface DetalleVenta { items: ItemVentaCaja[]; total: number; formaPago: string; empleado: string | null }

/** Lo que tuvo una venta del POS, por su número. */
export async function detalleDeVenta(numero: number): Promise<DetalleVenta | null> {
  const db = await getDb()
  const [v] = await db.select<any[]>('SELECT id, total_final, forma_pago, empleado_nombre FROM ventas_pos WHERE numero = ? ORDER BY id DESC LIMIT 1', [numero])
  if (!v) return null
  const items = (await itemsDeVentas([v.id]))[v.id] ?? []
  return { items, total: v.total_final, formaPago: v.forma_pago, empleado: v.empleado_nombre ?? null }
}
