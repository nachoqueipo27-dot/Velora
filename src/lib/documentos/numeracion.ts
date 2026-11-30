import { getDb } from '../../db'
import { BASE_CAJA } from '../numeracion'
import { tipoCbte } from '../arca/tipos'

// Documentos → Numeración (42b): SOLO LECTURA. Muestra la numeración que ya existe, sin cambiarla:
// con multi-local, caja × 1.000.000 + secuencia (el prefijo es la caja con 4 dígitos y el número,
// el resto con 8); con 1 PC, caja 1. Facturas y notas: los números los da ARCA (prefijo = punto de venta).

export interface FilaNumeracion { documento: string; prefijo: string; ultimo: string | null; proximo: string; quien: 'ARCA' | 'Velora' }

const p4 = (n: number) => String(n).padStart(4, '0')
const p8 = (n: number) => String(n).padStart(8, '0')

export async function numeracionDeCaja(equipo: string, nroCaja: number | null): Promise<FilaNumeracion[]> {
  const db = await getDb()
  const filas: FilaNumeracion[] = []
  // ARCA: por tipo de comprobante y punto de venta de esta caja.
  for (const r of await db.select<{ tipo_cbte: number; pto_vta: number; m: number | null }[]>(
    `SELECT tipo_cbte, pto_vta, MAX(numero) AS m FROM comprobantes_arca WHERE estado = 'autorizado' AND COALESCE(dispositivo_uid, 'local') = ?
      GROUP BY tipo_cbte, pto_vta ORDER BY tipo_cbte`, [equipo])) {
    filas.push({ documento: tipoCbte(r.tipo_cbte)?.nombre ?? `Comprobante ${r.tipo_cbte}`, prefijo: p4(r.pto_vta), ultimo: r.m ? `${p4(r.pto_vta)}-${p8(r.m)}` : null, proximo: `${p4(r.pto_vta)}-${p8((r.m ?? 0) + 1)}`, quien: 'ARCA' })
  }
  const caja = nroCaja ?? 1
  const desde = nroCaja ? nroCaja * BASE_CAJA : 0
  const hasta = nroCaja ? desde + BASE_CAJA : BASE_CAJA
  /** Las numeradas con la caja adelante (y lo de antes de multi-local). */
  const conCaja = async (documento: string, tabla: string, extra = '', params: unknown[] = []) => {
    const [r] = await db.select<{ m: number | null }[]>(
      `SELECT MAX(CASE WHEN numero >= ${desde} AND numero < ${hasta} THEN numero - ${desde} WHEN numero < ${BASE_CAJA} THEN numero END) AS m FROM ${tabla} WHERE 1 ${extra}`, params)
    const m = r?.m ?? 0
    filas.push({ documento, prefijo: p4(caja), ultimo: m ? `${p4(caja)}-${p8(m)}` : null, proximo: `${p4(caja)}-${p8(m + 1)}`, quien: 'Velora' })
  }
  await conCaja('Presupuesto', 'presupuestos')
  await conCaja('Orden de trabajo', 'ordenes_trabajo')
  await conCaja('Ticket no fiscal', 'ventas_pos')
  for (const [t, nombre] of [['recibo', 'Recibo'], ['remito', 'Remito sin OT'], ['garantia', 'Constancia de garantía'], ['pedido', 'Nota de pedido'], ['recepcion', 'Constancia de recepción']]) {
    await conCaja(nombre, 'documentos_sueltos', 'AND tipo = ?', [t])
  }
  // Devoluciones: una secuencia propia de cada caja.
  const [d] = await db.select<{ m: number | null }[]>(`SELECT MAX(numero) AS m FROM devoluciones WHERE COALESCE(dispositivo_uid, 'local') = ?`, [equipo])
  filas.push({ documento: 'Devolución', prefijo: p4(caja), ultimo: d?.m ? `${p4(caja)}-${p8(d.m)}` : null, proximo: `${p4(caja)}-${p8((d?.m ?? 0) + 1)}`, quien: 'Velora' })
  return filas
}
