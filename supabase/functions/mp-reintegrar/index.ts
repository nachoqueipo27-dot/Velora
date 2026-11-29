// POST { token, id_equipo, order_id?, payment_id?, monto (centavos) } → { ok, reintegrado }
// Devolución de un cobro con QR (por la orden) o de un pago (por el pago), total o parcial.
// Multi-local (3.9.0): solo una caja del mismo local que el cobro; desde otro local, con el DNI y el
// PIN del dueño (dni, pin). Con 1 PC, como siempre.
import { clienteServicio, ipDe, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, pcDelComercio, verificarComercio } from '../_shared/mp.ts'
import { verificarPinDueno, type Equipo } from '../_shared/equipo.ts'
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
    let q = db.from('mp_cobros').select('id, monto, reintegrado, order_id, payment_id, dispositivo_id').eq('licencia_id', c.licenciaId)
    q = orderId ? q.eq('order_id', orderId) : q.eq('payment_id', paymentId!)
    const { data: fila, error } = await q.maybeSingle()
    if (error) throw error
    if (!fila) return errorMP('no_encontrado')
    if (fila.reintegrado + monto > fila.monto) return errorMP('datos_invalidos', { detalle: 'Es más de lo que se cobró' })
    const pc = await pcDelComercio(db, c)
    if (pc.multilocal && fila.dispositivo_id && fila.dispositivo_id !== pc.dispositivoId) {
      const { data: origen } = await db.from('dispositivos').select('local_id').eq('id', fila.dispositivo_id).maybeSingle()
      if (origen?.local_id && origen.local_id !== pc.localId) {
        // Otro local: solo el dueño, con su PIN (lo verifica el servidor).
        const rechazo = await verificarPinDueno(db, { licenciaId: c.licenciaId, idEquipo: c.idEquipo } as Equipo, cuerpo?.dni, cuerpo?.pin, ipDe(req))
        if (rechazo) return rechazo
      }
    }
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
