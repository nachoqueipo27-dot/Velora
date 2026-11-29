// POST (Mercado Pago) — notificaciones de órdenes (type=order) y pagos (type=payment).
// Valida x-signature (HMAC SHA-256 con MP_WEBHOOK_SECRET), guarda el evento crudo y responde 200
// enseguida. Después, en segundo plano, vuelve a consultar la orden con el token del comercio
// (no confía en el cuerpo) y deja mp_cobros al día.
import { clienteServicio } from '../_shared/licencias.ts'
import { aHex, cuentaConToken } from '../_shared/mp.ts'
import { actualizarOrden } from '../_shared/mp-ordenes.ts'
import { anotarPagoDeLink } from '../_shared/mp-links.ts'

async function firmaValida(req: Request, dataId: string): Promise<boolean> {
  const secreto = Deno.env.get('MP_WEBHOOK_SECRET')
  const firma = req.headers.get('x-signature') ?? ''
  const requestId = req.headers.get('x-request-id') ?? ''
  const partes = Object.fromEntries(firma.split(',').map(p => p.trim().split('=') as [string, string]))
  if (!secreto || !partes.ts || !partes.v1) return false
  // Plantilla de Mercado Pago: id:[data.id];request-id:[x-request-id];ts:[ts]; (data.id en minúsculas)
  const manifiesto = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${partes.ts};`
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return aHex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(manifiesto))) === partes.v1
}

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('ok')
  const url = new URL(req.url)
  let cuerpo: any = null
  try { cuerpo = await req.json() } catch { /* sin cuerpo */ }
  const tipo = String(url.searchParams.get('type') ?? cuerpo?.type ?? '')
  const dataId = String(url.searchParams.get('data.id') ?? cuerpo?.data?.id ?? '')
  const ok = dataId ? await firmaValida(req, dataId) : false
  const db = clienteServicio()
  const userId = cuerpo?.user_id != null ? String(cuerpo.user_id) : null
  await db.from('mp_eventos').insert({ tipo, accion: cuerpo?.action ?? null, data_id: dataId || null, mp_user_id: userId, firma_ok: ok, cuerpo })

  const procesar = async () => {
    if (!ok || !userId) return
    try {
      const cc = await cuentaConToken(db, { mpUserId: userId })
      if (!cc) return
      if (tipo === 'order') await actualizarOrden(db, cc.token, dataId)
      // 39b: el pago de un link de seña queda anotado enseguida (la PC lo toma al consultar).
      if (tipo === 'payment') await anotarPagoDeLink(db, cc.token, dataId)
    } catch (e) { console.error('webhook', e) }
  }
  // Responder rápido (Mercado Pago espera menos de 22 s); el resto sigue en segundo plano.
  const er = (globalThis as any).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(procesar())
  else await procesar()
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })
})
