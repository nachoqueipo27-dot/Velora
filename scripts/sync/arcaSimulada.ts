// ARCA simulado para las pruebas (40, 40b): WSAA, WSFEv1 y el padrón, sin certificado.
import { usarSimulacion } from '../../src/lib/arca/servicio'
import { texto, bloques } from '../../src/lib/arca/xml'
import { cuitValido } from '../../src/lib/arca/cuit'

// ── ARCA simulado ───────────────────────────────────────────────────────────
export const ultimos = new Map<string, number>()
export const emitidos = new Map<string, { total: number; doc: string; fecha: string; cae: string }>()
export const control = { sinInternet: false, perderRespuesta: false }
let cae = 76482913050000
const sobre = (cuerpo: string) => `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${cuerpo}</soap:Body></soap:Envelope>`
const num = (x: string | null) => Number(x ?? 0)
const TASA: Record<number, number> = { 3: 0, 4: 10.5, 5: 21, 6: 27, 8: 5, 9: 2.5 }

function responder(accion: string, req: string): string {
  const m = accion.split('/').pop()!
  if (/loginCms/.test(req) || (m === '' && !/getPersona_v2/.test(req))) {
    const ta = `<loginTicketResponse><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>TOKEN</token><sign>SIGN</sign></credentials></loginTicketResponse>`
    return sobre(`<loginCmsResponse><loginCmsReturn>${ta.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn></loginCmsResponse>`)
  }
  if (/getPersona_v2/.test(req)) {
    const id = texto(req, 'idPersona')
    if (id === '20123456786') return sobre('<getPersona_v2Response><personaReturn><datosGenerales><razonSocial>LUCIA FERNANDEZ SA</razonSocial><estadoClave>ACTIVO</estadoClave><domicilioFiscal><direccion>CORRIENTES 1234</direccion><localidad>CABA</localidad><descripcionProvincia>CIUDAD AUTONOMA BUENOS AIRES</descripcionProvincia></domicilioFiscal></datosGenerales><datosRegimenGeneral><impuesto><idImpuesto>30</idImpuesto></impuesto></datosRegimenGeneral></personaReturn></getPersona_v2Response>')
    return sobre('<getPersona_v2Response><personaReturn><datosMonotributo><categoriaMonotributo><descripcionCategoria>D</descripcionCategoria></categoriaMonotributo></datosMonotributo><datosGenerales><apellido>PEREZ</apellido><nombre>JUAN</nombre><estadoClave>ACTIVO</estadoClave></datosGenerales></personaReturn></getPersona_v2Response>')
  }
  if (m === 'FEDummy') return sobre('<FEDummyResponse><FEDummyResult><AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer></FEDummyResult></FEDummyResponse>')
  if (m === 'FEParamGetPtosVenta') return sobre('<FEParamGetPtosVentaResult><ResultGet><PtoVenta><Nro>3</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta><PtoVenta><Nro>5</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>S</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta></ResultGet></FEParamGetPtosVentaResult>')
  if (m === 'FECompUltimoAutorizado') {
    const k = `${num(texto(req, 'PtoVta'))}-${num(texto(req, 'CbteTipo'))}`
    return sobre(`<FECompUltimoAutorizadoResult><PtoVta>${texto(req, 'PtoVta')}</PtoVta><CbteTipo>${texto(req, 'CbteTipo')}</CbteTipo><CbteNro>${ultimos.get(k) ?? 0}</CbteNro></FECompUltimoAutorizadoResult>`)
  }
  if (m === 'FECompConsultar') {
    const k = `${num(texto(req, 'PtoVta'))}-${num(texto(req, 'CbteTipo'))}-${num(texto(req, 'CbteNro'))}`
    const e = emitidos.get(k)
    return sobre(e ? `<FECompConsultarResult><ResultGet><CbteFch>${e.fecha}</CbteFch><ImpTotal>${(e.total / 100).toFixed(2)}</ImpTotal><DocNro>${e.doc}</DocNro><CodAutorizacion>${e.cae}</CodAutorizacion><FchVto>20991231</FchVto></ResultGet></FECompConsultarResult>`
      : '<FECompConsultarResult><Errors><Err><Code>602</Code><Msg>No existen datos</Msg></Err></Errors></FECompConsultarResult>')
  }
  if (m === 'FECAESolicitar') {
    const pv = num(texto(req, 'PtoVta')), tipo = num(texto(req, 'CbteTipo')), nro = num(texto(req, 'CbteDesde'))
    const k = `${pv}-${tipo}`
    const errs: string[] = []
    if (!texto(req, 'CondicionIVAReceptorId')) errs.push('<Err><Code>10242</Code><Msg>El campo CondicionIVAReceptorId es obligatorio</Msg></Err>')
    if (nro !== (ultimos.get(k) ?? 0) + 1) errs.push(`<Err><Code>10016</Code><Msg>El numero o fecha del comprobante no se corresponde con el proximo a autorizar</Msg></Err>`)
    const c = (n: string) => Math.round(Number(texto(req, n) ?? 0) * 100)
    const total = c('ImpTotal'), neto = c('ImpNeto'), iva = c('ImpIVA'), ex = c('ImpOpEx'), conc = c('ImpTotConc')
    if (total !== neto + iva + ex + conc) errs.push('<Err><Code>10048</Code><Msg>ImpTotal no coincide con la suma</Msg></Err>')
    const alic = bloques(req, 'AlicIva').map(b => ({ id: num(texto(b, 'Id')), base: c.call(null, '') + Math.round(Number(texto(b, 'BaseImp')) * 100), imp: Math.round(Number(texto(b, 'Importe')) * 100) }))
    if ([11, 12, 13, 15].includes(tipo) && alic.length) errs.push('<Err><Code>10071</Code><Msg>Para comprobantes tipo C el objeto IVA no debe informarse</Msg></Err>')
    if (alic.reduce((t, a) => t + a.imp, 0) !== iva) errs.push('<Err><Code>10070</Code><Msg>La suma de Importe de AlicIva no coincide con ImpIVA</Msg></Err>')
    for (const a of alic) if (Math.abs(a.imp - Math.round(a.base * TASA[a.id] / 100)) > 1) errs.push(`<Err><Code>10051</Code><Msg>Importe de AlicIva ${a.id} mal calculado</Msg></Err>`)
    const doc = texto(req, 'DocNro') ?? '0'
    if (num(texto(req, 'DocTipo')) === 80 && !cuitValido(doc)) errs.push('<Err><Code>10015</Code><Msg>El campo DocNro es invalido</Msg></Err>')
    if (errs.length) return sobre(`<FECAESolicitarResult><FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>R</Resultado><CAE></CAE></FECAEDetResponse></FeDetResp><Errors>${errs.join('')}</Errors></FECAESolicitarResult>`)
    ultimos.set(k, nro)
    const codigo = String(++cae)
    emitidos.set(`${k}-${nro}`, { total, doc, fecha: texto(req, 'CbteFch')!, cae: codigo })
    if (control.perderRespuesta) { control.perderRespuesta = false; throw new Error('se cortó la conexión') }
    return sobre(`<FECAESolicitarResult><FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CbteDesde>${nro}</CbteDesde><CAE>${codigo}</CAE><CAEFchVto>20991231</CAEFchVto></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`)
  }
  return sobre(`<${m}Result><Errors><Err><Code>1</Code><Msg>método simulado no implementado: ${m}</Msg></Err></Errors></${m}Result>`)
}
usarSimulacion(async (_url, accion, cuerpo) => {
  if (control.sinInternet) throw new Error('sin_conexion: la PC no tiene internet')
  return { status: 200, cuerpo: responder(accion, cuerpo) }
}, async () => 'CMS-FIRMADO')

