// GET ?code&state (Mercado Libre redirige acá después de que el dueño autoriza).
// Canjea el código por los tokens (el access vence a las 6 h; el refresh lo renueva desde acá) y
// los guarda cifrados. Las notificaciones (orders_v2 e items) se configuran en la app de developers.
import { clienteServicio } from '../_shared/licencias.ts'
import { verificarEstado } from '../_shared/mp.ts'
import { pagina } from '../_shared/pagina.ts'
import { REDIRECCION_ML, guardarCuenta, tokensML } from '../_shared/conectores.ts'
import { ML_API } from '../_shared/conectores-core.ts'

Deno.serve(async req => {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const licenciaId = await verificarEstado(url.searchParams.get('state') ?? '')
  if (!code) return pagina('No se conectó', 'Mercado Libre no mandó la autorización. Volvé a Velora y probá de nuevo.', false)
  if (!licenciaId) return pagina('El enlace venció', 'Volvé a Velora y tocá «Conectar Mercado Libre» otra vez.', false)
  try {
    const t = await tokensML({ grant_type: 'authorization_code', code, redirect_uri: REDIRECCION_ML })
    if (!t.user_id) throw new Error('sin user_id')
    let yo: any = null
    try { yo = await (await fetch(`${ML_API}/users/me`, { headers: { Authorization: `Bearer ${t.access_token}` } })).json() } catch (e) { console.error('users/me', e) }
    await guardarCuenta(clienteServicio(), {
      licencia_id: licenciaId, tipo: 'mercadolibre', cuenta_externa: String(t.user_id), nombre: yo?.nickname ?? null, url: yo?.permalink ?? null,
      access_token: t.access_token, refresh_token: t.refresh_token ?? null, expires_in: t.expires_in ?? null,
    })
    return pagina('Mercado Libre conectado', `Listo${yo?.nickname ? `, ${yo.nickname}` : ''}. Volvé a Velora: va a leer tus publicaciones y vincularlas. No se cambia nada en Mercado Libre hasta que confirmes.`, true)
  } catch (e) {
    console.error('oauth mercado libre', e)
    return pagina('No se pudo conectar', 'Hubo un problema con Mercado Libre. Volvé a Velora y probá de nuevo; si sigue, escribinos.', false)
  }
})
