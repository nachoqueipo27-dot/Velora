// Numeración por caja (multi-local, desde 3.8.0).
//
//  - Ventas, presupuestos, OT y órdenes de compra: con multi-local el número lleva la caja adelante
//    (caja × 1.000.000 + secuencia): la caja 2 hace la 2000142. Así no chocan aunque dos cajas
//    trabajen sin internet, el número es único en toda la licencia (buscar por número o por el
//    código del ticket encuentra la venta de cualquier caja) y el código de barras sale solo:
//    VTA2000142 (VTA + caja + 6 dígitos). Cada caja sigue después de lo que ya había (no desde 1).
//  - Devoluciones, ingresos de stock y recepciones: una secuencia propia de cada caja.
//  - Con licencia de 1 PC (sin número de caja) todo sigue como antes: MAX + 1.
// Los números de antes de multi-local quedan como estaban (menores que 1.000.000).

export const BASE_CAJA = 1_000_000

interface Base { select: <T = any>(sql: string, params?: unknown[]) => Promise<T> }

/** Tablas con la caja en el número. */
const CON_CAJA = ['ventas_pos', 'presupuestos', 'ordenes_trabajo', 'ordenes_compra'] as const
/** Tablas con una secuencia propia de cada caja. */
const POR_CAJA = ['devoluciones', 'ingresos_stock', 'recepciones'] as const
export type TablaNumerada = typeof CON_CAJA[number] | typeof POR_CAJA[number]

/** Número de caja de esta PC (1 a 4) con multi-local; null con 1 PC o si todavía no lo sabe. */
export async function nroCajaDeEstaPc(db: Base): Promise<number | null> {
  const f = (await db.select<{ nro_caja: number | null; dispositivo_uid: string }[]>('SELECT nro_caja, dispositivo_uid FROM _sync_estado WHERE id = 1'))[0]
  if (!f || f.dispositivo_uid === 'local') return null
  return Number.isInteger(f.nro_caja) && f.nro_caja! >= 1 && f.nro_caja! <= 9 ? f.nro_caja : null
}

/** El próximo número de la tabla para esta caja. */
export async function proximoNumero(db: Base, tabla: TablaNumerada): Promise<number> {
  if (![...CON_CAJA, ...POR_CAJA].includes(tabla)) throw new Error('Tabla sin numeración.')
  const caja = await nroCajaDeEstaPc(db)
  if (caja === null) {
    // 1 PC (todos los números son menores que 1.000.000: es el MAX + 1 de siempre). Una PC
    // multi-local que todavía no tiene número de caja no se mete en el rango de otra caja.
    const f = await db.select<{ m: number | null }[]>(`SELECT MAX(numero) AS m FROM ${tabla} WHERE numero < ${BASE_CAJA}`)
    return (f[0]?.m ?? 0) + 1
  }
  if ((POR_CAJA as readonly string[]).includes(tabla)) {
    const f = await db.select<{ m: number | null }[]>(
      `SELECT MAX(numero) AS m FROM ${tabla} WHERE dispositivo_uid = (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1)`)
    return (f[0]?.m ?? 0) + 1
  }
  const desde = caja * BASE_CAJA, hasta = desde + BASE_CAJA
  // La secuencia sigue después de lo de esta caja y de lo de antes de multi-local.
  const f = await db.select<{ m: number | null }[]>(
    `SELECT MAX(CASE WHEN numero >= ${desde} AND numero < ${hasta} THEN numero - ${desde} WHEN numero < ${BASE_CAJA} THEN numero END) AS m FROM ${tabla}`)
  return desde + (f[0]?.m ?? 0) + 1
}

/**
 * Buscar una venta por el número que tipeó alguien (o el del ticket): primero el número exacto; con
 * multi-local, si tipeó "142", la 142 de esta caja y si no la más nueva de otra. Va con 4 parámetros
 * iguales (el número) y devuelve el WHERE y el ORDER BY (alias v).
 */
export const SQL_VENTA_POR_NUMERO = `(v.numero = ? OR (? < ${BASE_CAJA} AND v.numero >= ${BASE_CAJA} AND v.numero % ${BASE_CAJA} = ?))
  ORDER BY (v.numero = ?) DESC, (v.dispositivo_uid = (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1)) DESC, v.id DESC LIMIT 1`
export const paramsVentaPorNumero = (n: number) => [n, n, n, n]

/** La caja y el número de una venta, OT, presupuesto u orden (caja null si es de 1 PC o de antes). */
export function partesNumero(n: number): { caja: number | null; numero: number } {
  return n >= BASE_CAJA ? { caja: Math.floor(n / BASE_CAJA), numero: n % BASE_CAJA } : { caja: null, numero: n }
}

/** "#0142" (1 PC) o "#2-0142" (caja 2) para OT, presupuestos y órdenes de compra. */
export function conCaja(n: number, largo = 4): string {
  const p = partesNumero(n)
  return p.caja ? `${p.caja}-${String(p.numero).padStart(largo, '0')}` : String(p.numero).padStart(largo, '0')
}
