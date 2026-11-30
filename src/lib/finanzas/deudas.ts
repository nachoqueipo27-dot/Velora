import { getDb } from '../../db'
import { exigirEditar, type ModuloPermiso } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { formatearPesos } from '../dinero'
import { useSessionStore } from '../../store/sessionStore'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlAjusteCobroMP, sqlMovimientoDeCobro, textoSql } from './sql'
import { sqlEstadoPorCobrar, sqlEstadoPorPagar } from './deudasSql'

// Cuentas por cobrar (clientes) y por pagar (proveedores).
//  - Cobrar una deuda crea el cobros_caja del día (aparece en la caja, con su movimiento y la
//    comisión del medio) y su fila en cobros_deuda; el estado se actualiza solo.
//  - Pagar a un proveedor es un egreso de la cuenta elegida (origen 'pago_proveedor').

export type EstadoPorCobrar = 'pendiente' | 'parcial' | 'cobrado' | 'anulado'
export type EstadoPorPagar = 'pendiente' | 'parcial' | 'pagado' | 'anulado'

export interface PorCobrar {
  id: number
  clienteId: number | null
  clienteNombre: string
  origen: 'presupuesto' | 'ot' | 'venta' | 'manual'
  origenId: number | null
  descripcion: string
  monto: number
  cobrado: number
  /** Lo que falta cobrar. */
  saldo: number
  vencimiento: string | null
  estado: EstadoPorCobrar
  creadoEn: string
}

