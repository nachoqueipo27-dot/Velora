import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlAjusteCobroMP, sqlMovimientoDeCobro, textoSql } from '../finanzas/sql'
import { sqlMovimientoSaldo } from '../saldoClientes'
import { crearLinkPago, estadoLinkPago, reintegrarMP } from '../mercadopago'
import { formatearPesos } from '../dinero'
import { useSessionStore } from '../../store/sessionStore'
import { sincronizarPronto } from '../../sync/motor'
import type { FormaPago } from '../../types/pos'
import { cambiarEstado, local, type SenaTurno, type Turno } from './turnos'
import { localVisto, sqlTurnosDelLocal } from './localTurnos'

// Señas de los turnos (39b). La seña es dinero cobrado por adelantado, del turno y del cliente:
//  - al pagarla entra a la caja como un cobro (con su movimiento en Finanzas → "Señas" del medio
//    que corresponda, con la comisión de Mercado Pago como en los cobros);
//  - al cobrar el turno se descuenta del total (la venta guarda sena_aplicada) y queda 'aplicada';
//  - si cancelan: se devuelve (efectivo o reintegro de Mercado Pago), pasa a saldo a favor o se
//    retiene; si no vino, por defecto se retiene.
// Medios: link de pago por WhatsApp, QR de Mercado Pago, transferencia al alias verificada,
// efectivo (caja abierta) y tarjeta (posnet, con el número de cupón).

export type FormaSena = 'link' | 'qr' | 'transferencia' | 'efectivo' | 'tarjeta'
export const ETIQUETA_FORMA_SENA: Record<FormaSena, string> = {
  link: 'Link de pago por WhatsApp', qr: 'QR de Mercado Pago', transferencia: 'Transferencia al alias', efectivo: 'Efectivo', tarjeta: 'Tarjeta (posnet)',
}
/** Con qué forma entra a la caja (el link de Mercado Pago va con el QR: misma cuenta y comisión). */
const formaCaja = (f: FormaSena): FormaPago => (f === 'link' ? 'qr' : f)

const quien = () => useSessionStore.getState().usuario ?? null
const etiquetaTurno = (t: Pick<Turno, 'clienteNombre' | 'titulo' | 'inicio'>) =>
  `${t.clienteNombre ?? t.titulo} · ${new Date(t.inicio).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })} ${t.inicio.slice(11, 16)}`

/** Seña pagada que todavía no se descontó (la que va al cobrar el turno). */
export const senaACuenta = (t: Pick<Turno, 'sena'>) => (t.sena && t.sena.estado === 'pagada' ? t.sena.monto : 0)

/** Crea la seña del turno (pendiente). Si ya había una sin pagar, la reemplaza. */
export async function crearSena(t: Pick<Turno, 'id' | 'clienteId'>, monto: number, forma: FormaSena): Promise<number> {
  exigirEditar('agenda')
  if (!Number.isInteger(monto) || monto <= 0) throw new Error('El monto de la seña no es válido.')
  const db = await getDb()
  await db.execute(`DELETE FROM senas_turno WHERE cita_id = ? AND estado IN ('pendiente', 'vencida')`, [t.id])
  const r = await db.execute(`INSERT INTO senas_turno (cita_id, cliente_id, monto, forma, estado, creado_en) VALUES (?, ?, ?, ?, 'pendiente', ?)`,
    [t.id, t.clienteId, monto, forma, new Date().toISOString()])
  return Number(r.lastInsertId)
}

export async function cambiarFormaSena(senaId: number, forma: FormaSena, monto: number): Promise<void> {
  const db = await getDb()
  await db.execute(`UPDATE senas_turno SET forma = ?, monto = ? WHERE id = ? AND estado IN ('pendiente', 'vencida')`, [forma, monto, senaId])
}

export interface PagoSena {
  forma: FormaSena
  /** Cupón del posnet o pago de Mercado Pago. */
  referencia?: string | null
  mp?: { orderId?: string | null; paymentId?: string | null; comision?: number | null; verificado: boolean } | null
}

/**
 * La seña entra a la caja: un cobro con su movimiento en Finanzas ("Señas"), y queda pagada.
 * El efectivo necesita la caja abierta (lo pide la pantalla antes, con asegurarCajaAbierta).
 */
