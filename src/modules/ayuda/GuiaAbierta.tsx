import { useEffect, useState } from 'react'
import { getDb } from '../../db'
import { cn } from '../../lib/utils'
import { NOMBRE_ROL } from '../../lib/ayuda/contenido'
import { guiaPorId, imagenCaptura, palabrasEn } from './contenido'
import { irARuta, useAyudaStore } from './store'
import type { VistaAyuda } from './index'

// Guía abierta (42b, Ayuda.dc.html vista "guia"): los pasos con su captura (44: al tocarla se agranda;
// se cierra con Esc o tocando afuera), "Ojo", "¿Te sirvió?" (tabla local ayuda_votos, no se
// sincroniza), relacionadas y el glosario de la guía.

async function votar(guia: string, util: boolean) {
  try {
    await (await getDb()).execute('INSERT INTO ayuda_votos (guia, util, creado_en) VALUES (?, ?, ?)', [guia, util ? 1 : 0, new Date().toISOString()])
  } catch (e) { console.error('ayuda: voto', e) }
}

export const GuiaAbierta = ({ id, ir }: { id: string; ir: (v: VistaAyuda) => void }) => {
  const g = guiaPorId(id)
  const [voto, setVoto] = useState<boolean | null>(null)
  const [ampliada, setAmpliada] = useState<{ src: string; alt: string } | null>(null)
  // Esc cierra la imagen agrandada (antes que el resto de la pantalla).
  useEffect(() => {
    if (!ampliada) return
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAmpliada(null) } }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [ampliada])
  if (!g) return <p className="px-1 text-texto-2">No encontramos esa guía.</p>
  const palabras = palabrasEn([g.titulo, g.resumen, g.ojo ?? '', ...g.pasos.map(p => `${p.titulo} ${p.texto}`)].join(' ')).slice(0, 4)
  const relacionadas = g.relacionadas.map(guiaPorId).filter((x): x is NonNullable<typeof x> => !!x)
  return (
    <div className="flex flex-wrap items-start gap-4">
      {ampliada && (
        <div role="dialog" aria-modal="true" aria-label={ampliada.alt} onMouseDown={() => setAmpliada(null)}
          className="fixed inset-0 z-[900] flex cursor-zoom-out items-center justify-center bg-texto/70 p-8">
          <img src={ampliada.src} alt={ampliada.alt} className="max-h-full max-w-full rounded-panel border border-borde bg-superficie shadow-2xl" />
        </div>
      )}
      <article className="flex min-w-0 flex-[999_1_560px] flex-col gap-5 rounded-[20px] border border-borde bg-superficie px-[30px] py-7">
        <header className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <span className="rounded-pastilla bg-info/10 px-2.5 py-[3px] text-[11.5px] font-semibold text-info">Guía · {g.minutos} minuto{g.minutos === 1 ? '' : 's'}</span>
            {g.roles.length > 0 && <span className="rounded-pastilla bg-superficie-suave px-2.5 py-[3px] text-[11.5px] font-semibold text-texto-2">{g.roles.map(r => NOMBRE_ROL[r] ?? r).join(' · ')}</span>}
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{g.titulo}</h1>
          <p className="text-[15px] leading-relaxed text-texto-2">{g.resumen}</p>
        </header>

        {(g.tour.length > 0 || g.ruta) && (
          <div className="flex flex-wrap gap-2.5">
            {g.tour.length > 0 && (
              <button type="button" onClick={() => useAyudaStore.getState().empezarTour(g.id, true)}
                className="flex h-11 items-center gap-2 rounded-pastilla bg-acento px-[18px] text-[14px] font-medium text-white hover:bg-acento-hover">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>Mostrarme cómo
              </button>
            )}
            {g.ruta && <button type="button" onClick={() => irARuta(g.ruta!)} className="h-11 rounded-pastilla border border-borde-fuerte bg-superficie px-[18px] text-[14px]">Llevarme ahí</button>}
          </div>
        )}

        <ol className="flex flex-col">
          {g.pasos.map((p, i) => (
            <li key={i} className="flex gap-4">
              <div className="flex flex-col items-center">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-texto text-[14px] font-semibold text-superficie">{i + 1}</span>
                <span className={cn('my-1 w-0.5 flex-1', i < g.pasos.length - 1 ? 'bg-borde' : 'bg-transparent')} />
              </div>
              <div className="min-w-0 flex-1 pb-[22px]">
                <div className="mt-[5px] text-[16px] font-semibold">{p.titulo}</div>
                <div className="mt-1 text-[14px] leading-relaxed text-texto">{p.texto}</div>
                {/* 44: la captura del paso (si todavía no hay imagen, no se muestra nada). */}
                {p.captura && imagenCaptura(g.id, i + 1) && (
                  <button type="button" onClick={() => setAmpliada({ src: imagenCaptura(g.id, i + 1)!, alt: p.captura! })} title="Tocá para agrandar"
                    className="mt-2.5 block w-full max-w-[560px] cursor-zoom-in overflow-hidden rounded-control border border-borde bg-superficie-suave">
                    <img src={imagenCaptura(g.id, i + 1)!} alt={p.captura} loading="lazy" className="block h-auto w-full" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>

        {g.ojo && (
          <div className="rounded-control border border-acento/30 bg-acento-suave px-3.5 py-3 text-[13.5px] leading-normal">
            <strong className="font-semibold">Ojo:</strong> {g.ojo}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 border-t border-borde pt-3.5 text-[13.5px] text-texto-2">
          {voto === null ? <>
            ¿Te sirvió esta guía?
            <button type="button" onClick={() => { setVoto(true); void votar(g.id, true) }} className="h-8 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[13px] text-texto">Sí</button>
            <button type="button" onClick={() => { void votar(g.id, false); ir({ v: 'soporte', motivo: 'Una consulta', detalle: `Leí la guía «${g.titulo}» y no me sirvió. ` }) }}
              className="h-8 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[13px] text-texto">No, escribir a soporte</button>
          </> : <span>¡Gracias! Nos sirve para mejorar las guías.</span>}
        </div>
      </article>

      <aside className="flex max-w-[340px] flex-[1_1_280px] flex-col gap-3">
        {relacionadas.length > 0 && (
          <section className="flex flex-col gap-2 rounded-panel border border-borde bg-superficie px-[18px] py-4">
            <h2 className="text-[15px] font-semibold">Relacionadas</h2>
            {relacionadas.map(r => (
              <button key={r.id} type="button" onClick={() => ir({ v: 'guia', id: r.id })}
                className="border-b border-borde py-1.5 text-left text-[13.5px] hover:text-acento-texto">{r.titulo}</button>
            ))}
          </section>
        )}
        {palabras.length > 0 && (
          <section className="flex flex-col gap-1.5 rounded-panel border border-borde bg-superficie px-[18px] py-4">
            <h2 className="text-[15px] font-semibold">En palabras simples</h2>
            {palabras.map(p => (
              <div key={p.palabra} className="text-[13.5px] leading-normal"><strong className="font-semibold">{p.palabra}:</strong> <span className="text-texto-2">{p.texto}</span></div>
            ))}
          </section>
        )}
      </aside>
    </div>
  )
}
