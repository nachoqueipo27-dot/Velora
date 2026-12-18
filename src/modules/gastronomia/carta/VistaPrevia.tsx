import { useEffect, useRef } from 'react'
import { ExternalLink } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { ETIQUETAS } from '../../../lib/gastronomia/opciones'
import { textoHorario, type CategoriaEditor, type PlatoEditor } from '../../../lib/gastronomia/editorCarta'
import { pesos, useOrdenar } from './piezas'

// Editor de la carta, a la derecha: el celular del cliente, en vivo con lo que hay en esta PC (también lo
// que todavía no se publicó). El color, el logo y la portada son los del local: por eso van por estilo.

export interface LocalVista { nombre: string; color: string; logo: string | null; portada: string | null }

const SIN_BARRA = '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

export const VistaPrevia = ({ categorias, elegida, abierto, fotos, local, vacia, soloVer, onOrdenSugeridos, onPublicada }: {
  categorias: CategoriaEditor[]; elegida: CategoriaEditor | null; abierto: number | null; fotos: Map<number, string>; local: LocalVista; vacia: boolean; soloVer: boolean
  onOrdenSugeridos: (ids: number[]) => void; onPublicada: () => void
}) => {
  const visibles = categorias.filter(c => c.enCarta)
  const sugeridos = visibles.flatMap(c => c.platos).filter(p => p.sugerido != null && p.enCarta && !p.agotado && !p.sinNombre).sort((a, b) => a.sugerido! - b.sugerido!)
  const platos = elegida?.enCarta ? elegida.platos.filter(p => p.enCarta) : []
  const ordenable = sugeridos.length > 1 && !soloVer
  const orden = useOrdenar('sug', sugeridos.map(p => p.id), ordenable, onOrdenSugeridos)

  // La categoría elegida y el plato abierto quedan a la vista dentro del celular.
  const chips = useRef<HTMLSpanElement>(null), pantalla = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const caja = chips.current, el = caja?.querySelector<HTMLElement>('[data-actual]')
    if (caja && el) caja.scrollLeft = el.offsetLeft - caja.offsetLeft - 60
  }, [elegida?.id, visibles.length])
  useEffect(() => {
    const caja = pantalla.current, el = caja?.querySelector<HTMLElement>('[data-abierto]')
    if (caja) caja.scrollTop = el ? Math.max(0, el.offsetTop - 180) : 0
  }, [abierto, elegida?.id])

  const foto = (p: PlatoEditor, clase: string) => (
    <span className={cn('block shrink-0 overflow-hidden bg-superficie-suave', clase)}>
      {fotos.get(p.id) && <img src={fotos.get(p.id)} alt="" draggable={false} className="h-full w-full object-cover" />}
    </span>
  )

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <b className="text-[14px]">Así la ven tus clientes</b>
          <span className="truncate text-[12px] text-texto-3">{elegida && !vacia ? `Mostrando ${elegida.nombre}` : 'Sin platos todavía'}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-semibold text-ok"><span className="h-[7px] w-[7px] rounded-pastilla bg-ok" />En vivo</span>
      </div>
      <div className="flex min-h-0 flex-1 justify-center">
        <div className="flex h-full max-h-[620px] w-[292px] rounded-[38px] bg-texto p-2">
          <div ref={pantalla} className={cn('relative flex-1 overflow-y-auto overflow-x-hidden rounded-[31px] bg-fondo', SIN_BARRA)}>
            <div className="h-[92px] w-full overflow-hidden" style={{ background: local.color }}>
              {local.portada && <img src={local.portada} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="-mt-6 flex flex-col gap-2.5 px-3.5 pb-[18px]">
              <span className="relative flex h-12 w-12 items-center justify-center overflow-hidden rounded-tarjeta border-[3px] border-fondo text-[22px] font-semibold text-superficie" style={{ background: local.color }}>
                {local.logo ? <img src={local.logo} alt="" className="h-full w-full object-cover" /> : (local.nombre.trim()[0] ?? 'V').toUpperCase()}
              </span>
              <b className="break-words text-[23px] font-semibold leading-none tracking-[-0.02em]">{local.nombre}</b>
              {vacia ? <div className="mt-[30px] px-2.5 text-center text-[12.5px] leading-normal text-texto-3">Acá vas a ver tu carta a medida que la armes.</div> : (
                <>
                  <span ref={chips} className="flex gap-[5px] overflow-hidden">
                    {visibles.map(c => (
                      <span key={c.id} data-actual={c.id === elegida?.id ? '' : undefined}
                        className={cn('whitespace-nowrap rounded-pastilla border border-borde-fuerte px-2.5 py-[5px] text-[10.5px] font-semibold', c.id === elegida?.id ? 'bg-texto text-superficie' : 'bg-superficie text-texto')}>{c.nombre}</span>
                    ))}
                  </span>
                  {sugeridos.length > 0 && (
                    <>
                      <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-texto-3">Sugeridos de hoy</span>
                      <span className={cn('flex shrink-0 gap-2 overflow-x-auto', SIN_BARRA)} data-ayuda="carta-sugeridos" title={ordenable ? 'Arrastrá para ordenar los sugeridos' : undefined}>
                        {sugeridos.map(p => (
                          <span key={p.id} {...orden.fila(p.id)}
                            className={cn('flex w-[118px] shrink-0 select-none flex-col gap-1 rounded-[12px]', ordenable && 'cursor-grab', orden.arrastrando === p.id && 'opacity-40', orden.sobre === p.id && 'ring-2 ring-inset ring-acento')}>
                            <span className="relative">
                              {foto(p, 'h-20 w-full rounded-[12px]')}
                              <span className="absolute left-1.5 top-1.5 rounded-pastilla px-[7px] py-0.5 text-[9.5px] font-bold text-superficie" style={{ background: local.color }}>Del día</span>
                            </span>
                            <b className="text-[11.5px] font-semibold leading-tight">{p.nombre}</b>
                            <span className="text-[11px] font-semibold">{pesos(p.precio)}</span>
                          </span>
                        ))}
                      </span>
                    </>
                  )}
                  {elegida && (
                    <span className="mt-1 flex items-baseline justify-between gap-2">
                      <b className="text-[15px]">{elegida.nombre}</b>
                      {elegida.turnos.length > 0 && <span className="text-[10.5px] text-texto-3">{textoHorario(elegida.turnos)}</span>}
                    </span>
                  )}
                  {elegida && !elegida.enCarta && <span className="rounded-control bg-error/10 px-2.5 py-2 text-[11.5px] leading-snug text-error">Esta categoría está fuera de la carta: tus clientes no la ven.</span>}
                  {platos.map(p => (
                    <span key={p.id} data-abierto={p.id === abierto ? '' : undefined}
                      className={cn('flex gap-2.5 rounded-[12px] bg-superficie', p.id === abierto ? 'border-2 p-[9px]' : 'border border-borde p-2.5', p.agotado && 'opacity-55')}
                      style={p.id === abierto ? { borderColor: local.color } : undefined}>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <b className="break-words text-[12.5px] font-semibold leading-tight">{(!p.sinNombre && p.nombre.trim()) || 'Plato nuevo'}</b>
                        {p.descripcion && <span className="line-clamp-2 break-words text-[11px] leading-snug text-texto-3">{p.descripcion}</span>}
                        <span className="mt-0.5 flex flex-wrap gap-1">
                          {ETIQUETAS.filter(e => p.etiquetas[e.id]).map(e => <span key={e.id} className="rounded-pastilla bg-ok-suave px-1.5 py-px text-[9.5px] font-semibold text-ok">{e.corto}</span>)}
                          {p.agotado && <span className="rounded-pastilla bg-superficie-suave px-1.5 py-px text-[9.5px] font-semibold text-texto-2">Agotado</span>}
                        </span>
                        <b className="mt-0.5 text-[12px] font-semibold">{pesos(p.precio)}</b>
                      </span>
                      {foto(p, 'h-[58px] w-[58px] rounded-control')}
                    </span>
                  ))}
                  {elegida?.enCarta && !platos.length && <span className="text-[11.5px] text-texto-3">Todavía no hay platos en esta categoría.</span>}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      <button type="button" onClick={onPublicada}
        className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-[12px] border border-borde-fuerte bg-superficie text-[13.5px] font-semibold text-texto hover:bg-superficie-suave">
        <ExternalLink size={15} aria-hidden="true" />Ver la carta publicada
      </button>
    </>
  )
}
