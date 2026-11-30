import { esc, texto, bloques } from './xml'
import { ErrorArca, post, ticketDeAcceso } from './servicio'
import { leerConexion, leerFiscal, type Entorno } from './config'
import { soloDigitos } from './cuit'

// Padrón de ARCA (40b): la constancia de inscripción de un CUIT (ws_sr_constancia_inscripcion,
// método getPersona_v2). Con el mismo certificado de la PC; el servicio se asocia al alias en
// ARCA → Administrador de Relaciones. Completa la razón social, el domicilio y la condición de IVA.

export const SERVICIO_PADRON = 'ws_sr_constancia_inscripcion'
const URL_PADRON: Record<Entorno, string> = {
  produccion: 'https://aws.afip.gov.ar/sr-padron/webservices/personaServiceA5',
  homologacion: 'https://awshomo.afip.gov.ar/sr-padron/webservices/personaServiceA5',
}

export interface DatosPadron { cuit: string; razonSocial: string; domicilio: string; condicionIva: number; condicionTexto: string; activo: boolean }

/** Condición de IVA (códigos de ARCA para el receptor) a partir de la constancia. */
export function condicionDeConstancia(xml: string): { id: number; texto: string } {
  if (bloques(xml, 'datosMonotributo').length) return { id: 6, texto: 'Responsable Monotributo' }
  const impuestos = bloques(xml, 'impuesto').map(b => Number(texto(b, 'idImpuesto') ?? 0))
  if (impuestos.includes(30)) return { id: 1, texto: 'IVA Responsable inscripto' }
  if (impuestos.includes(32)) return { id: 4, texto: 'IVA Sujeto exento' }
  return { id: 5, texto: 'Consumidor final' }
}

/** Lee la constancia de inscripción (getPersona_v2) y la pasa a los datos del cliente. */
export function leerConstancia(xml: string, cuit: string): DatosPadron {
  const error = texto(xml, 'errorConstancia') ?? texto(xml, 'error')
  const gen = bloques(xml, 'datosGenerales')[0] ?? ''
  if (!gen) throw new ErrorArca('arca', error ? `ARCA: ${error}` : 'ARCA no tiene datos de ese CUIT.')
  const razon = texto(gen, 'razonSocial') ?? [texto(gen, 'apellido'), texto(gen, 'nombre')].filter(Boolean).join(' ')
  const dom = bloques(gen, 'domicilioFiscal')[0] ?? ''
  const domicilio = [texto(dom, 'direccion'), texto(dom, 'localidad'), texto(dom, 'descripcionProvincia')].filter(Boolean).join(', ')
  const cond = condicionDeConstancia(xml)
  return { cuit, razonSocial: razon ?? '', domicilio, condicionIva: cond.id, condicionTexto: cond.texto, activo: (texto(gen, 'estadoClave') ?? 'ACTIVO') === 'ACTIVO' }
}

export async function buscarEnPadron(cuitBuscado: string): Promise<DatosPadron> {
  const cuit = soloDigitos(cuitBuscado)
  if (cuit.length !== 11) throw new ErrorArca('datos', 'Poné un CUIT de 11 números.')
  const [fiscal, conexion] = await Promise.all([leerFiscal(), leerConexion()])
  if (!conexion.conectado) throw new ErrorArca('datos', 'Primero conectá esta PC con ARCA (Configuración → Facturación).')
  let t
  try { t = await ticketDeAcceso(conexion.entorno, SERVICIO_PADRON) } catch (e) {
    if (e instanceof ErrorArca && e.codigo !== 'sin_conexion') {
      throw new ErrorArca('arca', 'Para buscar en ARCA, asociá también el servicio «Constancia de inscripción» (ws_sr_constancia_inscripcion) al alias de esta PC: ARCA → Administrador de Relaciones → Nueva relación → elegí el servicio y tu certificado.', [], e.detalle || e.message)
    }
    throw e
  }
  const cuerpo = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:a5="http://a5.soap.ws.server.puc.sr/"><soapenv:Header/><soapenv:Body><a5:getPersona_v2>`
    + `<token>${esc(t.token)}</token><sign>${esc(t.sign)}</sign><cuitRepresentada>${esc(soloDigitos(fiscal.cuit))}</cuitRepresentada><idPersona>${cuit}</idPersona></a5:getPersona_v2></soapenv:Body></soapenv:Envelope>`
  return leerConstancia(await post(URL_PADRON[conexion.entorno], '', cuerpo), cuit)
}
