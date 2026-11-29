// Links de pago de las señas (39b): una preferencia de Checkout por seña, con la referencia del
// turno (external_reference 'sena-<ref>'). El pago se detecta con el webhook (type=payment) o
// consultando los pagos de la referencia; la fila de mp_cobros guarda el pago una sola vez.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { aCentavosMP, comisionDe, mpFetch, nombrePagador } from './mp.ts'

export const referenciaLink = (ref: string) => `sena-${ref}`

export interface PagoLink { payment_id: string; monto: number; comision: number; payer_name: string | null; aprobado: string | null }

/** El pago aprobado de la preferencia (o null), buscado por su referencia. */
export async function pagoAprobado(token: string, ref: string): Promise<PagoLink | null> {
  const q = new URLSearchParams({ external_reference: referenciaLink(ref), status: 'approved', sort: 'date_created', criteria: 'asc', limit: '10' })
  const r = await mpFetch<any>(token, `/v1/payments/search?${q}`)
  const p = (r?.results ?? []).find((x: any) => x?.status === 'approved')
  return p ? { payment_id: String(p.id), monto: aCentavosMP(p.transaction_amount), comision: comisionDe(p), payer_name: nombrePagador(p), aprobado: p.date_approved ?? null } : null
}

/** Webhook type=payment: si es el pago de un link de seña, lo deja anotado en su fila (sin tomarlo). */
export async function anotarPagoDeLink(db: SupabaseClient, token: string, paymentId: string): Promise<void> {
  const p = await mpFetch<any>(token, `/v1/payments/${encodeURIComponent(paymentId)}`)
  const ext = String(p?.external_reference ?? '')
  if (!ext.startsWith('sena-') || p?.status !== 'approved') return
  await db.from('mp_cobros').update({
    estado: 'processed', payment_id: String(p.id), payer_name: nombrePagador(p), comision: comisionDe(p),
    payment_method_id: p.payment_method_id ?? null, operation_type: p.operation_type ?? null,
    aprobado: p.date_approved ?? new Date().toISOString(), actualizado: new Date().toISOString(),
  }).eq('tipo', 'link').eq('venta_ref', ext.slice(5)).is('payment_id', null)
}
