import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { readFile } from '@tauri-apps/plugin-fs'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { EXTENSIONES } from './leer'

// Elegir o arrastrar la planilla (desde 3.4.0). El archivo se lee en la PC; nada sale de acá.

export interface ArchivoElegido { nombre: string; bytes: Uint8Array }

const MAX_BYTES = 40 * 1024 * 1024

const nombreDe = (ruta: string) => ruta.split(/[\\/]/).pop() ?? ruta

async function leer(ruta: string): Promise<ArchivoElegido> {
  const nombre = nombreDe(ruta)
  const ext = nombre.split('.').pop()?.toLowerCase() ?? ''
  if (!EXTENSIONES.includes(ext)) throw new Error('Elegí un archivo .xlsx, .xls o .csv.')
  const bytes = await readFile(ruta)
  if (bytes.byteLength > MAX_BYTES) throw new Error('El archivo es demasiado grande (más de 40 MB). Dividilo en partes.')
  return { nombre, bytes }
}

/** Diálogo de Windows para elegir la planilla. null si canceló. */
export async function elegirArchivo(): Promise<ArchivoElegido | null> {
  const ruta = await open({ multiple: false, directory: false, filters: [{ name: 'Excel o CSV', extensions: EXTENSIONES }] })
  if (!ruta || Array.isArray(ruta)) return null
  return leer(ruta)
}

/** 42c: varios archivos de una vez (importar el historial). Vacío si canceló. */
export async function elegirArchivos(): Promise<ArchivoElegido[]> {
  const rutas = await open({ multiple: true, directory: false, filters: [{ name: 'Excel o CSV', extensions: EXTENSIONES }] })
  if (!rutas) return []
  return Promise.all((Array.isArray(rutas) ? rutas : [rutas]).map(leer))
}

/** 42c: como useArrastrarArchivo, pero llegan todos los archivos soltados. */
export function useArrastrarArchivos(activo: boolean, onArchivo: (a: ArchivoElegido) => void, onError: (e: unknown) => void): boolean {
  const [encima, setEncima] = useState(false)
  const ref = useRef({ onArchivo, onError })
  ref.current = { onArchivo, onError }
  useEffect(() => {
    if (!activo) return
    let quitar: (() => void) | null = null
    let vivo = true
    void getCurrentWebview().onDragDropEvent(ev => {
      const p = ev.payload
      if (p.type === 'enter' || p.type === 'over') setEncima(true)
      else if (p.type === 'leave') setEncima(false)
      else if (p.type === 'drop') {
        setEncima(false)
        for (const ruta of p.paths) leer(ruta).then(a => ref.current.onArchivo(a)).catch(e => ref.current.onError(e))
      }
    }).then(fn => { if (vivo) quitar = fn; else fn() }).catch(e => console.error('arrastrar archivos', e))
    return () => { vivo = false; quitar?.(); setEncima(false) }
  }, [activo])
  return encima
}

/** Mientras `activo`, un archivo soltado sobre la ventana llega a `onArchivo`. Devuelve si hay uno encima. */
export function useArrastrarArchivo(activo: boolean, onArchivo: (a: ArchivoElegido) => void, onError: (e: unknown) => void): boolean {
  const [encima, setEncima] = useState(false)
  const ref = useRef({ onArchivo, onError })
  ref.current = { onArchivo, onError }
  useEffect(() => {
    if (!activo) return
    let quitar: (() => void) | null = null
    let vivo = true
    void getCurrentWebview().onDragDropEvent(ev => {
      const p = ev.payload
      if (p.type === 'enter' || p.type === 'over') setEncima(true)
      else if (p.type === 'leave') setEncima(false)
      else if (p.type === 'drop') {
        setEncima(false)
        const ruta = p.paths[0]
        if (ruta) leer(ruta).then(a => ref.current.onArchivo(a)).catch(e => ref.current.onError(e))
      }
    }).then(fn => { if (vivo) quitar = fn; else fn() }).catch(e => console.error('arrastrar archivo', e))
    return () => { vivo = false; quitar?.(); setEncima(false) }
  }, [activo])
  return encima
}
