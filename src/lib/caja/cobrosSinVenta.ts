import { conCaja } from '../numeracion'
import { create } from 'zustand'
import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { formatearPesos } from '../dinero'
import { useSessionStore } from '../../store/sessionStore'
import { usePosStore } from '../../store/posStore'
import { useCajaStore } from '../../store/cajaStore'
import { cobrarDeuda } from '../finanzas/deudas'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlAjusteCobroMP, sqlMovimientoDeCobro, textoSql } from '../finanzas/sql'
import { retomarVenta } from '../ventasEnEspera'
import { cobrosSinVenta, mpDisponible, reclamarCobro, refVenta, type CobroSinVenta } from '../mercadopago'

// Cobros de Mercado Pago sin venta (desde 3.2.0): plata que entró a Mercado Pago fuera del momento
// del cobro (una transferencia que nadie esperó, un QR pagado tarde). En el cierre de caja y con un
// aviso en Caja, cada uno se asigna a una venta (en espera o a cobrar), se registra como cobro
// suelto o se ignora con motivo (queda en el Historial de actividad). Cada cobro se toma una sola
// vez en Mercado Pago, aunque haya otra PC con la misma cuenta.

export const etiquetaMedio = (c: Pick<CobroSinVenta, 'medio'>) => (c.medio === 'qr' ? 'QR de Mercado Pago' : 'Transferencia al alias')
export const horaCobro = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
const formaDe = (c: CobroSinVenta) => (c.medio === 'qr' ? 'qr' : 'transferencia') as 'qr' | 'transferencia'
const resumen = (c: CobroSinVenta) => `${formatearPesos(c.monto)} · ${etiquetaMedio(c)} · ${horaCobro(c.fecha)}${c.paymentId ? ` · operación ${c.paymentId}` : ''}`

interface SinVentaStore {
  cobros: CobroSinVenta[]
  /** null: todavía no se consultó (o no hay Mercado Pago). */
  revisado: string | null
  error: string | null
  cargando: boolean
  cargar: () => Promise<void>
  quitar: (c: CobroSinVenta) => void
}

export const useSinVentaStore = create<SinVentaStore>((set, get) => ({
  cobros: [], revisado: null, error: null, cargando: false,
  cargar: async () => {
    if (!mpDisponible() || get().cargando) return
    set({ cargando: true })
    try { set({ cobros: await cobrosSinVenta(), revisado: new Date().toISOString(), error: null }) }
    catch (e) { set({ error: e instanceof Error ? e.message : 'No se pudo consultar Mercado Pago' }) }
    finally { set({ cargando: false }) }
  },
  quitar: (c) => set(s => ({ cobros: s.cobros.filter(x => x !== c) })),
}))

const despues = async (c: CobroSinVenta) => {
  useSinVentaStore.getState().quitar(c)
  await useCajaStore.getState().cargarCajaHoy()
}

/** Cobro suelto: entra a la caja del día con su concepto (verificado con Mercado Pago). */
export async function registrarSuelto(c: CobroSinVenta, concepto: string): Promise<void> {
  exigirEditar('caja-diaria')
  const texto = concepto.trim()
  if (!texto) throw new Error('Escribí el concepto del cobro.')
  const r = await reclamarCobro(c, refVenta('SUE'), 'suelto', texto)
  const forma = formaDe(c)
  const ahora = new Date().toISOString()
  const empleado = useSessionStore.getState().usuario?.id ?? null
  const db = await getDb()
  await ejecutarScript(db, [
    `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en, mp_payment_id, mp_order_id, mp_verificado)
       VALUES (${fechaSql(ahora)}, ${entero(r.monto, 'monto')}, ${textoSql(forma)}, ${textoSql(texto.slice(0, 200))}, ${enteroONull(empleado, 'empleado')}, ${fechaSql(ahora)},
               ${textoSql(r.paymentId)}, ${textoSql(r.orderId)}, 1);`,
    sqlMovimientoDeCobro('last_insert_rowid()', ahora),
    ...sqlAjusteCobroMP(forma, r.comision),
  ])
  await registrarActividad({ modulo: 'Caja', accion: 'Registró un cobro de Mercado Pago sin venta', detalle: `${texto} · ${resumen(c)}` })
  await despues(c)
}

/** Ignorar: no era del local (por ejemplo, plata personal). Queda en el Historial de actividad. */
export async function ignorarCobro(c: CobroSinVenta, motivo: string): Promise<void> {
  exigirEditar('caja-diaria')
  const texto = motivo.trim()
  if (!texto) throw new Error('Escribí el motivo.')
  await reclamarCobro(c, refVenta('IGN'), 'ignorado', texto)
  await registrarActividad({ modulo: 'Caja', accion: 'Ignoró un cobro de Mercado Pago sin venta', detalle: `${resumen(c)} · motivo: ${texto}` })
  await despues(c)
}

/** Asignar a una cuenta a cobrar (presupuesto, OT o deuda): el cobro paga la deuda. */
export async function asignarADeuda(c: CobroSinVenta, porCobrar: { id: number; saldo: number; clienteNombre: string }): Promise<void> {
  exigirEditar('caja-diaria')
  if (c.monto > porCobrar.saldo) throw new Error(`El cobro es mayor que lo que falta cobrar (${formatearPesos(porCobrar.saldo)}).`)
  const r = await reclamarCobro(c, refVenta('DEU'), 'venta')
  await cobrarDeuda(porCobrar.id, r.monto, formaDe(c), { paymentId: r.paymentId, orderId: r.orderId, comision: r.comision })
  await registrarActividad({ modulo: 'Caja', accion: 'Asignó un cobro de Mercado Pago a una deuda', detalle: `${porCobrar.clienteNombre} · ${resumen(c)}` })
  await despues(c)
}

/**
 * Asignar a una venta en espera: se retoma en el Punto de venta (que tiene que estar vacío) y,
 * si el total coincide, se registra cobrada con este pago. Si no coincide, queda abierta en el
 * Punto de venta y el cobro sigue sin tomar.
 */
export async function asignarAEspera(c: CobroSinVenta, esperaId: number): Promise<void> {
  exigirEditar('punto-venta')
  exigirEditar('caja-diaria')
  if (usePosStore.getState().carrito.length > 0) throw new Error('En el Punto de venta hay una venta sin terminar: cobrala o ponela en espera antes de asignar.')
  await retomarVenta(esperaId)
  const pos = usePosStore.getState()
  pos.setFormaPago(formaDe(c))
  const aCobrar = usePosStore.getState().calcularACobrar()
  if (aCobrar !== c.monto) {
    throw new Error(`La venta quedó abierta en el Punto de venta: su total (${formatearPesos(aCobrar)}) no coincide con el cobro (${formatearPesos(c.monto)}).`)
  }
  const r = await reclamarCobro(c, refVenta(c.medio === 'qr' ? 'QR' : 'TRF'), 'venta')
  const venta = await usePosStore.getState().confirmarVenta({
    pagos: [{ forma: formaDe(c), monto: r.monto, mp: { paymentId: r.paymentId, orderId: r.orderId, comision: r.comision, verificado: true } }],
  })
  await registrarActividad({ modulo: 'Caja', accion: 'Asignó un cobro de Mercado Pago a una venta en espera', detalle: `${venta ? `Venta #${conCaja(venta.numero, 3)} · ` : ''}${resumen(c)}` })
  await despues(c)
}
