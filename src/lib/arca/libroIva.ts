import { ID_IVA } from './tipos'
import { tipoCbte } from './tipos'
import type { Comprobante } from './emitir'

// Libro IVA Digital · Ventas (40b), los archivos de importación del Portal IVA (RG 4597):
//  - Comprobantes (REGINFO_CV_VENTAS_CBTE): un renglón de 266 caracteres por comprobante.
//  - Alícuotas (REGINFO_CV_VENTAS_ALICUOTAS): un renglón de 62 caracteres por alícuota.
// Numéricos: con ceros a la izquierda y los importes sin punto (13 enteros y 2 decimales).
// Texto: alineado a la izquierda y completado con espacios. Renglones separados con CRLF.
// Se generan para el responsable inscripto (clases A, B y M); la clase C no va al Libro IVA.

export const LARGO_CBTE = 266
export const LARGO_ALICUOTA = 62

/** Campos del renglón de comprobantes: [nombre, largo] (para validar y para las pruebas). */
export const CAMPOS_CBTE: [string, number][] = [
  ['Fecha de comprobante', 8], ['Tipo de comprobante', 3], ['Punto de venta', 5], ['Número de comprobante', 20], ['Número de comprobante hasta', 20],
  ['Código de documento del comprador', 2], ['Número de identificación del comprador', 20], ['Apellido y nombre o denominación del comprador', 30],
  ['Importe total de la operación', 15], ['Importe total de conceptos que no integran el precio neto gravado', 15], ['Percepción a no categorizados', 15],
  ['Importe de operaciones exentas', 15], ['Importe de percepciones o pagos a cuenta de impuestos nacionales', 15], ['Importe de percepciones de ingresos brutos', 15],
  ['Importe de percepciones de impuestos municipales', 15], ['Importe impuestos internos', 15], ['Código de moneda', 3], ['Tipo de cambio', 10],
  ['Cantidad de alícuotas de IVA', 1], ['Código de operación', 1], ['Otros tributos', 15], ['Fecha de vencimiento de pago', 8],
]
export const CAMPOS_ALICUOTA: [string, number][] = [
  ['Tipo de comprobante', 3], ['Punto de venta', 5], ['Número de comprobante', 20], ['Importe neto gravado', 15], ['Alícuota de IVA', 4], ['Impuesto liquidado', 15],
]

const num = (v: number | string, largo: number) => {
  const s = String(Math.round(Math.abs(Number(v)))).replace(/\D/g, '')
  if (s.length > largo) throw new Error(`El valor ${v} no entra en ${largo} posiciones.`)
  return s.padStart(largo, '0')
}
const txt = (v: string, largo: number) =>
  (v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, ' ').toUpperCase().slice(0, largo).padEnd(largo, ' ')

export const entraEnLibro = (c: Pick<Comprobante, 'tipoCbte'>) => ['A', 'B', 'M'].includes(tipoCbte(c.tipoCbte)?.letra ?? '')

/** Los renglones de un comprobante y de sus alícuotas. */
export function renglones(c: Comprobante): { cbte: string; alicuotas: string[] } {
  const gravadas = c.iva.filter(v => v.alicuota !== 'exento')
  // Sin gravado (todo exento), ARCA pide igual una alícuota: 0 % con importe 0.
  const alic = gravadas.length ? gravadas : [{ id: ID_IVA['0'], alicuota: '0', base: 0, importe: 0 }]
  const codigoOperacion = gravadas.length ? '0' : c.impOpEx ? 'E' : 'N'
  const cbte = [
    c.fecha, num(c.tipoCbte, 3), num(c.ptoVta, 5), num(c.numero ?? 0, 20), num(c.numero ?? 0, 20),
    num(c.docTipo, 2), num(c.docNro || 0, 20), txt(c.receptorNombre ?? (c.docTipo === 99 ? 'CONSUMIDOR FINAL' : ''), 30),
    num(c.impTotal, 15), num(0, 15), num(0, 15), num(c.impOpEx, 15), num(0, 15), num(0, 15), num(0, 15), num(0, 15),
    'PES', '0001000000', String(alic.length), codigoOperacion, num(0, 15), '00000000',
  ].join('')
  const alicuotas = alic.map(v => [num(c.tipoCbte, 3), num(c.ptoVta, 5), num(c.numero ?? 0, 20), num(v.base, 15), num(v.id, 4), num(v.importe, 15)].join(''))
  return { cbte, alicuotas }
}

/** Los dos archivos (texto, con CRLF). */
export function libroIvaVentas(cs: Comprobante[]): { comprobantes: string; alicuotas: string; cantidad: number } {
  const lista = cs.filter(c => c.estado === 'autorizado' && entraEnLibro(c)).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.ptoVta - b.ptoVta || a.tipoCbte - b.tipoCbte || (a.numero ?? 0) - (b.numero ?? 0))
  const r = lista.map(renglones)
  return { comprobantes: r.map(x => x.cbte).join('\r\n') + (r.length ? '\r\n' : ''), alicuotas: r.flatMap(x => x.alicuotas).join('\r\n') + (r.length ? '\r\n' : ''), cantidad: lista.length }
}
