import { conCaja } from './numeracion'
import { getDb } from '../db'
import { exigirEditar } from './permisos'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlMovimientoDeCobro, textoSql } from './finanzas/sql'
import { saldoDeCliente } from './saldoClientes'
import { registrarActividad } from './registrarActividad'
import { formatearPesos } from './dinero'
import { useSessionStore } from '../store/sessionStore'
import { FORMAS_PAGO, type FormaPago } from '../types/pos'

// "Cobrar" una OT en el momento (desde 2.5.0), como el cobro del punto de venta: lo que falta
// pagar entra a la Caja del día (cobros_caja con ot_id, más su movimiento de Finanzas en la
// categoría "Órdenes de trabajo"), y el saldo a favor del cliente se puede usar como pago.
// Todo va en un solo script. La OT queda con cobrada_en: no se cobra dos veces (el cobro y el
// saldo solo se guardan si este mismo script fue el que la marcó como cobrada).

export const numeroOT = (n: number) => `#${conCaja(n, 4)}` // "#2-0015" con multi-local

export interface EstadoCobroOT {
  cobrada: boolean
  /** Quedó como deuda ("Dejar a cobrar"): se cobra desde Finanzas → Por cobrar. */
  aCobrar: boolean
}

export async function estadoCobroOT(otId: number): Promise<EstadoCobroOT> {
  const db = await getDb()
  const ot = await db.select<{ cobrada_en: string | null }[]>('SELECT cobrada_en FROM ordenes_trabajo WHERE id = ?', [otId])
  const deuda = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM por_cobrar WHERE origen = 'ot' AND origen_id = ? AND estado <> 'anulado'`, [otId])
  return { cobrada: !!ot[0]?.cobrada_en, aCobrar: (deuda[0]?.n ?? 0) > 0 }
}

export async function cobrarOrden(otId: number, pago: { formaPago: FormaPago; saldoUsado: number }): Promise<void> {
  exigirEditar('ordenes-trabajo')
  if (!FORMAS_PAGO.some(f => f.value === pago.formaPago)) throw new Error('Elegí la forma de pago.')
  const db = await getDb()
  const filas = await db.select<any[]>('SELECT id, numero, cliente_id, total_final, estado, cobrada_en FROM ordenes_trabajo WHERE id = ?', [otId])
  const ot = filas[0]
  if (!ot) throw new Error('No se encontró la OT.')
  if (ot.estado === 'cancelado') throw new Error('La OT está cancelada.')
  if (ot.cobrada_en) throw new Error('Esta OT ya está cobrada.')
  if ((await estadoCobroOT(otId)).aCobrar) throw new Error('Esta OT quedó a cobrar: el pago se registra en Finanzas → Por cobrar.')

  const total = entero(ot.total_final ?? 0, 'total')
  const saldo = Math.max(0, Math.min(Math.round(pago.saldoUsado) || 0, total))
  if (saldo > 0 && saldo > await saldoDeCliente(ot.cliente_id)) throw new Error('El cliente ya no tiene ese saldo a favor.')
  const aCobrar = total - saldo

  const ahora = new Date().toISOString()
  const id = entero(otId, 'OT')
  const empleado = enteroONull(useSessionStore.getState().usuario?.id, 'empleado')
  const etiqueta = `OT ${numeroOT(ot.numero)}`
  // Solo si este script la marcó como cobrada (cobrada_en = este instante).
  const esEsta = `(SELECT cobrada_en FROM ordenes_trabajo WHERE id = ${id}) = ${fechaSql(ahora)}`
  const script = [`UPDATE ordenes_trabajo SET cobrada_en = ${fechaSql(ahora)} WHERE id = ${id} AND cobrada_en IS NULL;`]
  if (aCobrar > 0) {
    script.push(
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, ot_id, empleado_id, creado_en)
         SELECT ${fechaSql(ahora)}, ${aCobrar}, ${textoSql(pago.formaPago)}, ${textoSql(etiqueta)}, ${id}, ${empleado}, ${fechaSql(ahora)}
         WHERE ${esEsta};`,
      sqlMovimientoDeCobro(`(SELECT MAX(id) FROM cobros_caja WHERE ot_id = ${id} AND creado_en = ${fechaSql(ahora)})`, ahora))
  }
  if (saldo > 0) {
    script.push(
      `INSERT INTO saldo_clientes (cliente_id, fecha, monto, origen, origen_id, nota, empleado_id)
         SELECT ${entero(ot.cliente_id, 'cliente')}, ${fechaSql(ahora)}, ${-saldo}, 'ot', ${id}, ${textoSql(etiqueta)}, ${empleado}
         WHERE ${esEsta};`)
  }
  await ejecutarScript(db, script)

  const quedo = await db.select<{ cobrada_en: string | null }[]>('SELECT cobrada_en FROM ordenes_trabajo WHERE id = ?', [otId])
  if (quedo[0]?.cobrada_en !== ahora) throw new Error('Esta OT ya está cobrada.')
  await registrarActividad({
    modulo: 'Órdenes de Trabajo', accion: 'Cobró una OT', entidadTipo: 'ot', entidadId: otId,
    detalle: `${etiqueta} · ${formatearPesos(total)}${saldo > 0 ? ` (${formatearPesos(saldo)} con saldo a favor)` : ''}`,
  })
}
