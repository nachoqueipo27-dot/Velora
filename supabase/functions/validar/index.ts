// POST { clave, id_equipo, version_app? } → { ok, estado, token?, config }
//   estado 'activa'       → token nuevo (con el soporte_hasta actualizado)
//   estado 'revocada' | 'suspendida' | 'desvinculado' → sin token
// POST { solo_config: true } → { ok, config } (la pantalla de Activación, para el WhatsApp de soporte).
import {
  buscarLicencia, clienteServicio, configPublica, demasiadosIntentos, firmarToken, ipDe, leerCuerpo,
  normalizarClave, normalizarEquipo, registrarEvento, responder, responderError, servir, texto,
} from '../_shared/licencias.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  if (cuerpo?.solo_config === true) return responder({ ok: true, config: await configPublica(db) })

  const ip = ipDe(req)
  if (await demasiadosIntentos(db, ip)) return responderError('demasiados_intentos')

  const idEquipo = normalizarEquipo(cuerpo?.id_equipo)
  if (!cuerpo || !idEquipo) return responderError('datos_invalidos')
  const clave = normalizarClave(cuerpo.clave)
  const versionApp = texto(cuerpo.version_app, 20)
  const config = await configPublica(db)

  const lic = clave ? await buscarLicencia(db, clave) : null
  if (!lic) {
    await registrarEvento(db, { tipo: 'fallo_validar', ip, detalle: { codigo: 'clave_invalida', id_equipo: idEquipo } })
    return responderError('clave_invalida', { config })
  }

  const { data: dispositivo, error } = await db
    .from('dispositivos')
    .select('id')
    .eq('licencia_id', lic.id)
    .eq('id_equipo', idEquipo)
    .is('desvinculado_en', null)
    .maybeSingle()
  if (error) throw error

  if (dispositivo) {
    const { error: e } = await db.from('dispositivos')
      .update({ ultimo_contacto: new Date().toISOString(), ...(versionApp ? { version_app: versionApp } : {}) })
      .eq('id', dispositivo.id)
    if (e) throw e
  }

  // Revocada o suspendida pesa más que desvinculado: el motivo que ve el comercio es ese.
  const estado = lic.estado !== 'activa' ? lic.estado : dispositivo ? 'activa' : 'desvinculado'
  await registrarEvento(db, { licencia_id: lic.id, tipo: 'validacion', ip,
    detalle: { estado, id_equipo: idEquipo, version_app: versionApp } })

  if (estado !== 'activa') return responder({ ok: true, estado, config })
  return responder({ ok: true, estado, token: await firmarToken(lic, idEquipo), config })
})
