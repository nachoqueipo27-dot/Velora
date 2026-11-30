import { useEffect } from 'react'

// Los últimos errores de la app (42b), para el diagnóstico de soporte. Solo en memoria. Se guardan
// recortados y SIN datos sensibles: se tapan números largos (CUIT, DNI, tarjetas, montos), mails,
// tokens y rutas del usuario.

const MAX = 40
const errores: { fecha: string; texto: string }[] = []

/** Tapa lo que puede ser un dato del comercio o de un cliente. */
export function limpiarTexto(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[mail]')
    .replace(/\b(eyJ|sb_|Bearer\s+)[\w.-]+/g, '[token]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[clave]')
    .replace(/\d[\d.\-\s]{6,}\d/g, '[número]')
    .replace(/[A-Z]:\\Users\\[^\\\s]+/gi, 'C:\\Users\\[usuario]')
    .slice(0, 240)
}

function anotar(args: unknown[]) {
  const texto = args.map(a => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a) } catch { return String(a) } })())).join(' ')
  errores.push({ fecha: new Date().toISOString(), texto: limpiarTexto(texto) })
  if (errores.length > MAX) errores.splice(0, errores.length - MAX)
}

let instalado = false

/** Se monta una vez (App): copia cada console.error y los errores sin atrapar. */
export function useRegistroErrores(): void {
  useEffect(() => {
    if (instalado) return
    instalado = true
    const original = console.error.bind(console)
    console.error = (...args: unknown[]) => { try { anotar(args) } catch { /* nunca frena */ } original(...args) }
    window.addEventListener('error', e => anotar([e.message]))
    window.addEventListener('unhandledrejection', e => anotar([e.reason]))
  }, [])
}

export const ultimosErrores = (n = 15) => errores.slice(-n)
