// POST { clave, id_equipo, version_app? } → { ok, estado, token?, config }
//   estado 'activa'       → token nuevo (con el soporte_hasta actualizado)
//   estado 'revocada' | 'suspendida' | 'desvinculado' → sin token
// POST { solo_config: true } → { ok, config } (la pantalla de Activación, para el WhatsApp de soporte).
// 47: la respuesta trae `plan`, `plan_pago` y `vence` (también firmados en el token).
// 47: POST { clave, id_equipo, aceptar_sync: true } → plan mensual: el dueño aceptó, en el paso 1 del
//   vinculador de la PC nueva, que los datos se sincronicen por internet. Desde ahí la licencia
//   sincroniza. Si todavía no tenía locales, se crea uno con el nombre del comercio y se le asignan las
//   PCs que ya estaban (así la que tiene los datos sube todo sola en su próxima validación).
import {
  buscarLicencia, clienteServicio, configPublica, demasiadosIntentos, firmarToken, ipDe, leerCuerpo,
  normalizarClave, normalizarEquipo, registrarEvento, responder, responderError, servir, sincroniza, texto,
  type Licencia,
} from '../_shared/licencias.ts'
import { asegurarNroCaja } from '../_shared/cajas.ts'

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

  let lic = clave ? await buscarLicencia(db, clave) : null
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

  if (cuerpo.aceptar_sync === true && lic.tipo === 'mensual' && !lic.sync_aceptado_en && dispositivo) {
    await aceptarSync(db, lic, dispositivo.id)
    await registrarEvento(db, { licencia_id: lic.id, tipo: 'sync_aceptada', ip, detalle: { id_equipo: idEquipo } })
    lic = (await buscarLicencia(db, lic.clave)) ?? lic
  }

  return responder({
    ok: true, estado, token: await firmarToken(lic, idEquipo), config,
    plan: sincroniza(lic) ? 'multilocal' : 'una_pc', plan_pago: lic.tipo === 'mensual' ? 'mensual' : 'unico',
    vence: lic.tipo === 'mensual' ? lic.vence : null,
  })
})

/**
 * 47: la licencia mensual empieza a sincronizar. Si no tiene locales, crea uno (con el nombre del
 * comercio) y le asigna las otras PCs vinculadas que no tenían local, con su número de caja: la que
 * ya tenía los datos sube todo sola al enterarse (como al pasar una licencia a multi-local).
 */
async function aceptarSync(db: ReturnType<typeof clienteServicio>, lic: Licencia, esta: number): Promise<void> {
  const { error } = await db.from('licencias').update({ sync_aceptado_en: new Date().toISOString() }).eq('id', lic.id).is('sync_aceptado_en', null)
  if (error) throw error
  const { data: locales, error: e1 } = await db.from('locales').select('id').eq('licencia_id', lic.id).is('archivado_en', null).limit(1)
  if (e1) throw e1
  let localId = locales?.[0]?.id as string | undefined
  if (!localId) {
    const { data, error: e2 } = await db.from('locales').insert({ licencia_id: lic.id, nombre: (lic.clientes?.nombre_comercio || 'Mi local').slice(0, 60) }).select('id').single()
    if (e2) throw e2
    localId = data.id as string
  }
  const { data: sinLocal, error: e3 } = await db.from('dispositivos').select('id').eq('licencia_id', lic.id)
    .is('desvinculado_en', null).is('local_id', null).neq('id', esta)
  if (e3) throw e3
  for (const d of sinLocal ?? []) {
    const { error: e4 } = await db.from('dispositivos').update({ local_id: localId }).eq('id', d.id)
    if (e4) throw e4
    await asegurarNroCaja(db, lic.id, d.id)
  }
}
