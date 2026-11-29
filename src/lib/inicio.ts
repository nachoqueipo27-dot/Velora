import { filtroAlcance, filtroGastos } from './alcance'
import { getDb } from '../db'

// Números de Inicio y Caja que salen de lo que ya hay (cobros y gastos de la caja).
// Las horas y los días son locales (los cobros se guardan con fecha y hora ISO en UTC).

const DIA_MS = 24 * 60 * 60 * 1000
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** "miércoles" de hoy (para "vs. miércoles pasado"). */
export const nombreDelDia = (d = new Date()) => DIAS[d.getDay()]

const inicioDelDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export interface VentasPorHora {
  /** Horas que se muestran (8 a 22, o más si hubo ventas antes o después). */
  horas: number[]
  /** Hoy, por hora (centavos). */
  hoy: number[]
  /** Promedio del mismo día de la semana de las últimas 4 semanas, por hora; null con menos de 2 semanas de datos. */
  promedio: number[] | null
  /** Cuántos de esos 4 días tuvieron ventas. */
  semanas: number
  horaActual: number
}

/** Cobros de hoy por hora y el promedio del mismo día de la semana (4 semanas atrás). */
export async function ventasPorHora(): Promise<VentasPorHora> {
  const db = await getDb()
  const ahora = new Date()
  const hoy0 = inicioDelDia(ahora)
  const dias = [0, 7, 14, 21, 28].map(n => new Date(hoy0.getTime() - n * DIA_MS))
  const filas = await db.select<{ fecha: string; monto: number }[]>(
    `SELECT fecha, monto FROM cobros_caja WHERE fecha >= ? AND fecha < ? AND ${await filtroAlcance('inicio')}`,
    [dias[4].toISOString(), new Date(hoy0.getTime() + DIA_MS).toISOString()])

  const porDia = dias.map(() => Array(24).fill(0) as number[])
  for (const f of filas) {
    const d = new Date(f.fecha)
    const i = dias.findIndex(x => inicioDelDia(d).getTime() === x.getTime())
    if (i >= 0) porDia[i][d.getHours()] += f.monto
  }
  const anteriores = porDia.slice(1).filter(h => h.some(v => v > 0))
  const semanas = anteriores.length
  const promedio = semanas >= 2 ? Array.from({ length: 24 }, (_, h) => Math.round(anteriores.reduce((s, d) => s + d[h], 0) / semanas)) : null

  const conVentas = [porDia[0], ...(promedio ? [promedio] : [])].flatMap(d => d.map((v, h) => (v > 0 ? h : -1))).filter(h => h >= 0)
  const desde = Math.min(8, ...conVentas)
  const hasta = Math.max(22, ...conVentas)
  const horas = Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i)
  return {
    horas, hoy: horas.map(h => porDia[0][h]), promedio: promedio ? horas.map(h => promedio[h]) : null,
    semanas, horaActual: ahora.getHours(),
  }
}

export interface Comparacion {
  /** Variación en % contra el mismo día de la semana pasada hasta la misma hora; null si no hay dato. */
  pct: number | null
  /** "miércoles pasado". */
  contra: string
}

export interface ComparacionesDelDia {
  ingresos: Comparacion
  gastos: Comparacion
  ticket: Comparacion
  saldo: Comparacion
}

const variacion = (hoy: number, antes: number): number | null => (antes > 0 ? Math.round(((hoy - antes) / antes) * 100) : null)

/**
 * Hoy hasta ahora contra el mismo día de la semana pasada hasta la misma hora. El día es el
 * mismo que usa la Caja (la fecha guardada); los gastos se comparan por día entero.
 */
/** `filtro`: de qué cajas (SQL sobre cobros y gastos). Por defecto el alcance de Inicio; la Caja del día pasa la suya. */
export async function comparacionesDelDia(filtro?: { cobros: string; gastos: string }): Promise<ComparacionesDelDia> {
  const db = await getDb()
  const f = filtro ?? { cobros: await filtroAlcance('inicio'), gastos: await filtroGastos('inicio') }
  const ahora = new Date()
  const rango = async (momento: Date) => {
    const dia = momento.toISOString().slice(0, 10)
    const [c] = await db.select<{ total: number | null; n: number }[]>(
      `SELECT SUM(monto) AS total, SUM(CASE WHEN monto > 0 THEN 1 ELSE 0 END) AS n FROM cobros_caja WHERE substr(fecha, 1, 10) = ? AND fecha <= ? AND ${f.cobros}`, [dia, momento.toISOString()])
    const [g] = await db.select<{ total: number | null }[]>(
      `SELECT SUM(monto) AS total FROM gastos_operativos WHERE substr(fecha, 1, 10) = ? AND ${f.gastos}`, [dia])
    return { ingresos: c?.total ?? 0, cobros: c?.n ?? 0, gastos: g?.total ?? 0 }
  }
  const [hoy, antes] = await Promise.all([rango(ahora), rango(new Date(ahora.getTime() - 7 * DIA_MS))])
  const contra = `${nombreDelDia(ahora)} pasado`
  const ticket = (x: { ingresos: number; cobros: number }) => (x.cobros ? x.ingresos / x.cobros : 0)
  return {
    ingresos: { pct: variacion(hoy.ingresos, antes.ingresos), contra },
    gastos: { pct: variacion(hoy.gastos, antes.gastos), contra },
    ticket: { pct: variacion(ticket(hoy), ticket(antes)), contra },
    saldo: { pct: antes.ingresos - antes.gastos > 0 ? variacion(hoy.ingresos - hoy.gastos, antes.ingresos - antes.gastos) : null, contra },
  }
}

export interface PendientesDelDia {
  borradores: number
  ordenesParciales: number
  /** OT con la entrega comprometida ya pasada y sin entregar. */
  otsEntregaVencida: number
  /** Productos con stock negativo (multi-local: dos cajas vendieron la última unidad). */
  stockNegativo: number
}

/** Productos por completar y órdenes de compra con lo pendiente sin recibir. */
export async function pendientesDelDia(): Promise<PendientesDelDia> {
  const db = await getDb()
  const [b] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM productos WHERE COALESCE(borrador, 0) = 1 AND COALESCE(activo, 1) = 1`)
  const [o] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ordenes_compra WHERE estado = 'parcial'`)
  const h = new Date()
  const hoy = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`
  const [e] = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM ordenes_trabajo WHERE fecha_entrega IS NOT NULL AND fecha_entrega < ? AND estado NOT IN ('entregado', 'cancelado')`, [hoy])
  const [n] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM productos WHERE tipo = 'simple' AND COALESCE(activo, 1) = 1 AND stock < 0`)
  return { borradores: b?.n ?? 0, ordenesParciales: o?.n ?? 0, otsEntregaVencida: e?.n ?? 0, stockNegativo: n?.n ?? 0 }
}
