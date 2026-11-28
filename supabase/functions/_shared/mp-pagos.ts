// Transferencias que entraron a la cuenta del comercio y nadie tomó todavía (lo usan
// mp-transferencias, para cobrar en el punto de venta, y mp-sin-venta, para el cierre de caja).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { aCentavosMP, comisionDe, mpFetch, nombrePagador, type CuentaMP } from './mp.ts'

export const OPERACIONES_TRANSFERENCIA = ['account_fund', 'money_transfer']

export interface TransferenciaLibre {
  payment_id: string; monto: number; fecha: string; payer_name: string | null; operation_type: string
  payment_method_id: string | null; descripcion: string | null; comision: number
}

/** Pagos aprobados desde `desde` (transferencias al alias y dinero en cuenta), del más viejo al más
 *  nuevo, sin los que ya están en mp_cobros (tomados por una venta, sueltos o ignorados). */
export async function transferenciasLibres(db: SupabaseClient, cuenta: CuentaMP, token: string, desde: string, paginas = 1): Promise<TransferenciaLibre[]> {
  const pagos: any[] = []
  for (let pagina = 0; pagina < paginas; pagina++) {
    const q = new URLSearchParams({
      sort: 'date_created', criteria: 'asc', range: 'date_created',
      begin_date: new Date(Date.parse(desde) - 5000).toISOString(), end_date: new Date(Date.now() + 60_000).toISOString(),
      status: 'approved', limit: '100', offset: String(pagina * 100),
    })
    const r = await mpFetch<any>(token, `/v1/payments/search?${q}`)
    const lote = r?.results ?? []
    pagos.push(...lote)
    if (lote.length < 100) break
  }
  const propios = pagos.filter((p: any) =>
    OPERACIONES_TRANSFERENCIA.includes(p?.operation_type) && String(p?.collector_id ?? cuenta.mp_user_id) === cuenta.mp_user_id)
  const ids = propios.map((p: any) => String(p.id))
  const usados = new Set<string>()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from('mp_cobros').select('payment_id').in('payment_id', ids.slice(i, i + 100))
    if (error) throw error
    for (const u of data ?? []) usados.add(String(u.payment_id))
  }
  return propios.filter((p: any) => !usados.has(String(p.id))).map((p: any) => ({
    payment_id: String(p.id), monto: aCentavosMP(p.transaction_amount), fecha: p.date_approved ?? p.date_created,
    payer_name: nombrePagador(p), operation_type: p.operation_type, payment_method_id: p.payment_method_id ?? null,
    descripcion: p.description ?? null, comision: comisionDe(p),
  }))
}
