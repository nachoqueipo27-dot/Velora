import { alcanceEfectivo, esMultilocal, filtroAlcance, filtroGastos, useAlcanceStore } from '../lib/alcance'
import { create } from 'zustand'
import { formatearPesos } from '../lib/dinero'
import { getDb } from '../db'
import { useSessionStore } from './sessionStore'
import { registrarActividad } from '../lib/registrarActividad'
import { exigirEditar } from '../lib/permisos'
import {
  ejecutarScript, entero, enteroONull, fechaSql, sqlMovimientoDeCobro, sqlMovimientoDeGasto, textoSql,
} from '../lib/finanzas/sql'
import { sqlQuitarCobroDeDeuda } from '../lib/finanzas/deudasSql'
import { deMiCaja } from '../lib/miCaja'
import type {
  CobroCaja, GastoOperativo, ResumenCaja, CierreCaja, CierreMes, ResumenMes,
  DatosComparativo, FormaPago, ItemVentaCaja,
} from '../types/caja'

/** local_gasto: NULL, 'general' o el id de un local (texto validado). */
const localGastoValido = (v: string | null | undefined) => (v && /^[0-9a-z-]{4,80}$/i.test(v) ? v : null)

const hoyISO = () => new Date().toISOString().split('T')[0] // YYYY-MM-DD (UTC, consistente con POS)
const padMes = (anio: number, mes: number) => `${anio}-${String(mes).padStart(2, '0')}`

const mapCobro = (r: any): CobroCaja => ({
  id: r.id, fecha: r.fecha, monto: r.monto, formaPago: r.forma_pago,
  concepto: r.concepto ?? null, otId: r.ot_id ?? null,
  ventaPosId: r.venta_pos_id ?? null, empleadoId: r.empleado_id ?? null,
  devolucionId: r.devolucion_id ?? null,
  mpPaymentId: r.mp_payment_id ?? null, mpOrderId: r.mp_order_id ?? null,
  mpVerificado: r.mp_verificado == null ? null : r.mp_verificado === 1,
  propina: r.propina === 1,
})

const mapGasto = (r: any): GastoOperativo => ({
  id: r.id, fecha: r.fecha, monto: r.monto, categoria: r.categoria,
  descripcion: r.descripcion ?? null, comprobante: r.comprobante ?? null,
  empleadoId: r.empleado_id ?? null, cuentaId: r.cuenta_id ?? null, localGasto: r.local_gasto ?? null,
})

export const mapCierre = (r: any): CierreCaja => ({
  id: r.id, fecha: r.fecha, totalEfectivo: r.total_efectivo, totalTransferencia: r.total_transferencia,
  totalTarjeta: r.total_tarjeta, totalIngresos: r.total_ingresos, totalGastos: r.total_gastos,
  saldoNeto: r.saldo_neto, cerradoPor: r.cerrado_por, notas: r.notas ?? null,
  fondoInicial: r.fondo_inicial ?? null, efectivoEsperado: r.efectivo_esperado ?? null, efectivoContado: r.efectivo_contado ?? null,
  transferenciaContado: r.transferencia_contado ?? null, tarjetaContado: r.tarjeta_contado ?? null, mpContado: r.mp_contado ?? null,
  diferenciaEfectivo: r.diferencia_efectivo ?? null, diferenciaTransferencia: r.diferencia_transferencia ?? null,
  diferenciaTarjeta: r.diferencia_tarjeta ?? null, mpEsperado: r.mp_esperado ?? null, diferenciaMp: r.diferencia_mp ?? null, motivoDiferencia: r.motivo_diferencia ?? null, fondoManana: r.fondo_manana ?? null,
  retiro: r.retiro ?? null, retiroDestino: r.retiro_destino ?? null, contadoPor: r.contado_por ?? null,
})

const mapCierreMes = (r: any): CierreMes => ({
  id: r.id, anio: r.anio, mes: r.mes, totalIngresos: r.total_ingresos, totalGastos: r.total_gastos,
  margenOperativo: r.margen_operativo, otsCompletadas: r.ots_completadas, otsCanceladas: r.ots_canceladas,
  productoMasVendido: r.producto_mas_vendido ?? null, empleadoDestacado: r.empleado_destacado ?? null,
  cerradoPor: r.cerrado_por, creadoEn: r.creado_en, alcance: r.alcance ?? null,
})

