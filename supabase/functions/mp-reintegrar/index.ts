// POST { token, id_equipo, order_id?, payment_id?, monto (centavos) } → { ok, reintegrado }
// Devolución de un cobro con QR (por la orden) o de un pago (por el pago), total o parcial.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
import { aMonto, mpFetch } from '../_shared/mp.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const orderId = texto(cuerpo?.order_id, 64)
    const paymentId = texto(cuerpo?.payment_id, 40)
    const monto = Number(cuerpo?.monto)
    if ((!orderId && !paymentId) || !Number.isInteger(monto) || monto <= 0) return errorMP('datos_invalidos')
    let q = db.from('mp_cobros').select('id, monto, reintegrado, order_id, payment_id').eq('licencia_id', c.licenciaId)
    q = orderId ? q.eq('order_id', orderId) : q.eq('payment_id', paymentId!)
    const { data: fila, error } = await q.maybeSingle()
    if (error) throw error
    if (!fila) return errorMP('no_encontrado')
    if (fila.reintegrado + monto > fila.monto) return errorMP('datos_invalidos', { detalle: 'Es más de lo que se cobró' })
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    const total = fila.reintegrado === 0 && monto === fila.monto
    if (fila.order_id) {
      const o = await mpFetch<any>(cc.token, `/v1/orders/${encodeURIComponent(fila.order_id)}`)
      const pagoId = o?.transactions?.payments?.[0]?.id
      await mpFetch(cc.token, `/v1/orders/${encodeURIComponent(fila.order_id)}/refund`, {
        method: 'POST', idempotencia: crypto.randomUUID(),
        ...(total ? {} : { body: JSON.stringify({ transactions: [{ id: pagoId, amount: aMonto(monto) }] }) }),
      })
    } else {
      await mpFetch(cc.token, `/v1/payments/${fila.payment_id}/refunds`, {
        method: 'POST', idempotencia: crypto.randomUUID(), body: JSON.stringify(total ? {} : { amount: monto / 100 }),
      })
    }
    const reintegrado = fila.reintegrado + monto
    await db.from('mp_cobros').update({ reintegrado, ...(reintegrado >= fila.monto ? { estado: 'refunded' } : {}), actualizado: new Date().toISOString() }).eq('id', fila.id)
    return responder({ ok: true, reintegrado })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
