import { formatearPesos } from '../dinero'
import type { Bloque, Raster } from '../ticket/escpos'
import { formatoCuit } from './cuit'
import { fechaLegible } from './armar'
import { CONSUMIDOR_FINAL, NOMBRE_CONDICION, NOMBRE_DOC, codigo3, nombreCondicionReceptor, tipoCbte } from './tipos'
import type { DatosFiscales } from './config'
import type { Comprobante } from './emitir'

// Ticket térmico fiscal (40, ArcaCobro.dc.html). El emisor es el comercio: Velora no aparece.
//  - Encabezado: fantasía, razón social, CUIT, domicilio, IIBB, inicio de actividades y condición.
//  - Letra grande, tipo y código, punto de venta y número, fecha.
//  - Receptor o "A CONSUMIDOR FINAL".
//  - Ítems (A y M: neto e IVA por ítem; B y C: con el IVA incluido) y totales (A: neto por alícuota e IVA).
//  - Transparencia Fiscal (Ley 27.743): responsable inscripto con consumidor final.
//  - QR de ARCA, CAE y vencimiento. Sin CAE (en cola): "Comprobante pendiente de autorización de ARCA".

const $ = (c: number) => formatearPesos(c)
const pv4 = (n: number) => String(n).padStart(4, '0')
const n8 = (n: number | null) => (n ? String(n).padStart(8, '0') : '········')

export const numeroComprobante = (c: Pick<Comprobante, 'ptoVta' | 'numero'>) => `${pv4(c.ptoVta)}-${n8(c.numero)}`
export const nombreComprobante = (c: Pick<Comprobante, 'tipoCbte' | 'ptoVta' | 'numero'>) => `${tipoCbte(c.tipoCbte)?.nombre ?? 'Comprobante'} ${numeroComprobante(c)}`

/** ¿Lleva el régimen de Transparencia Fiscal? (responsable inscripto, a consumidor final). */
export const llevaTransparencia = (fiscal: Pick<DatosFiscales, 'condicion'>, c: Pick<Comprobante, 'condicionIvaReceptor' | 'tipoCbte'>) =>
  fiscal.condicion === 'ri' && c.condicionIvaReceptor === CONSUMIDOR_FINAL && tipoCbte(c.tipoCbte)?.letra === 'B'

export interface ExtrasFiscal { logo?: Raster | null; logoUrl?: string | null; formaPago?: string | null; qr: string | null; hora?: string; reimpresion?: boolean }

