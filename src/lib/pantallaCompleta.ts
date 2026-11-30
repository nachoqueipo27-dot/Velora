import { useEffect } from 'react'
import { create } from 'zustand'
import { getCurrentWindow } from '@tauri-apps/api/window'

// Pantalla completa con F12 (42b) en la ventana principal. Se registra una sola vez, en App (el
// nivel más alto): anda en todas las pantallas, con un campo de texto enfocado, con un diálogo
// abierto y en la pantalla de bloqueo. La pantalla externa del cliente es otra ventana: no se toca.
// Al entrar se muestra el aviso de PantallaCompleta.dc.html 3 segundos; al salir, nada.

export const useAvisoPantallaCompleta = create<{ visible: number }>(() => ({ visible: 0 }))

let cambiando = false

/** Entra o sale de pantalla completa. */
export async function alternarPantallaCompleta(): Promise<void> {
  if (cambiando) return
  cambiando = true
  try {
    const w = getCurrentWindow()
    const entra = !(await w.isFullscreen())
    await w.setFullscreen(entra)
    // Cada entrada vuelve a mostrar el aviso desde el principio.
    useAvisoPantallaCompleta.setState({ visible: entra ? Date.now() : 0 })
  } catch (e) {
    console.error('pantalla completa', e)
  } finally {
    cambiando = false
  }
}

/** F12: en la fase de captura, antes que cualquier campo o diálogo. Sin repetir si se mantiene apretada. */
export function usePantallaCompletaF12(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F12' || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) void alternarPantallaCompleta()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}