export interface PorPagar {
  id: number
  proveedorId: number | null
  proveedorNombre: string
  origen: 'recepcion' | 'orden' | 'manual'
  origenId: number | null
  descripcion: string
  monto: number
  pagado: number
  saldo: number
  vencimiento: string | null
  estado: EstadoPorPagar
  creadoEn: string
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/
const fechaVenc = (v: string | null | undefined) => (v && FECHA.test(v) ? v : null)
const empleadoActual = () => useSessionStore.getState().usuario?.id ?? null

/** Fecha local 'YYYY-MM-DD' de hoy + `dias`. */
export function hoyMasDias(dias: number): string {
  const d = new Date()
  d.setDate(d.getDate() + Math.max(0, Math.round(dias || 0)))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** ¿Venció? (antes de hoy). */
export const vencida = (vencimiento: string | null) => !!vencimiento && vencimiento < hoyMasDias(0)

// ─── Por cobrar ──────────────────────────────────────────────────────────────

const mapPorCobrar = (r: any): PorCobrar => ({
  id: r.id, clienteId: r.cliente_id ?? null, clienteNombre: r.cliente_nombre ?? 'Sin cliente', origen: r.origen,
  origenId: r.origen_id ?? null, descripcion: r.descripcion ?? '', monto: r.monto, cobrado: r.cobrado ?? 0,
  saldo: Math.max(0, r.monto - (r.cobrado ?? 0)), vencimiento: r.vencimiento ?? null, estado: r.estado, creadoEn: r.creado_en,
})

/** Cuentas por cobrar. Sin filtro: las abiertas (pendientes y parciales), las que vencen antes primero. */
export async function listarPorCobrar(f: { clienteId?: number; origen?: { tipo: string; id: number }; todas?: boolean } = {}): Promise<PorCobrar[]> {
  const db = await getDb()
  const cond: string[] = []
  const params: unknown[] = []
  if (!f.todas) cond.push(`p.estado IN ('pendiente', 'parcial')`)
  if (f.clienteId !== undefined) { cond.push('p.cliente_id = ?'); params.push(f.clienteId) }
  if (f.origen) { cond.push('p.origen = ? AND p.origen_id = ?'); params.push(f.origen.tipo, f.origen.id) }
  const filas = await db.select<any[]>(
    `SELECT p.*, c.nombre AS cliente_nombre,
            COALESCE((SELECT SUM(d.monto) FROM cobros_deuda d WHERE d.por_cobrar_id = p.id), 0) AS cobrado
     FROM por_cobrar p LEFT JOIN clientes c ON c.id = p.cliente_id
     ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
     ORDER BY p.vencimiento IS NULL, p.vencimiento, p.id`, params)
  return filas.map(mapPorCobrar)
}

/** Deja a cobrar un presupuesto, una OT o una deuda cargada a mano. */
export async function crearPorCobrar(d: {
  clienteId: number | null; origen: PorCobrar['origen']; origenId: number | null
  descripcion: string; monto: number; vencimiento: string | null
}): Promise<void> {
  const modulo: ModuloPermiso = d.origen === 'presupuesto' ? 'presupuestos' : d.origen === 'ot' ? 'ordenes-trabajo' : 'finanzas'
  exigirEditar(modulo)
  if (!(d.monto > 0)) throw new Error('El monto tiene que ser mayor a cero.')
  const db = await getDb()
  if (d.origenId !== null && d.origen !== 'manual') {
    const ya = await db.select<{ n: number }[]>(
      `SELECT COUNT(*) AS n FROM por_cobrar WHERE origen = ? AND origen_id = ? AND estado <> 'anulado'`, [d.origen, d.origenId])
    if ((ya[0]?.n ?? 0) > 0) throw new Error('Esto ya quedó a cobrar.')
  }
  await db.execute(
    `INSERT INTO por_cobrar (cliente_id, origen, origen_id, descripcion, monto, vencimiento, estado, creado_en)
     VALUES (?, ?, ?, ?, ?, ?, 'pendiente', ?)`,
    [d.clienteId, d.origen, d.origenId, d.descripcion.trim() || null, entero(d.monto, 'monto'), fechaVenc(d.vencimiento), new Date().toISOString()])
  await registrarActividad({ modulo: 'Finanzas', accion: 'Dejó a cobrar', detalle: `${d.descripcion.trim()} · ${formatearPesos(d.monto)}` })
}

/** Cobra una deuda (total o parcial): crea el cobro del día en la caja. `mp`: cobro verificado con
 *  Mercado Pago (un cobro sin venta asignado a la deuda, desde 3.2.0). */
export async function cobrarDeuda(porCobrarId: number, monto: number, formaPago: string,
  mp?: { paymentId: string | null; orderId: string | null; comision: number | null }): Promise<void> {
  exigirEditar('caja-diaria')
  const deuda = (await listarPorCobrar({ todas: true })).find(p => p.id === porCobrarId)
  if (!deuda || deuda.estado === 'anulado' || deuda.estado === 'cobrado') throw new Error('Esta deuda ya no está para cobrar.')
  if (!(monto > 0)) throw new Error('El monto tiene que ser mayor a cero.')
  if (monto > deuda.saldo) throw new Error(`Falta cobrar ${formatearPesos(deuda.saldo)}: no se puede cobrar más.`)
  const db = await getDb()
  const ahora = new Date().toISOString()
  const id = entero(porCobrarId, 'deuda')
  const concepto = `Cobro de deuda · ${deuda.clienteNombre}${deuda.descripcion ? ` · ${deuda.descripcion}` : ''}`.slice(0, 200)
  const ultimoCobro = '(SELECT MAX(id) FROM cobros_caja)'
  await ejecutarScript(db, [
    `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en, mp_payment_id, mp_order_id, mp_verificado)
       VALUES (${fechaSql(ahora)}, ${entero(monto, 'monto')}, ${textoSql(formaPago)}, ${textoSql(concepto)}, ${enteroONull(empleadoActual(), 'empleado')}, ${fechaSql(ahora)},
               ${textoSql(mp?.paymentId ?? null)}, ${textoSql(mp?.orderId ?? null)}, ${mp ? 1 : 'NULL'});`,
    `INSERT INTO cobros_deuda (por_cobrar_id, fecha, monto, forma_pago, cobro_caja_id)
       VALUES (${id}, ${fechaSql(ahora)}, ${monto}, ${textoSql(formaPago)}, ${ultimoCobro});`,
    sqlMovimientoDeCobro(ultimoCobro, ahora, { origen: 'cobro_deuda' }),
    ...(mp ? sqlAjusteCobroMP(formaPago, mp.comision) : []),
    sqlEstadoPorCobrar(`id = ${id}`),
  ])
  await registrarActividad({ modulo: 'Finanzas', accion: 'Cobró una deuda', detalle: `${deuda.clienteNombre} · ${formatearPesos(monto)}` })
  // 40 (ARCA): el recibo del cobro de cuenta corriente, según Configuración → Facturación.
  const [c] = await db.select<{ id: number }[]>('SELECT cobro_caja_id AS id FROM cobros_deuda WHERE por_cobrar_id = ? ORDER BY id DESC LIMIT 1', [porCobrarId])
  if (c?.id) void import('../arca/facturar').then(m => m.facturarSiCorresponde({ cobroCajaId: c.id, concepto, monto, formaPago: 'cuenta_corriente', clienteId: deuda.clienteId ?? null, recibo: true }))
}

export async function anularPorCobrar(id: number): Promise<void> {
  exigirEditar('finanzas')
  const db = await getDb()
  await db.execute(`UPDATE por_cobrar SET estado = 'anulado' WHERE id = ? AND estado <> 'cobrado'`, [id])
  await registrarActividad({ modulo: 'Finanzas', accion: 'Anuló una cuenta por cobrar', entidadTipo: 'por_cobrar', entidadId: id })
}

// ─── Por pagar ───────────────────────────────────────────────────────────────

const mapPorPagar = (r: any): PorPagar => ({
  id: r.id, proveedorId: r.proveedor_id ?? null, proveedorNombre: r.proveedor_nombre ?? 'Sin proveedor', origen: r.origen,
  origenId: r.origen_id ?? null, descripcion: r.descripcion ?? '', monto: r.monto, pagado: r.pagado ?? 0,
  saldo: Math.max(0, r.monto - (r.pagado ?? 0)), vencimiento: r.vencimiento ?? null, estado: r.estado, creadoEn: r.creado_en,
})

export async function listarPorPagar(f: { proveedorId?: number; origen?: { tipo: string; id: number }; todas?: boolean } = {}): Promise<PorPagar[]> {
  const db = await getDb()
  const cond: string[] = []
  const params: unknown[] = []
  if (!f.todas) cond.push(`p.estado IN ('pendiente', 'parcial')`)
  if (f.proveedorId !== undefined) { cond.push('p.proveedor_id = ?'); params.push(f.proveedorId) }
  if (f.origen) { cond.push('p.origen = ? AND p.origen_id = ?'); params.push(f.origen.tipo, f.origen.id) }
  const filas = await db.select<any[]>(
    `SELECT p.*, pr.nombre AS proveedor_nombre,
            COALESCE((SELECT SUM(x.monto) FROM pagos_proveedor x WHERE x.por_pagar_id = p.id), 0) AS pagado
     FROM por_pagar p LEFT JOIN proveedores pr ON pr.id = p.proveedor_id
     ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
     ORDER BY p.vencimiento IS NULL, p.vencimiento, p.id`, params)
  return filas.map(mapPorPagar)
}

/** Sentencias del pago: el pago, su egreso y el estado. `idDeuda` es una expresión SQL. */
function sqlPago(idDeuda: string, monto: number, cuentaId: number, nota: string, descripcion: string, ahora: string): string[] {
  return [
    // Multi-local: el pago va al local de su cuenta a pagar (NULL = gasto general).
    `INSERT INTO pagos_proveedor (por_pagar_id, fecha, monto, cuenta_id, nota, local_gasto)
       VALUES (${idDeuda}, ${fechaSql(ahora)}, ${entero(monto, 'monto')}, ${entero(cuentaId, 'cuenta')}, ${textoSql(nota.trim() || null)},
               (SELECT local_gasto FROM por_pagar WHERE id = ${idDeuda}));`,
    `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
       VALUES (${fechaSql(ahora)}, ${cuentaId}, 'egreso', ${monto}, 0, 'pago_proveedor', (SELECT MAX(id) FROM pagos_proveedor),
               'Proveedores', ${textoSql(descripcion.slice(0, 200))}, ${enteroONull(empleadoActual(), 'empleado')}, ${fechaSql(ahora)});`,
    sqlEstadoPorPagar(`id = ${idDeuda}`),
  ]
}

/**
 * Al confirmar una recepción: "Pagado ahora" (egreso de la cuenta elegida; necesita editar
 * Finanzas) o "Queda a pagar" con vencimiento.
 */
export async function registrarPagoRecepcion(d: {
  recepcionId: number; proveedorId: number; descripcion: string; monto: number
  modo: { tipo: 'pagado'; cuentaId: number } | { tipo: 'a_pagar'; vencimiento: string }
}): Promise<void> {
  exigirEditar('proveedores')
  if (d.modo.tipo === 'pagado') exigirEditar('finanzas')
  if (!(d.monto > 0)) throw new Error('El monto tiene que ser mayor a cero.')
  const db = await getDb()
  const ya = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM por_pagar WHERE origen = 'recepcion' AND origen_id = ? AND estado <> 'anulado'`, [d.recepcionId])
  if ((ya[0]?.n ?? 0) > 0) throw new Error('El pago de esta recepción ya está registrado.')
  const ahora = new Date().toISOString()
  const venc = d.modo.tipo === 'a_pagar' ? fechaVenc(d.modo.vencimiento) : hoyMasDias(0)
  await ejecutarScript(db, [
    // Multi-local: la mercadería entró a este local, así que la deuda es de este local.
    `INSERT INTO por_pagar (proveedor_id, origen, origen_id, descripcion, monto, vencimiento, estado, creado_en, local_gasto)
       VALUES (${entero(d.proveedorId, 'proveedor')}, 'recepcion', ${entero(d.recepcionId, 'recepción')}, ${textoSql(d.descripcion)},
               ${entero(d.monto, 'monto')}, ${venc ? `'${venc}'` : 'NULL'}, 'pendiente', ${fechaSql(ahora)},
               (SELECT CASE WHEN dispositivo_uid = 'local' THEN NULL ELSE local_id END FROM _sync_estado WHERE id = 1));`,
    ...(d.modo.tipo === 'pagado' ? sqlPago('(SELECT MAX(id) FROM por_pagar)', d.monto, d.modo.cuentaId, '', d.descripcion, ahora) : []),
  ])
  await registrarActividad({
    modulo: 'Finanzas', accion: d.modo.tipo === 'pagado' ? 'Pagó una recepción' : 'Dejó a pagar una recepción',
    detalle: `${d.descripcion} · ${formatearPesos(d.monto)}${venc && d.modo.tipo === 'a_pagar' ? ` · vence ${venc.split('-').reverse().join('/')}` : ''}`,
  })
}

/** Plazo de pago del proveedor en días (0 = contado). */
export async function plazoDelProveedor(proveedorId: number): Promise<number> {
  const db = await getDb()
  const f = await db.select<{ p: number | null }[]>('SELECT plazo_pago_dias AS p FROM proveedores WHERE id = ?', [proveedorId])
  return Math.max(0, f[0]?.p ?? 0)
}

/** Cuenta por pagar cargada a mano (alquiler, servicio, proveedor sin recepción…). */
export async function crearPorPagar(d: { proveedorId: number | null; descripcion: string; monto: number; vencimiento: string | null }): Promise<void> {
  exigirEditar('finanzas')
  if (!(d.monto > 0)) throw new Error('El monto tiene que ser mayor a cero.')
  if (!d.descripcion.trim()) throw new Error('Escribí qué es (por ejemplo: "Factura 0001-123").')
  const db = await getDb()
  await db.execute(
    `INSERT INTO por_pagar (proveedor_id, origen, descripcion, monto, vencimiento, estado, creado_en) VALUES (?, 'manual', ?, ?, ?, 'pendiente', ?)`,
    [d.proveedorId, d.descripcion.trim(), entero(d.monto, 'monto'), fechaVenc(d.vencimiento), new Date().toISOString()])
  await registrarActividad({ modulo: 'Finanzas', accion: 'Cargó una cuenta a pagar', detalle: `${d.descripcion.trim()} · ${formatearPesos(d.monto)}` })
}

/** Paga (total o parcial) una cuenta por pagar desde la cuenta elegida. */
export async function pagarDeuda(porPagarId: number, monto: number, cuentaId: number, nota: string): Promise<void> {
  exigirEditar('finanzas')
  const deuda = (await listarPorPagar({ todas: true })).find(p => p.id === porPagarId)
  if (!deuda || deuda.estado === 'anulado' || deuda.estado === 'pagado') throw new Error('Esta cuenta ya no está para pagar.')
  if (!(monto > 0)) throw new Error('El monto tiene que ser mayor a cero.')
  if (monto > deuda.saldo) throw new Error(`Falta pagar ${formatearPesos(deuda.saldo)}: no se puede pagar más.`)
  const db = await getDb()
  const desc = `${deuda.proveedorNombre}${deuda.descripcion ? ` · ${deuda.descripcion}` : ''}`
  await ejecutarScript(db, sqlPago(String(entero(porPagarId, 'deuda')), monto, cuentaId, nota, desc, new Date().toISOString()))
  await registrarActividad({ modulo: 'Finanzas', accion: 'Pagó a un proveedor', detalle: `${desc} · ${formatearPesos(monto)}` })
}

export async function anularPorPagar(id: number): Promise<void> {
  exigirEditar('finanzas')
  const db = await getDb()
  await db.execute(`UPDATE por_pagar SET estado = 'anulado' WHERE id = ? AND estado <> 'pagado'`, [id])
  await registrarActividad({ modulo: 'Finanzas', accion: 'Anuló una cuenta a pagar', entidadTipo: 'por_pagar', entidadId: id })
}
