import { conCaja } from '../numeracion'
import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import type { ModuleId } from '../../store/navigationStore'
import type { MovimientoFin } from './cuentas'

// De dónde viene un movimiento de Finanzas: la venta, el gasto, la deuda, la recepción…

export interface OrigenDetalle {
  titulo: string
  lineas: [string, string][]
  /** Módulo donde está el origen. */
  ir?: { modulo: ModuleId; texto: string }
  /** Para abrir el detalle de la venta (ítems) o de la recepción. */
  ventaId?: number
  recepcion?: { id: number; proveedorId: number }
}

const FORMA: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' }
const fecha = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')

export async function origenDeMovimiento(m: MovimientoFin): Promise<OrigenDetalle> {
  const db = await getDb()
  if (m.origen === 'cobro' || m.origen === 'cobro_deuda') {
    const c = (await db.select<any[]>('SELECT * FROM cobros_caja WHERE id = ?', [m.origenId]))[0]
    if (!c) return { titulo: 'Cobro (ya no está en la caja)', lineas: [] }
    const lineas: [string, string][] = [['Concepto', c.concepto ?? '—'], ['Forma de pago', FORMA[c.forma_pago] ?? c.forma_pago], ['Fecha', fecha(c.fecha)]]
    if (m.comision) lineas.push(['Comisión del medio', formatearPesos(m.comision)])
    if (m.origen === 'cobro_deuda') {
      const d = (await db.select<any[]>(
        `SELECT p.descripcion, cl.nombre FROM cobros_deuda d JOIN por_cobrar p ON p.id = d.por_cobrar_id
         LEFT JOIN clientes cl ON cl.id = p.cliente_id WHERE d.cobro_caja_id = ?`, [c.id]))[0]
      if (d) lineas.push(['Cliente', d.nombre ?? '—'], ['Deuda', d.descripcion ?? '—'])
      return { titulo: 'Cobro de una deuda', lineas, ir: { modulo: 'clientes', texto: 'Ir a Clientes' } }
    }
    if (c.venta_pos_id) {
      const v = (await db.select<any[]>('SELECT numero, empleado_nombre FROM ventas_pos WHERE id = ?', [c.venta_pos_id]))[0]
      if (v) lineas.unshift(['Venta', `#${conCaja(v.numero, 3)}${v.empleado_nombre ? ` · ${v.empleado_nombre}` : ''}`])
      return { titulo: 'Venta del punto de venta', lineas, ventaId: c.venta_pos_id, ir: { modulo: 'caja-diaria', texto: 'Ir a Caja diaria' } }
    }
    return { titulo: 'Cobro de caja', lineas, ir: { modulo: 'caja-diaria', texto: 'Ir a Caja diaria' } }
  }
  if (m.origen === 'devolucion') {
    const d = (await db.select<any[]>('SELECT * FROM devoluciones WHERE id = ?', [m.origenId]))[0]
    if (!d) return { titulo: 'Devolución', lineas: [] }
    const lineas: [string, string][] = [
      ['Devolución', `#${conCaja(d.numero, 3)}`], ['Motivo', d.motivo ?? '—'],
      ['Cliente', d.cliente_nombre ?? '—'], ['Se devolvió en', FORMA[d.forma_devolucion] ?? d.forma_devolucion ?? 'Efectivo'], ['Fecha', fecha(d.fecha)],
    ]
    if (m.descripcion?.startsWith('Diferencia de cambio')) lineas.unshift(['Concepto', m.descripcion])
    return { titulo: 'Reintegro de una devolución', lineas, ir: { modulo: 'devoluciones', texto: 'Ir a Devoluciones' } }
  }
  if (m.origen === 'gasto') {
    const g = (await db.select<any[]>('SELECT * FROM gastos_operativos WHERE id = ?', [m.origenId]))[0]
    if (!g) return { titulo: 'Gasto (ya no está en la caja)', lineas: [] }
    return {
      titulo: 'Gasto de caja',
      lineas: [['Categoría', g.categoria], ['Descripción', g.descripcion ?? '—'], ['Comprobante', g.comprobante ?? '—'], ['Fecha', fecha(g.fecha)]],
      ir: { modulo: 'caja-diaria', texto: 'Ir a Caja diaria' },
    }
  }
  if (m.origen === 'pago_proveedor') {
    const p = (await db.select<any[]>(
      `SELECT x.nota, d.descripcion, d.origen, d.origen_id, d.proveedor_id, d.monto, pr.nombre
       FROM pagos_proveedor x JOIN por_pagar d ON d.id = x.por_pagar_id LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
       WHERE x.id = ?`, [m.origenId]))[0]
    if (!p) return { titulo: 'Pago a proveedor', lineas: [] }
    const lineas: [string, string][] = [['Proveedor', p.nombre ?? '—'], ['Qué se pagó', p.descripcion ?? '—'], ['Total de la cuenta', formatearPesos(p.monto)]]
    if (p.nota) lineas.push(['Nota', p.nota])
    return {
      titulo: 'Pago a proveedor', lineas, ir: { modulo: 'proveedores', texto: 'Ir a Proveedores' },
      recepcion: p.origen === 'recepcion' && p.origen_id && p.proveedor_id ? { id: p.origen_id, proveedorId: p.proveedor_id } : undefined,
    }
  }
  if (m.origen === 'transferencia') {
    const otra = (await db.select<any[]>(
      `SELECT k.nombre, f.tipo FROM movimientos_fin f JOIN cuentas k ON k.id = f.cuenta_id
       WHERE f.origen = 'transferencia' AND f.origen_id = ? AND f.id <> ?`, [m.origenId, m.id]))[0]
    const lineas: [string, string][] = otra
      ? [[m.tipo === 'transferencia_salida' ? 'Fue a' : 'Vino de', otra.nombre], [m.tipo === 'transferencia_salida' ? 'Salió de' : 'Entró en', m.cuentaNombre]]
      : []
    if (m.descripcion) lineas.push(['Nota', m.descripcion])
    return { titulo: 'Transferencia entre cuentas', lineas }
  }
  return {
    titulo: m.origen === 'ajuste' ? 'Ajuste de saldo' : 'Movimiento manual',
    lineas: [['Categoría', m.categoria || '—'], ['Nota', m.descripcion || '—']],
  }
}
