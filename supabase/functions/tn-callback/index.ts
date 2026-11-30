// GET ?code&state (Tiendanube redirige acá después de que el dueño instala la app).
// Canjea el código por el token (no vence: se pierde si desinstalan la app), lo guarda cifrado,
// lee el nombre de la tienda y registra los webhooks. Responde "Listo, volvé a Velora".
import { clienteServicio } from '../_shared/licencias.ts'
import { verificarEstado } from '../_shared/mp.ts'
import { pagina } from '../_shared/pagina.ts'
import { AGENTE_TN, URL_FUNCIONES, guardarCuenta } from '../_shared/conectores.ts'
import { TN_API, TN_EVENTOS_WEBHOOK } from '../_shared/conectores-core.ts'

Deno.serve(async req => {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const licenciaId = await verificarEstado(url.searchParams.get('state') ?? '')
  if (!code) return pagina('No se conectó', 'Tiendanube no mandó la autorización. Volvé a Velora y probá de nuevo.', false)
  if (!licenciaId) return pagina('El enlace venció', 'Volvé a Velora y tocá «Conectar Tiendanube» otra vez.', false)
  try {
    const r = await fetch('https://www.tiendanube.com/apps/authorize/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: Deno.env.get('TN_CLIENT_ID'), client_secret: Deno.env.get('TN_CLIENT_SECRET'), grant_type: 'authorization_code', code }),
    })
    const t = await r.json()
    if (!r.ok || !t?.access_token || !t?.user_id) throw new Error(`token: ${r.status} ${JSON.stringify(t)}`)
    const tienda = String(t.user_id)
    const h = { Authentication: `bearer ${t.access_token}`, 'User-Agent': AGENTE_TN, 'Content-Type': 'application/json' }
    let nombre: string | null = null, sitio: string | null = null
    try {
      const s = await (await fetch(`${TN_API}/${tienda}/store`, { headers: h })).json()
      nombre = s?.name?.es ?? (s?.name ? Object.values(s.name)[0] as string : null)
      sitio = s?.url_with_protocol ?? s?.original_domain ?? null
    } catch (e) { console.error('store', e) }
    await guardarCuenta(clienteServicio(), { licencia_id: licenciaId, tipo: 'tiendanube', cuenta_externa: tienda, nombre, url: sitio, access_token: t.access_token, scopes: t.scope ?? null })

    // Webhooks: los que falten, apuntando a tn-webhook.
    const destino = `${URL_FUNCIONES}/tn-webhook`
    try {
      const ya: any[] = await (await fetch(`${TN_API}/${tienda}/webhooks`, { headers: h })).json()
      for (const ev of TN_EVENTOS_WEBHOOK) {
        if ((Array.isArray(ya) ? ya : []).some(w => w?.event === ev && w?.url === destino)) continue
        const w = await fetch(`${TN_API}/${tienda}/webhooks`, { method: 'POST', headers: h, body: JSON.stringify({ event: ev, url: destino }) })
        if (!w.ok) console.error('webhook', ev, w.status, await w.text())
      }
    } catch (e) { console.error('webhooks', e) }
    return pagina('Tiendanube conectada', `Listo${nombre ? `, ${nombre}` : ''}. Volvé a Velora: va a leer tus productos y vincularlos. No se cambia nada en tu tienda hasta que confirmes.`, true)
  } catch (e) {
    console.error('oauth tiendanube', e)
    return pagina('No se pudo conectar', 'Hubo un problema con Tiendanube. Volvé a Velora y probá de nuevo; si sigue, escribinos.', false)
  }
})
