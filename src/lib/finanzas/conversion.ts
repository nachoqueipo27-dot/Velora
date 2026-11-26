import { formatearPesos, formatearUSD } from '../dinero'

// Ver Finanzas en Nominal, Real (IPC) o USD (puro: sin base de datos, se prueba fuera de la app).
//  - Real: cada monto se lleva a pesos del último mes con IPC publicado:
//      monto × IPC(último) / IPC(mes del movimiento).
//    Si el mes del movimiento todavía no tiene IPC, se usa el último (queda igual) y se aclara.
//  - USD: cada monto se divide por la cotización (venta) del día del movimiento; si ese día no
//    hubo, la del día hábil anterior. El resultado son centavos de dólar.
// Los montos de entrada son centavos de pesos; la salida, centavos (de pesos o de dólar), redondeados.

export type Casa = 'oficial' | 'mep' | 'blue'
export const CASAS: { id: Casa; label: string }[] = [
  { id: 'oficial', label: 'Oficial' }, { id: 'mep', label: 'MEP' }, { id: 'blue', label: 'Blue' },
]
export const etiquetaCasa = (c: Casa) => CASAS.find(x => x.id === c)?.label ?? c

export interface Cotizacion { fecha: string; venta: number }
export interface IndiceIpc { mes: string; indice: number }

/** Cotizaciones e IPC guardados en la PC, ordenados por fecha. */
export interface DatosConversion {
  dolar: Record<Casa, Cotizacion[]>
  ipc: IndiceIpc[]
}

export type Lente = 'nominal' | 'real' | 'usd'
export const LENTES: { id: Lente; label: string }[] = [
  { id: 'nominal', label: 'Nominal' }, { id: 'real', label: 'Real (IPC)' }, { id: 'usd', label: 'USD' },
]

export interface Conversor {
  lente: Lente
  casa: Casa
  /** Centavos de pesos del día `fecha` ('YYYY-MM-DD…') → centavos en la unidad de la vista. */
  convertir: (centavos: number, fecha: string) => number
  formatear: (n: number) => string
  /** "En pesos de octubre 2026", "En dólares MEP del día de cada movimiento" ('' en Nominal). */
  leyenda: string
  /** Real: mes 'YYYY-MM' del último IPC publicado. */
  ultimoIpc: string | null
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
/** 'YYYY-MM' → "octubre 2026". */
export const nombreDelMes = (mes: string) => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${a}` }

export const NOMINAL: Conversor = {
  lente: 'nominal', casa: 'mep', convertir: c => c, formatear: n => formatearPesos(n), leyenda: '', ultimoIpc: null,
}

/** ¿Hay datos guardados para esta vista? */
export function hayDatos(datos: DatosConversion | null, lente: Lente, casa: Casa): boolean {
  if (lente === 'nominal') return true
  if (!datos) return false
  return lente === 'real' ? datos.ipc.length > 0 : datos.dolar[casa].length > 0
}

/** Índice del mes; si no se publicó todavía, el último (y si es anterior a la serie, el primero). */
function indiceDe(datos: DatosConversion, mes: string): number {
  const ipc = datos.ipc
  let lo = 0, hi = ipc.length - 1, encontrado = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (ipc[m].mes <= mes) { encontrado = m; lo = m + 1 } else hi = m - 1
  }
  return (encontrado === -1 ? ipc[0] : ipc[encontrado]).indice
}

/** Cotización (venta) del día o del último día anterior con cotización; antes de la serie, la primera. */
export function cotizacionDelDia(datos: DatosConversion, casa: Casa, dia: string): number | null {
  const l = datos.dolar[casa]
  if (l.length === 0) return null
  let lo = 0, hi = l.length - 1, encontrado = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (l[m].fecha <= dia) { encontrado = m; lo = m + 1 } else hi = m - 1
  }
  return (encontrado === -1 ? l[0] : l[encontrado]).venta
}

/** Arma el conversor de la vista. Sin datos para Real o USD, devuelve el nominal. */
export function crearConversor(lente: Lente, datos: DatosConversion | null, casa: Casa): Conversor {
  if (!datos || !hayDatos(datos, lente, casa) || lente === 'nominal') return { ...NOMINAL, casa }
  if (lente === 'real') {
    const ultimo = datos.ipc[datos.ipc.length - 1]
    return {
      lente, casa, ultimoIpc: ultimo.mes,
      convertir: (c, fecha) => Math.round(c * ultimo.indice / indiceDe(datos, fecha.slice(0, 7))),
      formatear: n => formatearPesos(n),
      leyenda: `En pesos de ${nombreDelMes(ultimo.mes)}`,
    }
  }
  return {
    lente, casa, ultimoIpc: null,
    convertir: (c, fecha) => {
      const v = cotizacionDelDia(datos, casa, fecha.slice(0, 10))
      return v ? Math.round(c / v) : 0
    },
    formatear: n => formatearUSD(n),
    leyenda: `En dólares ${etiquetaCasa(casa)} del día de cada movimiento`,
  }
}

/** Real: ¿el mes 'YYYY-MM' todavía no tiene IPC publicado? (se usa el último). */
export const mesSinIpc = (datos: DatosConversion | null, mes: string) =>
  !!datos && datos.ipc.length > 0 && mes > datos.ipc[datos.ipc.length - 1].mes

/** Real: inflación entre el mes y el último IPC (0,144 = 14,4%). */
export function inflacionDesde(datos: DatosConversion, mes: string): number {
  if (datos.ipc.length === 0) return 0
  return datos.ipc[datos.ipc.length - 1].indice / indiceDe(datos, mes) - 1
}

/** USD: promedio de la cotización (venta) entre dos días 'YYYY-MM-DD' (incluidos). */
export function promedioCotizacion(datos: DatosConversion, casa: Casa, desde: string, hasta: string): number | null {
  const l = datos.dolar[casa].filter(c => c.fecha >= desde && c.fecha <= hasta)
  if (l.length === 0) return cotizacionDelDia(datos, casa, hasta)
  return l.reduce((s, c) => s + c.venta, 0) / l.length
}
