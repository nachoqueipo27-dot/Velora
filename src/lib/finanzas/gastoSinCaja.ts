import { getDb } from '../../db'
import { esMultilocal } from '../licencia'
import { MI_CAJA } from '../miCaja'
import { EFECTO_SALDO_SQL } from './sql'
import type { TipoCuenta } from './cuentas'

// Gastos desde una PC sin caja (38b, arreglo del 38): en la PC de la casa, o en una que no abrió la
// caja hoy, el gasto no sale del efectivo por defecto (no hay caja física): se preselecciona Banco
// o Mercado Pago. Y nunca se deja el efectivo de una caja en negativo sin avisar.

/** La cuenta que se propone para un gasto nuevo. */
export function cuentaPorDefectoDelGasto(cuentas: { id: number; tipo: TipoCuenta }[], cajaAbierta: boolean): number | null {
  const de = (t: TipoCuenta) => cuentas.find(c => c.tipo === t)?.id
  if (cajaAbierta) return de('efectivo') ?? cuentas[0]?.id ?? null
  return de('banco') ?? de('mercadopago') ?? de('efectivo') ?? cuentas[0]?.id ?? null
}

/** Efectivo de esta caja (centavos). Con multi-local, solo lo de esta PC; con 1 PC, el saldo de la cuenta. */
export async function efectivoDeEstaCaja(cuentaId: number): Promise<number> {
  const db = await getDb()
  const deEsta = esMultilocal() ? `AND f.dispositivo_uid = ${MI_CAJA}` : ''
  const f = await db.select<{ s: number | null }[]>(
    `SELECT SUM(${EFECTO_SALDO_SQL}) AS s FROM movimientos_fin f JOIN cuentas k ON k.id = f.cuenta_id
      WHERE k.id = ? AND (k.fecha_saldo_inicial IS NULL OR f.fecha >= k.fecha_saldo_inicial) ${deEsta}`, [cuentaId])
  const inicial = esMultilocal() ? 0 : (await db.select<{ s: number | null }[]>('SELECT saldo_inicial AS s FROM cuentas WHERE id = ?', [cuentaId]))[0]?.s ?? 0
  return (f[0]?.s ?? 0) + inicial
}
