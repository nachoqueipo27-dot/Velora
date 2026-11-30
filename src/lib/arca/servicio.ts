import { invoke } from '@tauri-apps/api/core'
import { getDb } from '../../db'
import { bloques, desescapar, esc, texto } from './xml'
import { CLAVE_CONDICIONES, CLAVE_TICKET, type Entorno } from './config'
import { CONDICIONES_RECEPTOR, type Letra } from './tipos'

// Web services de ARCA (40), llamados desde esta PC (el SOAP sale por el comando arca_soap de Rust;
// el TRA se firma con el certificado de esta PC en arca_firmar_tra).
//  - WSAA (LoginCms): token y firma por ~12 h, cacheados y renovados solos.
//  - WSFEv1: FEDummy, FEParamGetPtosVenta, FEParamGetTiposCbte, FEParamGetCondicionIvaReceptor,
//    FECompUltimoAutorizado, FECAESolicitar y FECompConsultar.

export const URLS: Record<Entorno, { wsaa: string; wsfe: string }> = {
  produccion: { wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx' },
  homologacion: { wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx' },
}

export class ErrorArca extends Error {
  constructor(public codigo: 'sin_conexion' | 'arca' | 'certificado' | 'datos', mensaje: string, public errores: { code: number; msg: string }[] = [], public detalle = '') { super(mensaje) }
}

type Transporte = (url: string, accion: string, cuerpo: string) => Promise<{ status: number; cuerpo: string }>
type Firmador = (tra: string) => Promise<string>
let transporte: Transporte = (url, accion, cuerpo) => invoke('arca_soap', { url, accion, cuerpo })
let firmador: Firmador = tra => invoke('arca_firmar_tra', { tra })
/** Solo para las pruebas: ARCA simulada. */
export function usarSimulacion(t: Transporte, f?: Firmador) { transporte = t; if (f) firmador = f }

/** POST SOAP a ARCA (con los errores de conexión y los SOAP Fault traducidos). */
export async function post(url: string, accion: string, cuerpo: string): Promise<string> {
  let r: { status: number; cuerpo: string }
  try { r = await transporte(url, accion, cuerpo) } catch (e) {
    throw new ErrorArca('sin_conexion', 'No hay conexión con ARCA. Revisá internet: la factura queda en cola y sale sola al volver.', [], String(e))
  }
  if (r.status >= 500 && !/<(?:\w+:)?Fault/.test(r.cuerpo)) throw new ErrorArca('sin_conexion', 'ARCA no responde en este momento. La factura queda en cola.', [], `HTTP ${r.status}`)
  const falla = texto(r.cuerpo, 'faultstring')
  if (falla) throw new ErrorArca('arca', traducirFalla(falla), [], falla)
  return r.cuerpo
}

function traducirFalla(f: string): string {
  if (/ya posee un TA valido/i.test(f)) return 'ARCA ya dio un permiso a esta PC hace poco y no lo quiere repetir. Esperá unos minutos y probá de nuevo.'
  if (/Computador no autorizado|no autorizado a acceder/i.test(f)) return 'El certificado no está asociado al servicio de Facturación Electrónica. En ARCA → Administrador de Relaciones, asociá el alias a «Facturación Electrónica».'
  if (/cms|firma|signature|certificado/i.test(f)) return 'ARCA no aceptó el certificado. Revisá que sea el que te dio ARCA para esta PC y que no esté vencido.'
  if (/expir|vencid/i.test(f)) return 'El certificado venció: renovalo en Configuración → Facturación.'
  return `ARCA respondió un error: ${f}`
}

// ── WSAA ─────────────────────────────────────────────────────────────────────

/** Fecha con la zona de Argentina, como la pide el TRA. */
const conZona = (d: Date) => {
  const ar = new Date(d.getTime() - 3 * 3600000)
  return ar.toISOString().replace(/\.\d{3}Z$/, '-03:00')
}
export function armarTRA(servicio: string, ahora = new Date()): string {
  return `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora.getTime() / 1000)}</uniqueId>`
    + `<generationTime>${conZona(new Date(ahora.getTime() - 10 * 60000))}</generationTime><expirationTime>${conZona(new Date(ahora.getTime() + 10 * 60000))}</expirationTime>`
    + `</header><service>${servicio}</service></loginTicketRequest>`
}

interface Ticket { token: string; sign: string; vence: string }

async function cache(): Promise<Record<string, Ticket>> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_TICKET])
  try { return f[0] ? JSON.parse(f[0].valor) : {} } catch { return {} }
}

