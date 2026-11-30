// Tablas de ARCA (40): tipos de comprobante, alícuotas de IVA, documentos y condición de IVA del
// receptor. Los valores son los de los métodos FEParamGet* de WSFEv1; la condición de IVA del
// receptor válida para cada clase se toma de FEParamGetCondicionIvaReceptor (cacheada) y, sin
// conexión, de esta tabla (la publicada por ARCA para la RG 5616).

export type CondicionComercio = 'mono' | 'ri' | 'exento'
export type Letra = 'A' | 'B' | 'C' | 'M'
export type Familia = 'factura' | 'nd' | 'nc' | 'recibo' | 'fce'

export interface TipoCbte { codigo: number; letra: Letra; familia: Familia; nombre: string }

export const TIPOS_CBTE: TipoCbte[] = [
  { codigo: 1, letra: 'A', familia: 'factura', nombre: 'Factura A' },
  { codigo: 2, letra: 'A', familia: 'nd', nombre: 'Nota de débito A' },
  { codigo: 3, letra: 'A', familia: 'nc', nombre: 'Nota de crédito A' },
  { codigo: 4, letra: 'A', familia: 'recibo', nombre: 'Recibo A' },
  { codigo: 6, letra: 'B', familia: 'factura', nombre: 'Factura B' },
  { codigo: 7, letra: 'B', familia: 'nd', nombre: 'Nota de débito B' },
  { codigo: 8, letra: 'B', familia: 'nc', nombre: 'Nota de crédito B' },
  { codigo: 9, letra: 'B', familia: 'recibo', nombre: 'Recibo B' },
  { codigo: 11, letra: 'C', familia: 'factura', nombre: 'Factura C' },
  { codigo: 12, letra: 'C', familia: 'nd', nombre: 'Nota de débito C' },
  { codigo: 13, letra: 'C', familia: 'nc', nombre: 'Nota de crédito C' },
  { codigo: 15, letra: 'C', familia: 'recibo', nombre: 'Recibo C' },
  { codigo: 51, letra: 'M', familia: 'factura', nombre: 'Factura M' },
  { codigo: 52, letra: 'M', familia: 'nd', nombre: 'Nota de débito M' },
  { codigo: 53, letra: 'M', familia: 'nc', nombre: 'Nota de crédito M' },
  { codigo: 54, letra: 'M', familia: 'recibo', nombre: 'Recibo M' },
  { codigo: 201, letra: 'A', familia: 'fce', nombre: 'Factura de Crédito Electrónica MiPyME A' },
  { codigo: 206, letra: 'B', familia: 'fce', nombre: 'Factura de Crédito Electrónica MiPyME B' },
  { codigo: 211, letra: 'C', familia: 'fce', nombre: 'Factura de Crédito Electrónica MiPyME C' },
]
export const tipoCbte = (codigo: number) => TIPOS_CBTE.find(t => t.codigo === codigo) ?? null
/** "011" (el código con 3 dígitos, como se imprime). */
export const codigo3 = (c: number) => String(c).padStart(3, '0')

/** Los que puede emitir cada condición (prompt 40, según ARCA). */
export const TIPOS_DE: Record<CondicionComercio, number[]> = {
  ri: [6, 1, 51, 8, 3, 7, 2, 9, 4, 206, 201],
  mono: [11, 13, 12, 15, 211],
  exento: [11, 13, 12, 15, 211],
}
/** La Factura de Crédito MiPyME necesita CBU, vencimiento de pago y otros datos: queda para más adelante. */
export const PROXIMAMENTE = new Set([201, 206, 211])

export const NOMBRE_CONDICION: Record<CondicionComercio, string> = {
  mono: 'Responsable Monotributo', ri: 'IVA Responsable inscripto', exento: 'IVA Sujeto exento',
}

// ── IVA ──────────────────────────────────────────────────────────────────────
export type Alicuota = '21' | '10.5' | '27' | '5' | '2.5' | '0' | 'exento'
export const ALICUOTAS: { id: Alicuota; t: string }[] = [
  { id: '21', t: '21 %' }, { id: '10.5', t: '10,5 %' }, { id: '27', t: '27 %' }, { id: '5', t: '5 %' }, { id: '2.5', t: '2,5 %' }, { id: '0', t: '0 %' }, { id: 'exento', t: 'Exento' },
]
/** Id de la alícuota en ARCA (FEParamGetTiposIva). Exento no va en el array de IVA (ImpOpEx). */
export const ID_IVA: Record<Exclude<Alicuota, 'exento'>, number> = { '0': 3, '10.5': 4, '21': 5, '27': 6, '5': 8, '2.5': 9 }
export const esAlicuota = (v: unknown): v is Alicuota => typeof v === 'string' && ALICUOTAS.some(a => a.id === v)

// ── Documentos ───────────────────────────────────────────────────────────────
export const DOC = { CUIT: 80, CUIL: 86, DNI: 96, SIN: 99 } as const
export const NOMBRE_DOC: Record<number, string> = { 80: 'CUIT', 86: 'CUIL', 96: 'DNI', 99: 'Sin identificar' }

// ── Condición de IVA del receptor (RG 5616) ─────────────────────────────────
export interface CondicionReceptor { id: number; nombre: string; clases: Letra[] }
export const CONDICIONES_RECEPTOR: CondicionReceptor[] = [
  { id: 1, nombre: 'IVA Responsable inscripto', clases: ['A', 'M', 'C'] },
  { id: 6, nombre: 'Responsable Monotributo', clases: ['A', 'M', 'C'] },
  { id: 13, nombre: 'Monotributista social', clases: ['A', 'M', 'C'] },
  { id: 16, nombre: 'Monotributo trabajador independiente promovido', clases: ['A', 'M', 'C'] },
  { id: 4, nombre: 'IVA Sujeto exento', clases: ['B', 'C'] },
  { id: 5, nombre: 'Consumidor final', clases: ['B', 'C'] },
  { id: 7, nombre: 'Sujeto no categorizado', clases: ['B', 'C'] },
  { id: 8, nombre: 'Proveedor del exterior', clases: ['B', 'C'] },
  { id: 9, nombre: 'Cliente del exterior', clases: ['B', 'C'] },
  { id: 10, nombre: 'IVA Liberado – Ley 19.640', clases: ['B', 'C'] },
  { id: 15, nombre: 'IVA no alcanzado', clases: ['B', 'C'] },
]
export const CONSUMIDOR_FINAL = 5
export const nombreCondicionReceptor = (id: number) => CONDICIONES_RECEPTOR.find(c => c.id === id)?.nombre ?? `Condición ${id}`

/** La clase que va con cada condición del cliente, para un responsable inscripto: A a inscriptos y monotributistas, B al resto. */
export const letraParaReceptor = (condicionComercio: CondicionComercio, condicionReceptor: number): Letra =>
  condicionComercio !== 'ri' ? 'C' : [1, 6, 13, 16].includes(condicionReceptor) ? 'A' : 'B'

// ── Concepto ─────────────────────────────────────────────────────────────────
export const CONCEPTO = { PRODUCTOS: 1, SERVICIOS: 2, AMBOS: 3 } as const
