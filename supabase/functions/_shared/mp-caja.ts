// Sucursal y caja (store/POS) de Mercado Pago para los QR del comercio. Se crean una vez (o se
// reusan si ya existen) al conectar; si en ese momento fallaron, se vuelve a intentar al consultar
// la cuenta o al crear un QR.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { ErrorApiMP, mpFetch, type CuentaMP } from './mp.ts'

/** Deja la cuenta con sucursal y caja. Devuelve el external_id de la caja (para las órdenes QR). */
export async function asegurarCaja(db: SupabaseClient, cuenta: CuentaMP, token: string): Promise<string> {
  if (cuenta.external_pos_id && cuenta.pos_id) return cuenta.external_pos_id
  const uid = cuenta.mp_user_id
  const externo = `VELORA${cuenta.licencia_id}`
  let storeId: string | null = cuenta.store_id
  if (!storeId) {
    try {
      const s = await mpFetch<any>(token, `/users/${uid}/stores/search?external_id=${externo}`)
      storeId = s?.results?.[0]?.id ? String(s.results[0].id) : null
    } catch (e) {
      // 404 store_not_found: todavía no hay ninguna sucursal.
      if (!(e instanceof ErrorApiMP) || e.status !== 404) throw e
    }
  }
  if (!storeId) {
    const nueva = await mpFetch<any>(token, `/users/${uid}/stores`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Velora', external_id: externo,
        // Dirección de referencia (Mercado Pago exige un barrio válido): el dueño la puede corregir
        // en Mercado Pago → Tu negocio → Sucursales.
        location: {
          street_number: '1', street_name: 'Sin dirección', city_name: 'San Nicolás', state_name: 'Capital Federal',
          latitude: -34.6037, longitude: -58.3816, reference: 'Cargada por Velora',
        },
      }),
    })
    storeId = String(nueva.id)
  }
  const externoPos = `${externo}CAJA1`
  let posId: string | null = null
  try {
    const p = await mpFetch<any>(token, `/pos?external_id=${externoPos}`)
    posId = p?.results?.[0]?.id ? String(p.results[0].id) : null
  } catch (e) {
    if (!(e instanceof ErrorApiMP) || e.status !== 404) throw e
  }
  if (!posId) {
    try {
      const p = await mpFetch<any>(token, '/pos', {
        method: 'POST', idempotencia: crypto.randomUUID(),
        body: JSON.stringify({ name: 'Caja 1', store_id: Number(storeId), external_store_id: externo, external_id: externoPos, fixed_amount: true, category: 621102 }),
      })
      posId = String(p.id)
    } catch (e) {
      if (!(e instanceof ErrorApiMP)) throw e
      console.error('pos v1', JSON.stringify(e.cuerpo))
      if (e.status === 409) {
        // Ya existe (point_of_sale_exists): se busca de nuevo.
        const p = await mpFetch<any>(token, `/pos?external_id=${externoPos}`)
        posId = p?.results?.[0]?.id ? String(p.results[0].id) : null
      }
      if (!posId) {
        // Formato nuevo (v2) si el anterior no lo acepta.
        const p = await mpFetch<any>(token, '/v2/pos', {
          method: 'POST', idempotencia: crypto.randomUUID(),
          body: JSON.stringify({ name: 'Caja 1', store_id: String(storeId), external_id: externoPos, config: { qr: { operating_mode: 'pdv' } } }),
        })
        posId = String(p.id)
      }
    }
  }
  const { error } = await db.from('mp_cuentas').update({ store_id: storeId, pos_id: posId, external_pos_id: externoPos }).eq('id', cuenta.id)
  if (error) throw error
  return externoPos
}
