import { CookingPot, Plus } from 'lucide-react'
import { cn } from '../../../lib/utils'
import type { CategoriaEditor, PlatoEditor } from '../../../lib/gastronomia/editorCarta'
import { Marca, pesos, useOrdenar } from './piezas'

// Editor de la carta, al centro: los platos de la categoría (o lo que encontró el buscador), en tarjetas.

const Accion = ({ activo, tono, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { activo?: boolean; tono?: 'error' | 'acento' }) => (
  <button type="button" data-fijo aria-pressed={activo} {...p}
    className={cn('min-h-[34px] flex-auto whitespace-nowrap rounded-[9px] border px-2 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
      activo ? (tono === 'error' ? 'border-error/30 bg-error/10 text-error' : 'border-acento/30 bg-acento-suave text-acento-texto') : 'border-borde bg-superficie text-texto-2 hover:bg-superficie-suave', className)} />
)

export const Platos = ({ platos, buscando, categoria, fotos, abierto, chica, soloVer, sinCrear, onAbrir, onOrden, onAgotado, onSugerido, onEnCarta, onNuevo }: {
  platos: { plato: PlatoEditor; categoria: CategoriaEditor }[]; buscando: boolean; categoria: CategoriaEditor; fotos: Map<number, string>; abierto: number | null
  chica: boolean; soloVer: boolean; sinCrear?: string
  onAbrir: (p: PlatoEditor, c: CategoriaEditor) => void; onOrden: (ids: number[]) => void
  onAgotado: (p: PlatoEditor) => void; onSugerido: (p: PlatoEditor) => void; onEnCarta: (p: PlatoEditor) => void; onNuevo: () => void
}) => {
  const orden = useOrdenar('plato', platos.map(x => x.plato.id), !soloVer && !buscando, onOrden)
  return (
    <div data-orden-caja className="min-h-0 flex-1 overflow-y-auto p-0.5" data-ayuda="carta-platos">
      <div className={cn('grid gap-3', chica ? 'grid-cols-[repeat(auto-fill,minmax(230px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(250px,1fr))]')}>
        {platos.map(({ plato: p, categoria: c }) => {
          const nombre = p.sinNombre ? 'Plato sin nombre' : p.nombre
          const foto = fotos.get(p.id)
          return (
            <article key={p.id} {...orden.fila(p.id)}
              className={cn('flex select-none flex-col overflow-hidden rounded-panel border bg-superficie transition-colors', abierto === p.id ? 'border-texto' : 'border-borde hover:border-borde-fuerte',
                orden.arrastrando === p.id ? 'opacity-40' : !p.enCarta && 'opacity-70', orden.sobre === p.id && 'ring-2 ring-acento')}>
              <button type="button" onClick={() => onAbrir(p, c)} aria-label={`Editar ${nombre}`} className="flex flex-col text-left">
                <span className="flex h-[92px] w-full flex-col items-center justify-center gap-0.5 overflow-hidden bg-superficie-suave text-texto-3">
                  {foto ? <img src={foto} alt="" draggable={false} className="h-full w-full object-cover" />
                    : <><CookingPot size={24} strokeWidth={1.6} aria-hidden="true" /><span className="text-[11px]">{p.conFoto ? 'Cargando…' : 'Sin foto'}</span></>}
                </span>
                <span className="flex w-full items-start gap-2 px-3 pt-2.5">
                  <b className="min-w-0 flex-1 break-words text-[14.5px] font-semibold leading-tight">{nombre}</b>
                  <b className="whitespace-nowrap font-mono text-[13.5px] font-semibold">{pesos(p.precio)}</b>
                </span>
                {buscando && <span className="px-3 pt-0.5 text-[12px] text-texto-3">{c.nombre}</span>}
              </button>
              <span className="flex flex-wrap gap-[5px] px-3 pt-2">
                {p.sinNombre ? <Marca tono="alerta">Falta el nombre</Marca> : p.enCarta ? <Marca tono="ok">En la carta</Marca> : <Marca tono="neutro">Fuera de la carta</Marca>}
                {p.agotado && <Marca tono="error">Agotado hoy</Marca>}
                {p.sugerido != null && <Marca tono="acento">Sugerido hoy</Marca>}
              </span>
              <span className="mt-auto flex flex-wrap gap-1 px-2 pb-2 pt-2.5">
                <Accion activo={p.agotado} tono="error" disabled={soloVer || p.sinNombre} onClick={() => onAgotado(p)}>Agotado</Accion>
                <Accion activo={p.sugerido != null} tono="acento" disabled={soloVer || p.sinNombre} onClick={() => onSugerido(p)}>Sugerido</Accion>
                <Accion disabled={soloVer} onClick={() => onEnCarta(p)}>{p.enCarta ? 'Sacar de la carta' : 'Poner en la carta'}</Accion>
              </span>
            </article>
          )
        })}
        {!buscando && (
          <button type="button" onClick={onNuevo} disabled={!!sinCrear} title={sinCrear}
            className="flex min-h-[200px] flex-col items-center justify-center gap-1.5 rounded-panel border-[1.5px] border-dashed border-borde-fuerte bg-fondo px-3 text-[14px] font-semibold text-texto hover:border-texto-3 disabled:cursor-not-allowed disabled:opacity-50">
            <span className="flex h-10 w-10 items-center justify-center rounded-pastilla border border-borde-fuerte bg-superficie"><Plus size={18} aria-hidden="true" /></span>
            Plato nuevo
            <span className="max-w-full truncate text-[12px] font-normal text-texto-3">en {categoria.nombre}</span>
          </button>
        )}
      </div>
    </div>
  )
}
