// POST { token, id_equipo, desde (ISO) } → { ok, transferencias: [{ payment_id, monto, fecha, payer_name, operation_type, payment_method_id, descripcion, comision }] }
// Pagos aprobados que entraron a la cuenta desde `desde` (transferencias al alias y dinero en
// cuenta), ordenados del más viejo al más nuevo, sin los que ya reclamó una venta.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
import { aCentavosMP, comisionDe, mpFetch, nombrePagador } from '../_shared/mp.ts'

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
    const q = new URLSearchParams({
      sort: 'date_created', criteria: 'asc', range: 'date_created',
      begin_date: new Date(Date.parse(desde) - 5000).toISOString(), end_date: new Date(Date.now() + 60_000).toISOString(),
      status: 'approved', limit: '50',
    })
    const r = await mpFetch<any>(cc.token, `/v1/payments/search?${q}`)
    const pagos = (r?.results ?? []).filter((p: any) =>
      ['account_fund', 'money_transfer'].includes(p?.operation_type) && String(p?.collector_id ?? cc.cuenta.mp_user_id) === cc.cuenta.mp_user_id)
    const ids = pagos.map((p: any) => String(p.id))
    const usados = new Set<string>()
    if (ids.length) {
      const { data, error } = await db.from('mp_cobros').select('payment_id').in('payment_id', ids)
      if (error) throw error
      for (const u of data ?? []) usados.add(String(u.payment_id))
    }
    return responder({ ok: true, transferencias: pagos.filter((p: any) => !usados.has(String(p.id))).map((p: any) => ({
      payment_id: String(p.id), monto: aCentavosMP(p.transaction_amount), fecha: p.date_approved ?? p.date_created,
      payer_name: nombrePagador(p), operation_type: p.operation_type, payment_method_id: p.payment_method_id ?? null,
      descripcion: p.description ?? null, comision: comisionDe(p),
    })) })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
