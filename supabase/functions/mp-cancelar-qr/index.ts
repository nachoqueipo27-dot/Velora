// POST { token, id_equipo, order_id } → { ok, estado }
// Cancela la orden (solo si sigue sin pagar). Si ya se pagó, devuelve el estado real (processed).
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
import { mpFetch } from '../_shared/mp.ts'
import { actualizarOrden } from '../_shared/mp-ordenes.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const orderId = texto(cuerpo?.order_id, 64)
    if (!orderId) return errorMP('datos_invalidos')
    const { data: fila, error } = await db.from('mp_cobros').select('id').eq('order_id', orderId).eq('licencia_id', c.licenciaId).maybeSingle()
    if (error) throw error
    if (!fila) return errorMP('no_encontrado')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    try {
      await mpFetch(cc.token, `/v1/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST', idempotencia: crypto.randomUUID() })
    } catch (e) {
      // 409: ya no está en "created" (se pagó, venció o ya se canceló): se informa el estado real.
      if (!(e instanceof ErrorApiMP) || e.status !== 409) throw e
    }
    return responder({ ok: true, ...(await actualizarOrden(db, cc.token, orderId)) })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
