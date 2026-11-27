// GET ?code&state (Mercado Pago redirige acá después de que el dueño autoriza).
// Canjea el código por los tokens, los guarda cifrados y deja lista una sucursal y una caja
// (store/POS) para los QR. Responde una página simple: "Listo, volvé a Velora".
import { clienteServicio } from '../_shared/licencias.ts'
import { ErrorApiMP, REDIRECCION, cifrar, mpFetch, pedirTokens, verificarEstado } from '../_shared/mp.ts'

const pagina = (titulo: string, texto: string, ok: boolean) => new Response(
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title></head>
  <body style="font-family:system-ui,sans-serif;background:#EFEDE8;color:#1A1915;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
  <main style="background:#fff;border:1px solid #E3E0D9;border-radius:16px;padding:32px;max-width:420px;text-align:center">
  <div style="font-size:40px">${ok ? '✓' : '!'}</div><h1 style="font-size:20px;margin:8px 0">${titulo}</h1><p style="color:#55524B;line-height:1.5">${texto}</p></main></body></html>`,
  { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } })

Deno.serve(async req => {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state') ?? ''
  if (!code) return pagina('No se conectó', 'Mercado Pago no mandó la autorización. Volvé a Velora y probá de nuevo.', false)
  const licenciaId = await verificarEstado(state)
  if (!licenciaId) return pagina('El enlace venció', 'Volvé a Velora y tocá «Conectar Mercado Pago» otra vez.', false)
  const db = clienteServicio()
  try {
    const t = await pedirTokens({ grant_type: 'authorization_code', code, redirect_uri: REDIRECCION })
    const uid = String(t.user_id)
    let yo: any = null
    try { yo = await mpFetch(t.access_token, '/users/me') } catch (e) { console.error('users/me', e) }

    const fila = {
      licencia_id: licenciaId, mp_user_id: uid, nickname: yo?.nickname ?? null, email: yo?.email ?? null,
      access_token_cif: await cifrar(t.access_token), refresh_token_cif: t.refresh_token ? await cifrar(t.refresh_token) : null,
      expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
      conectado_en: new Date().toISOString(), actualizado_en: new Date().toISOString(),
    }
    const { error } = await db.from('mp_cuentas').upsert(fila, { onConflict: 'licencia_id' })
    if (error) throw error

    // Sucursal y caja para los QR: se reusan si ya existen (reconectar no duplica).
    const externo = `VELORA${licenciaId}`
    let storeId: string | null = null
    try {
      const s = await mpFetch<any>(t.access_token, `/users/${uid}/stores/search?external_id=${externo}`)
      storeId = s?.results?.[0]?.id ? String(s.results[0].id) : null
    } catch (e) { console.error('buscar sucursal', e) }
    if (!storeId) {
      const nueva = await mpFetch<any>(t.access_token, `/users/${uid}/stores`, {
        method: 'POST',
        body: JSON.stringify({
          name: 'Velora', external_id: externo,
          // Dirección de referencia: el dueño puede corregirla en Mercado Pago (Tu negocio → Sucursales).
          location: { street_number: '0', street_name: 'Sin dirección', city_name: 'Buenos Aires', state_name: 'Capital Federal', latitude: -34.6037, longitude: -58.3816, reference: 'Cargada por Velora' },
        }),
      })
      storeId = String(nueva.id)
    }
    const externoPos = `${externo}CAJA1`
    let posId: string | null = null
    try {
      const p = await mpFetch<any>(t.access_token, `/pos?external_id=${externoPos}`)
      posId = p?.results?.[0]?.id ? String(p.results[0].id) : null
    } catch (e) { console.error('buscar caja', e) }
    if (!posId) {
      try {
        const p = await mpFetch<any>(t.access_token, '/pos', {
          method: 'POST', idempotencia: crypto.randomUUID(),
          body: JSON.stringify({ name: 'Caja 1', store_id: Number(storeId), external_store_id: externo, external_id: externoPos, fixed_amount: true, category: 621102 }),
        })
        posId = String(p.id)
      } catch (e) {
        // Formato nuevo (v2) si el anterior no lo acepta.
        if (!(e instanceof ErrorApiMP)) throw e
        const p = await mpFetch<any>(t.access_token, '/v2/pos', {
          method: 'POST', idempotencia: crypto.randomUUID(),
          body: JSON.stringify({ name: 'Caja 1', store_id: Number(storeId), external_id: externoPos, config: { qr: { operating_mode: 'pdv' } } }),
        })
        posId = String(p.id)
      }
    }
    const { error: e2 } = await db.from('mp_cuentas').update({ store_id: storeId, pos_id: posId, external_pos_id: externoPos }).eq('licencia_id', licenciaId)
    if (e2) throw e2
    return pagina('Mercado Pago conectado', `Listo${yo?.nickname ? `, ${yo.nickname}` : ''}. Ya podés cerrar esta ventana y volver a Velora.`, true)
  } catch (e) {
    console.error('oauth', e instanceof ErrorApiMP ? JSON.stringify(e.cuerpo) : e)
    return pagina('No se pudo conectar', 'Hubo un problema con Mercado Pago. Volvé a Velora y probá de nuevo; si sigue, escribinos.', false)
  }
})
