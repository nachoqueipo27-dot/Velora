import { open } from '@tauri-apps/plugin-dialog'
import { copyFile, exists, mkdir, readFile, remove, stat, writeFile } from '@tauri-apps/plugin-fs'
import { appDataDir, join } from '@tauri-apps/api/path'
import { openPath } from '@tauri-apps/plugin-opener'
import { getDb } from '../db'
import { exigirEditar } from './permisos'

// Fotos o PDF del remito / factura de una recepción y, desde 39c, las fotos de antes y después y
// los consentimientos de la ficha del cliente (siempre solo en esta PC: la tabla no se sincroniza,
// y la carpeta adjuntos/ entra en los backups).
//  - Se copian a <datos de la app>/adjuntos/recepciones/<numero>/ y se registran en `adjuntos`
//    con la ruta RELATIVA a la carpeta de datos (así funcionan después de restaurar un backup).
//  - Las fotos se achican antes de guardar (lado mayor 1600 px, JPG calidad 80).
//  - Los PDF se guardan como están, hasta 10 MB.

export type TipoAdjunto = 'imagen' | 'pdf'

export interface Adjunto {
  id: number
  entidad: string
  entidadId: number
  /** Relativa a la carpeta de datos: 'adjuntos/recepciones/0001/…'. */
  ruta: string
  nombre: string
  tipo: TipoAdjunto
  creadoEn: string
  /** 39c: el turno de la foto y si es de antes o de después. */
  citaId?: number | null
  etiqueta?: string | null
}

export const CARPETA_ADJUNTOS = 'adjuntos'
const LADO_MAX = 1600
const CALIDAD_JPG = 0.8
const MAX_PDF = 10 * 1024 * 1024
const EXTENSIONES = ['jpg', 'jpeg', 'png', 'pdf']

const extension = (ruta: string) => (ruta.split(/[\\/]/).pop() ?? '').split('.').pop()?.toLowerCase() ?? ''
const nombreArchivo = (ruta: string) => ruta.split(/[\\/]/).pop() ?? 'archivo'

/** ¿Se puede adjuntar este archivo? (JPG, PNG o PDF). */
export const esAdjuntable = (ruta: string) => EXTENSIONES.includes(extension(ruta))

/** Diálogo del sistema: uno o varios JPG, PNG o PDF. */
export async function elegirArchivos(titulo = 'Elegí las fotos o el PDF del remito'): Promise<string[]> {
  const r = await open({
    multiple: true, title: titulo,
    filters: [{ name: 'Fotos o PDF', extensions: EXTENSIONES }],
  })
  if (!r) return []
  return Array.isArray(r) ? r : [r]
}

/** Ruta absoluta de un adjunto. */
export async function rutaAbsoluta(a: Adjunto): Promise<string> {
  return join(await appDataDir(), ...a.ruta.split('/'))
}

/** Achica una foto (lado mayor 1600 px) y la devuelve como JPG calidad 80. */
async function achicarFoto(bytes: Uint8Array, tipoMime: string): Promise<Uint8Array> {
  const imagen = await createImageBitmap(new Blob([bytes.slice()], { type: tipoMime }))
  const escala = Math.min(1, LADO_MAX / Math.max(imagen.width, imagen.height))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(1, Math.round(imagen.width * escala))
  lienzo.height = Math.max(1, Math.round(imagen.height * escala))
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo procesar la foto.')
  // Fondo blanco: un PNG con transparencia no queda negro al pasarlo a JPG.
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, lienzo.width, lienzo.height)
  ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
  imagen.close()
  const blob = await new Promise<Blob | null>(res => lienzo.toBlob(res, 'image/jpeg', CALIDAD_JPG))
  if (!blob) throw new Error('No se pudo procesar la foto.')
  return new Uint8Array(await blob.arrayBuffer())
}

const mapAdjunto = (r: any): Adjunto => ({
  id: r.id, entidad: r.entidad, entidadId: r.entidad_id, ruta: r.ruta, nombre: r.nombre,
  tipo: r.tipo === 'pdf' ? 'pdf' : 'imagen', creadoEn: r.creado_en, citaId: r.cita_id ?? null, etiqueta: r.etiqueta ?? null,
})

