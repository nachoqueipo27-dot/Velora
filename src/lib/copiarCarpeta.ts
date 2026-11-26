import { copyFile, mkdir, readDir } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'

/** Copia `origen` dentro de `destino` con todo lo que tiene (los archivos que ya están se pisan). */
export async function copiarCarpeta(origen: string, destino: string): Promise<void> {
  await mkdir(destino, { recursive: true })
  for (const e of await readDir(origen)) {
    const de = await join(origen, e.name)
    const a = await join(destino, e.name)
    if (e.isDirectory) await copiarCarpeta(de, a)
    else if (e.isFile) await copyFile(de, a)
  }
}
