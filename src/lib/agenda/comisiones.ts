import { getDb } from '../../db'

// Comisiones de los profesionales (39b): cada item de servicio guarda, al cobrarse, quién lo hizo
// y la comisión calculada en ese momento (items_venta_pos.empleado_id y comision). El pago de la
// comisión se registra como un gasto o pago, con el flujo de siempre.

export interface FilaComision {
  empleadoId: number
  profesional: string
  servicioId: number
  servicio: string
  cantidad: number
  vendido: number
  comision: number
  /** 42c: de la comisión, la de servicios hechos con un premio de fidelidad ("En premios"). */
  enPremios: number
}

/** Comisiones por profesional y servicio entre dos fechas ('YYYY-MM-DD', inclusive). */
export async function comisionesDelPeriodo(desde: string, hasta: string, empleadoId?: number | null): Promise<FilaComision[]> {
  const db = await getDb()
  const f = await db.select<{ empleado_id: number; profesional: string | null; producto_id: number; nombre: string; cantidad: number; vendido: number; comision: number; en_premios: number }[]>(
    `SELECT i.empleado_id, e.nombre AS profesional, i.producto_id, MAX(i.nombre) AS nombre, SUM(i.cantidad) AS cantidad, SUM(i.subtotal) AS vendido, SUM(COALESCE(i.comision, 0)) AS comision,
            SUM(CASE WHEN i.premio_programa_id IS NOT NULL THEN COALESCE(i.comision, 0) ELSE 0 END) AS en_premios
       FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id LEFT JOIN empleados e ON e.id = i.empleado_id
      WHERE i.tipo_item = 'servicio' AND i.empleado_id IS NOT NULL AND date(v.fecha, 'localtime') BETWEEN ? AND ?
        ${empleadoId ? 'AND i.empleado_id = ?' : ''}
      GROUP BY i.empleado_id, i.producto_id ORDER BY e.nombre, nombre`,
    empleadoId ? [desde, hasta, empleadoId] : [desde, hasta])
  return f.map(x => ({ empleadoId: x.empleado_id, profesional: x.profesional ?? 'Sin nombre', servicioId: x.producto_id, servicio: x.nombre, cantidad: x.cantidad, vendido: x.vendido, comision: x.comision, enPremios: x.en_premios ?? 0 }))
}

/** Totales por profesional (para el resumen del reporte). */
export function totalesPorProfesional(filas: FilaComision[]): { empleadoId: number; profesional: string; servicios: number; vendido: number; comision: number; enPremios: number }[] {
  const m = new Map<number, { empleadoId: number; profesional: string; servicios: number; vendido: number; comision: number; enPremios: number }>()
  for (const f of filas) {
    const t = m.get(f.empleadoId) ?? { empleadoId: f.empleadoId, profesional: f.profesional, servicios: 0, vendido: 0, comision: 0, enPremios: 0 }
    t.servicios += f.cantidad; t.vendido += f.vendido; t.comision += f.comision; t.enPremios += f.enPremios ?? 0
    m.set(f.empleadoId, t)
  }
  return [...m.values()].sort((a, b) => b.comision - a.comision)
}
