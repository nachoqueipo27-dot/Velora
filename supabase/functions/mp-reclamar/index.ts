// POST { token, id_equipo, payment_id, venta_ref } → { ok, payment_id, monto, payer_name, comision }
// Marca una transferencia como usada por una venta. Una sola vez: si ya se usó, error ya_usado.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
import { aCentavosMP, comisionDe, mpFetch, nombrePagador } from '../_shared/mp.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const paymentId = texto(cuerpo?.payment_id, 40)
    const ref = texto(cuerpo?.venta_ref, 64)
    if (!paymentId || !/^\d+$/.test(paymentId) || !ref) return errorMP('datos_invalidos')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    const p = await mpFetch<any>(cc.token, `/v1/payments/${paymentId}`)
    if (p?.status !== 'approved') return errorMP('no_encontrado', { detalle: 'El pago no está aprobado' })
    const monto = aCentavosMP(p.transaction_amount)
    const { error } = await db.from('mp_cobros').insert({
      licencia_id: c.licenciaId, tipo: 'transferencia', payment_id: paymentId, monto, estado: 'reclamado', venta_ref: ref,
      payer_name: nombrePagador(p), comision: comisionDe(p), operation_type: p.operation_type, payment_method_id: p.payment_method_id ?? null,
      aprobado: p.date_approved ?? new Date().toISOString(),
      detalle: {
        date_created: p.date_created ?? null, date_approved: p.date_approved ?? null, description: p.description ?? null,
        payer_identification: p.payer?.identification ?? null, payer_type: p.payer?.type ?? null,
        bank_transfer: p.point_of_interaction?.transaction_data?.bank_info ?? null, reclamado: new Date().toISOString(),
      },
    })
    if (error?.code === '23505') return errorMP('ya_usado')
    if (error) throw error
    return responder({ ok: true, payment_id: paymentId, monto, payer_name: nombrePagador(p), comision: comisionDe(p) })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
