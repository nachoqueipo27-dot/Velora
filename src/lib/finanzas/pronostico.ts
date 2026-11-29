import { sqlAlcanceMovimientos, type Alcance } from '../alcance'
import { getDb } from '../../db'
import { listarCuentas } from './cuentas'
import { listarPorCobrar, listarPorPagar } from './deudas'

// Pronóstico de caja a 90 días "tipo clima": saldo proyectado al cierre de cada quincena.
// `calcularPronostico` es puro (se prueba fuera de la app); `pronosticoDeCaja` junta los datos.
//
//  - Punto de partida: el total disponible de hoy (todas las cuentas activas).
//  - Ingresos esperados: promedio de ventas netas (después de comisiones) por día de la semana de
//    las últimas 8 semanas (los cobros de caja; los cobros de deudas van aparte, en "por cobrar").
//  - Egresos que se repiten: misma categoría y monto parecido (±15%) en al menos 2 de los últimos
//    3 meses, cerca del mismo día (±5 días): se proyectan a sus próximas fechas. El resto de los
//    gastos de esos meses, como un promedio por día.
//  - Deudas: por pagar en su vencimiento (las vencidas, al principio); por cobrar al 70% en su
//    vencimiento y las ya vencidas al 40%, al principio.
//  - Rango: optimista (+15% de ingresos) y pesimista (−15%).
//  - Hacen falta al menos 20 días distintos con ventas en las últimas 8 semanas.
//  - Clima: despejado si el saldo cubre más de un mes de egresos promedio, nublado si cubre
//    menos, tormenta si es negativo.
// Montos en centavos (enteros).

export type Clima = 'despejado' | 'nublado' | 'tormenta'

export interface LineaPronostico {
  concepto: string
  /** Con signo: + suma, − resta. */
  monto: number
}

export interface Quincena {
  /** "Hoy", "1–15 dic", "16–31 dic"… */
  etiqueta: string
  /** 'YYYY-MM-DD' del cierre (hoy para la primera). */
  hasta: string
  saldo: number
  optimista: number
  pesimista: number
  clima: Clima
  /** Lo que más pesa en la quincena ("Alquiler + 2 pagos a proveedores"). */
  nota: string
  /** "Por qué este número": lo que suma y resta en la quincena, del saldo inicial al de cierre. */
  detalle: LineaPronostico[]
}

export interface Pronostico {
  suficiente: boolean
  /** Días distintos con ventas en las últimas 8 semanas (hacen falta 20 para pronosticar). */
  diasConVentas: number
  quincenas: Quincena[]
  /** Egresos promedio de un mes (recurrentes + el resto), la vara del clima. */
  egresoMensual: number
}

