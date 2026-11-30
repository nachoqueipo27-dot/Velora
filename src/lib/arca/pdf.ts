import { createElement } from 'react'
import { generarYAbrirPDF, guardarPDFEnDescargas } from '../pdf/generarPDF'
import { PDFFactura } from '../pdf/documentos/PDFFactura'
import { leerFiscal } from './config'
import { qrDe } from './facturar'
import { nombreComprobante } from './ticket'
import type { Comprobante } from './emitir'

// PDF A4 del comprobante (40): para mandar por WhatsApp o mail. Se abre con el visor (queda en la
// carpeta de impresiones) o se deja en Descargas para arrastrarlo al chat.

const nombreArchivo = (c: Comprobante) => `${nombreComprobante(c).replace(/[^\w-]+/g, '_')}.pdf`

async function documento(c: Comprobante) {
  const fiscal = await leerFiscal()
  return createElement(PDFFactura, { c, fiscal, qr: await qrDe(c, fiscal) })
}

export async function pdfComprobante(c: Comprobante): Promise<boolean> {
  return generarYAbrirPDF(await documento(c) as never, nombreArchivo(c))
}

/** Lo guarda en Descargas (para WhatsApp). Devuelve la ruta. */
export async function pdfComprobanteEnDescargas(c: Comprobante): Promise<string | null> {
  return guardarPDFEnDescargas(await documento(c) as never, nombreArchivo(c))
}
