// POST { token, id_equipo, monto (centavos), venta_ref, descripcion? } → { ok, order_id, qr_data, vence }
// Orden QR dinámica por el monto exacto (Orders API), vence en 15 minutos.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, pcDelComercio, verificarComercio } from '../_shared/mp.ts'
import { aMonto, mpFetch } from '../_shared/mp.ts'
import { SinSucursal, asegurarCaja } from '../_shared/mp-caja.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const monto = Number(cuerpo?.monto)
    const ref = (texto(cuerpo?.venta_ref, 64) ?? '').replace(/[^A-Za-z0-9_-]/g, '')
    if (!Number.isInteger(monto) || monto < 100 || !ref) return errorMP('datos_invalidos')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    // Multi-local (3.8.0): cada PC crea las órdenes en su propia caja de Mercado Pago.
    const pc = await pcDelComercio(db, c)
    const externalPosId = await asegurarCaja(db, cc.cuenta, cc.token, undefined, pc)
    const vence = new Date(Date.now() + 15 * 60_000).toISOString()
    const o = await mpFetch<any>(cc.token, '/v1/orders', {
      method: 'POST', idempotencia: crypto.randomUUID(),
      body: JSON.stringify({
        type: 'qr', total_amount: aMonto(monto), description: (texto(cuerpo?.descripcion, 140) ?? 'Venta en el local'),
        external_reference: ref, expiration_time: 'PT15M',
        config: { qr: { external_pos_id: externalPosId, mode: 'dynamic' } },
        transactions: { payments: [{ amount: aMonto(monto) }] },
      }),
    })
    const qr = o?.type_response?.qr_data ?? null
    if (!o?.id || !qr) return errorMP('mp_error', { detalle: 'La orden no trajo el QR' })
    const { error } = await db.from('mp_cobros').insert({ licencia_id: c.licenciaId, tipo: 'qr', order_id: o.id, monto, estado: o.status ?? 'created', venta_ref: ref, ...(pc.multilocal ? { dispositivo_id: pc.dispositivoId } : {}) })
    if (error) throw error
    return responder({ ok: true, order_id: o.id, qr_data: qr, vence })
  } catch (e) {
    if (e instanceof SinSucursal) return errorMP('sin_sucursal')
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
