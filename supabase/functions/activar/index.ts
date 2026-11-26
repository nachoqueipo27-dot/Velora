// POST { clave, id_equipo, nombre_equipo, sistema, version_app } → { ok, token, config }
// Vincula esta PC a la licencia (o reutiliza el vínculo si ya estaba) y devuelve un token firmado.
import {
  buscarLicencia, clienteServicio, configPublica, demasiadosIntentos, firmarToken, ipDe, leerCuerpo,
  normalizarClave, normalizarEquipo, registrarEvento, responder, responderError, servir, texto,
} from '../_shared/licencias.ts'

servir(async req => {
  const db = clienteServicio()
  const ip = ipDe(req)
  if (await demasiadosIntentos(db, ip)) return responderError('demasiados_intentos')

  const cuerpo = await leerCuerpo(req)
  const idEquipo = normalizarEquipo(cuerpo?.id_equipo)
  if (!cuerpo || !idEquipo) return responderError('datos_invalidos')
  const clave = normalizarClave(cuerpo.clave)
  const nombreEquipo = texto(cuerpo.nombre_equipo, 80)
  const sistema = texto(cuerpo.sistema, 40)
  const versionApp = texto(cuerpo.version_app, 20)

  const fallo = async (codigo: 'clave_invalida' | 'licencia_revocada' | 'licencia_suspendida' | 'limite_equipos',
                       licenciaId: number | null, extra: Record<string, unknown> = {}) => {
    await registrarEvento(db, { licencia_id: licenciaId, tipo: 'fallo_activar', ip,
      detalle: { codigo, id_equipo: idEquipo, nombre_equipo: nombreEquipo, ...extra } })
    return responderError(codigo, { ...extra, config: await configPublica(db) })
  }

  const lic = clave ? await buscarLicencia(db, clave) : null
  if (!lic) return fallo('clave_invalida', null)
  if (lic.estado === 'revocada') return fallo('licencia_revocada', lic.id)
  if (lic.estado === 'suspendida') return fallo('licencia_suspendida', lic.id)

  const { data: vinculados, error } = await db
    .from('dispositivos')
    .select('id, id_equipo, nombre_equipo')
    .eq('licencia_id', lic.id)
    .is('desvinculado_en', null)
    .order('activado_en', { ascending: false })
  if (error) throw error

  const ahora = new Date().toISOString()
  const propio = (vinculados ?? []).find(d => d.id_equipo === idEquipo)
  if (propio) {
    // Esta PC ya estaba vinculada (reinstalación, token perdido): se reutiliza.
    const { error: e } = await db.from('dispositivos')
      .update({ nombre_equipo: nombreEquipo, sistema, version_app: versionApp, ultimo_contacto: ahora })
      .eq('id', propio.id)
    if (e) throw e
  } else {
    if ((vinculados ?? []).length >= (lic.max_equipos ?? 1)) {
      return fallo('limite_equipos', lic.id, { equipo_actual: vinculados?.[0]?.nombre_equipo || 'otra PC' })
    }
    const { error: e } = await db.from('dispositivos').insert({
      licencia_id: lic.id, id_equipo: idEquipo, nombre_equipo: nombreEquipo, sistema,
      version_app: versionApp, ultimo_contacto: ahora,
    })
    if (e) throw e
  }

  await registrarEvento(db, { licencia_id: lic.id, tipo: propio ? 'reactivacion' : 'activacion', ip,
    detalle: { id_equipo: idEquipo, nombre_equipo: nombreEquipo, sistema, version_app: versionApp } })

  return responder({ ok: true, token: await firmarToken(lic, idEquipo), config: await configPublica(db) })
})
