import { useEffect } from 'react'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { useSeguridadStore } from '../lib/seguridad'

// Bloqueo por inactividad (se monta una vez en Layout): sin teclado, mouse ni toques durante
// los minutos de Configuración → General, Velora se bloquea (la venta en curso no se pierde).

const EVENTOS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

export function useBloqueoInactividad(): void {
  const minutos = useSeguridadStore(s => s.bloqueoMinutos)
  const { cargado, cargar } = useSeguridadStore()
  const bloqueado = useAuthGlobalStore(s => s.bloqueado)

  useEffect(() => { if (!cargado) cargar().catch(e => console.error('opciones de seguridad', e)) }, [cargado, cargar])

  useEffect(() => {
    if (!minutos || bloqueado) return
    let ultimo = Date.now()
    const actividad = () => { ultimo = Date.now() }
    for (const ev of EVENTOS) window.addEventListener(ev, actividad, { capture: true, passive: true })
    const t = setInterval(() => {
      if (Date.now() - ultimo >= minutos * 60000) useAuthGlobalStore.getState().bloquear()
    }, 15000)
    return () => {
      clearInterval(t)
      for (const ev of EVENTOS) window.removeEventListener(ev, actividad, { capture: true })
    }
  }, [minutos, bloqueado])
}
