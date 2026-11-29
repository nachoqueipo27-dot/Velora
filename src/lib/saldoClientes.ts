import { getDb } from '../db'
import { entero, enteroONull, fechaSql, textoSql } from './finanzas/sql'

// Saldo a favor de los clientes (tabla saldo_clientes). Cada fila suma (+) o usa (−) saldo, en
// centavos; el saldo es la suma. No es dinero: no entra ni sale de la caja ni de Finanzas.

export type OrigenSaldo = 'devolucion' | 'venta' | 'ajuste' | 'ot' | 'sena' | 'paquete'

export interface MovimientoSaldo {
  id: number
  fecha: string
  monto: number
  origen: OrigenSaldo
  origenId: number | null
  nota: string
  /** Número de la devolución o de la venta, para mostrarlo. */
  numero: number | null
}

export const ETIQUETA_ORIGEN_SALDO: Record<OrigenSaldo, string> = {
  devolucion: 'Devolución', venta: 'Usado en una venta', ajuste: 'Ajuste', ot: 'Usado en una orden de trabajo',
  sena: 'Seña de un turno cancelado', paquete: 'Sesiones de un paquete vencido',
}

/** INSERT de un movimiento de saldo, para ir dentro de un script (literales validados). */
export function sqlMovimientoSaldo(m: {
  clienteId: number; monto: number; origen: OrigenSaldo; origenIdSql: string; nota: string | null; empleadoId: number | null; fecha: string
}): string {
  return `INSERT INTO saldo_clientes (cliente_id, fecha, monto, origen, origen_id, nota, empleado_id)
    VALUES (${entero(m.clienteId, 'cliente')}, ${fechaSql(m.fecha)}, ${entero(m.monto, 'saldo')}, ${textoSql(m.origen)},
            ${m.origenIdSql}, ${textoSql(m.nota)}, ${enteroONull(m.empleadoId, 'empleado')});`
}

export async function saldoDeCliente(clienteId: number): Promise<number> {
  const db = await getDb()
  const r = await db.select<{ s: number | null }[]>('SELECT SUM(monto) AS s FROM saldo_clientes WHERE cliente_id = ?', [clienteId])
  return r[0]?.s ?? 0
}

/** Saldo de todos los clientes que tienen (para la lista). */
export async function saldosDeClientes(): Promise<Map<number, number>> {
  const db = await getDb()
  const filas = await db.select<{ cliente_id: number; s: number }[]>(
    'SELECT cliente_id, SUM(monto) AS s FROM saldo_clientes GROUP BY cliente_id HAVING SUM(monto) <> 0')
  return new Map(filas.map(f => [f.cliente_id, f.s]))
}

export async function movimientosSaldo(clienteId: number): Promise<MovimientoSaldo[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT s.*, CASE s.origen WHEN 'devolucion' THEN (SELECT numero FROM devoluciones WHERE id = s.origen_id)
                               WHEN 'venta' THEN (SELECT numero FROM ventas_pos WHERE id = s.origen_id)
                               WHEN 'ot' THEN (SELECT numero FROM ordenes_trabajo WHERE id = s.origen_id) END AS numero
       FROM saldo_clientes s WHERE s.cliente_id = ? ORDER BY s.fecha DESC, s.id DESC`, [clienteId])
  return filas.map(r => ({
    id: r.id, fecha: r.fecha, monto: r.monto, origen: r.origen, origenId: r.origen_id ?? null,
    nota: r.nota ?? '', numero: r.numero ?? null,
  }))
}
