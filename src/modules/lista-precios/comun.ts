import { getDb } from '../../db'

// Piezas compartidas de Lista de precios (Precios.dc.html).

/** Margen sobre el precio de venta, en % (como en Inventario y el formulario de producto). */
export const margenDe = (precio: number, costo: number) => (precio > 0 && costo > 0 ? ((precio - costo) / precio) * 100 : 0)
export const textoMargen = (m: number) => `${m.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`

/** Productos que se le compraron a un proveedor (en sus órdenes de compra o recepciones). */
export async function productosDelProveedor(proveedorId: number): Promise<number[]> {
  const db = await getDb()
  const filas = await db.select<{ producto_id: number }[]>(
    `SELECT io.producto_id FROM items_orden_compra io JOIN ordenes_compra o ON o.id = io.orden_id WHERE o.proveedor_id = ?
     UNION
     SELECT ir.producto_id FROM items_recepcion ir JOIN recepciones r ON r.id = ir.recepcion_id WHERE r.proveedor_id = ?`,
    [proveedorId, proveedorId])
  return filas.map(f => f.producto_id)
}