export async function pagarSena(senaId: number, t: Pick<Turno, 'id' | 'clienteNombre' | 'titulo' | 'inicio'>, pago: PagoSena, o: { automatico?: boolean } = {}): Promise<void> {
  // 48: la seña de una reserva online la registra Velora sola, sin que nadie esté usando la PC.
  if (!o.automatico) exigirEditar('agenda')
  const db = await getDb()
  const [s] = await db.select<{ monto: number; estado: string }[]>('SELECT monto, estado FROM senas_turno WHERE id = ?', [senaId])
  if (!s) throw new Error('No se encontró la seña.')
  if (!['pendiente', 'esperando', 'vencida'].includes(s.estado)) throw new Error('Esa seña ya se registró.')
  const ahora = new Date().toISOString()
  const u = quien()
  const forma = formaCaja(pago.forma)
  const mp = pago.mp ?? null
  const cita = entero(t.id, 'turno')
  await ejecutarScript(db, [
    `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en, mp_payment_id, mp_order_id, mp_verificado, cita_id)
     VALUES (${fechaSql(ahora)}, ${entero(s.monto, 'seña')}, ${textoSql(forma)}, ${textoSql(`Seña · ${etiquetaTurno(t)}`)}, ${enteroONull(u?.id ?? null, 'empleado')},
             ${fechaSql(ahora)}, ${textoSql(mp?.paymentId ?? null)}, ${textoSql(mp?.orderId ?? null)}, ${mp ? (mp.verificado ? 1 : 0) : 'NULL'}, ${cita});`,
    sqlMovimientoDeCobro('last_insert_rowid()', ahora),
    ...sqlAjusteCobroMP(forma, mp?.comision ?? null),
    `UPDATE senas_turno SET estado = 'pagada', forma = ${textoSql(pago.forma)}, pagada_en = ${fechaSql(ahora)},
       referencia = ${textoSql(pago.referencia ?? mp?.paymentId ?? mp?.orderId ?? null)},
       cobro_caja_id = (SELECT MAX(id) FROM cobros_caja WHERE cita_id = ${cita}) WHERE id = ${entero(senaId, 'seña')};`,
  ])
  await registrarActividad({ modulo: 'Agenda', accion: 'Cobró una seña', detalle: `${formatearPesos(s.monto)} · ${ETIQUETA_FORMA_SENA[pago.forma]} · ${etiquetaTurno(t)}`, entidadTipo: 'cita', entidadId: t.id })
  sincronizarPronto()
  // 40 (ARCA): con "Facturar al cobrar la seña", la factura de la seña ahora (el turno, después, factura el saldo).
  void (async () => {
    const { leerFacturacion } = await import('../arca/config')
    if ((await leerFacturacion()).senas !== 'sena') return
    const [x] = await db.select<{ cobro_caja_id: number | null; cliente_id: number | null }[]>('SELECT cobro_caja_id, cliente_id FROM senas_turno WHERE id = ?', [senaId])
    if (!x?.cobro_caja_id) return
    const { facturarSiCorresponde } = await import('../arca/facturar')
    await facturarSiCorresponde({ cobroCajaId: x.cobro_caja_id, concepto: `Seña · ${t.titulo}`, monto: s.monto, formaPago: forma, clienteId: x.cliente_id, servicio: true, citaId: t.id })
  })().catch(e => console.error('arca: seña', e))
}

/** La referencia de la seña para Mercado Pago: su uid (se completa si todavía no tiene). */
async function refDeSena(senaId: number): Promise<string> {
  const db = await getDb()
  await db.execute('UPDATE senas_turno SET uid = ? WHERE id = ? AND uid IS NULL', [crypto.randomUUID(), senaId])
  const [f] = await db.select<{ uid: string }[]>('SELECT uid FROM senas_turno WHERE id = ?', [senaId])
  return f.uid.replace(/[^A-Za-z0-9_-]/g, '')
}