/** Token y firma del servicio (los guardados si todavía valen 10 minutos más). */
export async function ticketDeAcceso(entorno: Entorno, servicio = 'wsfe', forzar = false): Promise<Ticket> {
  const clave = `${entorno}:${servicio}`
  const c = await cache()
  if (!forzar && c[clave] && Date.parse(c[clave].vence) - Date.now() > 10 * 60000) return c[clave]
  let cms: string
  try { cms = await firmador(armarTRA(servicio)) } catch (e) {
    throw new ErrorArca('certificado', e instanceof Error ? e.message : String(e))
  }
  const cuerpo = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`
  const r = await post(URLS[entorno].wsaa, '', cuerpo)
  const ret = texto(r, 'loginCmsReturn')
  const ta = ret ? desescapar(ret) : r
  const t = { token: texto(ta, 'token') ?? '', sign: texto(ta, 'sign') ?? '', vence: texto(ta, 'expirationTime') ?? '' }
  if (!t.token || !t.sign) throw new ErrorArca('arca', 'ARCA no devolvió la autorización.', [], r.slice(0, 2000))
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_TICKET, JSON.stringify({ ...c, [clave]: t })])
  return t
}

// ── WSFEv1 ───────────────────────────────────────────────────────────────────

export interface Credencial { entorno: Entorno; cuit: string }

const NS = 'http://ar.gov.afip.dif.FEV1/'
async function wsfe(cred: Credencial, metodo: string, interior: string, conAuth = true): Promise<string> {
  let auth = ''
  if (conAuth) {
    const t = await ticketDeAcceso(cred.entorno)
    auth = `<ar:Auth><ar:Token>${esc(t.token)}</ar:Token><ar:Sign>${esc(t.sign)}</ar:Sign><ar:Cuit>${esc(cred.cuit)}</ar:Cuit></ar:Auth>`
  }
  const cuerpo = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}"><soap:Body><ar:${metodo}>${auth}${interior}</ar:${metodo}></soap:Body></soap:Envelope>`
  return post(URLS[cred.entorno].wsfe, `${NS}${metodo}`, cuerpo)
}

/** Errores del bloque <Errors> (si hay). */
export function erroresDe(xml: string): { code: number; msg: string }[] {
  const e = bloques(xml, 'Errors')[0]
  if (!e) return []
  return bloques(e, 'Err').map(b => ({ code: Number(texto(b, 'Code') ?? 0), msg: texto(b, 'Msg') ?? '' }))
}
function sinErrores(xml: string, que: string) {
  const e = erroresDe(xml)
  if (e.length) throw new ErrorArca('arca', `${que}: ${traducirError(e[0])}`, e, xml.slice(0, 4000))
}

export async function dummy(entorno: Entorno): Promise<{ app: string; db: string; auth: string }> {
  const r = await wsfe({ entorno, cuit: '' }, 'FEDummy', '', false)
  return { app: texto(r, 'AppServer') ?? '', db: texto(r, 'DbServer') ?? '', auth: texto(r, 'AuthServer') ?? '' }
}

export interface PuntoVenta { numero: number; tipo: string; bloqueado: boolean; baja: string | null }
/** Los puntos de venta del CUIT. Solo los de tipo web services (RECE / CAE) sirven para Velora. */
export async function puntosDeVenta(cred: Credencial): Promise<PuntoVenta[]> {
  const r = await wsfe(cred, 'FEParamGetPtosVenta', '')
  const e = erroresDe(r)
  if (e.length && !e.every(x => x.code === 602)) sinErrores(r, 'Puntos de venta') // 602: sin resultados
  return bloques(r, 'PtoVenta').map(b => ({
    numero: Number(texto(b, 'Nro') ?? 0), tipo: texto(b, 'EmisionTipo') ?? '',
    bloqueado: (texto(b, 'Bloqueado') ?? 'N') === 'S', baja: (texto(b, 'FchBaja') ?? 'NULL') === 'NULL' ? null : texto(b, 'FchBaja'),
  }))
}
/** ¿Sirve para facturar por web services? (EmisionTipo CAE / CAEA, activo y sin bloquear). */
export const sirveParaVelora = (p: PuntoVenta) => /CAE/i.test(p.tipo) && !p.bloqueado && !p.baja

