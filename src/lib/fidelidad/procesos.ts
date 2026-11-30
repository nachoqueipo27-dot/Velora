import { getDb } from '../../db'
import { ejecutarScript } from '../finanzas/sql'
import { actualizarClientas, fechaLocal, recalcularDelDia } from './metricas'
import { sqlNiveles, sqlVencimientos } from './cobro'

// Procesos de fidelidad (42c): después de cada venta (la clienta) y una vez por día (todas).

/** Después de cobrar: rehace las métricas de la clienta y su nivel. Nunca lanza. */
export async function despuesDeVenta(clienteId: number): Promise<void> {
  try {
    await actualizarClientas([clienteId])
    const { sql } = await sqlNiveles([clienteId])
    if (sql.length) await ejecutarScript(await getDb(), sql)
  } catch (e) { console.error('fidelidad después de la venta', e) }
}

let hecho = ''
/**
 * Una vez por día (idempotente: correrlo dos veces, o en dos PCs, da lo mismo): vencen los sellos y
 * puntos de quien no sumó en el plazo, se rehacen las métricas de todas y los niveles suben o bajan.
 */
export async function procesoDiarioFidelidad(hoy = fechaLocal(new Date()), forzar = false): Promise<{ vencimientos: number; niveles: number }> {
  if (hecho === hoy && !forzar) return { vencimientos: 0, niveles: 0 }
  const db = await getDb()
  const [p] = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM fidelidad_programas')
  const venc = p?.n ? await sqlVencimientos(hoy) : []
  if (venc.length) await ejecutarScript(db, venc)
  await recalcularDelDia(hoy)
  const { sql } = p?.n ? await sqlNiveles(null, hoy) : { sql: [] }
  if (sql.length) await ejecutarScript(db, sql)
  hecho = hoy
  return { vencimientos: venc.length, niveles: sql.length }
}
