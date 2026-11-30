// QR de los comprobantes (RG 4892): la dirección de ARCA + "?p=" + el JSON en base64.
// {ver:1, fecha, cuit, ptoVta, tipoCmp, nroCmp, importe, moneda:"PES", ctz:1, tipoDocRec, nroDocRec, tipoCodAut:"E", codAut}
// El prefijo está en parametros_fiscales (qr_url) por si ARCA lo cambia.

export interface DatosQR {
  fecha: string // 'YYYYMMDD'
  cuit: string
  ptoVta: number
  tipoCmp: number
  nroCmp: number
  importe: number // centavos
  tipoDocRec: number
  nroDocRec: string
  cae: string
}

export function jsonQR(d: DatosQR) {
  const j: Record<string, unknown> = {
    ver: 1, fecha: `${d.fecha.slice(0, 4)}-${d.fecha.slice(4, 6)}-${d.fecha.slice(6, 8)}`, cuit: Number(d.cuit), ptoVta: d.ptoVta, tipoCmp: d.tipoCmp,
    nroCmp: d.nroCmp, importe: Number((d.importe / 100).toFixed(2)), moneda: 'PES', ctz: 1,
  }
  // Consumidor final sin identificar (99, 0): el receptor no va.
  if (d.tipoDocRec !== 99) { j.tipoDocRec = d.tipoDocRec; j.nroDocRec = Number(d.nroDocRec) }
  j.tipoCodAut = 'E'
  j.codAut = Number(d.cae)
  return j
}

const base64 = (s: string) => {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

export const urlQR = (prefijo: string, d: DatosQR) => `${prefijo}${base64(JSON.stringify(jsonQR(d)))}`
