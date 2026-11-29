// Parte pura de los lotes (sin base de datos): tipos, reparto de lo recibido entre lotes y
// las sentencias SQL de los scripts de confirmación. Se usa desde lib/recepcion/confirmacion.ts,
// que se prueba fuera de la app.

/** Un lote mientras se carga: `cantidad` null = "el resto" de lo recibido. */
export interface LoteCarga {
  codigo: string
  /** 'YYYY-MM-DD' o null. */
  vencimiento: string | null
  cantidad: number | null
}

/** Un lote listo para confirmar, con su cantidad. */
export interface LoteRepartido { codigo: string; vencimiento: string | null; cantidad: number }

export interface Lote {
  id: number
  productoId: number
  codigo: string
  vencimiento: string | null
  cantidadInicial: number
  cantidadActual: number
  recepcionId: number | null
  creadoEn: string
}

export interface LoteConProducto extends Lote {
  productoNombre: string
  unidadMedida: string
  /** Días que faltan para el vencimiento (negativo = vencido hace N días). */
  dias: number
}

export const CLAVE_DIAS_AVISO = 'avisar_vencimientos_dias'
export const DIAS_AVISO_POR_DEFECTO = 15

const FECHA = /^\d{4}-\d{2}-\d{2}$/

/** Una fila nueva: todo lo recibido, sin código ni vencimiento todavía. */
export const loteVacio = (): LoteCarga => ({ codigo: '', vencimiento: null, cantidad: null })

/** Lee la columna `lotes` (JSON). Cualquier cosa rara se descarta. */
export function leerLotes(json: unknown): LoteCarga[] {
  if (typeof json !== 'string' || !json) return []
  try {
    const v = JSON.parse(json)
    if (!Array.isArray(v)) return []
    return v.filter(l => l && typeof l === 'object').map(l => ({
      codigo: typeof l.codigo === 'string' ? l.codigo.slice(0, 60) : '',
      vencimiento: typeof l.vencimiento === 'string' && FECHA.test(l.vencimiento) ? l.vencimiento : null,
      cantidad: typeof l.cantidad === 'number' && Number.isFinite(l.cantidad) && l.cantidad >= 0 ? l.cantidad : null,
    }))
  } catch {
    return []
  }
}

export const guardarLotesJson = (lotes: LoteCarga[]) => (lotes.length ? JSON.stringify(lotes) : null)

/**
 * Reparte `total` entre los lotes cargados: los que tienen cantidad la toman (en orden, sin
 * pasarse del total) y "el resto" se lo lleva el que no tiene cantidad (o el primero).
 * Sin lotes cargados, todo va a un lote sin código ni vencimiento.
 */
export function repartirLotes(lotes: LoteCarga[], total: number): LoteRepartido[] {
  const lista = lotes.length ? lotes : [loteVacio()]
  const iResto = Math.max(0, lista.findIndex(l => l.cantidad === null))
  let queda = Math.max(0, total)
  const salida = lista.map((l, i) => {
    if (i === iResto) return { codigo: l.codigo.trim(), vencimiento: l.vencimiento, cantidad: 0 }
    const toma = Math.min(queda, Math.max(0, l.cantidad ?? 0))
    queda -= toma
    return { codigo: l.codigo.trim(), vencimiento: l.vencimiento, cantidad: toma }
  })
  salida[iResto].cantidad = Math.round(queda * 1000) / 1000
  return salida.filter(l => l.cantidad > 0)
}

/** Lo que suman los lotes con cantidad fija (para avisar si se pasan de lo recibido). */
export const sumaFija = (lotes: LoteCarga[]) => {
  const iResto = Math.max(0, lotes.findIndex(l => l.cantidad === null))
  return lotes.reduce((s, l, i) => (i === iResto ? s : s + (l.cantidad ?? 0)), 0)
}

// ─── SQL para los scripts de confirmación (un único execute = una transacción) ──

const textoSql = (s: string) => `'${s.replace(/'/g, "''")}'`
const seguro = (n: number, que: string) => {
  if (!Number.isFinite(n)) throw new Error(`Dato inválido en los lotes (${que}).`)
  return n
}

/**
 * Sentencias que crean los lotes de un producto y su movimiento de entrada (uno por lote,
 * con el código del lote). Reemplaza al movimiento único de los productos sin lote.
 */
export function sqlEntradaConLotes(o: {
  productoId: number; lotes: LoteRepartido[]; motivo: string; referenciaId: number
  recepcionId: number | null; ahora: string
}): string[] {
  const pid = seguro(o.productoId, 'producto')
  const ref = seguro(o.referenciaId, 'referencia')
  const rec = o.recepcionId === null ? 'NULL' : seguro(o.recepcionId, 'recepción')
  return o.lotes.flatMap(l => {
    const cant = seguro(l.cantidad, 'cantidad')
    const venc = l.vencimiento && FECHA.test(l.vencimiento) ? `'${l.vencimiento}'` : 'NULL'
    const codigo = textoSql(l.codigo.slice(0, 60))
    return [
      `INSERT INTO lotes (producto_id, codigo, vencimiento, cantidad_inicial, cantidad_actual, recepcion_id, creado_en)
         VALUES (${pid}, ${codigo}, ${venc}, ${cant}, ${cant}, ${rec}, '${o.ahora}');`,
      `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, referencia_id, lote, fecha, creado_en, delta)
         VALUES (${pid}, 'entrada', ${cant}, ${textoSql(o.motivo)}, ${ref}, ${l.codigo.trim() ? codigo : 'NULL'}, '${o.ahora}', '${o.ahora}', ${cant});`,
    ]
  })
}

/** Fecha local de hoy, 'YYYY-MM-DD'. */
export function hoyIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Días de `desde` a `hasta` ('YYYY-MM-DD'), en fechas locales. */
export function diasEntre(desde: string, hasta: string): number {
  const a = new Date(`${desde}T00:00:00`)
  const b = new Date(`${hasta}T00:00:00`)
  return Math.round((b.getTime() - a.getTime()) / 86400000)
}

