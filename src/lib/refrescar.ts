import { useEffect, useRef } from 'react'
import type { ModuleId } from '../store/navigationStore'

// "Actualizar datos" (41, BotonActualizar.dc.html): el botón ↻ de la barra superior, F5 y Ctrl+R.
// Antes F5 recargaba el WebView y se perdía todo; ahora es un refresco suave:
//  - avisa con el evento global `velora:refrescar` y corre lo que registró la pantalla que se ve
//    (useRecarga) para volver a leer de la base, sin tocar sus filtros;
//  - si la pantalla no registró nada, se vuelve a montar (Layout le cambia el `key`): el carrito,
//    la venta en espera y lo que vive en los stores siguen igual;
//  - siempre: un ciclo de sincronización (multi-local), Mercado Pago y los avisos de Inicio
//    (lo registra la app con alRefrescar, para no importar sus stores acá).
// No cierra nada ni cambia de pantalla.

export const EVENTO_REFRESCAR = 'velora:refrescar'

type Recarga = () => unknown | Promise<unknown>
const porModulo = new Map<ModuleId, Set<Recarga>>()
const globales = new Set<Recarga>()

/** La pantalla vuelve a leer sus datos con F5 / ↻ (mientras está montada). */
export function useRecarga(modulo: ModuleId, fn: Recarga): void {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const f: Recarga = () => ref.current()
    const s = porModulo.get(modulo) ?? new Set<Recarga>()
    s.add(f)
    porModulo.set(modulo, s)
    return () => { s.delete(f) }
  }, [modulo])
}

/** Lo que se hace en cada refresco, esté donde esté (sincronizar, Mercado Pago, avisos). */
export function alRefrescar(fn: Recarga): () => void {
  globales.add(fn)
  return () => { globales.delete(fn) }
}

/** ¿La pantalla tiene su recarga? (si no, Layout la vuelve a montar). */
export const tieneRecarga = (modulo: ModuleId) => (porModulo.get(modulo)?.size ?? 0) > 0

/** El refresco suave. Devuelve si hay que volver a montar la pantalla. Nunca lanza. */
export async function refrescar(modulo: ModuleId): Promise<{ remontar: boolean }> {
  try { window.dispatchEvent(new CustomEvent(EVENTO_REFRESCAR, { detail: { modulo } })) } catch { /* sin ventana (pruebas) */ }
  const propias = [...(porModulo.get(modulo) ?? [])]
  const todo = [...propias, ...globales].map(f => Promise.resolve().then(f).catch(e => console.error('refrescar', e)))
  await Promise.all(todo)
  return { remontar: propias.length === 0 }
}

/** F5 o Ctrl+R (sin Shift): el refresco suave en lugar de recargar el WebView. */
export const esTeclaRefrescar = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>) =>
  (e.key === 'F5' && !e.altKey) || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'r')