export function armarTicketFiscal(c: Comprobante, fiscal: DatosFiscales, ex: ExtrasFiscal): Bloque[] {
  const t = tipoCbte(c.tipoCbte)
  const letra = t?.letra ?? ''
  const discrimina = letra === 'A' || letra === 'M'
  const b: Bloque[] = []
  if (ex.reimpresion) b.push({ tipo: 'texto', texto: '*** REIMPRESIÓN ***', alinear: 'centro', negrita: true }, { tipo: 'espacio' })
  if (ex.logo) b.push({ tipo: 'imagen', raster: ex.logo, url: ex.logoUrl ?? undefined })
  if (fiscal.fantasia.trim()) b.push({ tipo: 'texto', texto: fiscal.fantasia.trim().toUpperCase(), alinear: 'centro', negrita: true, grande: true })
  b.push({ tipo: 'texto', texto: fiscal.razonSocial, alinear: 'centro', negrita: !fiscal.fantasia.trim() })
  b.push({ tipo: 'texto', texto: `CUIT ${formatoCuit(fiscal.cuit)}`, alinear: 'centro' })
  if (fiscal.domicilio) b.push({ tipo: 'texto', texto: fiscal.domicilio, alinear: 'centro' })
  const iibb = [fiscal.iibb && `IIBB ${fiscal.iibb}`, fiscal.inicioActividades && `Inicio act. ${fiscal.inicioActividades.split('-').reverse().join('/')}`].filter(Boolean).join(' · ')
  if (iibb) b.push({ tipo: 'texto', texto: iibb, alinear: 'centro', gris: true })
  b.push({ tipo: 'texto', texto: NOMBRE_CONDICION[fiscal.condicion], alinear: 'centro' })
  b.push({ tipo: 'separador' })

  b.push({ tipo: 'texto', texto: letra, alinear: 'centro', negrita: true, grande: true })
  b.push({ tipo: 'texto', texto: `${(t?.nombre ?? 'COMPROBANTE').toUpperCase()} · COD. ${codigo3(c.tipoCbte)}`, alinear: 'centro', negrita: true })
  b.push({ tipo: 'texto', texto: `N° ${numeroComprobante(c)}`, alinear: 'centro', negrita: true })
  b.push({ tipo: 'texto', texto: `Fecha ${fechaLegible(c.fecha)}${ex.hora ? ` ${ex.hora}` : ''}`, alinear: 'centro' })
  if (c.docTipo === 99 && c.condicionIvaReceptor === CONSUMIDOR_FINAL) b.push({ tipo: 'texto', texto: 'A CONSUMIDOR FINAL', alinear: 'centro', negrita: true })
  else {
    b.push({ tipo: 'texto', texto: `Cliente: ${c.receptorNombre ?? ''}`.trim() })
    b.push({ tipo: 'texto', texto: `${NOMBRE_DOC[c.docTipo] ?? 'Doc.'} ${c.docTipo === 80 || c.docTipo === 86 ? formatoCuit(c.docNro) : c.docNro} · ${nombreCondicionReceptor(c.condicionIvaReceptor)}` })
    if (c.receptorDomicilio) b.push({ tipo: 'texto', texto: c.receptorDomicilio, gris: true })
  }
  b.push({ tipo: 'separador' })

  for (const i of c.items) {
    b.push({ tipo: 'fila', izq: `${i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })} ${i.nombre}`, der: $(discrimina ? i.neto : i.total) })
    if (discrimina) b.push({ tipo: 'texto', texto: `  IVA ${i.alicuota === 'exento' ? 'exento' : `${i.alicuota.replace('.', ',')} %`} · ${$(i.ivaImporte)}`, gris: true })
  }
  b.push({ tipo: 'separador' })
  if (discrimina) {
    for (const v of c.iva) b.push({ tipo: 'fila', izq: `Neto gravado ${v.alicuota.replace('.', ',')} %`, der: $(v.base) })
    for (const v of c.iva) b.push({ tipo: 'fila', izq: `IVA ${v.alicuota.replace('.', ',')} %`, der: $(v.importe) })
    if (c.impOpEx) b.push({ tipo: 'fila', izq: 'Exento', der: $(c.impOpEx) })
  }
  b.push({ tipo: 'fila', izq: 'TOTAL', der: $(c.impTotal), negrita: true, grande: true })
  if (ex.formaPago) b.push({ tipo: 'texto', texto: `Pagó con ${ex.formaPago}`, gris: true })

  if (llevaTransparencia(fiscal, c)) {
    b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: 'Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)', negrita: true },
      { tipo: 'fila', izq: 'IVA contenido', der: $(c.impIva) }, { tipo: 'fila', izq: 'Otros imp. nac. indirectos', der: $(0) })
  }

  b.push({ tipo: 'espacio' })
  if (c.estado === 'autorizado' && c.cae && ex.qr) {
    b.push({ tipo: 'qr', datos: ex.qr, mm: 30 })
    b.push({ tipo: 'texto', texto: `CAE ${c.cae}`, alinear: 'centro', negrita: true })
    if (c.caeVto) b.push({ tipo: 'texto', texto: `Vto. CAE ${fechaLegible(c.caeVto)}`, alinear: 'centro' })
    b.push({ tipo: 'texto', texto: 'Comprobante autorizado por ARCA', alinear: 'centro', gris: true })
  } else {
    b.push({ tipo: 'recuadro', bloques: [
      { tipo: 'texto', texto: 'COMPROBANTE PENDIENTE DE AUTORIZACIÓN DE ARCA', alinear: 'centro', negrita: true },
      { tipo: 'texto', texto: 'Se emite solo apenas vuelva la conexión. Pedí el comprobante con su CAE.', alinear: 'centro' },
    ] })
  }
  b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: '¡Gracias por tu compra!', alinear: 'centro' })
  return b
}
