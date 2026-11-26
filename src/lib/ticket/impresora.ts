import { invoke } from '@tauri-apps/api/core'

// Puente con los comandos de Rust (src-tauri/src/impresion.rs). Los errores ya vienen en español.

/** Impresoras instaladas en esta PC. */
export async function listarImpresoras(): Promise<string[]> {
  return invoke<string[]>('listar_impresoras')
}

/** Manda los bytes ESC/POS tal cual a la impresora (sin la ventana de impresión). */
export async function imprimirBytes(impresora: string, bytes: Uint8Array): Promise<void> {
  await invoke('imprimir_raw', { impresora, bytes: Array.from(bytes) })
}

/** El error de invoke (texto) como mensaje para mostrar. */
export function mensajeDeError(e: unknown): string {
  if (typeof e === 'string') return e
  if (e instanceof Error) return e.message
  return 'No se pudo imprimir.'
}
