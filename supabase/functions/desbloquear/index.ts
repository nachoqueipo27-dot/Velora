// POST { clave, id_equipo, codigo, solicitud } → { ok, token }
// Canjea el código de desbloqueo (8 números, 1 hora, un solo uso) que soporte le pasó al dueño
// que olvidó su contraseña. Solo desde la PC vinculada a la licencia. El token firmado le dice a
// la app que el código fue válido para esa PC y ese número de solicitud.
import {
  buscarLicencia, clienteServicio, demasiadosIntentos, firmarDatos, ipDe, leerCuerpo, normalizarClave, normalizarEquipo,
  registrarEvento, responder, responderError, servir, texto,
} from '../_shared/licencias.ts'

const MAX_FALLOS_POR_LICENCIA = 5

async function sha256(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('')
}

servir(async req => {
  const db = clienteServicio()
  const ip = ipDe(req)
  if (await demasiadosIntentos(db, ip)) return responderError('demasiados_intentos')

  const cuerpo = await leerCuerpo(req)
  const idEquipo = normalizarEquipo(cuerpo?.id_equipo)
  const codigo = texto(cuerpo?.codigo, 20)?.replace(/\D/g, '') ?? ''
  const solicitud = texto(cuerpo?.solicitud, 20)?.replace(/\D/g, '') || null
  if (!cuerpo || !idEquipo || !/^\d{8}$/.test(codigo)) return responderError('datos_invalidos')
  const clave = normalizarClave(cuerpo.clave)

  const lic = clave ? await buscarLicencia(db, clave) : null
  if (!lic) {
    await registrarEvento(db, { tipo: 'fallo_desbloquear', ip, detalle: { codigo: 'clave_invalida', id_equipo: idEquipo } })
    return responderError('clave_invalida')
  }

  // Límite por licencia (además del de la IP): 8 números no se prueban a ciegas.
  const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count, error: errorConteo } = await db.from('eventos_licencia').select('id', { count: 'exact', head: true })
    .eq('licencia_id', lic.id).eq('tipo', 'fallo_desbloquear').gte('creado_en', desde)
  if (errorConteo) throw errorConteo
  if ((count ?? 0) >= MAX_FALLOS_POR_LICENCIA) return responderError('demasiados_intentos')

  const fallar = async (motivo: string) => {
    await registrarEvento(db, { licencia_id: lic.id, tipo: 'fallo_desbloquear', ip, detalle: { codigo: motivo, id_equipo: idEquipo } })
    return responderError('codigo_invalido')
  }

  // Solo la PC vinculada a la licencia.
  const { data: equipo, error: errorEquipo } = await db.from('dispositivos').select('id')
    .eq('licencia_id', lic.id).eq('id_equipo', idEquipo).is('desvinculado_en', null).limit(1).maybeSingle()
  if (errorEquipo) throw errorEquipo
  if (!equipo) return fallar('equipo_no_vinculado')

  const { data: fila, error } = await db.from('codigos_desbloqueo').select('id, solicitud')
    .eq('licencia_id', lic.id).eq('codigo_hash', await sha256(codigo))
    .is('usado_en', null).gt('expira_en', new Date().toISOString())
    .order('creado_en', { ascending: false }).limit(1).maybeSingle()
  if (error) throw error
  if (!fila) return fallar('codigo_incorrecto_o_vencido')
  if (fila.solicitud && fila.solicitud !== solicitud) return fallar('otra_solicitud')

  // Un solo uso: solo lo marca quien llega primero.
  const { data: marcadas, error: errorUso } = await db.from('codigos_desbloqueo')
    .update({ usado_en: new Date().toISOString() }).eq('id', fila.id).is('usado_en', null).select('id')
  if (errorUso) throw errorUso
  if (!marcadas?.length) return fallar('ya_usado')

  await registrarEvento(db, { licencia_id: lic.id, tipo: 'desbloqueo', ip, detalle: { id_equipo: idEquipo, solicitud } })
  const token = await firmarDatos({ v: 1, tipo: 'desbloqueo', id_equipo: idEquipo, solicitud, emitido: new Date().toISOString() })
  return responder({ ok: true, token })
})
