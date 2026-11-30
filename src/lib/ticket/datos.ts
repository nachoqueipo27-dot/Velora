import { getDb } from '../../db'
import { nombreConNota } from '../pos'
import type { UnidadMedida } from '../../types/inventario'
import type { VentaTicket } from './contenido'

// Una venta del POS tal como va en el ticket, leída de la base (para imprimir y reimprimir).

interface FilaVenta {
  id: number; numero: number; empleado_nombre: string | null; subtotal: number; descuento: number | null; total_final: number
  forma_pago: string; fecha: string; credito: number | null; saldo_usado: number | null; recibido: number | null
  cupon_codigo: string | null; cupon_pct: number | null; cliente_id: number | null; cliente_nombre: string | null; cliente_telefono: string | null
  promo_medio: string | null; promo_medio_ahorro: number | null
}

async function leer(where: string, valor: number): Promise<VentaTicket & { id: number } | null> {
  const db = await getDb()
  const [v] = await db.select<FilaVenta[]>(
    `SELECT v.id, v.numero, v.empleado_nombre, v.subtotal, v.descuento, v.total_final, v.forma_pago, v.fecha, v.credito, v.saldo_usado,
            v.recibido, v.cupon_codigo, v.cupon_pct, v.promo_medio, v.promo_medio_ahorro, v.cliente_id, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono
       FROM ventas_pos v LEFT JOIN clientes c ON c.id = v.cliente_id WHERE ${where} = ?`, [valor])
  if (!v) return null
  const items = await db.select<{ nombre: string; nota: string | null; cantidad: number; precio_unitario: number; subtotal: number; serie: string | null; unidad_medida: string | null; promo_nombre: string | null; promo_ahorro: number | null; garantia_meses: number | null }[]>(
    `SELECT i.nombre, i.nota, i.cantidad, i.precio_unitario, i.subtotal, i.serie, i.promo_nombre, i.promo_ahorro, p.unidad_medida, p.garantia_meses
       FROM items_venta_pos i LEFT JOIN productos p ON p.id = i.producto_id AND i.tipo_item <> 'libre'
      WHERE i.venta_id = ? ORDER BY i.id`, [v.id])
  let cuponNuevo: VentaTicket['cuponNuevo'] = null
  try {
    const [c] = await db.select<{ codigo: string; porcentaje: number; vence: string }[]>(
      'SELECT codigo, porcentaje, vence FROM cupones WHERE venta_origen_id = ? ORDER BY id LIMIT 1', [v.id])
    if (c) cuponNuevo = { codigo: c.codigo, pct: c.porcentaje, vence: c.vence }
  } catch { /* sin tabla de cupones todavía */ }
  const credito = v.credito ?? 0, saldo = v.saldo_usado ?? 0
  return {
    id: v.id, numero: v.numero, fecha: v.fecha, cajero: v.empleado_nombre,
    cliente: v.cliente_nombre ? { nombre: v.cliente_nombre, telefono: v.cliente_telefono, id: v.cliente_id } : null,
    items: items.map(i => ({
      nombre: nombreConNota(i.nombre, i.nota), cantidad: i.cantidad, unidadMedida: (i.unidad_medida ?? 'unidad') as UnidadMedida,
      precioUnitario: i.precio_unitario, subtotal: i.subtotal, serie: i.serie, garantiaMeses: i.garantia_meses,
      promo: i.promo_nombre && i.promo_ahorro ? { texto: i.promo_nombre, ahorro: i.promo_ahorro } : null,
    })),
    subtotal: v.subtotal, descuento: v.descuento ?? 0, total: v.total_final, formaPago: v.forma_pago,
    credito, saldoUsado: saldo, cobrado: Math.max(0, v.total_final - credito - saldo), recibido: v.recibido,
    cuponUsado: v.cupon_codigo ? { codigo: v.cupon_codigo, pct: v.cupon_pct ?? 0 } : null,
    promoMedio: v.promo_medio && v.promo_medio_ahorro ? { nombre: v.promo_medio, ahorro: v.promo_medio_ahorro } : null,
    cuponNuevo,
  }
}

export const ventaParaTicket = (ventaId: number) => leer('v.id', ventaId)
export const ventaPorNumero = (numero: number) => leer('v.numero', numero)
