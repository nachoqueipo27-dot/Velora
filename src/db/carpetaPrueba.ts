import { invoke } from '@tauri-apps/api/core'

// Solo en desarrollo (3.7.0): con VELORA_DATOS_DIR, las bases y licencia.dat van a otra carpeta
// para probar dos "PCs" en la misma computadora (con VELORA_ID_EQUIPO). En release el comando
// siempre devuelve null.

let carpeta: Promise<string | null> | null = null
export function carpetaDatosPrueba(): Promise<string | null> {
  carpeta ??= invoke<string | null>('carpeta_datos_prueba').then(c => c ?? null).catch(() => null)
  return carpeta
}

/** 'sqlite:velora.db' (en la carpeta de siempre) o la ruta completa en la carpeta de prueba. */
export async function rutaBase(nombre: string): Promise<string> {
  const c = await carpetaDatosPrueba()
  return c ? `sqlite:${c.replace(/[\\/]+$/, '')}\\${nombre}` : `sqlite:${nombre}`
}