/** Clave del alcance del cierre de mes (multi-local): 'todos', el local o la caja; null con 1 PC. */
function claveAlcanceMes(): string | null {
  const s = useAlcanceStore.getState()
  if (!esMultilocal(s.info)) return null
  const a = alcanceEfectivo('caja', s)
  return a.tipo === 'todos' ? 'todos' : a.tipo === 'local' ? a.localId : a.dispositivoUid
}

/** Ítems de las ventas del POS indicadas, agrupados por venta (para desplegarlos en la caja). */
export async function itemsDeVentas(ventaIds: number[]): Promise<Record<number, ItemVentaCaja[]>> {
  const porVenta: Record<number, ItemVentaCaja[]> = {}
  if (ventaIds.length === 0) return porVenta
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT i.id, i.venta_id, i.nombre, i.cantidad, i.precio_unitario, i.subtotal, i.codigo, i.tipo_item,
            COALESCE(p.unidad_medida, 'unidad') AS unidad_medida
       FROM items_venta_pos i LEFT JOIN productos p ON p.id = i.producto_id
      WHERE i.venta_id IN (${ventaIds.map(() => '?').join(', ')})
      ORDER BY i.id ASC`,
    ventaIds
  )
  for (const r of filas) {
    const libre = r.tipo_item === 'libre'
    ;(porVenta[r.venta_id] ??= []).push({
      id: r.id, ventaId: r.venta_id, nombre: r.nombre, cantidad: r.cantidad,
      unidadMedida: libre ? 'unidad' : r.unidad_medida,
      precioUnitario: r.precio_unitario, subtotal: r.subtotal,
      codigo: libre ? (r.codigo ?? null) : null, libre,
    })
  }
  return porVenta
}

interface AgregarCobroData { monto: number; formaPago: FormaPago; concepto: string }
/** cuentaId: "Pagado con" (null = Caja, la cuenta del efectivo). */
/** localGasto (multi-local, 3.9.0): NULL = el local de esta caja, 'general' = gasto general, u otro local. */
interface GastoData { monto: number; categoria: string; descripcion?: string; fecha?: string; comprobante?: string; cuentaId?: number | null; localGasto?: string | null }

interface CajaStore {
  cobrosHoy: CobroCaja[]
  gastosHoy: GastoOperativo[]
  resumenHoy: ResumenCaja | null
  cierresCaja: CierreCaja[]
  cierresMes: CierreMes[]
  diaYaCerrado: boolean

  calcularResumen: (cobros: CobroCaja[], gastos: GastoOperativo[], saldoFavorUsado?: number) => ResumenCaja
  cargarCajaHoy: () => Promise<void>
  agregarCobro: (data: AgregarCobroData) => Promise<void>
  eliminarCobro: (id: number) => Promise<void>
  agregarGasto: (data: GastoData) => Promise<void>
  editarGasto: (id: number, data: GastoData) => Promise<void>
  eliminarGasto: (id: number) => Promise<void>
  cargarHistorialCierres: () => Promise<void>
  calcularResumenMes: (anio: number, mes: number) => Promise<ResumenMes>
  cerrarMes: (anio: number, mes: number) => Promise<CierreMes | null>
  cargarCierresMes: () => Promise<void>
  mesYaCerrado: (anio: number, mes: number) => boolean
  obtenerDatosComparativo: (
    periodo1: { anio: number; mes: number },
    periodo2: { anio: number; mes: number },
  ) => Promise<{ periodo1: DatosComparativo; periodo2: DatosComparativo }>
}

async function datosDeMes(db: Awaited<ReturnType<typeof getDb>>, anio: number, mes: number): Promise<DatosComparativo> {
  const prefijo = padMes(anio, mes)
  const A = await filtroAlcance('caja'), Ag = await filtroGastos('caja') // multi-local; 1 PC: "1"
  const cobros = await db.select<{ total: number | null; n: number }[]>(
    // Los reintegros de devoluciones (monto negativo) restan del total pero no son transacciones.
    `SELECT SUM(monto) as total, SUM(CASE WHEN monto > 0 THEN 1 ELSE 0 END) as n FROM cobros_caja WHERE substr(fecha,1,7) = ? AND ${A}`, [prefijo]
  )
  const gastos = await db.select<{ total: number | null }[]>(
    `SELECT SUM(monto) as total FROM gastos_operativos WHERE substr(fecha,1,7) = ? AND ${Ag}`, [prefijo]
  )
  const ots = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) as n FROM ordenes_trabajo WHERE substr(creado_en,1,7) = ? AND estado IN ('finalizado','entregado')`, [prefijo]
  )
  const ingresos = cobros[0]?.total ?? 0
  const nTransacciones = cobros[0]?.n ?? 0
  return {
    ingresos,
    gastos: gastos[0]?.total ?? 0,
    otsCompletadas: ots[0]?.n ?? 0,
    ticketPromedio: nTransacciones > 0 ? Math.round(ingresos / nTransacciones) : 0,
  }
}

