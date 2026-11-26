import { getDb } from '../db'
import { exigirEditar } from './permisos'
import { ejecutarScript, entero, enteroONull, fechaSql, textoSql } from './finanzas/sql'
import { registrarActividad } from './registrarActividad'
import { formatearPesos } from './dinero'
import { useSessionStore } from '../store/sessionStore'

// Crédito de una devolución "Cambio por otro producto" que todavía no se usó (desde 2.4.0).
// Vive en la base (cambios_pendientes), no en la memoria del punto de venta: si se cierra la
// app antes de vender, el crédito sigue ahí. Estados:
//  - 'pendiente': nace con la devolución, en la misma transacción.
//  - 'usado': la venta que lo descontó (ventas_pos.credito_devolucion_id) lo marca así.
//  - 'convertido': se descartó y pasó a saldo a favor del cliente (saldo_clientes, origen 'devolucion').
// Nunca se borra.

export type EstadoCambio = 'pendiente' | 'usado' | 'convertido'

export interface CambioPendiente {
  id: number
  devolucionId: number
  numero: number
  /** Centavos. */
  monto: number
  clienteId: number | null
  clienteNombre: string | null
  creadoEn: string
}

const numeroDev = (n: number) => `#${String(n).padStart(3, '0')}`

/** INSERT del cambio pendiente, para ir dentro del script de la devolución. */
export function sqlCambioPendiente(o: { devolucionIdSql: string; monto: number; clienteId: number | null; fecha: string }): string {
  return `INSERT INTO cambios_pendientes (devolucion_id, monto, cliente_id, estado, creado_en)
    VALUES (${o.devolucionIdSql}, ${entero(o.monto, 'monto')}, ${enteroONull(o.clienteId, 'cliente')}, 'pendiente', ${fechaSql(o.fecha)});`
}

/** UPDATE que marca el cambio como usado, para ir dentro del script de la venta. */
export function sqlUsarCambio(cambioId: number): string {
  return `UPDATE cambios_pendientes SET estado = 'usado' WHERE id = ${entero(cambioId, 'cambio')} AND estado = 'pendiente';`
}

const mapCambio = (r: any): CambioPendiente => ({
  id: r.id, devolucionId: r.devolucion_id, numero: r.numero ?? 0, monto: r.monto ?? 0,
  clienteId: r.cliente_id ?? null, clienteNombre: r.cliente_nombre ?? null, creadoEn: r.creado_en,
})

const SELECT_CAMBIO = `SELECT cp.*, d.numero, COALESCE(c.nombre, d.cliente_nombre) AS cliente_nombre
  FROM cambios_pendientes cp
  JOIN devoluciones d ON d.id = cp.devolucion_id
  LEFT JOIN clientes c ON c.id = cp.cliente_id`

/** Los que todavía esperan una venta, del más viejo al más nuevo. */
export async function cambiosPendientes(): Promise<CambioPendiente[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(`${SELECT_CAMBIO} WHERE cp.estado = 'pendiente' ORDER BY cp.id`)
  return filas.map(mapCambio)
}

export async function cambioDeDevolucion(devolucionId: number): Promise<CambioPendiente | null> {
  const db = await getDb()
  const filas = await db.select<any[]>(`${SELECT_CAMBIO} WHERE cp.devolucion_id = ? AND cp.estado = 'pendiente' ORDER BY cp.id DESC LIMIT 1`, [devolucionId])
  return filas[0] ? mapCambio(filas[0]) : null
}

export async function estadoDeCambio(cambioId: number): Promise<EstadoCambio | null> {
  const db = await getDb()
  const f = await db.select<{ estado: EstadoCambio }[]>('SELECT estado FROM cambios_pendientes WHERE id = ?', [cambioId])
  return f[0]?.estado ?? null
}

/**
 * Descarta el cambio: el monto pasa a saldo a favor del cliente. El saldo y el cambio de
 * estado van juntos y solo si seguía pendiente (dos pantallas no lo convierten dos veces).
 */
export async function convertirCambioEnSaldo(cambioId: number, cliente: { id: number; nombre: string }): Promise<void> {
  exigirEditar('punto-venta')
  const db = await getDb()
  const filas = await db.select<any[]>(`${SELECT_CAMBIO} WHERE cp.id = ?`, [cambioId])
  const cambio = filas[0] ? mapCambio(filas[0]) : null
  if (!cambio) throw new Error('No se encontró el cambio.')
  if (filas[0].estado !== 'pendiente') throw new Error('Ese cambio ya se usó o ya pasó a saldo a favor.')
  const ahora = new Date().toISOString()
  const id = entero(cambioId, 'cambio')
  const empleado = useSessionStore.getState().usuario?.id ?? null
  const nota = `Cambio no usado · Devolución ${numeroDev(cambio.numero)}`
  await ejecutarScript(db, [
    `INSERT INTO saldo_clientes (cliente_id, fecha, monto, origen, origen_id, nota, empleado_id)
       SELECT ${entero(cliente.id, 'cliente')}, ${fechaSql(ahora)}, monto, 'devolucion', devolucion_id, ${textoSql(nota)}, ${enteroONull(empleado, 'empleado')}
       FROM cambios_pendientes WHERE id = ${id} AND estado = 'pendiente';`,
    `UPDATE cambios_pendientes SET estado = 'convertido', cliente_id = ${entero(cliente.id, 'cliente')} WHERE id = ${id} AND estado = 'pendiente';`,
  ])
  await registrarActividad({
    modulo: 'Punto de Venta', accion: 'Pasó un cambio a saldo a favor', entidadTipo: 'devolucion', entidadId: cambio.devolucionId,
    detalle: `Devolución ${numeroDev(cambio.numero)} · ${formatearPesos(cambio.monto)} a favor de ${cliente.nombre}`,
  })
}