/** Crea el link de pago de la seña: el turno queda "Reservado · seña pendiente" hasta que pague. */
export async function pedirLinkSena(senaId: number, t: Pick<Turno, 'clienteNombre' | 'titulo' | 'inicio'>, negocio: string, venceHoras: number): Promise<string> {
  exigirEditar('agenda')
  const db = await getDb()
  const [s] = await db.select<{ monto: number }[]>('SELECT monto FROM senas_turno WHERE id = ?', [senaId])
  if (!s) throw new Error('No se encontró la seña.')
  const r = await crearLinkPago({ monto: s.monto, ref: await refDeSena(senaId), descripcion: `Seña · ${t.titulo} · ${negocio}`.slice(0, 120), venceMin: Math.round(venceHoras * 60) })
  await db.execute(`UPDATE senas_turno SET estado = 'esperando', forma = 'link', link = ?, mp_preferencia_id = ?, vence_en = ? WHERE id = ?`, [r.link, r.preferenciaId, r.vence, senaId])
  sincronizarPronto()
  return r.link
}

/** ¿Pagaron el link? Si pagó, la registra (una sola vez). Devuelve el estado nuevo. */
export async function revisarLinkSena(s: SenaTurno, t: Pick<Turno, 'id' | 'clienteNombre' | 'titulo' | 'inicio'>): Promise<SenaTurno['estado']> {
  if (s.estado !== 'esperando' || s.forma !== 'link') return s.estado
  const r = await estadoLinkPago(await refDeSena(s.id))
  if (r.pagado) {
    await pagarSena(s.id, t, { forma: 'link', mp: { paymentId: r.paymentId ?? null, comision: r.comision ?? null, verificado: true } })
    return 'pagada'
  }
  if (r.vencido) {
    const db = await getDb()
    await db.execute(`UPDATE senas_turno SET estado = 'vencida' WHERE id = ? AND estado = 'esperando'`, [s.id])
    return 'vencida'
  }
  return 'esperando'
}

/** El link venció sin pago (2 h por defecto): se avisa en Inicio y en la Lista. */
export const linkVencido = (s: SenaTurno | null) => !!s && (s.estado === 'vencida' || (s.estado === 'esperando' && !!s.venceEn && Date.parse(s.venceEn) < Date.now()))

// ── Si cancelan o no viene ────────────────────────────────────────────────────

export type DestinoSena = 'devolver' | 'saldo' | 'retener'

/**
 * Qué pasa con la seña pagada. Devolver: en efectivo (sale de la caja) o, si se pagó por Mercado
 * Pago, con el reintegro de siempre. Saldo: queda a favor del cliente. Retener: queda cobrada.
 */
