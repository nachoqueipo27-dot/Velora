import { getDb } from '../../db'
import { listarPorCobrar, listarPorPagar, vencida, type PorCobrar, type PorPagar } from './deudas'
import { sqlAlcanceMovimientos, sqlLocalImputado, type Alcance } from '../alcance'

// Números de la pantalla Finanzas (y del reporte de Caja y finanzas), salidos de movimientos_fin.
//  - Vendiste: ingresos de ventas y cobros (cobros de caja y de deudas), en bruto.
//  - Comisiones de cobro: lo que se quedan Mercado Pago, tarjetas, etc.
//  - Gastos: gastos de caja + pagos a proveedores + egresos manuales.
//  - Resultado: ingresos (todos) − comisiones − gastos. Transferencias y ajustes no cuentan:
//    mueven plata entre cuentas o corrigen saldos, no son ganancia ni gasto.

export interface Linea {
  concepto: string
  monto: number
  /** Si está, se muestra este texto en vez del monto (ej. la cotización usada). */
  texto?: string
}

/** Pasa un monto (centavos) del día 'YYYY-MM-DD' a la vista elegida (Real, USD). Nominal: igual. */
export type Convertir = (centavos: number, dia: string) => number
const NOMINAL: Convertir = c => c

export interface ResumenFinanzas {
  ventas: number
  otrosIngresos: number
  comisiones: number
  gastosCaja: number
  pagosProveedores: number
  otrosEgresos: number
  /** gastosCaja + pagosProveedores + otrosEgresos. */
  gastos: number
  /** Multi-local, con un local o una caja elegidos: gastos generales de la licencia (no se reparten ni
   *  entran en el resultado del local; se muestran aparte). 0 con "Todos" (ya están en gastos). */
  gastosGenerales: number
  resultado: number
  /** "Por qué este número" de cada tarjeta. */
  porque: { ventas: Linea[]; comisiones: Linea[]; gastos: Linea[]; resultado: Linea[] }
}

const ETIQUETA_FORMA: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' }
const forma = (f: string | null) => (f ? ETIQUETA_FORMA[f] ?? f : 'Sin forma de pago')

/**
 * Resumen entre dos fechas 'YYYY-MM-DD' (incluidas). Con `convertir`, cada monto se pasa a la
 * vista elegida según el día del movimiento (por eso todo se agrupa también por día).
 */
