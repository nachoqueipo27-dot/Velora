import { useEffect, useState } from 'react'

// Animaciones (Configuración → Apariencia, desde 3.8.0).
//  - 'siempre' (por defecto): todo se anima, aunque Windows tenga apagado "Efectos de animación".
//  - 'windows': si Windows pide menos movimiento (prefers-reduced-motion), se reducen.
//  - 'reducidas': siempre reducidas.
// Reducir = la clase .reducir-animaciones en <html> (index.css): las entradas son instantáneas, la
// tilde aparece sin rebote y no hay ondas. Los indicadores de espera (spinners, puntos) giran
// SIEMPRE: que algo gire es información ("Velora está trabajando"), no decoración.
// Se guarda en localStorage: lo leen la ventana del cajero y las de la pantalla externa (mismo
// origen), y el evento 'storage' avisa a las otras ventanas cuando cambia.

export type ModoAnimaciones = 'siempre' | 'windows' | 'reducidas'

export const OPCIONES_ANIMACIONES: { id: ModoAnimaciones; titulo: string; ayuda: string }[] = [
  { id: 'siempre', titulo: 'Siempre', ayuda: 'Todo se mueve: entradas de las ventanas, la tilde de cobro, las ondas. Recomendado.' },
  { id: 'windows', titulo: 'Según Windows', ayuda: 'Si en Windows está apagado «Efectos de animación», se reducen como en «Reducidas».' },
  { id: 'reducidas', titulo: 'Reducidas', ayuda: 'Las ventanas aparecen sin animación, la tilde sin rebote y sin ondas. Los indicadores de espera igual giran.' },
]

const CLAVE = 'velora-animaciones'
const CLASE = 'reducir-animaciones'
const consulta = () => (typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null)

export function leerModoAnimaciones(): ModoAnimaciones {
  try {
    const v = localStorage.getItem(CLAVE)
    return v === 'windows' || v === 'reducidas' ? v : 'siempre'
  } catch { return 'siempre' }
}

/** ¿Hay que reducir con este modo? */
export const debeReducir = (modo: ModoAnimaciones) => modo === 'reducidas' || (modo === 'windows' && !!consulta()?.matches)

function aplicar() {
  document.documentElement.classList.toggle(CLASE, debeReducir(leerModoAnimaciones()))
}

export function guardarModoAnimaciones(modo: ModoAnimaciones) {
  try { localStorage.setItem(CLAVE, modo) } catch { /* sin localStorage: queda solo en esta ventana */ }
  aplicar()
  window.dispatchEvent(new Event('velora-animaciones'))
}

let iniciado = false
/** Una vez por ventana (main.tsx): aplica el ajuste y lo sigue (otra ventana, o Windows). */
export function iniciarAnimaciones() {
  if (iniciado) return
  iniciado = true
  aplicar()
  window.addEventListener('storage', e => { if (e.key === CLAVE) { aplicar(); window.dispatchEvent(new Event('velora-animaciones')) } })
  consulta()?.addEventListener?.('change', aplicar)
}

/** El modo actual (se actualiza si cambia en esta u otra ventana). */
export function useModoAnimaciones(): ModoAnimaciones {
  const [modo, setModo] = useState(leerModoAnimaciones)
  useEffect(() => {
    const f = () => setModo(leerModoAnimaciones())
    window.addEventListener('velora-animaciones', f)
    return () => window.removeEventListener('velora-animaciones', f)
  }, [])
  return modo
}

/** ¿Windows tiene apagado "Efectos de animación"? (para la ayuda de la opción) */
export const windowsReduce = () => !!consulta()?.matches
