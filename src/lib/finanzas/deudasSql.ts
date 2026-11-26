// SQL de cuentas por cobrar y por pagar (puro: se prueba fuera de la app).

const cobrado = (excluirCobroCaja?: number) =>
  `COALESCE((SELECT SUM(d.monto) FROM cobros_deuda d WHERE d.por_cobrar_id = por_cobrar.id${
    excluirCobroCaja !== undefined ? ` AND COALESCE(d.cobro_caja_id, 0) <> ${excluirCobroCaja}` : ''}), 0)`

/** Recalcula el estado de una cuenta por cobrar según lo cobrado (las anuladas quedan así). */
export const sqlEstadoPorCobrar = (where: string, excluirCobroCaja?: number) =>
  `UPDATE por_cobrar SET estado = CASE
     WHEN estado = 'anulado' THEN 'anulado'
     WHEN ${cobrado(excluirCobroCaja)} >= monto THEN 'cobrado'
     WHEN ${cobrado(excluirCobroCaja)} > 0 THEN 'parcial'
     ELSE 'pendiente' END
   WHERE ${where};`

/**
 * Al borrar un cobro de la caja que venía de una deuda: la deuda vuelve a deber ese monto.
 * Va antes del DELETE del cobro, en el mismo script.
 */
export function sqlQuitarCobroDeDeuda(cobroCajaId: number): string[] {
  return [
    sqlEstadoPorCobrar(`id IN (SELECT por_cobrar_id FROM cobros_deuda WHERE cobro_caja_id = ${cobroCajaId})`, cobroCajaId),
    `DELETE FROM cobros_deuda WHERE cobro_caja_id = ${cobroCajaId};`,
  ]
}

/** Recalcula el estado de una cuenta por pagar según lo pagado. */
export const sqlEstadoPorPagar = (where: string) => {
  const pagado = `COALESCE((SELECT SUM(p.monto) FROM pagos_proveedor p WHERE p.por_pagar_id = por_pagar.id), 0)`
  return `UPDATE por_pagar SET estado = CASE
     WHEN estado = 'anulado' THEN 'anulado'
     WHEN ${pagado} >= monto THEN 'pagado'
     WHEN ${pagado} > 0 THEN 'parcial'
     ELSE 'pendiente' END
   WHERE ${where};`
}
