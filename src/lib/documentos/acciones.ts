import { save } from '@tauri-apps/plugin-dialog'
import { writeFile } from '@tauri-apps/plugin-fs'
import { getDb } from '../../db'
import { generarYAbrirPDF, generarYDescargarPDF } from '../pdf/generarPDF'
import { armarZip } from '../zip'
import { armarDocumento, bytesDe } from './generar'
import { registrarEventoDoc } from './eventos'
import type { DocEmitido } from './emitidos'

// Imprimir, guardar y reimprimir documentos (42b, Documentos → Emitidos y Ver).

/** ¿Se puede mandar a la ticketera? (tickets y facturas: el ticket fiscal) */
export const vaATicketera = (d: Pick<DocEmitido, 'tipo'>) => d.tipo === 'ticket' || d.tipo === 'factura'

async function yaImpreso(d: DocEmitido): Promise<boolean> {
  const db = await getDb()
  const [r] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM documentos_eventos WHERE tipo = ? AND documento_id = ? AND evento IN ('impreso', 'reimpreso')`, [d.tipo, d.id])
  return (r?.n ?? 0) > 0
}

/** Imprime en la ticketera (tickets y facturas) o abre el PDF A4 para imprimir. */
export async function imprimirDoc(d: DocEmitido, destino: 'ticketera' | 'a4'): Promise<{ ok: boolean; mensaje?: string }> {
  if (destino === 'ticketera' && d.tipo === 'ticket') {
    const { imprimirVenta } = await import('../ticket/imprimir')
    const r = await imprimirVenta(d.id, { reimpresion: true })
    return r.ok ? { ok: true } : { ok: false, mensaje: r.mensaje }
  }
  if (destino === 'ticketera' && d.tipo === 'factura') {
    const { leerComprobante } = await import('../arca/emitir')
    const { imprimirComprobante } = await import('../arca/facturar')
    const c = await leerComprobante(d.id)
    if (!c) return { ok: false, mensaje: 'No se encontró el comprobante.' }
    const r = await imprimirComprobante(c, { reimpresion: true })
    return r.ok ? { ok: true } : { ok: false, mensaje: r.mensaje }
  }
  const a = await armarDocumento(d.tipo, d.id)
  if (!a) return { ok: false, mensaje: 'Este documento no tiene PDF para imprimir.' }
  const reimpreso = await yaImpreso(d)
  const ok = await generarYAbrirPDF(a.elemento, a.archivo)
  if (ok) await registrarEventoDoc(d.tipo, d.id, reimpreso ? 'reimpreso' : 'impreso', 'En A4')
  return ok ? { ok: true } : { ok: false, mensaje: 'No se pudo abrir el PDF.' }
}

/** "Guardar como PDF" con el diálogo de Windows. */
export async function guardarDocPDF(d: DocEmitido): Promise<boolean> {
  const a = await armarDocumento(d.tipo, d.id)
  if (!a) return false
  const ok = await generarYDescargarPDF(a.elemento, a.archivo)
  if (ok) await registrarEventoDoc(d.tipo, d.id, 'guardado_pdf')
  return ok
}

/** Varios juntos: un ZIP con un PDF por documento. Devuelve cuántos guardó (0 si se canceló). */
export async function guardarVarios(docs: DocEmitido[], avisar: (t: string) => void = () => {}): Promise<number> {
  const ruta = await save({ defaultPath: `documentos-${new Date().toISOString().slice(0, 10)}.zip`, filters: [{ name: 'ZIP', extensions: ['zip'] }] })
  if (!ruta) return 0
  const archivos: { ruta: string; datos: Uint8Array }[] = []
  for (const [i, d] of docs.entries()) {
    avisar(`Armando ${i + 1} de ${docs.length}…`)
    const a = await armarDocumento(d.tipo, d.id)
    if (a) archivos.push({ ruta: a.archivo, datos: await bytesDe(a.elemento) })
  }
  await writeFile(ruta, armarZip(archivos))
  for (const d of docs) await registrarEventoDoc(d.tipo, d.id, 'guardado_pdf', 'Junto con otros (ZIP)')
  return archivos.length
}

/** Varios juntos: se abre cada PDF para imprimir (hasta 15). */
export async function imprimirVarios(docs: DocEmitido[]): Promise<number> {
  let n = 0
  for (const d of docs.slice(0, 15)) if ((await imprimirDoc(d, 'a4')).ok) n++
  return n
}
