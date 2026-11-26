import { getDb } from '../../db'
import { numeroRecepcion } from '../recepcion/confirmacion'

// Números de la ficha del proveedor (Proveedores.dc.html). Salen solos de las recepciones,
// las órdenes y el historial de costos del año en curso.

export interface AumentoProducto {
  productoId: number
  nombre: string
  /** Centavos. */
  primero: number
  ultimo: number
  /** % de aumento del primer costo del año al último. */
  pct: number
}

export interface EstadisticasProveedor {
  anio: number
  recepciones: number
  /** Recepciones sin faltantes ni dañados. */
  completas: number
  /** % de entregas completas; null sin recepciones. */
  pctCompletas: number | null
  /** Unidades pedidas que todavía no llegaron (órdenes parciales). */
  faltantes: number
  /** Unidades dañadas o vencidas en las recepciones del año. */
  danados: number
  /** Días entre el envío de la orden y la recepción completa; null sin datos. */
  demoraDias: number | null
  ordenesConDemora: number
  aumentos: AumentoProducto[]
  /** Promedio del % de aumento de los productos; null sin datos. */
  aumentoPromedio: number | null
}

const EPS = 1e-9

export async function estadisticasProveedor(proveedorId: number, anio = new Date().getFullYear()): Promise<EstadisticasProveedor> {
  const db = await getDb()
  const a = String(anio)

  // ── Entregas ──────────────────────────────────────────────────────────────
  // Todas las recepciones confirmadas (también las de años anteriores de una misma orden:
  // sirven para saber cuánto había llegado antes de cada entrega).
  const recepciones = await db.select<{ id: number; numero: number; orden_id: number | null; confirmado_en: string }[]>(
    `SELECT id, numero, orden_id, COALESCE(confirmado_en, creado_en) AS confirmado_en FROM recepciones
     WHERE proveedor_id = ? AND estado = 'confirmada' ORDER BY confirmado_en, id`, [proveedorId])
  const items = recepciones.length === 0 ? [] : await db.select<{ recepcion_id: number; producto_id: number; cantidad: number; estado: string }[]>(
    `SELECT ir.recepcion_id, ir.producto_id, ir.cantidad, ir.estado FROM items_recepcion ir
     JOIN recepciones r ON r.id = ir.recepcion_id
     WHERE r.proveedor_id = ? AND r.estado = 'confirmada' AND ir.cantidad > 0`, [proveedorId])
  const lineas = await db.select<{ orden_id: number; producto_id: number; cantidad: number; recibido: number | null; estado: string }[]>(
    `SELECT i.orden_id, i.producto_id, i.cantidad, i.recibido, o.estado FROM items_orden_compra i
     JOIN ordenes_compra o ON o.id = i.orden_id WHERE o.proveedor_id = ?`, [proveedorId])

  const pedidoPorOrden = new Map<number, Map<number, number>>()
  for (const l of lineas) {
    const m = pedidoPorOrden.get(l.orden_id) ?? new Map<number, number>()
    m.set(l.producto_id, (m.get(l.producto_id) ?? 0) + l.cantidad)
    pedidoPorOrden.set(l.orden_id, m)
  }
  const itemsPorRecepcion = new Map<number, typeof items>()
  for (const it of items) itemsPorRecepcion.set(it.recepcion_id, [...(itemsPorRecepcion.get(it.recepcion_id) ?? []), it])

  const llegadoPorOrden = new Map<number, Map<number, number>>()
  let delAnio = 0
  let completas = 0
  let danados = 0
  for (const r of recepciones) {
    const suyos = itemsPorRecepcion.get(r.id) ?? []
    let faltaAlgo = false
    if (r.orden_id !== null) {
      const llegado = llegadoPorOrden.get(r.orden_id) ?? new Map<number, number>()
      for (const it of suyos) if (it.estado === 'ok') llegado.set(it.producto_id, (llegado.get(it.producto_id) ?? 0) + it.cantidad)
      llegadoPorOrden.set(r.orden_id, llegado)
      for (const [pid, pedido] of pedidoPorOrden.get(r.orden_id) ?? []) {
        if ((llegado.get(pid) ?? 0) + EPS < pedido) faltaAlgo = true
      }
    }
    if (!r.confirmado_en.startsWith(a)) continue
    delAnio++
    const rotos = suyos.filter(it => it.estado === 'danado' || it.estado === 'vencido').reduce((s, it) => s + it.cantidad, 0)
    danados += rotos
    if (!faltaAlgo && rotos <= EPS) completas++
  }

  const faltantes = lineas
    .filter(l => l.estado === 'parcial')
    .reduce((s, l) => s + Math.max(0, l.cantidad - (l.recibido ?? 0)), 0)

  // ── Demora: envío de la orden → recepción completa ───────────────────────
  const ordenes = await db.select<{ fecha_envio: string; fecha_recepcion: string }[]>(
    `SELECT fecha_envio, fecha_recepcion FROM ordenes_compra
     WHERE proveedor_id = ? AND estado = 'recibida' AND fecha_envio IS NOT NULL AND fecha_recepcion IS NOT NULL
       AND substr(fecha_recepcion, 1, 4) = ?`, [proveedorId, a])
  const demoras = ordenes
    .map(o => (new Date(o.fecha_recepcion).getTime() - new Date(o.fecha_envio).getTime()) / 86400000)
    .filter(d => Number.isFinite(d) && d >= 0)
  const demoraDias = demoras.length ? demoras.reduce((s, d) => s + d, 0) / demoras.length : null

  // ── Aumentos de costo del año (historial_precios tipo 'costo' de sus recepciones) ──
  const motivos = recepciones.map(r => numeroRecepcion(r.numero))
  let aumentos: AumentoProducto[] = []
  if (motivos.length) {
    const cambios = await db.select<{ producto_id: number; nombre: string; precio_anterior: number; precio_nuevo: number }[]>(
      `SELECT h.producto_id, p.nombre, h.precio_anterior, h.precio_nuevo FROM historial_precios h
       JOIN productos p ON p.id = h.producto_id
       WHERE h.tipo = 'costo' AND substr(h.fecha, 1, 4) = ? AND h.motivo IN (${motivos.map(() => '?').join(', ')})
       ORDER BY h.fecha, h.id`, [a, ...motivos])
    const porProducto = new Map<number, AumentoProducto>()
    for (const c of cambios) {
      const prev = porProducto.get(c.producto_id)
      if (prev) prev.ultimo = c.precio_nuevo
      else porProducto.set(c.producto_id, { productoId: c.producto_id, nombre: c.nombre, primero: c.precio_anterior, ultimo: c.precio_nuevo, pct: 0 })
    }
    aumentos = [...porProducto.values()]
      .filter(x => x.primero > 0)
      .map(x => ({ ...x, pct: ((x.ultimo - x.primero) / x.primero) * 100 }))
      .sort((x, y) => y.pct - x.pct)
  }
  const aumentoPromedio = aumentos.length ? aumentos.reduce((s, x) => s + x.pct, 0) / aumentos.length : null

  return {
    anio, recepciones: delAnio, completas, pctCompletas: delAnio ? (completas / delAnio) * 100 : null,
    faltantes, danados, demoraDias, ordenesConDemora: demoras.length, aumentos, aumentoPromedio,
  }
}

/** "Mismo día", "1 día", "3,5 días". */
export function textoDemora(dias: number | null): string {
  if (dias === null) return 'Sin datos todavía'
  if (dias < 0.5) return 'Mismo día'
  const r = Math.round(dias * 10) / 10
  return `${r.toLocaleString('es-AR', { maximumFractionDigits: 1 })} día${r === 1 ? '' : 's'}`
}