export const useCajaStore = create<CajaStore>((set, get) => ({
  cobrosHoy: [],
  gastosHoy: [],
  resumenHoy: null,
  cierresCaja: [],
  cierresMes: [],
  diaYaCerrado: false,

  calcularResumen: (cobros, gastos, saldoFavorUsado = 0) => {
    // Cada forma neta de reintegros: una devolución en efectivo resta del efectivo.
    const por = (f: FormaPago) => cobros.filter(c => c.formaPago === f).reduce((s, c) => s + c.monto, 0)
    // 55: las propinas de las mesas entran a su medio (Mercado Pago) pero no son ingresos del comercio.
    const totalPropinas = cobros.filter(c => c.propina).reduce((s, c) => s + c.monto, 0)
    const totalIngresos = cobros.filter(c => c.monto > 0 && !c.propina).reduce((s, c) => s + c.monto, 0)
    const totalDevoluciones = -cobros.filter(c => c.monto < 0).reduce((s, c) => s + c.monto, 0)
    const totalGastos = gastos.reduce((s, g) => s + g.monto, 0)
    return {
      totalEfectivo: por('efectivo'),
      totalTransferencia: por('transferencia'),
      totalTarjeta: por('tarjeta'),
      totalQr: por('qr'),
      totalTransferenciaMp: cobros.filter(c => c.formaPago === 'transferencia' && c.mpVerificado === true).reduce((s, c) => s + c.monto, 0),
      sinVerificar: cobros.filter(c => c.mpVerificado === false),
      totalIngresos,
      totalPropinas,
      totalDevoluciones,
      totalGastos,
      saldoNeto: totalIngresos - totalDevoluciones - totalGastos,
      cobros,
      gastos,
      saldoFavorUsado,
    }
  },

  cargarCajaHoy: async () => {
    const db = await getDb()
    const hoy = hoyISO()
    const cobrosRows = await db.select<any[]>(
      // Multi-local (3.8.0): la caja del día es la de esta PC.
      `SELECT * FROM cobros_caja WHERE substr(fecha,1,10) = ? AND ${deMiCaja()} ORDER BY id ASC`, [hoy]
    )
    const gastosRows = await db.select<any[]>(
      `SELECT * FROM gastos_operativos WHERE substr(fecha,1,10) = ? AND ${deMiCaja()} ORDER BY id ASC`, [hoy]
    )
    const cobros = cobrosRows.map(mapCobro)
    const gastos = gastosRows.map(mapGasto)
    const saldo = await db.select<{ s: number | null }[]>(
      `SELECT -SUM(monto) AS s FROM saldo_clientes WHERE origen = 'venta' AND substr(fecha,1,10) = ?
         AND origen_id IN (SELECT id FROM ventas_pos WHERE ${deMiCaja()})`, [hoy]
    )
    const cerrado = await db.select<{ n: number }[]>(
      `SELECT COUNT(*) as n FROM cierres_caja WHERE fecha = ? AND ${deMiCaja()}`, [hoy]
    )
    set({
      cobrosHoy: cobros,
      gastosHoy: gastos,
      resumenHoy: get().calcularResumen(cobros, gastos, saldo[0]?.s ?? 0),
      diaYaCerrado: (cerrado[0]?.n ?? 0) > 0,
    })
  },

  // Cobros y gastos: cada uno va junto con su movimiento de Finanzas en un único script
  // (una transacción). Los valores van como literales validados (ver lib/finanzas/sql).
  agregarCobro: async (data) => {
    exigirEditar('caja-diaria')
    const db = await getDb()
    const now = new Date().toISOString()
    const usuario = useSessionStore.getState().usuario
    await ejecutarScript(db, [
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en)
       VALUES (${fechaSql(now)}, ${entero(data.monto, 'monto')}, ${textoSql(data.formaPago)}, ${textoSql(data.concepto || null)},
               ${enteroONull(usuario?.id, 'empleado')}, ${fechaSql(now)});`,
      sqlMovimientoDeCobro('last_insert_rowid()', now),
    ])
    await get().cargarCajaHoy()
  },

  eliminarCobro: async (id) => {
    exigirEditar('caja-diaria')
    const cobro = get().cobrosHoy.find(c => c.id === id)
    if (!cobro || cobro.otId != null || cobro.ventaPosId != null || cobro.devolucionId != null) return // OT/POS/devoluciones no se eliminan
    const db = await getDb()
    const cid = entero(id, 'cobro')
    await ejecutarScript(db, [
      // Si cobraba una deuda, la deuda vuelve a deber ese monto.
      ...sqlQuitarCobroDeDeuda(cid),
      `DELETE FROM movimientos_fin WHERE origen IN ('cobro', 'cobro_deuda') AND origen_id = ${cid};`,
      `DELETE FROM cobros_caja WHERE id = ${cid};`,
    ])
    await get().cargarCajaHoy()
  },

  agregarGasto: async (data) => {
    exigirEditar('caja-diaria')
    const db = await getDb()
    const now = new Date().toISOString()
    const usuario = useSessionStore.getState().usuario
    const fecha = data.fecha ? `${data.fecha}T00:00:00.000Z` : now
    await ejecutarScript(db, [
      `INSERT INTO gastos_operativos (fecha, monto, categoria, descripcion, comprobante, empleado_id, cuenta_id, creado_en, local_gasto)
       VALUES (${fechaSql(fecha)}, ${entero(data.monto, 'monto')}, ${textoSql(data.categoria)}, ${textoSql(data.descripcion || null)},
               ${textoSql(data.comprobante || null)}, ${enteroONull(usuario?.id, 'empleado')}, ${enteroONull(data.cuentaId, 'cuenta')}, ${fechaSql(now)},
               ${textoSql(localGastoValido(data.localGasto))});`,
      sqlMovimientoDeGasto('last_insert_rowid()', now),
    ])
    await get().cargarCajaHoy()
  },

  editarGasto: async (id, data) => {
    exigirEditar('caja-diaria')
    const db = await getDb()
    const gid = entero(id, 'gasto')
    const fecha = data.fecha ? `${data.fecha}T00:00:00.000Z` : undefined
    await ejecutarScript(db, [
      `UPDATE gastos_operativos SET monto = ${entero(data.monto, 'monto')}, categoria = ${textoSql(data.categoria)},
         descripcion = ${textoSql(data.descripcion || null)}, comprobante = ${textoSql(data.comprobante || null)},
         cuenta_id = ${enteroONull(data.cuentaId, 'cuenta')}, local_gasto = ${textoSql(localGastoValido(data.localGasto))}
         ${fecha ? `, fecha = ${fechaSql(fecha)}` : ''} WHERE id = ${gid};`,
      // Su movimiento se rehace con los datos nuevos.
      `DELETE FROM movimientos_fin WHERE origen = 'gasto' AND origen_id = ${gid};`,
      sqlMovimientoDeGasto(String(gid), new Date().toISOString()),
    ])
    await get().cargarCajaHoy()
  },

  eliminarGasto: async (id) => {
    exigirEditar('caja-diaria')
    const db = await getDb()
    const gid = entero(id, 'gasto')
    await ejecutarScript(db, [
      `DELETE FROM movimientos_fin WHERE origen = 'gasto' AND origen_id = ${gid};`,
      `DELETE FROM gastos_operativos WHERE id = ${gid};`,
    ])
    await get().cargarCajaHoy()
  },

  cargarHistorialCierres: async () => {
    const db = await getDb()
    // Los cierres de esta caja (los de cada local, en el 38).
    const rows = await db.select<any[]>(`SELECT * FROM cierres_caja WHERE ${deMiCaja()} ORDER BY fecha DESC`)
    set({ cierresCaja: rows.map(mapCierre) })
  },

  calcularResumenMes: async (anio, mes) => {
    const db = await getDb()
    const prefijo = padMes(anio, mes)
    // Multi-local (3.9.0): el cierre del mes es de un local o de todos (alcance de Caja); 1 PC: "1".
    const A = await filtroAlcance('caja'), Am = await filtroAlcance('caja', 'm'), Ag = await filtroGastos('caja')

    const cobros = await db.select<{ total: number | null }[]>(
      `SELECT SUM(monto) as total FROM cobros_caja WHERE substr(fecha,1,7) = ? AND ${A}`, [prefijo]
    )
    const gastos = await db.select<{ total: number | null }[]>(
      `SELECT SUM(monto) as total FROM gastos_operativos WHERE substr(fecha,1,7) = ? AND ${Ag}`, [prefijo]
    )
    const totalIngresos = cobros[0]?.total ?? 0
    const totalGastos = gastos[0]?.total ?? 0

    const completadas = await db.select<{ n: number }[]>(
      `SELECT COUNT(*) as n FROM ordenes_trabajo WHERE substr(creado_en,1,7) = ? AND estado IN ('finalizado','entregado')`, [prefijo]
    )
    const canceladas = await db.select<{ n: number }[]>(
      `SELECT COUNT(*) as n FROM ordenes_trabajo WHERE substr(creado_en,1,7) = ? AND estado = 'cancelado'`, [prefijo]
    )

    const prodTop = await db.select<{ nombre: string; total: number }[]>(
      `SELECT p.nombre as nombre, SUM(m.cantidad) as total
       FROM movimientos_stock m JOIN productos p ON p.id = m.producto_id
       WHERE m.tipo = 'salida' AND substr(m.fecha,1,7) = ? AND ${Am}
       GROUP BY m.producto_id ORDER BY total DESC LIMIT 1`, [prefijo]
    )

    const empTop = await db.select<{ nombre: string; n: number }[]>(
      `SELECT e.nombre as nombre, COUNT(*) as n
       FROM ordenes_trabajo o JOIN empleados e ON e.id = o.empleado_id
       WHERE substr(o.creado_en,1,7) = ? AND o.estado IN ('finalizado','entregado')
       GROUP BY o.empleado_id ORDER BY n DESC LIMIT 1`, [prefijo]
    )

    return {
      anio, mes,
      totalIngresos,
      totalGastos,
      margenOperativo: totalIngresos - totalGastos,
      otsCompletadas: completadas[0]?.n ?? 0,
      otsCanceladas: canceladas[0]?.n ?? 0,
      productoMasVendido: prodTop[0]?.nombre ?? null,
      empleadoDestacado: empTop[0]?.nombre ?? null,
    }
  },

  cerrarMes: async (anio, mes) => {
    exigirEditar('caja-diaria')
    if (get().mesYaCerrado(anio, mes)) return null
    const db = await getDb()
    const now = new Date().toISOString()
    const r = await get().calcularResumenMes(anio, mes)
    const cerradoPor = useSessionStore.getState().usuario?.nombre ?? 'Sistema'
    const snapshot = JSON.stringify(r)
    try {
      const res = await db.execute(
        `INSERT INTO cierres_mes
         (anio, mes, total_ingresos, total_gastos, margen_operativo, ots_completadas, ots_canceladas,
          producto_mas_vendido, empleado_destacado, snapshot, cerrado_por, creado_en, alcance)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [anio, mes, r.totalIngresos, r.totalGastos, r.margenOperativo, r.otsCompletadas, r.otsCanceladas,
         r.productoMasVendido, r.empleadoDestacado, snapshot, cerradoPor, now, claveAlcanceMes()]
      )
      const cierre: CierreMes = {
        id: Number(res.lastInsertId), anio, mes,
        totalIngresos: r.totalIngresos, totalGastos: r.totalGastos, margenOperativo: r.margenOperativo,
        otsCompletadas: r.otsCompletadas, otsCanceladas: r.otsCanceladas,
        productoMasVendido: r.productoMasVendido, empleadoDestacado: r.empleadoDestacado,
        cerradoPor, creadoEn: now, alcance: claveAlcanceMes(),
      }
      await get().cargarCierresMes()
      await registrarActividad({ modulo: 'Caja Diaria', accion: 'Cerró el mes', detalle: `${mes}/${anio} · margen ${formatearPesos(r.margenOperativo)}` })
      return cierre
    } catch (e) {
      console.error('cerrarMes', e)
      return null
    }
  },

  cargarCierresMes: async () => {
    const db = await getDb()
    const rows = await db.select<any[]>(`SELECT * FROM cierres_mes ORDER BY anio DESC, mes DESC`)
    set({ cierresMes: rows.map(mapCierreMes) })
  },

  // Un cierre por mes y por alcance (con 1 PC el alcance es null: como siempre).
  mesYaCerrado: (anio, mes) => get().cierresMes.some(c => c.anio === anio && c.mes === mes && (c.alcance ?? null) === claveAlcanceMes()),

  obtenerDatosComparativo: async (periodo1, periodo2) => {
    const db = await getDb()
    const [d1, d2] = await Promise.all([
      datosDeMes(db, periodo1.anio, periodo1.mes),
      datosDeMes(db, periodo2.anio, periodo2.mes),
    ])
    return { periodo1: d1, periodo2: d2 }
  },
}))