export async function ultimoAutorizado(cred: Credencial, ptoVta: number, tipo: number): Promise<number> {
  const r = await wsfe(cred, 'FECompUltimoAutorizado', `<ar:PtoVta>${ptoVta}</ar:PtoVta><ar:CbteTipo>${tipo}</ar:CbteTipo>`)
  sinErrores(r, 'Último comprobante')
  return Number(texto(r, 'CbteNro') ?? 0)
}

export async function tiposDeComprobante(cred: Credencial): Promise<{ id: number; nombre: string }[]> {
  const r = await wsfe(cred, 'FEParamGetTiposCbte', '')
  sinErrores(r, 'Tipos de comprobante')
  return bloques(r, 'CbteTipo').map(b => ({ id: Number(texto(b, 'Id')), nombre: texto(b, 'Desc') ?? '' }))
}

/** Condiciones de IVA del receptor válidas para la clase (cacheadas; sin conexión, la tabla de ARCA). */
export async function condicionesReceptor(cred: Credencial | null, clase: Letra): Promise<number[]> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_CONDICIONES])
  let c: Record<string, number[]> = {}
  try { c = f[0] ? JSON.parse(f[0].valor) : {} } catch { c = {} }
  if (c[clase]?.length) return c[clase]
  if (cred) {
    try {
      const r = await wsfe(cred, 'FEParamGetCondicionIvaReceptor', `<ar:ClaseCmp>${clase}</ar:ClaseCmp>`)
      const ids = bloques(r, 'CondicionIvaReceptor').map(b => Number(texto(b, 'Id'))).filter(Boolean)
      if (ids.length) {
        await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_CONDICIONES, JSON.stringify({ ...c, [clase]: ids })])
        return ids
      }
    } catch { /* sin conexión: la tabla */ }
  }
  return CONDICIONES_RECEPTOR.filter(x => x.clases.includes(clase)).map(x => x.id)
}

export interface PedidoCAE {
  ptoVta: number; tipo: number; numero: number; concepto: number; docTipo: number; docNro: string; fecha: string
  impTotal: number; impNeto: number; impIva: number; impOpEx: number; impNoGravado: number
  iva: { id: number; base: number; importe: number }[]
  condicionIvaReceptor: number
  asociados?: { tipo: number; ptoVta: number; numero: number; cuit: string; fecha: string }[]
}
const $ = (c: number) => (c / 100).toFixed(2)

export function armarFECAE(p: PedidoCAE): string {
  const serv = p.concepto !== 1 ? `<ar:FchServDesde>${p.fecha}</ar:FchServDesde><ar:FchServHasta>${p.fecha}</ar:FchServHasta><ar:FchVtoPago>${p.fecha}</ar:FchVtoPago>` : ''
  const asoc = p.asociados?.length ? `<ar:CbtesAsoc>${p.asociados.map(a => `<ar:CbteAsoc><ar:Tipo>${a.tipo}</ar:Tipo><ar:PtoVta>${a.ptoVta}</ar:PtoVta><ar:Nro>${a.numero}</ar:Nro><ar:Cuit>${esc(a.cuit)}</ar:Cuit><ar:CbteFch>${a.fecha}</ar:CbteFch></ar:CbteAsoc>`).join('')}</ar:CbtesAsoc>` : ''
  const iva = p.iva.length ? `<ar:Iva>${p.iva.map(i => `<ar:AlicIva><ar:Id>${i.id}</ar:Id><ar:BaseImp>${$(i.base)}</ar:BaseImp><ar:Importe>${$(i.importe)}</ar:Importe></ar:AlicIva>`).join('')}</ar:Iva>` : ''
  return `<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${p.ptoVta}</ar:PtoVta><ar:CbteTipo>${p.tipo}</ar:CbteTipo></ar:FeCabReq><ar:FeDetReq><ar:FECAEDetRequest>`
    + `<ar:Concepto>${p.concepto}</ar:Concepto><ar:DocTipo>${p.docTipo}</ar:DocTipo><ar:DocNro>${esc(p.docNro)}</ar:DocNro><ar:CbteDesde>${p.numero}</ar:CbteDesde><ar:CbteHasta>${p.numero}</ar:CbteHasta>`
    + `<ar:CbteFch>${p.fecha}</ar:CbteFch><ar:ImpTotal>${$(p.impTotal)}</ar:ImpTotal><ar:ImpTotConc>${$(p.impNoGravado)}</ar:ImpTotConc><ar:ImpNeto>${$(p.impNeto)}</ar:ImpNeto>`
    + `<ar:ImpOpEx>${$(p.impOpEx)}</ar:ImpOpEx><ar:ImpTrib>0.00</ar:ImpTrib><ar:ImpIVA>${$(p.impIva)}</ar:ImpIVA>${serv}<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz>`
    + `<ar:CondicionIVAReceptorId>${p.condicionIvaReceptor}</ar:CondicionIVAReceptorId>${asoc}${iva}</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>`
}

