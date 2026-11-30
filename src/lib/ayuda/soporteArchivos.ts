import { appDataDir, documentDir, join } from '@tauri-apps/api/path'
import { exists, mkdir, readDir, remove } from '@tauri-apps/plugin-fs'

// Archivos de Soporte (42d, arreglo de 42b):
//  - La captura de la pantalla se saca al ir a Soporte, pero en una carpeta temporal de la app; recién
//    al tocar «Abrir WhatsApp» o «Copiar el mensaje» se guarda en Documentos\Velora\Soporte. Si la
//    persona sale sin mandar, no queda nada guardado.
//  - Al abrir Velora se borran las capturas y diagnósticos de Documentos\Velora\Soporte de más de
//    30 días, y lo que haya quedado en la carpeta temporal.

export const DIAS_SOPORTE = 30
const NOMBRE = /^(captura|diagnostico)-(\d{4})(\d{2})(\d{2})-\d{6}\.(png|txt)$/

/** De los nombres de archivo de la carpeta Soporte, los de más de `dias` días (por la fecha del nombre). PURO. */
export function archivosVencidos(nombres: string[], hoy: Date, dias = DIAS_SOPORTE): string[] {
  // Por día (sin la hora): lo de hace exactamente 30 días todavía queda.
  const limite = Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate()) - dias * 86400000
  return nombres.filter(n => {
    const m = NOMBRE.exec(n)
    if (!m) return false // otros archivos de la persona: no se tocan
    return Date.UTC(Number(m[2]), Number(m[3]) - 1, Number(m[4])) < limite
  })
}

/** Carpeta temporal de la app para la captura que todavía no se mandó. */
export async function carpetaTemporalSoporte(): Promise<string> {
  const c = await join(await appDataDir(), 'soporte-temp')
  if (!(await exists(c))) await mkdir(c, { recursive: true })
  return c
}

/** Borra un archivo si existe (sin errores si no está). */
export async function borrarSiExiste(ruta: string): Promise<void> {
  try { if (await exists(ruta)) await remove(ruta) } catch (e) { console.error('soporte: borrar', e) }
}

/** Al abrir Velora: lo de más de 30 días en Documentos\Velora\Soporte y la carpeta temporal. */
export async function limpiarSoporte(hoy = new Date()): Promise<number> {
  let borrados = 0
  try {
    const temp = await join(await appDataDir(), 'soporte-temp')
    if (await exists(temp)) await remove(temp, { recursive: true })
  } catch (e) { console.error('soporte: carpeta temporal', e) }
  try {
    const carpeta = await join(await documentDir(), 'Velora', 'Soporte')
    if (!(await exists(carpeta))) return 0
    const nombres = (await readDir(carpeta)).filter(e => e.isFile).map(e => e.name)
    for (const n of archivosVencidos(nombres, hoy)) { await borrarSiExiste(await join(carpeta, n)); borrados++ }
  } catch (e) { console.error('soporte: limpiar', e) }
  return borrados
}