export interface EntradaPronostico {
  /** 'YYYY-MM-DD'. */
  hoy: string
  saldoHoy: number
  cuentas: { nombre: string; saldo: number }[]
  /** Día del primer cobro registrado (null si no hay). */
  primerCobro: string | null
  /** Ventas netas por día (las últimas 8 semanas, sin hoy). */
  ingresosPorDia: { dia: string; neto: number }[]
  /** Egresos desde el 1° del mes de hace 2 meses hasta hoy. */
  egresos: { dia: string; monto: number; categoria: string | null }[]
  porPagar: { nombre: string; descripcion: string | null; saldo: number; vencimiento: string | null }[]
  porCobrar: { nombre: string; descripcion: string | null; saldo: number; vencimiento: string | null }[]
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MS_DIA = 24 * 60 * 60 * 1000
const aMs = (dia: string) => { const [a, m, d] = dia.split('-').map(Number); return Date.UTC(a, m - 1, d) }
const aDia = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const sumarDias = (dia: string, n: number) => aDia(aMs(dia) + n * MS_DIA)
const diasEntre = (a: string, b: string) => Math.round((aMs(b) - aMs(a)) / MS_DIA)
const diaSemana = (dia: string) => new Date(aMs(dia)).getUTCDay()
const diasDelMes = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate() // m: 1..12
const fechaCorta = (dia: string) => dia.slice(8, 10) + '/' + dia.slice(5, 7)
const mesDe = (dia: string) => dia.slice(0, 7)
const pad = (n: number) => String(n).padStart(2, '0')

export const PROB_COBRO = 0.7
export const PROB_COBRO_VENCIDO = 0.4
export const VARIACION = 0.15
const SEMANAS = 8
/** Días distintos con ventas (en las últimas 8 semanas) que hacen falta para pronosticar. */
export const MIN_DIAS_CON_VENTAS = 20
const TOLERANCIA_MONTO = 0.15
const TOLERANCIA_DIA = 5

/** Las 5 quincenas que siguen a la actual (cierres). */
function proximasQuincenas(hoy: string): { etiqueta: string; hasta: string }[] {
  let [a, m] = hoy.split('-').map(Number)
  let primera = Number(hoy.slice(8, 10)) <= 15 // estamos en la primera quincena del mes
  const res: { etiqueta: string; hasta: string }[] = []
  while (res.length < 5) {
    // Siguiente quincena después de la actual.
    if (primera) {
      const fin = diasDelMes(a, m)
      res.push({ etiqueta: `16–${fin} ${MESES_CORTOS[m - 1]}`, hasta: `${a}-${pad(m)}-${pad(fin)}` })
      primera = false
    } else {
      m++; if (m > 12) { m = 1; a++ }
      res.push({ etiqueta: `1–15 ${MESES_CORTOS[m - 1]}`, hasta: `${a}-${pad(m)}-15` })
      primera = true
    }
  }
  return res
}

interface Serie { categoria: string; monto: number; dia: number; ultimoMes: string }

/** Gastos que se repiten (ver arriba) y el resto. */
export function detectarRecurrentes(egresos: EntradaPronostico['egresos']): { series: Serie[]; resto: EntradaPronostico['egresos'] } {
  const usados = new Set<number>()
  const series: Serie[] = []
  const cat = (e: { categoria: string | null }) => e.categoria ?? 'Otros gastos'
  egresos.forEach((a, i) => {
    if (usados.has(i)) return
    const grupo = [i]
    const meses = new Set([mesDe(a.dia)])
    egresos.forEach((b, j) => {
      if (j === i || usados.has(j) || cat(b) !== cat(a) || meses.has(mesDe(b.dia))) return
      if (Math.abs(b.monto - a.monto) > a.monto * TOLERANCIA_MONTO) return
      if (Math.abs(Number(b.dia.slice(8, 10)) - Number(a.dia.slice(8, 10))) > TOLERANCIA_DIA) return
      grupo.push(j); meses.add(mesDe(b.dia))
    })
    if (meses.size < 2) return
    grupo.forEach(k => usados.add(k))
    const miembros = grupo.map(k => egresos[k])
    series.push({
      categoria: cat(a),
      monto: Math.round(miembros.reduce((s, e) => s + e.monto, 0) / miembros.length),
      dia: Math.round(miembros.reduce((s, e) => s + Number(e.dia.slice(8, 10)), 0) / miembros.length),
      ultimoMes: miembros.map(e => mesDe(e.dia)).sort().reverse()[0],
    })
  })
  return { series, resto: egresos.filter((_, i) => !usados.has(i)) }
}

interface Flujo { dia: string; concepto: string; monto: number; tipo: 'recurrente' | 'pagar' | 'cobrar' }

export function calcularPronostico(e: EntradaPronostico): Pronostico {
  const { hoy } = e
  const desde8 = sumarDias(hoy, -SEMANAS * 7)
  const diasConVentas = new Set(e.ingresosPorDia.filter(f => f.neto > 0 && f.dia >= desde8 && f.dia < hoy).map(f => f.dia)).size
  const quincenasFut = proximasQuincenas(hoy)
  const horizonte = quincenasFut[quincenasFut.length - 1].hasta

  // Ingresos por día de la semana (últimas 8 semanas, o desde el primer cobro si hay menos).
  const inicioIng = e.primerCobro && e.primerCobro > sumarDias(hoy, -SEMANAS * 7) ? e.primerCobro : sumarDias(hoy, -SEMANAS * 7)
  const suma = Array(7).fill(0), cuenta = Array(7).fill(0)
  for (let d = inicioIng; d < hoy; d = sumarDias(d, 1)) cuenta[diaSemana(d)]++
  for (const f of e.ingresosPorDia) if (f.dia >= inicioIng && f.dia < hoy) suma[diaSemana(f.dia)] += f.neto
  const promedioDia = suma.map((s, i) => (cuenta[i] ? s / cuenta[i] : 0))

  // Gastos: recurrentes y el resto como promedio diario.
  const { series, resto } = detectarRecurrentes(e.egresos)
  const [a, m] = hoy.split('-').map(Number)
  const inicioVentana = m > 2 ? `${a}-${pad(m - 2)}-01` : `${a - 1}-${pad(m + 10)}-01`
  const primerDato = [e.primerCobro, ...e.egresos.map(x => x.dia)].filter((x): x is string => !!x).sort()[0] ?? hoy
  const diasVentana = Math.max(1, diasEntre(primerDato > inicioVentana ? primerDato : inicioVentana, hoy) + 1)
  const restoDiario = resto.reduce((s, x) => s + x.monto, 0) / diasVentana
  const egresoMensual = Math.round(series.reduce((s, x) => s + x.monto, 0) + restoDiario * 30)

  // Flujos con fecha.
  const flujos: Flujo[] = []
  const manana = sumarDias(hoy, 1)
  for (const s of series) {
    let [aa, mm] = hoy.split('-').map(Number)
    for (let k = 0; k < 5; k++) {
      const mes = `${aa}-${pad(mm)}`
      const dia = `${mes}-${pad(Math.min(s.dia, diasDelMes(aa, mm)))}`
      if (mes > s.ultimoMes && dia > hoy && dia <= horizonte) {
        flujos.push({ dia, concepto: `${s.categoria} (se repite, día ${s.dia})`, monto: -s.monto, tipo: 'recurrente' })
      }
      mm++; if (mm > 12) { mm = 1; aa++ }
    }
  }
  for (const d of e.porPagar) {
    if (!d.vencimiento || d.saldo <= 0 || d.vencimiento > horizonte) continue
    const vencida = d.vencimiento <= hoy
    flujos.push({
      dia: vencida ? manana : d.vencimiento, tipo: 'pagar', monto: -d.saldo,
      concepto: `${d.nombre}${d.descripcion ? ` · ${d.descripcion}` : ''} (${vencida ? 'vencido' : `vence ${fechaCorta(d.vencimiento)}`})`,
    })
  }
  for (const d of e.porCobrar) {
    if (!d.vencimiento || d.saldo <= 0 || d.vencimiento > horizonte) continue
    const vencida = d.vencimiento < hoy
    const prob = vencida ? PROB_COBRO_VENCIDO : PROB_COBRO
    flujos.push({
      dia: vencida ? manana : d.vencimiento, tipo: 'cobrar', monto: Math.round(d.saldo * prob),
      concepto: `${d.nombre}: ${Math.round(prob * 100)}% de lo que debe (${vencida ? 'vencido' : `vence ${fechaCorta(d.vencimiento)}`})`,
    })
  }

  const clima = (saldo: number): Clima => (saldo < 0 ? 'tormenta' : saldo <= egresoMensual ? 'nublado' : 'despejado')
  const fmt = (n: number) => Math.round(n)

  const quincenas: Quincena[] = [{
    etiqueta: 'Hoy', hasta: hoy, saldo: e.saldoHoy, optimista: e.saldoHoy, pesimista: e.saldoHoy, clima: clima(e.saldoHoy),
    nota: 'Caja + cuentas',
    detalle: [...e.cuentas.map(c => ({ concepto: c.nombre, monto: c.saldo })), { concepto: 'Total disponible hoy', monto: e.saldoHoy }],
  }]
  let saldo = e.saldoHoy, opt = e.saldoHoy, pes = e.saldoHoy
  let desde = manana
  for (const q of quincenasFut) {
    let ingresos = 0
    const dias = diasEntre(desde, q.hasta) + 1
    for (let d = desde; d <= q.hasta; d = sumarDias(d, 1)) ingresos += promedioDia[diaSemana(d)]
    const gastosComunes = restoDiario * dias
    const propios = flujos.filter(f => f.dia >= desde && f.dia <= q.hasta).sort((x, y) => x.dia.localeCompare(y.dia))
    const netoFlujos = propios.reduce((s, f) => s + f.monto, 0)
    const inicio = saldo
    saldo = fmt(inicio + ingresos - gastosComunes + netoFlujos)
    opt = fmt(opt + ingresos * (1 + VARIACION) - gastosComunes + netoFlujos)
    pes = fmt(pes + ingresos * (1 - VARIACION) - gastosComunes + netoFlujos)

    const recurrentes = [...new Set(propios.filter(f => f.tipo === 'recurrente').map(f => f.concepto.replace(/ \(se repite.*$/, '')))]
    const pagos = propios.filter(f => f.tipo === 'pagar').length
    const cobros = propios.filter(f => f.tipo === 'cobrar').length
    const partes = [...recurrentes, ...(pagos ? [`${pagos} pago${pagos === 1 ? '' : 's'} a proveedores`] : []), ...(cobros ? [`${cobros} cobro${cobros === 1 ? '' : 's'} pendiente${cobros === 1 ? '' : 's'}`] : [])]
    quincenas.push({
      etiqueta: q.etiqueta, hasta: q.hasta, saldo, optimista: opt, pesimista: pes, clima: clima(saldo),
      nota: partes.length ? partes.slice(0, 2).join(' + ') + (partes.length > 2 ? '…' : '') : 'Ventas y gastos de siempre',
      detalle: [
        { concepto: desde === manana ? 'Saldo de hoy' : 'Saldo al empezar la quincena', monto: inicio },
        { concepto: 'Ventas esperadas (promedio por día de la semana)', monto: fmt(ingresos) },
        ...(gastosComunes ? [{ concepto: 'Gastos de siempre (promedio por día)', monto: -fmt(gastosComunes) }] : []),
        ...propios.map(f => ({ concepto: f.concepto, monto: f.monto })),
        { concepto: 'Saldo al cierre', monto: saldo },
      ],
    })
    desde = sumarDias(q.hasta, 1)
  }

  return { suficiente: diasConVentas >= MIN_DIAS_CON_VENTAS, diasConVentas, quincenas, egresoMensual }
}

/** Junta los datos de la base y calcula el pronóstico. */
export async function pronosticoDeCaja(alcance: Alcance = { tipo: 'todos' }): Promise<Pronostico> {
  const db = await getDb()
  const enAlcance = sqlAlcanceMovimientos(alcance, 'movimientos_fin') // multi-local; "1" con todos
  const hoy = new Date().toISOString().slice(0, 10)
  const [a, m] = hoy.split('-').map(Number)
  const inicioVentana = m > 2 ? `${a}-${pad(m - 2)}-01` : `${a - 1}-${pad(m + 10)}-01`
  const [cuentas, primer, ingresos, egresos, cobrar, pagar] = await Promise.all([
    listarCuentas(),
    db.select<{ d: string | null }[]>(`SELECT MIN(substr(fecha, 1, 10)) AS d FROM movimientos_fin WHERE tipo = 'ingreso' AND origen = 'cobro' AND ${enAlcance}`),
    db.select<{ dia: string; neto: number }[]>(
      `SELECT substr(fecha, 1, 10) AS dia, SUM(monto - comision) AS neto FROM movimientos_fin
       WHERE tipo = 'ingreso' AND origen = 'cobro' AND ${enAlcance} AND substr(fecha, 1, 10) >= ? AND substr(fecha, 1, 10) < ? GROUP BY dia`,
      [sumarDias(hoy, -SEMANAS * 7), hoy]),
    db.select<{ dia: string; monto: number; categoria: string | null }[]>(
      `SELECT substr(fecha, 1, 10) AS dia, monto, categoria FROM movimientos_fin
       WHERE tipo = 'egreso' AND ${enAlcance} AND substr(fecha, 1, 10) >= ? AND substr(fecha, 1, 10) <= ? ORDER BY fecha`, [inicioVentana, hoy]),
    listarPorCobrar(), listarPorPagar(),
  ])
  return calcularPronostico({
    hoy, saldoHoy: cuentas.reduce((s, c) => s + c.saldo, 0), cuentas: cuentas.map(c => ({ nombre: c.nombre, saldo: c.saldo })),
    primerCobro: primer[0]?.d ?? null, ingresosPorDia: ingresos, egresos,
    porPagar: pagar.map(d => ({ nombre: d.proveedorNombre, descripcion: d.descripcion, saldo: d.saldo, vencimiento: d.vencimiento })),
    porCobrar: cobrar.map(d => ({ nombre: d.clienteNombre, descripcion: d.descripcion, saldo: d.saldo, vencimiento: d.vencimiento })),
  })
}
