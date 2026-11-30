import { invoke } from '@tauri-apps/api/core'
import { documentDir, join } from '@tauri-apps/api/path'
import { exists, mkdir, writeFile } from '@tauri-apps/plugin-fs'
import { revealItemInDir } from '@tauri-apps/plugin-opener'

// Carpetas de Velora en Documentos (42b): Documentos\Velora\Enviados (lo que se manda por WhatsApp),
// Documentos\Velora\Soporte (captura y diagnóstico) y Documentos\Velora\Contador.

export type CarpetaVelora = 'Enviados' | 'Soporte' | 'Contador'

export async function carpetaVelora(sub: CarpetaVelora): Promise<string> {
  const c = await join(await documentDir(), 'Velora', sub)
  if (!(await exists(c))) await mkdir(c, { recursive: true })
  return c
}

/** Nombre de archivo sin caracteres raros. */
export const nombreSeguro = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 120)

export async function guardarEnCarpeta(sub: CarpetaVelora, nombre: string, bytes: Uint8Array): Promise<string> {
  const ruta = await join(await carpetaVelora(sub), nombreSeguro(nombre))
  await writeFile(ruta, bytes)
  return ruta
}

/** Deja el archivo en el portapapeles como archivo (se pega con Ctrl V en WhatsApp). false si no se pudo. */
export async function copiarArchivo(ruta: string): Promise<boolean> {
  try { await invoke('copiar_archivo_portapapeles', { ruta }); return true } catch (e) { console.error('portapapeles', e); return false }
}

/** Varios archivos juntos en el portapapeles (Soporte: captura y diagnóstico). false si no se pudo. */
export async function copiarArchivos(rutas: string[]): Promise<boolean> {
  try { await invoke('copiar_archivos_portapapeles', { rutas }); return true } catch (e) { console.error('portapapeles', e); return false }
}

/** Abre el Explorador con el archivo seleccionado. */
export async function mostrarEnCarpeta(ruta: string): Promise<void> {
  try { await revealItemInDir(ruta) } catch (e) { console.error('mostrar en la carpeta', e) }
}

/** Captura de la ventana de Velora (PNG). */
export async function capturarVentana(ruta: string): Promise<void> {
  await invoke('capturar_ventana', { ruta })
}
