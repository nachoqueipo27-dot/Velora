import { getDb } from '../../db'
import { BASE_CAJA, nroCajaDeEstaPc } from '../numeracion'
import { exigirEditar } from '../permisos'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlMovimientoDeCobro, textoSql } from '../finanzas/sql'
import { sqlEstadoPorCobrar } from '../finanzas/deudasSql'
import { listarPorCobrar } from '../finanzas/deudas'
import { useSessionStore } from '../../store/sessionStore'
import { sincronizarPronto } from '../../sync/motor'
import { hoyCaja } from '../caja/apertura'
import { deMiCaja } from '../miCaja'
import { registrarEventoDoc } from './eventos'

// Documentos sueltos (42b): los que no tienen una venta, un presupuesto o una OT detrás. Cada tipo
// tiene su número propio, por caja, como las ventas (caja × 1.000.000 + secuencia; con 1 PC, como
// siempre). El número se asigna recién al emitir.

export type TipoSuelto = 'recibo' | 'remito' | 'garantia' | 'pedido' | 'recepcion'

export interface ItemSuelto { descripcion: string; cantidad: number; precio?: number }
export interface DatosRecibo { medio: string; concepto: string; saldoAnterior: number | null; saldoActual: number | null }
export interface DatosRemito { items: ItemSuelto[]; observacion: string }
export interface DatosGarantia { producto: string; serie: string; hasta: string; condiciones: string }
export interface DatosPedido { items: ItemSuelto[]; sena: number; entrega: string; observacion: string }
export interface DatosRecepcion { equipo: string; estado: string; accesorios: string; falla: string }
export type DatosSuelto = DatosRecibo | DatosRemito | DatosGarantia | DatosPedido | DatosRecepcion

export interface Suelto {
  id: number; tipo: TipoSuelto; numero: number; clienteId: number | null; clienteNombre: string | null; clienteTelefono: string | null
  total: number; datos: DatosSuelto; fecha: string; anulado: boolean
}

export const mapSuelto = (r: any): Suelto => ({
  id: r.id, tipo: r.tipo, numero: r.numero, clienteId: r.cliente_id ?? null, clienteNombre: r.cliente_nombre ?? null, clienteTelefono: r.cliente_telefono ?? null,
  total: r.total ?? 0, datos: (() => { try { return JSON.parse(r.datos ?? '{}') } catch { return {} } })(), fecha: r.fecha, anulado: r.anulado === 1,
})

type Base = Awaited<ReturnType<typeof getDb>>

/** El próximo número del tipo para esta caja (no lo reserva: se asigna al emitir). */
export async function proximoNumeroSuelto(tipo: TipoSuelto, db?: Base): Promise<number> {
  const d = db ?? await getDb()
  const caja = await nroCajaDeEstaPc(d)
  const desde = (caja ?? 0) * BASE_CAJA, hasta = caja ? desde + BASE_CAJA : BASE_CAJA
  const [f] = await d.select<{ m: number | null }[]>(`SELECT MAX(numero - ${desde}) AS m FROM documentos_sueltos WHERE tipo = ? AND numero >= ${desde} AND numero < ${hasta}`, [tipo])
  return desde + (f?.m ?? 0) + 1
}

export async function ultimoSuelto(tipo: TipoSuelto): Promise<Suelto | null> {
  const db = await getDb()
  const [r] = await db.select<any[]>('SELECT * FROM documentos_sueltos WHERE tipo = ? ORDER BY id DESC LIMIT 1', [tipo])
  return r ? mapSuelto(r) : null
}

export async function leerSuelto(id: number): Promise<Suelto | null> {
  const db = await getDb()
  const [r] = await db.select<any[]>('SELECT * FROM documentos_sueltos WHERE id = ?', [id])
  return r ? mapSuelto(r) : null
}

/** Clientes que deben algo (para el desplegable del recibo): saldo de su cuenta corriente. */
export async function clientesConSaldo(): Promise<{ clienteId: number; nombre: string; saldo: number }[]> {
  const m = new Map<number, { clienteId: number; nombre: string; saldo: number }>()
  for (const p of await listarPorCobrar()) {
    if (!p.clienteId || p.saldo <= 0) continue
    const x = m.get(p.clienteId) ?? { clienteId: p.clienteId, nombre: p.clienteNombre, saldo: 0 }
    x.saldo += p.saldo
    m.set(p.clienteId, x)
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre))
}

/** Forma de pago de la caja para el medio del recibo. */
const FORMA: Record<string, string> = { Efectivo: 'efectivo', Transferencia: 'transferencia', 'Mercado Pago': 'qr', Cheque: 'transferencia' }

export interface NuevoSuelto {
  tipo: TipoSuelto
  clienteId: number | null
  clienteNombre: string | null
  clienteTelefono: string | null
  total: number
  datos: DatosSuelto
  /** Solo recibo: descontar de la cuenta corriente y que entre en la caja de hoy. */
  descontarCuenta?: boolean
  entrarCaja?: boolean
}

