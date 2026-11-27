// Leer una orden QR de Mercado Pago y dejarla al día en mp_cobros (lo usan mp-estado-qr y el
// webhook). Nunca se confía en el cuerpo del webhook: siempre se vuelve a consultar con el token.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { aCentavosMP, comisionDe, mpFetch, nombrePagador } from './mp.ts'

export interface EstadoOrden {
  order_id: string
  estado: string
  estado_detalle: string | null
  payment_id: string | null
  pagado: number
  payer_name: string | null
  comision: number | null
  payment_method_id: string | null
}

export async function actualizarOrden(db: SupabaseClient, token: string, orderId: string): Promise<EstadoOrden> {
  const o = await mpFetch<any>(token, `/v1/orders/${encodeURIComponent(orderId)}`)
  const pago = o?.transactions?.payments?.[0] ?? null
  let payerName: string | null = null
  let comision: number | null = null
  // El pago "clásico" (con comisión y pagador) suele venir como referencia del pago de la orden.
  const ref = pago?.reference?.id
  if (o?.status === 'processed' && ref && /^\d+$/.test(String(ref))) {
    try {
      const p = await mpFetch<any>(token, `/v1/payments/${ref}`)
      payerName = nombrePagador(p)
      comision = comisionDe(p)
    } catch (e) { console.error('pago de la orden', e) }
  }
  const estado: EstadoOrden = {
    order_id: orderId,
    estado: String(o?.status ?? 'desconocido'),
    estado_detalle: o?.status_detail ?? null,
    payment_id: ref ? String(ref) : pago?.id ? String(pago.id) : null,
    pagado: aCentavosMP(pago?.paid_amount ?? o?.total_paid_amount ?? 0),
    payer_name: payerName,
    comision,
    payment_method_id: pago?.payment_method?.id ?? null,
  }
  const { error } = await db.from('mp_cobros').update({
    estado: estado.estado, estado_detalle: estado.estado_detalle,
    ...(estado.payment_id ? { payment_id: estado.payment_id } : {}),
    ...(estado.payer_name ? { payer_name: estado.payer_name } : {}),
    ...(estado.comision !== null ? { comision: estado.comision } : {}),
    ...(estado.payment_method_id ? { payment_method_id: estado.payment_method_id } : {}),
    actualizado: new Date().toISOString(),
  }).eq('order_id', orderId)
  if (error) console.error('actualizar mp_cobros', error)
  if (estado.estado === 'processed') {
    await db.from('mp_cobros').update({ aprobado: new Date().toISOString() }).eq('order_id', orderId).is('aprobado', null)
  }
  return estado
}
