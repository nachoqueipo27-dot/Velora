import { useEffect } from 'react'
import { X } from 'lucide-react'
import { MODULES, useNavigationStore } from '../../store/navigationStore'
import { glosarioVisible, guiaPorId, guiasDePantalla, pantallaDe } from './contenido'
import { abrirAyuda, useAyudaStore } from './store'

// El ? de cada pantalla (42b, Ayuda.dc.html vista "pantalla"): un panel a la derecha con qué se hace
// en esta pantalla, su tour, sus guías, una palabra del glosario, el buscador y soporte. Se abre con
// el ? de la barra de arriba o con F1. El texto sale de contenido/pantallas/<modulo>.md.

export const BotonAyudaPantalla = () => {
  const alternar = useAyudaStore(s => s.alternarPanel)
  return (
    <button type="button" onClick={alternar} aria-label="Ayuda de esta pantalla (F1)" title="Ayuda de esta pantalla (F1)"
      className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-texto bg-superficie text-[15px] font-semibold text-texto transition-colors hover:bg-superficie-suave">
      ?
    </button>
  )
}

export const PanelAyudaPantalla = () => {
  const abierto = useAyudaStore(s => s.panel)
  const cerrar = useAyudaStore(s => s.cerrarPanel)
  const modulo = useNavigationStore(s => s.activeModule)

  useEffect(() => {
    if (!abierto) return
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar() } }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [abierto, cerrar])

  if (!abierto) return null
  const p = pantallaDe(modulo)
  const titulo = p?.titulo ?? MODULES.find(m => m.id === modulo)?.label ?? 'Esta pantalla'
  const guias = guiasDePantalla(modulo)
  const palabra = p?.palabra ? glosarioVisible().find(g => g.palabra === p.palabra) : null

  return (
    <div className="fixed inset-0 z-[970]">
      <div className="absolute inset-0 bg-texto/35" onMouseDown={cerrar} />
      <aside aria-label="Ayuda de esta pantalla"
        className="absolute inset-y-0 right-0 flex w-[440px] max-w-full flex-col gap-[18px] overflow-y-auto bg-superficie p-[26px] text-texto shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="font-mono text-etiqueta uppercase text-texto-3">Ayuda de esta pantalla</span>
            <h2 className="mt-1 text-[22px] font-semibold">{titulo}</h2>
          </div>
          <button type="button" aria-label="Cerrar" onClick={cerrar} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-borde-fuerte bg-superficie"><X size={16} /></button>
        </div>

        {p?.texto && <p className="text-[14px] leading-relaxed text-texto">{p.texto}</p>}
        {p?.tour && guiaPorId(p.tour) && (
          <button type="button" onClick={() => useAyudaStore.getState().empezarTour(p.tour!)}
            className="h-11 rounded-pastilla bg-acento text-[14px] font-medium text-white hover:bg-acento-hover">
            Mostrarme cómo funciona esta pantalla
          </button>
        )}

        {guias.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-semibold">Guías de esta pantalla</span>
            {guias.map(g => (
              <button key={g.id} type="button" onClick={() => abrirAyuda('guia', g.id)}
                className="flex justify-between border-t border-borde py-2.5 text-left text-[14px] hover:text-acento-texto">
                <span>{g.titulo}</span><span className="text-texto-3">→</span>
              </button>
            ))}
          </div>
        )}

        {palabra && (
          <div className="rounded-control bg-superficie-suave px-3.5 py-3 text-[13px] leading-normal">
            <strong className="font-semibold">{palabra.palabra}:</strong> <span className="text-texto-2">{palabra.texto}</span>
          </div>
        )}

        <div className="mt-auto flex flex-col gap-2">
          <button type="button" onClick={() => abrirAyuda('buscar')}
            className="h-[42px] cursor-text rounded-control border border-borde-fuerte bg-superficie px-3.5 text-left text-[13.5px] text-texto-2">
            Buscar en toda la ayuda…
          </button>
          {p && <button type="button" onClick={() => abrirAyuda('soporte')} className="text-[13.5px] underline underline-offset-2">Escribir a soporte</button>}
        </div>
      </aside>
    </div>
  )
}
