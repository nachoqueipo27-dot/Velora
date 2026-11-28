// POST { token, id_equipo, desde (ISO) } → { ok, transferencias: [{ payment_id, monto, fecha, payer_name, operation_type, payment_method_id, descripcion, comision }] }
// Pagos aprobados que entraron a la cuenta desde `desde` (transferencias al alias y dinero en
// cuenta), ordenados del más viejo al más nuevo, sin los que ya tomó una venta (o se ignoraron).
// payer_name: solo nombre y apellido, nunca el email ni el CUIL.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
import { transferenciasLibres } from '../_shared/mp-pagos.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const desde = texto(cuerpo?.desde, 40)
    if (!desde || Number.isNaN(Date.parse(desde))) return errorMP('datos_invalidos')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    return responder({ ok: true, transferencias: await transferenciasLibres(db, cc.cuenta, cc.token, desde) })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
