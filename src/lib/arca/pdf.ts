import { createElement } from 'react'
import { pdf } from '@react-pdf/renderer'
import { appDataDir, join } from '@tauri-apps/api/path'
import { mkdir, writeFile } from '@tauri-apps/plugin-fs'
import { getDb } from '../../db'
import { generarYAbrirPDF, guardarPDFEnDescargas } from '../pdf/generarPDF'
import { PDFFactura } from '../pdf/documentos/PDFFactura'
import { abrirConVisor, type Adjunto } from '../adjuntos'
import { leerFiscal } from './config'
import { qrDe } from './facturar'
import { nombreComprobante } from './ticket'
import type { Comprobante } from './emitir'

// PDF A4 del comprobante (40): para mandar por WhatsApp o mail. 40b: al autorizarse queda guardado
// en la venta como adjunto, así se reenvía igual aunque después cambien los datos del comercio.

const nombreArchivo = (c: Comprobante) => `${nombreComprobante(c).replace(/[^\w-]+/g, '_')}.pdf`

async function documento(c: Comprobante) {
  const fiscal = await leerFiscal()
  return createElement(PDFFactura, { c, fiscal, qr: await qrDe(c, fiscal) })
}

/** Dónde queda: en la venta si la hay, si no en el comprobante. */
const destino = (c: Comprobante) => (c.ventaPosId ? { entidad: 'venta', id: c.ventaPosId } : { entidad: 'comprobante_arca', id: c.id })

async function adjuntoDe(c: Comprobante): Promise<Adjunto | null> {
  const db = await getDb()
  const d = destino(c)
  const [r] = await db.select<any[]>(`SELECT * FROM adjuntos WHERE entidad = ? AND entidad_id = ? AND nombre = ? ORDER BY id DESC LIMIT 1`, [d.entidad, d.id, nombreArchivo(c)])
  return r ? { id: r.id, entidad: r.entidad, entidadId: r.entidad_id, ruta: r.ruta, nombre: r.nombre, tipo: r.tipo, creadoEn: r.creado_en } as Adjunto : null
}

/** Guarda el PDF del comprobante autorizado como adjunto (una vez). */
export async function guardarPdfAdjunto(c: Comprobante): Promise<void> {
  if (c.estado !== 'autorizado' || await adjuntoDe(c)) return
  const blob = await pdf(await documento(c) as never).toBlob()
  const relativa = 'adjuntos/facturas'
  const carpeta = await join(await appDataDir(), 'adjuntos', 'facturas')
  await mkdir(carpeta, { recursive: true })
  const archivo = `${Date.now()}-${nombreArchivo(c)}`
  await writeFile(await join(carpeta, archivo), new Uint8Array(await blob.arrayBuffer()))
  const d = destino(c)
  const db = await getDb()
  await db.execute('INSERT INTO adjuntos (entidad, entidad_id, ruta, nombre, tipo, creado_en) VALUES (?, ?, ?, ?, ?, ?)',
    [d.entidad, d.id, `${relativa}/${archivo}`, nombreArchivo(c), 'pdf', new Date().toISOString()])
}

/** Abre el PDF (el guardado al autorizarse; si no está, lo arma). */
export async function pdfComprobante(c: Comprobante): Promise<boolean> {
  void import('../documentos/eventos').then(m => m.registrarEventoDoc('factura', c.id, 'impreso', 'En A4'))
  const a = await adjuntoDe(c)
  if (a) { await abrirConVisor(a); return true }
  return generarYAbrirPDF(await documento(c) as never, nombreArchivo(c))
}

/** Lo guarda en Descargas (para WhatsApp). Devuelve la ruta. */
export async function pdfComprobanteEnDescargas(c: Comprobante): Promise<string | null> {
  const r = await guardarPDFEnDescargas(await documento(c) as never, nombreArchivo(c))
  if (r) void import('../documentos/eventos').then(m => m.registrarEventoDoc('factura', c.id, 'guardado_pdf', 'En Descargas'))
  return r
}

/** 42b: el documento del comprobante (para la vista previa y el envío de Documentos). */
export const documentoComprobante = documento
export const nombreArchivoComprobante = nombreArchivo
