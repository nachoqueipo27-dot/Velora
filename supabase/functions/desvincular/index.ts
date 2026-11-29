// POST { clave, id_equipo } → { ok }
// Libera esta PC de la licencia ("Pasar la licencia a otra PC"). Solo la PC vinculada puede liberarse a sí misma.
import {
  buscarLicencia, clienteServicio, demasiadosIntentos, ipDe, leerCuerpo, normalizarClave, normalizarEquipo,
  registrarEvento, responder, responderError, servir,
} from '../_shared/licencias.ts'

servir(async req => {
  const db = clienteServicio()
  const ip = ipDe(req)
  if (await demasiadosIntentos(db, ip)) return responderError('demasiados_intentos')

  const cuerpo = await leerCuerpo(req)
  const idEquipo = normalizarEquipo(cuerpo?.id_equipo)
  if (!cuerpo || !idEquipo) return responderError('datos_invalidos')
  const clave = normalizarClave(cuerpo.clave)

  const lic = clave ? await buscarLicencia(db, clave) : null
  if (!lic) {
    await registrarEvento(db, { tipo: 'fallo_desvincular', ip, detalle: { codigo: 'clave_invalida', id_equipo: idEquipo } })
    return responderError('clave_invalida')
  }

  const { data, error } = await db.from('dispositivos')
    .update({ desvinculado_en: new Date().toISOString(), nro_caja: null })
    .eq('licencia_id', lic.id)
    .eq('id_equipo', idEquipo)
    .is('desvinculado_en', null)
    .select('id')
  if (error) throw error

  await registrarEvento(db, { licencia_id: lic.id, tipo: 'desvinculacion', ip,
    detalle: { desde: 'app', id_equipo: idEquipo, equipos: data?.length ?? 0 } })
  // Si ya estaba desvinculada, también es éxito: el resultado que se busca es el mismo.
  return responder({ ok: true })
})
