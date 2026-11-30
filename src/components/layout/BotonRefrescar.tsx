import { useEffect, useRef, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useNavigationStore } from '../../store/navigationStore'
import { esTeclaRefrescar, refrescar } from '../../lib/refrescar'

// Botón "Actualizar datos" (BotonActualizar.dc.html): gira en terracota mientras vuelve a leer y
// queda en verde con "Datos actualizados · recién". También con F5 y Ctrl+R (que ya no recargan el
// WebView). `onRemontar`: la pantalla no tiene recarga propia y Layout la vuelve a montar.

const GIRO_MIN_MS = 700
const LISTO_MS = 2000

export const BotonRefrescar = ({ onRemontar }: { onRemontar: () => void }) => {
  const [fase, setFase] = useState<'quieto' | 'girando' | 'listo'>('quieto')
  const enCurso = useRef(false)
  const tListo = useRef<ReturnType<typeof setTimeout> | null>(null)
  const remontar = useRef(onRemontar)
  remontar.current = onRemontar

  const hacer = async () => {
    if (enCurso.current) return
    enCurso.current = true
    if (tListo.current) clearTimeout(tListo.current)
    setFase('girando')
    const desde = Date.now()
    const { remontar: r } = await refrescar(useNavigationStore.getState().activeModule)
    if (r) remontar.current()
    await new Promise(res => setTimeout(res, Math.max(0, GIRO_MIN_MS - (Date.now() - desde))))
    setFase('listo')
    enCurso.current = false
    tListo.current = setTimeout(() => setFase('quieto'), LISTO_MS)
  }
  const hacerRef = useRef(hacer)
  hacerRef.current = hacer

  // F5 y Ctrl+R: el refresco suave (en captura, antes que el WebView recargue).
  useEffect(() => {
    const teclas = (e: KeyboardEvent) => {
      if (!esTeclaRefrescar(e)) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) void hacerRef.current()
    }
    window.addEventListener('keydown', teclas, true)
    return () => { window.removeEventListener('keydown', teclas, true); if (tListo.current) clearTimeout(tListo.current) }
  }, [])

  return (
    <div className="relative">
      <button type="button" onClick={() => void hacer()} aria-label="Actualizar datos (F5)" title="Actualizar datos (F5)"
        className={cn('flex h-9 w-9 items-center justify-center rounded-full border transition-colors',
          fase === 'girando' ? 'border-acento/40 bg-acento-suave text-acento'
            : fase === 'listo' ? 'border-ok/40 bg-ok-suave text-ok'
              : 'border-borde bg-superficie text-texto hover:border-borde-fuerte')}>
        <RotateCw size={16} aria-hidden="true" className={cn(fase === 'girando' && 'animate-spin')} />
      </button>
      {fase === 'listo' && (
        <div role="status" className="absolute right-0 top-11 z-50 whitespace-nowrap rounded-control bg-texto px-3 py-2 text-[12.5px] text-fondo shadow-lg animate-modal-in">
          Datos actualizados · recién
        </div>
      )}
    </div>
  )
}