export interface RespuestaCAE { resultado: 'A' | 'R' | 'P'; cae: string | null; caeVto: string | null; observaciones: { code: number; msg: string }[]; errores: { code: number; msg: string }[]; xml: string }

export async function solicitarCAE(cred: Credencial, p: PedidoCAE): Promise<RespuestaCAE> {
  const r = await wsfe(cred, 'FECAESolicitar', armarFECAE(p))
  const det = bloques(r, 'FECAEDetResponse')[0] ?? ''
  const obs = bloques(det, 'Obs').map(b => ({ code: Number(texto(b, 'Code') ?? 0), msg: texto(b, 'Msg') ?? '' }))
  const res = (texto(det, 'Resultado') ?? texto(r, 'Resultado') ?? 'R') as 'A' | 'R' | 'P'
  const cae = texto(det, 'CAE')
  return { resultado: res, cae: cae && cae !== '' ? cae : null, caeVto: texto(det, 'CAEFchVto'), observaciones: obs, errores: erroresDe(r), xml: r }
}

export async function consultarComprobante(cred: Credencial, tipo: number, ptoVta: number, numero: number): Promise<{ existe: boolean; cae: string | null; caeVto: string | null; impTotal: number; docNro: string; fecha: string; xml: string }> {
  const r = await wsfe(cred, 'FECompConsultar', `<ar:FeCompConsReq><ar:CbteTipo>${tipo}</ar:CbteTipo><ar:CbteNro>${numero}</ar:CbteNro><ar:PtoVta>${ptoVta}</ar:PtoVta></ar:FeCompConsReq>`)
  const g = bloques(r, 'ResultGet')[0]
  if (!g) return { existe: false, cae: null, caeVto: null, impTotal: 0, docNro: '', fecha: '', xml: r }
  return {
    existe: true, cae: texto(g, 'CodAutorizacion'), caeVto: texto(g, 'FchVto'),
    impTotal: Math.round(Number(texto(g, 'ImpTotal') ?? 0) * 100), docNro: texto(g, 'DocNro') ?? '', fecha: texto(g, 'CbteFch') ?? '', xml: r,
  }
}

// ── Errores entendibles ──────────────────────────────────────────────────────

/** Los rechazos más comunes de ARCA, en castellano de mostrador. */
export function traducirError(e: { code: number; msg: string }): string {
  const m = e.msg ?? ''
  if (/CondicionIVAReceptor/i.test(m)) return 'Falta la condición de IVA del cliente o no corresponde a este tipo de comprobante.'
  if (/DocNro|DocTipo/i.test(m)) return 'El CUIT o el documento del cliente no es válido o no está registrado en ARCA. Revisalo y reintentá.'
  if (/CbteDesde|CbteHasta|correlativ|próximo a autorizar|proximo a autorizar/i.test(m)) return 'El número no es el siguiente que espera ARCA. Velora lo vuelve a pedir.'
  if (/CbteFch|fecha/i.test(m)) return 'La fecha del comprobante no es válida para ARCA.'
  if (/PtoVta|punto de venta/i.test(m)) return 'El punto de venta no está habilitado para web services en ARCA.'
  if (/ImpTotal|ImpNeto|ImpIVA|BaseImp|AlicIva|Importe/i.test(m)) return 'Los importes no cierran para ARCA (IVA o totales).'
  if (/CbtesAsoc|asociad/i.test(m)) return 'Falta o no es válida la factura asociada.'
  if (/token|sign|ValidacionDeToken/i.test(m)) return 'La autorización de ARCA venció. Velora la pide de nuevo.'
  if (/no autorizado|not authorized|CUIT representada/i.test(m)) return 'Este CUIT no está autorizado a facturar con este certificado.'
  return m || `Error ${e.code} de ARCA`
}