export async function listarAdjuntos(entidad: string, entidadId: number): Promise<Adjunto[]> {
  const db = await getDb()
  const filas = await db.select<any[]>('SELECT * FROM adjuntos WHERE entidad = ? AND entidad_id = ? ORDER BY id', [entidad, entidadId])
  return filas.map(mapAdjunto)
}

/**
 * Copia los archivos a la carpeta de la recepción y los registra. Devuelve los adjuntos
 * creados y, aparte, un mensaje por cada archivo que no se pudo (los demás siguen).
 */
export async function adjuntarARecepcion(
  recepcion: { id: number; numero: number }, rutas: string[],
): Promise<{ agregados: Adjunto[]; errores: string[] }> {
  exigirEditar('proveedores')
  return adjuntarA('recepcion', recepcion.id, `${CARPETA_ADJUNTOS}/recepciones/${String(recepcion.numero).padStart(4, '0')}`, rutas)
}

/** Copia los archivos a `relativa` (dentro de la carpeta de datos) y los registra para la entidad. */
export async function adjuntarA(
  entidad: string, entidadId: number, relativa: string, rutas: string[], extra: { citaId?: number | null; etiqueta?: string | null } = {},
): Promise<{ agregados: Adjunto[]; errores: string[] }> {
  const db = await getDb()
  const carpeta = await join(await appDataDir(), ...relativa.split('/'))
  await mkdir(carpeta, { recursive: true })

  const agregados: Adjunto[] = []
  const errores: string[] = []
  for (const [i, origen] of rutas.entries()) {
    const nombre = nombreArchivo(origen)
    const ext = extension(origen)
    try {
      if (!EXTENSIONES.includes(ext)) throw new Error('solo se aceptan JPG, PNG o PDF')
      const base = `${Date.now()}-${i}-${nombre.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 40) || 'remito'}`
      let archivo: string
      let tipo: TipoAdjunto
      if (ext === 'pdf') {
        const info = await stat(origen)
        if (info.size > MAX_PDF) throw new Error('el PDF pesa más de 10 MB')
        archivo = `${base}.pdf`
        tipo = 'pdf'
        await copyFile(origen, await join(carpeta, archivo))
      } else {
        const bytes = await readFile(origen)
        archivo = `${base}.jpg`
        tipo = 'imagen'
        await writeFile(await join(carpeta, archivo), await achicarFoto(bytes, ext === 'png' ? 'image/png' : 'image/jpeg'))
      }
      const ahora = new Date().toISOString()
      const ruta = `${relativa}/${archivo}`
      const res = await db.execute(
        'INSERT INTO adjuntos (entidad, entidad_id, ruta, nombre, tipo, creado_en, cita_id, etiqueta) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [entidad, entidadId, ruta, nombre, tipo, ahora, extra.citaId ?? null, extra.etiqueta ?? null])
      agregados.push({ id: Number(res.lastInsertId), entidad, entidadId, ruta, nombre, tipo, creadoEn: ahora, citaId: extra.citaId ?? null, etiqueta: extra.etiqueta ?? null })
    } catch (e) {
      console.error('adjuntar', origen, e)
      errores.push(`${nombre}: ${e instanceof Error ? e.message : 'no se pudo adjuntar'}`)
    }
  }
  return { agregados, errores }
}

/** Guarda una foto ya tomada (cámara web, 39c): la achica y la registra. */
export async function guardarFoto(
  entidad: string, entidadId: number, relativa: string, bytes: Uint8Array, extra: { citaId?: number | null; etiqueta?: string | null; nombre?: string } = {},
): Promise<Adjunto> {
  const db = await getDb()
  const carpeta = await join(await appDataDir(), ...relativa.split('/'))
  await mkdir(carpeta, { recursive: true })
  const archivo = `${Date.now()}-camara.jpg`
  await writeFile(await join(carpeta, archivo), await achicarFoto(bytes, 'image/jpeg'))
  const ahora = new Date().toISOString()
  const ruta = `${relativa}/${archivo}`
  const nombre = extra.nombre ?? 'Foto de la cámara'
  const res = await db.execute(
    'INSERT INTO adjuntos (entidad, entidad_id, ruta, nombre, tipo, creado_en, cita_id, etiqueta) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [entidad, entidadId, ruta, nombre, 'imagen', ahora, extra.citaId ?? null, extra.etiqueta ?? null])
  return { id: Number(res.lastInsertId), entidad, entidadId, ruta, nombre, tipo: 'imagen', creadoEn: ahora, citaId: extra.citaId ?? null, etiqueta: extra.etiqueta ?? null }
}

/** 52: guarda un archivo que ya está en memoria (el comprobante de un pedido online): la foto achicada o el PDF tal cual. */
export async function guardarArchivo(
  entidad: string, entidadId: number, relativa: string, bytes: Uint8Array, nombre: string, mime: string,
): Promise<Adjunto> {
  const pdf = mime === 'application/pdf' || nombre.toLowerCase().endsWith('.pdf')
  if (pdf && bytes.length > MAX_PDF) throw new Error('El PDF pesa más de 10 MB.')
  const db = await getDb()
  const carpeta = await join(await appDataDir(), ...relativa.split('/'))
  await mkdir(carpeta, { recursive: true })
  const archivo = `${Date.now()}-${nombre.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 40) || 'archivo'}.${pdf ? 'pdf' : 'jpg'}`
  await writeFile(await join(carpeta, archivo), pdf ? bytes : await achicarFoto(bytes, mime || 'image/jpeg'))
  const ahora = new Date().toISOString()
  const ruta = `${relativa}/${archivo}`
  const tipo: TipoAdjunto = pdf ? 'pdf' : 'imagen'
  const res = await db.execute('INSERT INTO adjuntos (entidad, entidad_id, ruta, nombre, tipo, creado_en) VALUES (?, ?, ?, ?, ?, ?)',
    [entidad, entidadId, ruta, nombre, tipo, ahora])
  return { id: Number(res.lastInsertId), entidad, entidadId, ruta, nombre, tipo, creadoEn: ahora, citaId: null, etiqueta: null }
}

/** Quita un adjunto (archivo y registro). Solo mientras la recepción está abierta. */
export async function quitarAdjunto(a: Adjunto): Promise<void> {
  exigirEditar(a.entidad === 'recepcion' ? 'proveedores' : 'clientes')
  const db = await getDb()
  await db.execute('DELETE FROM adjuntos WHERE id = ?', [a.id])
  try {
    const ruta = await rutaAbsoluta(a)
    if (await exists(ruta)) await remove(ruta)
  } catch (e) {
    console.error('quitar adjunto', e) // el registro ya no está: el archivo suelto no molesta
  }
}

/**
 * Borra todos los adjuntos de una entidad (registros y archivos). Se usa al descartar una
 * recepción: sus fotos y PDF ya no le sirven a nadie. Un archivo que no se pudo borrar queda
 * suelto en la carpeta, sin registro (no molesta).
 */
export async function borrarAdjuntosDe(entidad: string, entidadId: number): Promise<void> {
  const db = await getDb()
  const lista = await listarAdjuntos(entidad, entidadId)
  if (lista.length === 0) return
  await db.execute('DELETE FROM adjuntos WHERE entidad = ? AND entidad_id = ?', [entidad, entidadId])
  for (const a of lista) {
    try {
      const ruta = await rutaAbsoluta(a)
      if (await exists(ruta)) await remove(ruta)
    } catch (e) {
      console.error('borrar adjunto', a.ruta, e)
    }
  }
}

/** URL para mostrar una foto en pantalla (el que la usa la libera con URL.revokeObjectURL). */
export async function urlDeImagen(a: Adjunto): Promise<string> {
  const bytes = await readFile(await rutaAbsoluta(a))
  return URL.createObjectURL(new Blob([bytes.slice()], { type: 'image/jpeg' }))
}

/** Abre el archivo con el visor de fotos o de PDF del sistema. */
export async function abrirConVisor(a: Adjunto): Promise<void> {
  await openPath(await rutaAbsoluta(a))
}
