// POST { token, id_equipo } → { ok, url }
// La URL de autorización de la app de Tiendanube (OAuth) con un state firmado que dice de qué
// licencia es. La URL de redirección (tn-callback) se configura en el portal de Partners.
import { clienteServicio, leerCuerpo, responder, servir } from '../_shared/licencias.ts'
import { firmarEstado, verificarComercio } from '../_shared/mp.ts'

servir(async req => {
  const db = clienteServicio()
  const c = await verificarComercio(db, await leerCuerpo(req))
  if (c instanceof Response) return c
  const app = Deno.env.get('TN_CLIENT_ID')
  if (!app) return responder({ ok: false, error: 'conector_sin_configurar' }, 503)
  const url = new URL(`https://www.tiendanube.com/apps/${app}/authorize`)
  url.searchParams.set('state', await firmarEstado(c.licenciaId))
  return responder({ ok: true, url: url.toString() })
})