export async function resolverSena(t: Turno, destino: DestinoSena, devolverEn: 'efectivo' | 'mp' = 'efectivo',
  o: { automatico?: boolean; yaDevuelta?: boolean } = {}): Promise<void> {
  // 48: con una reserva online que cancela el cliente, la página de reservas ya devolvió (o retuvo) la
  // seña por Mercado Pago: acá solo se registra (yaDevuelta: sin pedir el reintegro otra vez).
  if (!o.automatico) exigirEditar('agenda')
  const s = t.sena
  if (!s || s.estado !== 'pagada') return
  const db = await getDb()
  const ahora = new Date().toISOString()
  const u = quien()
  const sid = entero(s.id, 'seña')
  if (destino === 'retener') {
    await db.execute(`UPDATE senas_turno SET estado = 'retenida', resuelta_en = ? WHERE id = ?`, [ahora, s.id])
  } else if (destino === 'saldo') {
    if (!t.clienteId) throw new Error('Para dejarla como saldo a favor, el turno tiene que tener cliente.')
    await ejecutarScript(db, [
      sqlMovimientoSaldo({ clienteId: t.clienteId, monto: s.monto, origen: 'sena', origenIdSql: String(sid), nota: `Seña · ${etiquetaTurno(t)}`, empleadoId: u?.id ?? null, fecha: ahora }),
      `UPDATE senas_turno SET estado = 'saldo', resuelta_en = ${fechaSql(ahora)} WHERE id = ${sid};`,
    ])
  } else {
    const [c] = await db.select<{ forma_pago: string; mp_payment_id: string | null; mp_order_id: string | null }[]>(
      'SELECT c.forma_pago, c.mp_payment_id, c.mp_order_id FROM senas_turno s JOIN cobros_caja c ON c.id = s.cobro_caja_id WHERE s.id = ?', [s.id])
    const porMP = (devolverEn === 'mp' || o.yaDevuelta) && !!c && (c.mp_payment_id || c.mp_order_id)
    if (porMP && !o.yaDevuelta) await reintegrarMP({ paymentId: c!.mp_order_id ? null : c!.mp_payment_id, orderId: c!.mp_order_id, monto: s.monto })
    const forma = porMP ? c!.forma_pago : 'efectivo'
    await ejecutarScript(db, [
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en, cita_id)
       VALUES (${fechaSql(ahora)}, ${-entero(s.monto, 'seña')}, ${textoSql(forma)}, ${textoSql(`Devolución de seña · ${etiquetaTurno(t)}`)}, ${enteroONull(u?.id ?? null, 'empleado')}, ${fechaSql(ahora)}, ${entero(t.id, 'turno')});`,
      // Sale de la cuenta del medio (o de la caja): resta en "Señas devueltas".
      `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
       SELECT c.fecha, COALESCE(${porMP && forma === 'transferencia' ? `(SELECT id FROM cuentas WHERE tipo = 'mercadopago' AND activa = 1 ORDER BY orden, id LIMIT 1), ` : ''}m.cuenta_id, (SELECT id FROM cuentas WHERE tipo = 'efectivo' ORDER BY activa DESC, orden, id LIMIT 1)),
              'egreso', -c.monto, 0, 'cobro', c.id, 'Señas devueltas', c.concepto, c.empleado_id, ${fechaSql(ahora)}
       FROM cobros_caja c LEFT JOIN medios_pago m ON m.forma_pago = c.forma_pago WHERE c.id = last_insert_rowid();`,
      `UPDATE senas_turno SET estado = 'devuelta', resuelta_en = ${fechaSql(ahora)} WHERE id = ${sid};`,
    ])
  }
  const txt = { devolver: 'Devolvió la seña', saldo: 'Pasó la seña a saldo a favor', retener: 'Retuvo la seña' }[destino]
  await registrarActividad({ modulo: 'Agenda', accion: txt, detalle: `${formatearPesos(s.monto)} · ${etiquetaTurno(t)}`, entidadTipo: 'cita', entidadId: t.id })
  sincronizarPronto()
}

/** Cancelar el turno (con motivo) y decidir la seña. Una seña sin pagar se descarta. */
export async function cancelarTurno(t: Turno, motivo: string, destino: DestinoSena | null, devolverEn: 'efectivo' | 'mp' = 'efectivo'): Promise<void> {
  if (t.sena?.estado === 'pagada' && destino) await resolverSena(t, destino, devolverEn)
  const db = await getDb()
  await db.execute(`UPDATE senas_turno SET estado = 'vencida' WHERE cita_id = ? AND estado IN ('pendiente', 'esperando')`, [t.id])
  await cambiarEstado(t, 'cancelado', motivo.trim() || 'Sin motivo')
}

/** No vino: por defecto la seña se retiene (se puede pasar a saldo a favor). */
export async function marcarNoVino(t: Turno, destino: 'retener' | 'saldo' = 'retener'): Promise<void> {
  if (t.sena?.estado === 'pagada') await resolverSena(t, destino)
  await cambiarEstado(t, 'no_vino', 'No vino')
}

/** Regla de las 24 h: ¿avisó con menos de 24 h? (para sugerir retener). */
export const avisoTarde = (t: Pick<Turno, 'inicio'>) => new Date(t.inicio).getTime() - Date.now() < 24 * 3600000

// ── Para Inicio y la Lista ────────────────────────────────────────────────────

/** Señas pedidas y no pagadas de los turnos que vienen (y las vencidas). */
export async function senasPendientes(): Promise<{ pendientes: number; vencidas: number }> {
  const db = await getDb()
  const hoy = local(new Date()).slice(0, 10)
  const f = await db.select<{ estado: string; vence_en: string | null }[]>(
    `SELECT s.estado, s.vence_en FROM senas_turno s JOIN citas c ON c.id = s.cita_id
      WHERE s.estado IN ('pendiente', 'esperando', 'vencida') AND substr(c.fecha_inicio, 1, 10) >= ? AND COALESCE(c.estado, 'reservado') NOT IN ('cancelado', 'no_vino', 'cobrado')
        AND ${sqlTurnosDelLocal(await localVisto('inicio'), 'c')}`, [hoy])
  const ahora = Date.now()
  const vencidas = f.filter(x => x.estado === 'vencida' || (x.estado === 'esperando' && x.vence_en && Date.parse(x.vence_en) < ahora)).length
  return { pendientes: f.length, vencidas }
}
