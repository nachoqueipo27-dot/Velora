// POST { token, id_equipo, accion: 'crear', monto (centavos), ref, descripcion?, vence_min? } → { ok, preferencia_id, link, vence }
// POST { token, id_equipo, accion: 'estado', ref } → { ok, pagado, payment_id?, monto?, comision?, payer_name?, vencido? }
// Link de pago de Mercado Pago (Checkout) para la seña de un turno (39b), con la cuenta del
// comercio (la de OAuth). 'estado' toma el pago una sola vez: la primera consulta que lo encuentra
// lo marca usado para esa referencia; ninguna otra referencia lo puede usar.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, URL_FUNCIONES, aMonto, cuentaConToken, errorMP, mpFetch, pcDelComercio, verificarComercio } from '../_shared/mp.ts'
import { pagoAprobado, referenciaLink } from '../_shared/mp-links.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const accion = texto(cuerpo?.accion, 10) ?? 'crear'
    const ref = (texto(cuerpo?.ref, 64) ?? '').replace(/[^A-Za-z0-9_-]/g, '')
    if (!ref || !['crear', 'estado'].includes(accion)) return errorMP('datos_invalidos')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    const pc = await pcDelComercio(db, c)
    const deCaja = pc.multilocal ? { dispositivo_id: pc.dispositivoId } : {}

    if (accion === 'crear') {
      const monto = Number(cuerpo?.monto)
      const venceMin = Math.min(72 * 60, Math.max(15, Number(cuerpo?.vence_min) || 120))
      if (!Number.isInteger(monto) || monto < 100) return errorMP('datos_invalidos')
      const vence = new Date(Date.now() + venceMin * 60_000).toISOString()
      const pref = await mpFetch<any>(cc.token, '/checkout/preferences', {
        method: 'POST', idempotencia: crypto.randomUUID(),
        body: JSON.stringify({
          items: [{ id: ref, title: texto(cuerpo?.descripcion, 120) ?? 'Seña del turno', quantity: 1, unit_price: Number(aMonto(monto)), currency_id: 'ARS' }],
          external_reference: referenciaLink(ref),
          expires: true, expiration_date_from: new Date().toISOString(), expiration_date_to: vence,
          notification_url: `${URL_FUNCIONES}/mp-webhook?source_news=webhooks`,
          payment_methods: { installments: 1 },
        }),
      })
      const link = pref?.init_point ?? null
      if (!pref?.id || !link) return errorMP('mp_error', { detalle: 'La preferencia no trajo el link' })
      const { error } = await db.from('mp_cobros').insert({
        licencia_id: c.licenciaId, tipo: 'link', preferencia_id: String(pref.id), monto, estado: 'created', venta_ref: ref, vence, ...deCaja,
      })
      if (error) throw error
      return responder({ ok: true, preferencia_id: String(pref.id), link, vence })
    }

    // estado: la fila del link de esta referencia (la última).
    const { data: fila, error } = await db.from('mp_cobros').select('id, uso, monto, payment_id, comision, payer_name, vence')
      .eq('licencia_id', c.licenciaId).eq('tipo', 'link').eq('venta_ref', ref).order('id', { ascending: false }).limit(1).maybeSingle()
    if (error) throw error
    if (!fila) return errorMP('no_encontrado')
    if (fila.uso && fila.payment_id) {
      // Ya lo tomó esta misma referencia (una consulta repetida): se devuelve igual.
      return responder({ ok: true, pagado: true, ya_tomado: true, payment_id: fila.payment_id, monto: Number(fila.monto), comision: Number(fila.comision ?? 0), payer_name: fila.payer_name })
    }
    const p = await pagoAprobado(cc.token, ref)
    if (!p) return responder({ ok: true, pagado: false, vencido: fila.vence ? Date.parse(fila.vence) < Date.now() : false })
    // Cada pago se usa una sola vez: si otro cobro ya lo tiene, no vale.
    const { data: otro } = await db.from('mp_cobros').select('id').eq('payment_id', p.payment_id).neq('id', fila.id).maybeSingle()
    if (otro) return errorMP('ya_usado')
    const { data: tomada, error: e2 } = await db.from('mp_cobros').update({
      uso: 'venta', estado: 'processed', payment_id: p.payment_id, comision: p.comision, payer_name: p.payer_name,
      aprobado: p.aprobado ?? new Date().toISOString(), actualizado: new Date().toISOString(), ...deCaja,
    }).eq('id', fila.id).is('uso', null).select('id')
    if (e2) throw e2
    if (!tomada?.length) return errorMP('ya_usado')
    return responder({ ok: true, pagado: true, payment_id: p.payment_id, monto: p.monto, comision: p.comision, payer_name: p.payer_name })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