export async function resumenFinanzas(desde: string, hasta: string, convertir: Convertir = NOMINAL, alcance: Alcance = { tipo: 'todos' }): Promise<ResumenFinanzas> {
  const db = await getDb()
  // Multi-local: solo lo del alcance (gastos y pagos por su local imputado). Con "todos", "1".
  const rango = `substr(f.fecha, 1, 10) BETWEEN ? AND ? AND ${sqlAlcanceMovimientos(alcance)}`
  const dia = `substr(f.fecha, 1, 10) AS dia`
  const p = [desde, hasta]
  const tot = await db.select<any[]>(
    `SELECT ${dia},
       COALESCE(SUM(CASE WHEN f.tipo = 'ingreso' AND f.origen IN ('cobro', 'cobro_deuda') THEN f.monto END), 0) AS ventas,
       COALESCE(SUM(CASE WHEN f.tipo = 'ingreso' AND f.origen NOT IN ('cobro', 'cobro_deuda') THEN f.monto END), 0) AS otros_ingresos,
       COALESCE(SUM(CASE WHEN f.tipo = 'ingreso' THEN f.comision END), 0) AS comisiones,
       COALESCE(SUM(CASE WHEN f.tipo = 'egreso' AND f.origen = 'gasto' THEN f.monto END), 0) AS gastos_caja,
       COALESCE(SUM(CASE WHEN f.tipo = 'egreso' AND f.origen = 'pago_proveedor' THEN f.monto END), 0) AS pagos,
       COALESCE(SUM(CASE WHEN f.tipo = 'egreso' AND f.origen NOT IN ('gasto', 'pago_proveedor') THEN f.monto END), 0) AS otros_egresos
     FROM movimientos_fin f WHERE ${rango} GROUP BY dia`, p)
  const sumar = (campo: string) => tot.reduce((s, r) => s + convertir(r[campo] ?? 0, r.dia), 0)

  // Ventas y comisiones por forma de pago (los cobros de caja la tienen).
  const porForma = agrupar(await db.select<any[]>(
    `SELECT c.forma_pago, ${dia}, SUM(f.monto) AS bruto, SUM(f.comision) AS comision
     FROM movimientos_fin f LEFT JOIN cobros_caja c ON c.id = f.origen_id
     WHERE f.tipo = 'ingreso' AND f.origen IN ('cobro', 'cobro_deuda') AND ${rango}
     GROUP BY c.forma_pago, dia`, p), ['forma_pago'], ['bruto', 'comision'], convertir, 'bruto')
  const porCategoriaIngreso = agrupar(await db.select<any[]>(
    `SELECT f.categoria, ${dia}, SUM(f.monto) AS monto FROM movimientos_fin f
     WHERE f.tipo = 'ingreso' AND f.origen IN ('cobro', 'cobro_deuda') AND ${rango} GROUP BY f.categoria, dia`, p),
    ['categoria'], ['monto'], convertir, 'monto')
  const porCategoriaGasto = agrupar(await db.select<any[]>(
    `SELECT f.categoria, f.origen, ${dia}, SUM(f.monto) AS monto FROM movimientos_fin f
     WHERE f.tipo = 'egreso' AND ${rango} GROUP BY f.categoria, f.origen, dia`, p),
    ['categoria', 'origen'], ['monto'], convertir, 'monto')

  const ventas = sumar('ventas')
  const otrosIngresos = sumar('otros_ingresos')
  const comisiones = sumar('comisiones')
  const gastosCaja = sumar('gastos_caja')
  const pagosProveedores = sumar('pagos')
  const otrosEgresos = sumar('otros_egresos')
  const gastos = gastosCaja + pagosProveedores + otrosEgresos
  const resultado = ventas + otrosIngresos - comisiones - gastos
  let gastosGenerales = 0
  if (alcance.tipo !== 'todos') {
    const g = await db.select<any[]>(
      `SELECT ${dia}, SUM(f.monto) AS monto FROM movimientos_fin f
       WHERE f.tipo = 'egreso' AND substr(f.fecha, 1, 10) BETWEEN ? AND ? AND ${sqlLocalImputado()} IS NULL GROUP BY dia`, p)
    gastosGenerales = g.reduce((s, r) => s + convertir(r.monto ?? 0, r.dia), 0)
  }

  return {
    ventas, otrosIngresos, comisiones, gastosCaja, pagosProveedores, otrosEgresos, gastos, resultado, gastosGenerales,
    porque: {
      ventas: [
        ...porCategoriaIngreso.map(r => ({ concepto: r.categoria ?? 'Cobros', monto: r.monto })),
        ...porForma.map(r => ({ concepto: `Cobrado en ${forma(r.forma_pago).toLowerCase()}`, monto: r.bruto })),
        { concepto: 'Te quedan después de comisiones', monto: ventas - comisiones },
      ],
      comisiones: porForma.filter(r => r.comision > 0).map(r => ({ concepto: forma(r.forma_pago), monto: r.comision }))
        .concat(comisiones === 0 ? [{ concepto: 'Sin comisiones: revisá Medios de cobro si cobrás con tarjeta o Mercado Pago', monto: 0 }] : []),
      gastos: porCategoriaGasto.map(r => ({
        concepto: r.origen === 'pago_proveedor' ? 'Pagos a proveedores' : r.origen === 'manual' ? `${r.categoria ?? 'Otros'} (manual)` : r.categoria ?? 'Gastos',
        monto: r.monto,
      })),
      resultado: [
        { concepto: 'Vendiste', monto: ventas },
        ...(otrosIngresos ? [{ concepto: 'Otros ingresos', monto: otrosIngresos }] : []),
        { concepto: 'Comisiones de cobro', monto: -comisiones },
        { concepto: 'Gastos del mes', monto: -gastos },
      ],
    },
  }
}

/**
 * Junta las filas por día en una por `claves`, sumando `campos` ya convertidos según el día.
 * Ordena de mayor a menor por `orden`.
 */
function agrupar(filas: any[], claves: string[], campos: string[], convertir: Convertir, orden: string): any[] {
  const grupos = new Map<string, any>()
  for (const r of filas) {
    const k = JSON.stringify(claves.map(c => r[c] ?? null))
    let g = grupos.get(k)
    if (!g) { g = Object.fromEntries([...claves.map(c => [c, r[c] ?? null]), ...campos.map(c => [c, 0])]); grupos.set(k, g) }
    for (const c of campos) g[c] += convertir(r[c] ?? 0, r.dia)
  }
  return [...grupos.values()].sort((a, b) => b[orden] - a[orden])
}

export interface ResumenDeudas<T> { total: number; vencidas: number; proximas: T[]; cantidad: number }

/** Por cobrar y por pagar: totales, cuántas vencidas y las próximas 5 de cada una. */
export async function resumenDeudas(): Promise<{ cobrar: ResumenDeudas<PorCobrar>; pagar: ResumenDeudas<PorPagar> }> {
  const [cobrar, pagar] = await Promise.all([listarPorCobrar(), listarPorPagar()])
  const armar = <T extends { saldo: number; vencimiento: string | null }>(l: T[]): ResumenDeudas<T> => ({
    total: l.reduce((s, d) => s + d.saldo, 0), vencidas: l.filter(d => vencida(d.vencimiento)).length,
    proximas: l.slice(0, 5), cantidad: l.length,
  })
  return { cobrar: armar(cobrar), pagar: armar(pagar) }
}

/** Primer y último día de un mes 'YYYY-MM'. */
export function rangoDelMes(mes: string): { desde: string; hasta: string } {
  const [a, m] = mes.split('-').map(Number)
  const ultimo = new Date(a, m, 0).getDate()
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}` }
}
