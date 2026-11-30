import { useEffect } from 'react'
import { useNavigationStore } from '../store/navigationStore'
import { usePosStore } from '../store/posStore'
import { useAtajosStore } from '../store/atajosStore'
import { toast } from '../store/toastStore'
import { puede } from '../lib/permisos'
import { useCajaStore } from '../store/cajaStore'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { useAyudaStore } from '../modules/ayuda/store'

// Atajos de teclado de toda la app (se monta una vez en Layout):
//  - Ctrl+K: buscador global (también con el foco en un campo: no escribe nada).
//  - F2: va al Punto de venta; si ya está ahí y hay carrito, abre el cobro (también escribiendo).
//  - F4: formulario de gasto de Caja.
//  - F8: en el Punto de venta, poner la venta en espera.
//  - Ctrl+L: bloquear Velora (la venta en curso sigue ahí).
//  - F1: la ayuda de esta pantalla (el ?), también escribiendo (42b).
// Con Velora bloqueada no actúa ninguno.
// F2 y F4 no actúan mientras se escribe en un campo de texto (salvo F2 en el POS) ni con un
// diálogo abierto.

function escribiendo(): boolean {
  const el = document.activeElement
  if (!el) return false
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(el.type)
  return (el as HTMLElement).isContentEditable
}

const hayDialogo = () => !!document.querySelector('[role="dialog"][aria-modal="true"]')

export function useAtajosGlobales(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useAuthGlobalStore.getState().bloqueado) return
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        useAuthGlobalStore.getState().bloquear()
        return
      }
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        useAtajosStore.getState().abrirBuscador()
        return
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return

      if (e.key === 'F1') {
        e.preventDefault()
        if (!useAyudaStore.getState().tour) useAyudaStore.getState().alternarPanel()
        return
      }

      if (e.key === 'F2') {
        e.preventDefault()
        const nav = useNavigationStore.getState()
        if (nav.activeModule !== 'punto-venta') {
          if (escribiendo() || hayDialogo()) return
          if (nav.modulosVisibles.includes('punto-venta')) nav.setModule('punto-venta')
          return
        }
        if (hayDialogo()) return
        if (usePosStore.getState().carrito.length > 0 && puede('punto-venta', 'editar')) useAtajosStore.getState().pedirCobro()
        return
      }

      if (e.key === 'F8') {
        if (useNavigationStore.getState().activeModule !== 'punto-venta' || hayDialogo()) return
        e.preventDefault()
        if (usePosStore.getState().carrito.length > 0 && puede('punto-venta', 'editar')) useAtajosStore.getState().pedirEspera()
        return
      }

      if (e.key === 'F4') {
        e.preventDefault()
        if (escribiendo() || hayDialogo()) return
        if (!useNavigationStore.getState().modulosVisibles.includes('caja-diaria')) return
        if (!puede('caja-diaria', 'editar')) { toast.info('Tu rol no puede cargar gastos en la Caja'); return }
        if (useCajaStore.getState().diaYaCerrado) { toast.info('La caja de hoy ya está cerrada'); return }
        useAtajosStore.getState().abrirGasto()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