/** Emite el documento (con su número). El recibo mueve la cuenta corriente y la caja si se marcó. */
export async function emitirSuelto(n: NuevoSuelto): Promise<Suelto> {
  exigirEditar('documentos')
  const db = await getDb()
  const ahora = new Date().toISOString()
  const usuario = useSessionStore.getState().usuario
  if (n.tipo === 'recibo') {
    if (!(n.total > 0) || !Number.isInteger(n.total)) throw new Error('Poné el importe del recibo.')
    if (n.entrarCaja) {
      exigirEditar('caja-diaria')
      const [c] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM cierres_caja WHERE fecha = ? AND ${deMiCaja()}`, [hoyCaja()])
      if (c?.n) throw new Error('La caja de hoy ya está cerrada: el recibo no puede entrar en la caja.')
    }
  }
  if (!n.clienteNombre?.trim()) throw new Error('Elegí o escribí el cliente.')
  const numero = await proximoNumeroSuelto(n.tipo, db)
  const datos: DatosSuelto = { ...n.datos }
  const script: string[] = []
  const forma = n.tipo === 'recibo' ? FORMA[(datos as DatosRecibo).medio] ?? 'efectivo' : 'efectivo'
  const etiqueta = `Recibo ${String(numero % BASE_CAJA).padStart(8, '0')}`
  let conCobro = false

  if (n.tipo === 'recibo' && n.descontarCuenta && n.clienteId) {
    // Se descuenta de las deudas del cliente, de la más vieja a la más nueva.
    const deudas = (await listarPorCobrar({ clienteId: n.clienteId })).filter(p => p.saldo > 0).sort((a, b) => a.creadoEn.localeCompare(b.creadoEn))
    const anterior = deudas.reduce((t, p) => t + p.saldo, 0)
    if (n.total > anterior) throw new Error('El recibo es por más de lo que debe el cliente. Destildá "Descontarlo de la cuenta corriente" o cambiá el importe.')
    ;(datos as DatosRecibo).saldoAnterior = anterior
    ;(datos as DatosRecibo).saldoActual = anterior - n.total
    let resta = n.total
    for (const p of deudas) {
      if (resta <= 0) break
      const parte = Math.min(resta, p.saldo)
      resta -= parte
      if (n.entrarCaja) {
        script.push(
          `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en) VALUES (${fechaSql(ahora)}, ${entero(parte, 'monto')}, ${textoSql(forma)},
             ${textoSql(`${etiqueta} · ${n.clienteNombre}`)}, ${enteroONull(usuario?.id, 'empleado')}, ${fechaSql(ahora)});`,
          `INSERT INTO cobros_deuda (por_cobrar_id, fecha, monto, forma_pago, cobro_caja_id) VALUES (${entero(p.id, 'deuda')}, ${fechaSql(ahora)}, ${parte}, ${textoSql(forma)}, (SELECT MAX(id) FROM cobros_caja));`,
          sqlMovimientoDeCobro('(SELECT MAX(id) FROM cobros_caja)', ahora, { origen: 'cobro_deuda' }))
        conCobro = true
      } else {
        // Pagó por otro lado (no entra en la caja de hoy): solo baja la deuda.
        script.push(`INSERT INTO cobros_deuda (por_cobrar_id, fecha, monto, forma_pago, cobro_caja_id) VALUES (${entero(p.id, 'deuda')}, ${fechaSql(ahora)}, ${parte}, ${textoSql(forma)}, NULL);`)
      }
      script.push(sqlEstadoPorCobrar(`id = ${entero(p.id, 'deuda')}`))
    }
  } else if (n.tipo === 'recibo' && n.entrarCaja) {
    script.push(
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en) VALUES (${fechaSql(ahora)}, ${entero(n.total, 'monto')}, ${textoSql(forma)},
         ${textoSql(`${etiqueta} · ${n.clienteNombre}${(datos as DatosRecibo).concepto ? ` · ${(datos as DatosRecibo).concepto}` : ''}`.slice(0, 200))}, ${enteroONull(usuario?.id, 'empleado')}, ${fechaSql(ahora)});`,
      sqlMovimientoDeCobro('(SELECT MAX(id) FROM cobros_caja)', ahora))
    conCobro = true
  }
  script.push(`INSERT INTO documentos_sueltos (tipo, numero, cliente_id, cliente_nombre, cliente_telefono, total, datos, cobro_caja_id, fecha, creado_por, creado_en)
    VALUES (${textoSql(n.tipo)}, ${entero(numero, 'número')}, ${enteroONull(n.clienteId, 'cliente')}, ${textoSql(n.clienteNombre.trim())}, ${textoSql(n.clienteTelefono?.trim() || null)},
            ${entero(n.total, 'total')}, ${textoSql(JSON.stringify(datos))}, ${conCobro ? '(SELECT MAX(id) FROM cobros_caja)' : 'NULL'}, ${fechaSql(ahora)}, ${textoSql(usuario?.nombre ?? null)}, ${fechaSql(ahora)});`)
  await ejecutarScript(db, script)
  const [r] = await db.select<any[]>(`SELECT * FROM documentos_sueltos WHERE tipo = ? AND numero = ? ORDER BY id DESC LIMIT 1`, [n.tipo, numero])
  const s = mapSuelto(r)
  await registrarEventoDoc('suelto', s.id, 'emitido')
  sincronizarPronto()
  return s
}
