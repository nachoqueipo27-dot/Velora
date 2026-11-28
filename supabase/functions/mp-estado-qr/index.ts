// POST { token, id_equipo, order_id } → { ok, estado, estado_detalle, payment_id, pagado, payer_name, comision }
// Respaldo del webhook: la app consulta cada 2 s mientras espera el pago.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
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
    const estado = await actualizarOrden(db, cc.token, orderId)
    // La PC que espera el QR registra la venta al ver el pago: el cobro queda tomado por una venta
    // (si el pago entra sin nadie esperando, queda en «Cobros de Mercado Pago sin venta»).
    if (estado.estado === 'processed') {
      const { error: e2 } = await db.from('mp_cobros').update({ uso: 'venta' }).eq('order_id', orderId).is('uso', null)
      if (e2) console.error('uso del cobro', e2)
    }
    return responder({ ok: true, ...estado })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
