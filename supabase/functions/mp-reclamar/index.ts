// POST { token, id_equipo, payment_id | order_id, venta_ref, uso?, motivo?, confirmado? } → { ok, payment_id, order_id, monto, payer_name, comision }
// Toma un cobro de Mercado Pago, una sola vez (si ya se tomó, error ya_usado):
//  - payment_id: una transferencia al alias (la que espera el punto de venta o una sin venta).
//  - order_id: un QR de Velora pagado sin nadie esperando (cobro sin venta, desde 3.2.0).
// uso: 'venta' (por defecto: una venta o una deuda), 'suelto' (cobro suelto con concepto) o
// 'ignorado' (con motivo). Del pagador se guarda solo lo necesario para conciliar: nombre, CUIL
// enmascarado y banco; nunca el email.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, pcDelComercio, verificarComercio } from '../_shared/mp.ts'
import { decidirReclamo, type Espera } from '../_shared/esperas.ts'
import { aCentavosMP, comisionDe, cuilEnmascarado, mpFetch, nombrePagador } from '../_shared/mp.ts'
import { actualizarOrden } from '../_shared/mp-ordenes.ts'

const USOS = ['venta', 'suelto', 'ignorado']

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const paymentId = texto(cuerpo?.payment_id, 40)
    const orderId = texto(cuerpo?.order_id, 64)
    const ref = texto(cuerpo?.venta_ref, 64)
    const uso = texto(cuerpo?.uso, 10) ?? 'venta'
    const motivo = texto(cuerpo?.motivo, 200)
    if ((!paymentId && !orderId) || (paymentId && !/^\d+$/.test(paymentId)) || !ref || !USOS.includes(uso)) return errorMP('datos_invalidos')
    if (uso !== 'venta' && !motivo) return errorMP('datos_invalidos')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    // Multi-local (3.8.0): el cobro queda asignado a la caja que lo toma.
    const pc = await pcDelComercio(db, c)
    const deCaja = pc.multilocal ? { dispositivo_id: pc.dispositivoId } : {}

    // QR de Velora: se marca la fila de la orden (si nadie la tomó y está pagada).
    if (!paymentId && orderId) {
      const { data: fila, error } = await db.from('mp_cobros').select('id, uso, monto').eq('order_id', orderId).eq('licencia_id', c.licenciaId).maybeSingle()
      if (error) throw error
      if (!fila) return errorMP('no_encontrado')
      if (fila.uso) return errorMP('ya_usado')
      const o = await actualizarOrden(db, cc.token, orderId)
      if (o.estado !== 'processed') return errorMP('no_encontrado', { detalle: 'El QR no está pagado' })
      const { data: tomada, error: e2 } = await db.from('mp_cobros').update({ uso, motivo, venta_ref: ref, actualizado: new Date().toISOString(), ...deCaja })
        .eq('id', fila.id).is('uso', null).select('id')
      if (e2) throw e2
      if (!tomada?.length) return errorMP('ya_usado')
      return responder({ ok: true, payment_id: o.payment_id, order_id: orderId, monto: o.pagado || fila.monto, payer_name: o.payer_name, comision: o.comision ?? 0 })
    }

    const p = await mpFetch<any>(cc.token, `/v1/payments/${paymentId}`)
    if (p?.status !== 'approved') return errorMP('no_encontrado', { detalle: 'El pago no está aprobado' })
    const monto = aCentavosMP(p.transaction_amount)
    // Multi-local: el pago va a la espera abierta más antigua con el mismo monto exacto. Si es de
    // otra caja, esta lo toma solo si la persona lo confirmó (confirmado: true).
    let espera: Espera | null = null
    if (pc.multilocal && uso === 'venta') {
      const { data: esperas, error: ee } = await db.from('mp_esperas').select('*').eq('licencia_id', c.licenciaId).eq('estado', 'abierta').eq('monto', monto)
      if (ee) throw ee
      const d = decidirReclamo((esperas ?? []) as Espera[], pc.dispositivoId, monto, Date.now(), cuerpo?.confirmado === true)
      if (d.tipo === 'confirmar') return errorMP('otra_caja')
      espera = d.espera
    }
    const { error } = await db.from('mp_cobros').insert({ ...deCaja,
      licencia_id: c.licenciaId, tipo: 'transferencia', payment_id: paymentId, monto, estado: 'reclamado', venta_ref: ref, uso, motivo,
      payer_name: nombrePagador(p), comision: comisionDe(p), operation_type: p.operation_type, payment_method_id: p.payment_method_id ?? null,
      aprobado: p.date_approved ?? new Date().toISOString(),
      detalle: {
        date_created: p.date_created ?? null, date_approved: p.date_approved ?? null, description: p.description ?? null,
        cuil: cuilEnmascarado(p), payer_type: p.payer?.type ?? null,
        banco: p.point_of_interaction?.transaction_data?.bank_info?.payer?.long_name ?? null, reclamado: new Date().toISOString(),
      },
    })
    if (error?.code === '23505') return errorMP('ya_usado')
    if (error) throw error
    if (espera) {
      const { error: e4 } = await db.from('mp_esperas').update({ estado: 'asignada', payment_id: paymentId, cerrado: new Date().toISOString() }).eq('id', espera.id).eq('estado', 'abierta')
      if (e4) console.error('espera', e4)
    }
    return responder({ ok: true, payment_id: paymentId, order_id: null, monto, payer_name: nombrePagador(p), comision: comisionDe(p) })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
