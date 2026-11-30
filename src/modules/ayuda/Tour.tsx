import { useEffect, useRef, useState } from 'react'
import { useNavigationStore, type ModuleId } from '../../store/navigationStore'
import { guiaPorId } from './contenido'
import { useAyudaStore } from './store'

// "Mostrarme cómo" (42b, Ayuda.dc.html vista "tour"): oscurece la pantalla real, resalta el elemento
// con data-ayuda="…" y muestra el globo "Paso N de M". Navega solo a la pantalla de cada paso.
// Si el elemento no está (todavía), el globo va al centro; apenas aparece (por ejemplo, al abrir la
// factura), se marca solo. La pantalla sigue andando debajo: se puede tocar lo resaltado.

const MARGEN = 6

export const TourAyuda = () => {
  const tour = useAyudaStore(s => s.tour)
  const { irAlPaso, salirTour } = useAyudaStore.getState()
  const guia = tour ? guiaPorId(tour.guia) : null
  const pasos = guia?.tour ?? []
  const paso = tour ? pasos[tour.paso] ?? null : null
  const [rect, setRect] = useState<DOMRect | null>(null)
  const ultimoDestino = useRef<string | null>(null)

  // Sin pasos (guía borrada o sin tour): se cierra.
  useEffect(() => { if (tour && !paso) salirTour(true) }, [tour, paso, salirTour])
  useEffect(() => { if (!tour) ultimoDestino.current = null }, [tour])

  // Navegar a la pantalla del paso (solo si cambia).
  useEffect(() => {
    if (!paso) return
    const nav = useNavigationStore.getState()
    const destino = `${paso.pantalla}/${paso.seccion ?? ''}`
    const otraPantalla = nav.activeModule !== paso.pantalla
    const otraSeccion = !!paso.seccion && ultimoDestino.current !== destino
    if (otraPantalla || otraSeccion) {
      if (paso.seccion) nav.pedir({ modulo: paso.pantalla as ModuleId, seccion: paso.seccion })
      else nav.setModule(paso.pantalla as ModuleId)
    }
    ultimoDestino.current = destino
  }, [paso])

  // Buscar el elemento (y seguirlo si se mueve o aparece después).
  useEffect(() => {
    setRect(null)
    if (!paso?.selector) return
    let visto = false
    const buscar = () => {
      const el = document.querySelector<HTMLElement>(`[data-ayuda="${paso.selector}"]`)
      const r = el?.getBoundingClientRect()
      if (!el || !r || r.width === 0 || r.height === 0) { setRect(null); visto = false; return }
      if (!visto) { visto = true; el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
      setRect(prev => (prev && Math.abs(prev.top - r.top) < 1 && Math.abs(prev.left - r.left) < 1 && Math.abs(prev.width - r.width) < 1 && Math.abs(prev.height - r.height) < 1 ? prev : r))
    }
    buscar()
    const i = setInterval(buscar, 250)
    return () => clearInterval(i)
  }, [paso])

  // Esc sale (antes que los diálogos de abajo).
  useEffect(() => {
    if (!tour) return
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); salirTour() } }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [tour, salirTour])

  if (!tour || !guia || !paso) return null
  const n = tour.paso, total = pasos.length, ultimo = n === total - 1

  // Dónde va el globo: abajo del elemento si entra; si no, arriba; sin elemento, al centro.
  const ANCHO = 340, ALTO = 200
  let globo: React.CSSProperties = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
  let flecha: React.CSSProperties | null = null
  if (rect) {
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - ANCHO / 2), window.innerWidth - ANCHO - 12)
    const abajo = rect.bottom + MARGEN + 16 + ALTO < window.innerHeight
    const flechaX = Math.min(Math.max(16, rect.left + rect.width / 2 - left - 7), ANCHO - 30)
    globo = abajo ? { left, top: rect.bottom + MARGEN + 16 } : { left, bottom: window.innerHeight - rect.top + MARGEN + 16 }
    flecha = abajo ? { top: -7, left: flechaX } : { bottom: -7, left: flechaX }
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[1000]">
      {rect ? (
        <div className="absolute rounded-[14px] transition-all duration-150"
          style={{
            top: rect.top - MARGEN, left: rect.left - MARGEN, width: rect.width + MARGEN * 2, height: rect.height + MARGEN * 2,
            boxShadow: '0 0 0 4px rgb(var(--superficie)), 0 0 0 8px rgb(var(--acento)), 0 0 0 9999px rgb(var(--texto) / 0.55)',
          }} />
      ) : <div className="absolute inset-0 bg-texto/55" />}

      <div className="pointer-events-auto absolute left-1/2 top-[18px] flex -translate-x-1/2 items-center gap-3.5 rounded-pastilla bg-texto py-2 pl-[18px] pr-2 text-[13.5px] text-superficie shadow-lg">
        <span>Mostrándote cómo: <strong className="font-semibold">{guia.titulo}</strong></span>
        <button type="button" onClick={() => salirTour()} className="h-8 rounded-pastilla bg-superficie px-3.5 text-[13px] text-texto">Salir (Esc)</button>
      </div>

      <div role="dialog" aria-label={`Paso ${n + 1} de ${total}`}
        className="pointer-events-auto absolute flex w-[340px] flex-col gap-2.5 rounded-panel bg-superficie p-[18px] text-texto shadow-2xl" style={globo}>
        <span className="font-mono text-etiqueta uppercase text-acento">Paso {n + 1} de {total}</span>
        <div className="text-[16px] font-semibold">{paso.titulo}</div>
        <div className="text-[13.5px] leading-normal text-texto-2">{paso.texto}</div>
        <div className="flex items-center gap-1.5">
          {pasos.map((_, i) => <span key={i} className={`h-1 w-[18px] rounded-sm ${i <= n ? 'bg-texto' : 'bg-borde'}`} />)}
          <span className="flex-1" />
          {n > 0 && <button type="button" onClick={() => irAlPaso(n - 1)} className="h-[34px] rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[13px]">Anterior</button>}
          <button type="button" onClick={() => (ultimo ? salirTour(true) : irAlPaso(n + 1))}
            className="h-[34px] rounded-pastilla bg-texto px-3.5 text-[13px] text-superficie">{ultimo ? 'Terminar' : 'Siguiente'}</button>
        </div>
        {flecha && <span className="absolute h-3.5 w-3.5 rotate-45 bg-superficie" style={flecha} />}
      </div>
    </div>
  )
}
