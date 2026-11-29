// Piezas SQL de Finanzas (puras: sin base de datos, se prueban fuera de la app).
//
// Los movimientos automáticos (de cobros y gastos de Caja) se arman con INSERT … SELECT desde
// la fila de origen, para que el cobro y su movimiento vayan en el mismo script (un único
// execute = una transacción real en tauri-plugin-sql). Solo llevan literales validados acá.

/** Comisión de un cobro (centavos): round(monto × pct / 100 × (IVA ? 1,21 : 1)) + fija. */
export function calcularComision(monto: number, medio: { comisionPct: number; comisionFija: number; ivaSobreComision: boolean } | null): number {
  if (!medio || monto <= 0) return 0
  const pct = Math.round(monto * (medio.comisionPct / 100) * (medio.ivaSobreComision ? 1.21 : 1))
  return pct + (medio.comisionFija || 0)
}

export const textoSql = (s: string | null | undefined) => (s === null || s === undefined ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`)

/** Entero (centavos, ids). Lanza si no lo es. */
export function entero(n: unknown, que: string): number {
  if (typeof n !== 'number' || !Number.isInteger(n)) throw new Error(`Dato inválido (${que}).`)
  return n
}

export const enteroONull = (n: unknown, que: string) => (n === null || n === undefined ? 'NULL' : String(entero(n, que)))

/** Fecha ISO (la de new Date().toISOString() o 'YYYY-MM-DD'). Lanza si no lo es. */
export function fechaSql(s: string): string {
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z)?$/.test(s)) throw new Error('Fecha inválida.')
  return `'${s}'`
}

/** Cuenta de efectivo (Caja): destino por defecto si un medio no tiene cuenta. */
export const CUENTA_CAJA = `(SELECT id FROM cuentas WHERE tipo = 'efectivo' ORDER BY activa DESC, orden, id LIMIT 1)`

/** Comisión calculada en SQL sobre `c.monto` y el medio `m` (0 si el medio no tiene). */
export const COMISION_SQL = `(CAST(ROUND(c.monto * COALESCE(m.comision_pct, 0) / 100.0
  * (CASE WHEN COALESCE(m.iva_sobre_comision, 1) = 1 THEN 1.21 ELSE 1 END)) AS INTEGER) + COALESCE(m.comision_fija, 0))`

/**
 * Movimiento de ingreso de un cobro de caja. `idCobro` es una expresión SQL que da el id
 * (un número, o `last_insert_rowid()` justo después del INSERT del cobro).
 * `sinComision`: los cobros viejos (migración) van con comisión 0, porque no se sabe.
 */
export function sqlMovimientoDeCobro(idCobro: string, ahora: string, o: { origen?: 'cobro' | 'cobro_deuda'; sinComision?: boolean } = {}): string {
  const origen = o.origen ?? 'cobro'
  return `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
  SELECT c.fecha, COALESCE(m.cuenta_id, ${CUENTA_CAJA}), 'ingreso', c.monto, ${o.sinComision ? '0' : `MAX(0, ${COMISION_SQL})`},
         '${origen}', c.id,
         ${origen === 'cobro_deuda' ? `'Cobros de deudas'` : `CASE WHEN c.cita_id IS NOT NULL THEN 'Señas' WHEN c.venta_pos_id IS NOT NULL THEN 'Ventas' WHEN c.ot_id IS NOT NULL THEN 'Órdenes de trabajo' ELSE 'Cobros de caja' END`},
         c.concepto, c.empleado_id, ${fechaSql(ahora)}
  FROM cobros_caja c LEFT JOIN medios_pago m ON m.forma_pago = c.forma_pago
  WHERE c.id = ${idCobro};`
}

/**
 * Después de sqlMovimientoDeCobro, para un cobro verificado con Mercado Pago (desde 3.2.0): la
 * comisión real que informó Mercado Pago y, si es una transferencia al alias, la cuenta de Mercado
 * Pago (no el banco). Los UPDATE no cambian last_insert_rowid(): sigue siendo el movimiento.
 */
export function sqlAjusteCobroMP(forma: string, comision: number | null | undefined): string[] {
  const s: string[] = []
  if (comision != null) s.push(`UPDATE movimientos_fin SET comision = ${entero(comision, 'comisión')} WHERE id = last_insert_rowid();`)
  if (forma === 'transferencia') {
    s.push(`UPDATE movimientos_fin SET cuenta_id = COALESCE((SELECT id FROM cuentas WHERE tipo = 'mercadopago' AND activa = 1 ORDER BY orden, id LIMIT 1), cuenta_id) WHERE id = last_insert_rowid();`)
  }
  return s
}

/**
 * Egreso del reintegro de una devolución: el cobro de caja tiene monto negativo y
 * devolucion_id. Sale de la cuenta del medio con que se devolvió (o de Caja); sin comisión.
 */
export function sqlMovimientoDeReintegro(idCobro: string, ahora: string): string {
  return `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
  SELECT c.fecha, COALESCE(m.cuenta_id, ${CUENTA_CAJA}), 'egreso', -c.monto, 0, 'devolucion', c.devolucion_id,
         'Devoluciones', c.concepto, c.empleado_id, ${fechaSql(ahora)}
  FROM cobros_caja c LEFT JOIN medios_pago m ON m.forma_pago = c.forma_pago
  WHERE c.id = ${idCobro};`
}

/** Movimiento de egreso de un gasto de caja: sale de la cuenta de "Pagado con"; los gastos
 *  sin cuenta (los de antes de 1.9.0) salen de la cuenta del efectivo. */
export function sqlMovimientoDeGasto(idGasto: string, ahora: string): string {
  return `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
  SELECT g.fecha, COALESCE(g.cuenta_id, (SELECT cuenta_id FROM medios_pago WHERE forma_pago = 'efectivo'), ${CUENTA_CAJA}), 'egreso', g.monto, 0,
         'gasto', g.id, g.categoria, g.descripcion, g.empleado_id, ${fechaSql(ahora)}
  FROM gastos_operativos g WHERE g.id = ${idGasto};`
}

/** Efecto de cada tipo de movimiento en el saldo (los ajustes llevan signo en el monto). */
export const EFECTO_SALDO_SQL = `CASE f.tipo
  WHEN 'ingreso' THEN f.monto - f.comision
  WHEN 'egreso' THEN -f.monto
  WHEN 'transferencia_salida' THEN -f.monto
  WHEN 'transferencia_entrada' THEN f.monto
  WHEN 'ajuste' THEN f.monto
  ELSE 0 END`

/** Ejecuta un script BEGIN … COMMIT; si falla, intenta ROLLBACK y relanza. */
export async function ejecutarScript(db: { execute: (sql: string) => Promise<unknown> }, sentencias: string[]): Promise<void> {
  try {
    await db.execute(['BEGIN;', ...sentencias, 'COMMIT;'].join('\n'))
  } catch (e) {
    try { await db.execute('ROLLBACK') } catch { /* la transacción quedó en otra conexión */ }
    throw e
  }
}
