// Descarga del instalador desde el sitio (velorasistema.com.ar/descargar).
// POST { clave } → { ok, version, archivo, url } con un link firmado del bucket privado `instaladores`
// que vence en 10 min, o { ok: false, error }.
//   · Solo licencias activas (y el plan mensual, al día). Mismo límite de intentos fallidos por IP que `activar`.
//   · Con el soporte al día: la versión publicada más nueva. Con el soporte vencido: la más nueva
//     publicada hasta el día en que venció (así no se saltea el corte de actualizaciones).
//   · Nunca ofrece 'borrador', 'prueba' ni 'frenada'.
// Se llama sin sesión (verify_jwt = false): la seguridad es la clave de licencia + el límite por IP.
import {
  buscarLicencia, clienteServicio, demasiadosIntentos, ipDe, leerCuerpo, normalizarClave,
  registrarEvento, responder, responderError, servir,
} from '../_shared/licencias.ts'
import { compararVersiones } from '../_shared/versiones.ts'

const VENCE_LINK_SEGUNDOS = 10 * 60
const hoyAR = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)

servir(async req => {
  const db = clienteServicio()
  const ip = ipDe(req)
  if (await demasiadosIntentos(db, ip)) return responderError('demasiados_intentos')

  const cuerpo = await leerCuerpo(req)
  const clave = normalizarClave(cuerpo?.clave)
  const lic = clave ? await buscarLicencia(db, clave) : null
  if (!lic) {
    await registrarEvento(db, { tipo: 'fallo_descargar', ip, detalle: { codigo: 'clave_invalida' } })
    return responderError('clave_invalida')
  }
  if (lic.estado === 'revocada') return responderError('licencia_revocada')
  if (lic.estado === 'suspendida') return responderError('licencia_suspendida')
  // Plan mensual vencido: no se descarga hasta que pague.
  if (lic.tipo === 'mensual' && lic.vence && lic.vence < hoyAR()) return responder({ ok: false, error: 'licencia_vencida' }, 403)

  const { data, error } = await db.from('versiones').select('version, fecha, archivo').eq('estado', 'publicada')
  if (error) throw error
  const soporteVigente = !!lic.soporte_hasta && lic.soporte_hasta >= hoyAR()
  const elegibles = (data ?? []).filter(v =>
    soporteVigente || (!!lic.soporte_hasta && String(v.fecha).slice(0, 10) <= lic.soporte_hasta))
  const version = elegibles.sort((a, b) => compararVersiones(b.version, a.version))[0]
  if (!version) return responder({ ok: false, error: 'sin_version' }, 404)

  const archivo = String(version.archivo).split('/').pop() ?? `Velora_${version.version}_x64-setup.exe`
  const { data: firmado, error: e2 } = await db.storage.from('instaladores')
    .createSignedUrl(version.archivo, VENCE_LINK_SEGUNDOS, { download: archivo })
  if (e2 || !firmado?.signedUrl) throw e2 ?? new Error('No se pudo firmar el link del instalador')

  await registrarEvento(db, { licencia_id: lic.id, tipo: 'descarga_instalador', ip,
    detalle: { version: version.version, soporte_vigente: soporteVigente } })
  return responder({ ok: true, version: version.version, archivo, url: firmado.signedUrl })
})
