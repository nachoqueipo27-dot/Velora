// POST { token, id_equipo } → { ok, url }
// La URL de autorización de Mercado Pago (OAuth) con un state firmado que dice de qué licencia es.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
import { REDIRECCION, firmarEstado } from '../_shared/mp.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const url = new URL('https://auth.mercadopago.com.ar/authorization')
    url.searchParams.set('client_id', Deno.env.get('MP_CLIENT_ID') ?? '')
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('platform_id', 'mp')
    url.searchParams.set('state', await firmarEstado(c.licenciaId))
    url.searchParams.set('redirect_uri', REDIRECCION)
    return responder({ ok: true, url: url.toString() })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
