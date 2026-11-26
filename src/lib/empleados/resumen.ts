import { getDb } from '../../db'
import { TIPOS_AUSENCIA } from '../../types/empleados'

// Números de las tarjetas de Empleados (Empleados.dc.html) y de la ficha. Salen de lo que ya
// se registra: ausencias, horas extras, fichajes (si hay), ventas del POS y OT asignadas.

export interface ResumenEmpleado {
  /** Ausencia que incluye hoy (vacaciones, licencia, falta). */
  ausenteHoy: { tipo: string; hasta: string } | null
  /** Hora de entrada del fichaje abierto de hoy ("Trabajando desde 9:02"), desde 2.7.0. */
  trabajandoDesde: string | null
  /** Horas fichadas esta semana (null si no hay fichajes). */
  horasSemana: number | null
  /** Minutos de horas extra en el mes. */
  extraMes: number
  ventasHoy: number
  /** Ventas cobradas en el mes y su total (centavos). */
  ventasMes: number
  totalVentasMes: number
  otsTerminadasMes: number
  otsAbiertas: number
}

const fechaLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export async function resumenEmpleados(): Promise<Map<number, ResumenEmpleado>> {
  const db = await getDb()
  const hoy = new Date()
  const hoyIso = fechaLocal(hoy)
  const lunes = new Date(hoy); lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7)); lunes.setHours(0, 0, 0, 0)
  const mes = hoyIso.slice(0, 7)
  const inicioDia = new Date(hoy); inicioDia.setHours(0, 0, 0, 0)
  const inicioMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1)

  const [aus, fich, extra, ventas, ots, abiertos] = await Promise.all([
    db.select<{ empleado_id: number; tipo: string; fecha_fin: string }[]>(
      `SELECT empleado_id, tipo, fecha_fin FROM ausencias WHERE date(fecha_inicio) <= ? AND date(fecha_fin) >= ?`, [hoyIso, hoyIso]),
    db.select<{ empleado_id: number; h: number }[]>(
      `SELECT empleado_id, SUM(COALESCE(horas_trabajadas, 0)) AS h FROM fichajes WHERE date(fecha) >= ? GROUP BY empleado_id`, [fechaLocal(lunes)]),
    db.select<{ empleado_id: number; m: number }[]>(
      `SELECT empleado_id, SUM(minutos_extra) AS m FROM horas_extras WHERE substr(fecha, 1, 7) = ? GROUP BY empleado_id`, [mes]),
    db.select<{ empleado_id: number; hoy: number; mes: number; total: number }[]>(
      `SELECT empleado_id, SUM(CASE WHEN fecha >= ? THEN 1 ELSE 0 END) AS hoy, COUNT(*) AS mes, SUM(total_final) AS total
         FROM ventas_pos WHERE empleado_id IS NOT NULL AND fecha >= ? GROUP BY empleado_id`, [inicioDia.toISOString(), inicioMes.toISOString()]),
    db.select<{ empleado_id: number; terminadas: number; abiertas: number }[]>(
      `SELECT empleado_id,
              SUM(CASE WHEN estado IN ('finalizado', 'entregado') AND actualizado_en >= ? THEN 1 ELSE 0 END) AS terminadas,
              SUM(CASE WHEN estado IN ('recepcion', 'en_proceso') THEN 1 ELSE 0 END) AS abiertas
         FROM ordenes_trabajo WHERE empleado_id IS NOT NULL GROUP BY empleado_id`, [inicioMes.toISOString()]),
    db.select<{ empleado_id: number; entrada: string }[]>(
      `SELECT empleado_id, MIN(entrada) AS entrada FROM fichajes WHERE fecha = ? AND entrada IS NOT NULL AND salida IS NULL GROUP BY empleado_id`, [hoyIso]),
  ])

  const m = new Map<number, ResumenEmpleado>()
  const de = (id: number) => {
    let r = m.get(id)
    if (!r) { r = { ausenteHoy: null, trabajandoDesde: null, horasSemana: null, extraMes: 0, ventasHoy: 0, ventasMes: 0, totalVentasMes: 0, otsTerminadasMes: 0, otsAbiertas: 0 }; m.set(id, r) }
    return r
  }
  aus.forEach(a => { de(a.empleado_id).ausenteHoy = { tipo: TIPOS_AUSENCIA.find(t => t.value === a.tipo)?.label ?? a.tipo, hasta: a.fecha_fin } })
  fich.forEach(f => { de(f.empleado_id).horasSemana = Math.round((f.h ?? 0) * 10) / 10 })
  extra.forEach(x => { de(x.empleado_id).extraMes = x.m ?? 0 })
  ventas.forEach(v => { const r = de(v.empleado_id); r.ventasHoy = v.hoy ?? 0; r.ventasMes = v.mes ?? 0; r.totalVentasMes = v.total ?? 0 })
  abiertos.forEach(a => { de(a.empleado_id).trabajandoDesde = a.entrada })
  ots.forEach(o => { const r = de(o.empleado_id); r.otsTerminadasMes = o.terminadas ?? 0; r.otsAbiertas = o.abiertas ?? 0 })
  return m
}

export const RESUMEN_VACIO: ResumenEmpleado = { ausenteHoy: null, trabajandoDesde: null, horasSemana: null, extraMes: 0, ventasHoy: 0, ventasMes: 0, totalVentasMes: 0, otsTerminadasMes: 0, otsAbiertas: 0 }
