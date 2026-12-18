import { useEffect, useRef } from 'react'
import { GripVertical } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { TODO_EL_DIA, textoHorario, type CategoriaEditor } from '../../../lib/gastronomia/editorCarta'
import type { EstacionCarta } from '../../../lib/gastronomia/cartaOnline'
import { Llave, Marca, useOrdenar } from './piezas'

// Editor de la carta, a la izquierda: las categorías. Arrastrar para ordenar, elegir una y sacarla de la carta.

export const Categorias = ({ categorias, elegida, estaciones, soloVer, sinCrear, onElegir, onOrden, onEnCarta, onNueva }: {
  categorias: CategoriaEditor[]; elegida: number | null; estaciones: EstacionCarta[]; soloVer: boolean; sinCrear?: string
  onElegir: (id: number) => void; onOrden: (ids: number[]) => void; onEnCarta: (c: CategoriaEditor, v: boolean) => void; onNueva: () => void
}) => {
  // La elegida siempre a la vista (la nueva nace al final de la lista).
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => { caja.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [elegida])
  const orden = useOrdenar('cat', categorias.map(c => c.id), !soloVer, onOrden)
  return (
    <nav aria-label="Categorías de la carta" data-ayuda="carta-categorias" className="flex min-h-0 flex-col overflow-hidden rounded-[18px] border border-borde bg-superficie">
      <div className="flex flex-col gap-0.5 px-4 pb-2 pt-4">
        <b className="text-[15px]">Categorías</b>
        <span className="text-[12px] text-texto-3">Arrastrá para ordenar</span>
      </div>
      <div ref={caja} data-orden-caja className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2">
        {categorias.map(c => {
          const actual = c.id === elegida
          const est = estaciones.find(e => e.uid === c.estacion)?.nombre ?? 'Cocina'
          return (
            <div key={c.id} {...orden.fila(c.id)}
              className={cn('flex select-none items-center gap-2 rounded-[12px] py-0.5 pl-1.5 pr-2.5', actual ? 'bg-acento-suave ring-1 ring-inset ring-acento/30' : 'hover:bg-superficie-suave',
                orden.arrastrando === c.id && 'opacity-40', orden.sobre === c.id && 'ring-2 ring-inset ring-acento')}>
              <GripVertical size={15} aria-hidden="true" className={cn('shrink-0 text-texto-3 opacity-60', !soloVer && 'cursor-grab')} />
              <button type="button" onClick={() => onElegir(c.id)} aria-current={actual ? 'true' : undefined}
                className={cn('flex min-w-0 flex-1 flex-col gap-[3px] py-2 text-left', !c.enCarta && 'text-texto-3')}>
                <span className="flex w-full min-w-0 items-baseline gap-1.5">
                  <b className="truncate text-[14px] font-semibold">{c.nombre}</b>
                  <span className="font-mono text-[12px] text-texto-3">{c.platos.length}</span>
                </span>
                <span className="w-full truncate text-[12px] text-texto-3">{c.enCarta ? est : 'Fuera de la carta'}</span>
                {c.turnos.length > 0 && <span className="max-w-full self-start overflow-hidden text-ellipsis"><Marca tono="alerta">{textoHorario(c.turnos)}</Marca></span>}
              </button>
              <span data-fijo className="flex">
                <Llave activo={c.enCarta} disabled={soloVer} titulo="En la carta" onCambiar={v => onEnCarta(c, v)}
                  etiqueta={c.enCarta ? `Sacar ${c.nombre} de la carta` : `Volver a poner ${c.nombre} en la carta`} />
              </span>
            </div>
          )
        })}
        {!categorias.length && <div className="px-2.5 py-4 text-[13px] leading-normal text-texto-3">Todavía no hay categorías. Creá la primera, por ejemplo Platos o Bebidas.</div>}
      </div>
      <div className="border-t border-borde px-3 pb-3 pt-2.5">
        <button type="button" onClick={onNueva} disabled={!!sinCrear} title={sinCrear}
          className="min-h-11 w-full rounded-[12px] border border-dashed border-borde-fuerte bg-fondo text-[13.5px] font-semibold text-texto hover:border-texto-3 disabled:cursor-not-allowed disabled:opacity-50">+ Categoría nueva</button>
        <div className="mt-2 text-[12px] leading-snug text-texto-3">El interruptor saca la categoría de la carta sin borrarla.</div>
      </div>
    </nav>
  )
}

/** Las opciones del horario de una categoría: las de siempre, los turnos del local y, si tiene otra cosa, la suya. */
export const horariosPara = (c: CategoriaEditor, nombres: string[]) => {
  const suyo = textoHorario(c.turnos)
  return [TODO_EL_DIA, ...nombres, ...(suyo !== TODO_EL_DIA && !nombres.includes(suyo) ? [suyo] : [])]
}
