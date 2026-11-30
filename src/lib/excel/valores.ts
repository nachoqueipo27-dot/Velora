import { aCentavos } from '../dinero'
import type { UnidadMedida } from '../../types/inventario'
import type { Celda } from './leer'

// Valores de una planilla en formato argentino (desde 3.4.0). Puras: sin base de datos.
// Cada lector devuelve null si la celda está vacía y lanza ErrorValor con el motivo si no se entiende.

export class ErrorValor extends Error {}

const vacia = (c: Celda | undefined) => !c || c.v === null || c.w === ''

/** Texto limpio de la celda (o null si está vacía). */
export function leerTexto(c: Celda | undefined, max = 200): string | null {
  if (vacia(c)) return null
  const t = (typeof c!.v === 'string' ? c!.v : c!.w).replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

/**
 * Monto en pesos → centavos. Entiende "$ 1.234,56", "1234,56", "1234.56", "1.234" (miles) y los
 * números de Excel. Lanza si no es un monto o es negativo.
 */
export function leerPrecio(c: Celda | undefined, que = 'precio'): number | null {
  if (vacia(c)) return null
  if (typeof c!.v === 'number') {
    if (!Number.isFinite(c!.v) || c!.v < 0) throw new ErrorValor(`${que} "${c!.w}" no es válido`)
    return aCentavos(c!.v)
  }
  const s = String(c!.v).replace(/\$|ARS|\s/gi, '')
  if (!s) return null
  if (!/^\d[\d.,]*$/.test(s) || /[.,]{2}/.test(s)) throw new ErrorValor(`${que} "${c!.w}" no se entiende`)
  return aCentavos(s)
}

/** Cantidad (stock, mínimo): "12", "2,5", "1.234,5" o un número de Excel. Lanza si no es un número ≥ 0. */
export function leerCantidad(c: Celda | undefined, que = 'stock'): number | null {
  if (vacia(c)) return null
  if (typeof c!.v === 'number') {
    if (!Number.isFinite(c!.v) || c!.v < 0) throw new ErrorValor(`${que} "${c!.w}" no es válido`)
    return Math.round(c!.v * 1000) / 1000
  }
  let s = String(c!.v).replace(/\s/g, '')
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(s)) throw new ErrorValor(`${que} "${c!.w}" no es un número`)
  return Math.round(Number(s) * 1000) / 1000
}

/**
 * Código (de barras o SKU) como texto. Los números de Excel se pasan a dígitos; si la celda tiene
 * formato con ceros adelante, se usa lo que se ve. Lanza con la notación científica (7,79E+12).
 */
export function leerCodigo(c: Celda | undefined): string | null {
  if (vacia(c)) return null
  if (typeof c!.v === 'number') {
    if (/^\d+$/.test(c!.w) && c!.w.length >= String(c!.v).length) return c!.w
    if (!Number.isInteger(c!.v) || c!.v < 0 || c!.v > Number.MAX_SAFE_INTEGER) {
      throw new ErrorValor(`el código ${c!.w} se ve en notación científica: en Excel, poné la columna con formato Texto o Número sin decimales`)
    }
    return String(c!.v)
  }
  const s = String(c!.v).trim().replace(/\s+/g, '')
  if (/^\d+([.,]\d+)?e\+?\d+$/i.test(s)) {
    throw new ErrorValor(`el código ${s} está en notación científica: en Excel, poné la columna con formato Texto`)
  }
  return s.slice(0, 60) || null
}

const UNIDADES: [RegExp, UnidadMedida][] = [
  [/^(u|un|und|unid|unidad|unidades|c\/u|cu|pza|pieza|piezas)$/, 'unidad'],
  [/^(kg|kgs|kilo|kilos|kilogramo|kilogramos|k)$/, 'kilogramo'],
  [/^(m|mt|mts|metro|metros)$/, 'metro'],
  [/^(l|lt|lts|litro|litros)$/, 'litro'],
  [/^(caja|cajas|cj|cja)$/, 'caja'],
]

/** "kg", "Kilo", "unidad", "lt"… → unidad de Velora. Lanza si no la reconoce. */
export function leerUnidad(c: Celda | undefined): UnidadMedida | null {
  const t = leerTexto(c)
  if (!t) return null
  const n = normalizar(t).replace(/\s/g, '')
  for (const [re, u] of UNIDADES) if (re.test(n)) return u
  throw new ErrorValor(`unidad "${t}" desconocida (usá unidad, kg, metro, litro o caja)`)
}

/** 40: "21", "10,5 %", "0,105", "Exento"… → la alícuota de IVA de Velora. Lanza si no la reconoce. */
export function leerIva(c: Celda | undefined): string | null {
  const t = leerTexto(c)
  if (!t) return null
  const n = normalizar(t)
  if (/^(exento|exenta|ex|e)$/.test(n)) return 'exento'
  let v = Number(t.replace('%', '').replace(',', '.').trim())
  if (Number.isFinite(v) && v > 0 && v < 1) v = Math.round(v * 1000) / 10
  const ok = ['21', '10.5', '27', '5', '2.5', '0'].find(a => Number(a) === v)
  if (!ok) throw new ErrorValor(`IVA "${t}" desconocido (usá 21, 10,5, 27, 5, 2,5, 0 o exento)`)
  return ok
}

/** Minúsculas, sin acentos y con un solo espacio entre palabras. */
export function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim()
}
