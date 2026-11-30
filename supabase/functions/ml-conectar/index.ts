// POST { token, id_equipo } → { ok, url }
// La URL de autorización de Mercado Libre (OAuth) con un state firmado que dice de qué licencia es.
import { clienteServicio, leerCuerpo, responder, servir } from '../_shared/licencias.ts'
import { firmarEstado, verificarComercio } from '../_shared/mp.ts'
import { REDIRECCION_ML } from '../_shared/conectores.ts'

servir(async req => {
  const db = clienteServicio()
  const c = await verificarComercio(db, await leerCuerpo(req))
  if (c instanceof Response) return c
  const app = Deno.env.get('ML_CLIENT_ID')
  if (!app) return responder({ ok: false, error: 'conector_sin_configurar' }, 503)
  const url = new URL('https://auth.mercadolibre.com.ar/authorization')
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', app)
  url.searchParams.set('redirect_uri', REDIRECCION_ML)
  url.searchParams.set('state', await firmarEstado(c.licenciaId))
  return responder({ ok: true, url: url.toString() })
})
