import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { formatearPesos } from '../../../lib/dinero'
import { toast } from '../../../store/toastStore'
import { useInventarioStore } from '../../../store/inventarioStore'
import { buscarProductosCatalogo, guardarDestacados, type ProductoElegible } from '../../../lib/catalogo/local'
import { Boton, Dialogo, campo } from '../../../components/ui/kit'

// Elegir destacados (51, modal de CatalogoOnline.dc.html): hasta 8 productos, ordenables, para el
// carrusel de arriba del catálogo. Se guardan en productos.destacado_online (1 = el primero).

const MAX = 8

export const ModalDestacados = ({ iniciales, onCerrar, onGuardado }: { iniciales: ProductoElegible[]; onCerrar: () => void; onGuardado: () => void }) => {
  const categorias = useInventarioStore(s => s.categorias)
  const [elegidos, setElegidos] = useState<ProductoElegible[]>(iniciales.slice(0, MAX))
  const [texto, setTexto] = useState('')
  const [cat, setCat] = useState<number | null>(null)
  const [resultados, setResultados] = useState<ProductoElegible[]>([])
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { if (!categorias.length) void useInventarioStore.getState().cargarCategorias() }, [categorias.length])
  useEffect(() => {
    const t = setTimeout(() => { void buscarProductosCatalogo(texto, cat).then(setResultados).catch(() => setResultados([])) }, 200)
    return () => clearTimeout(t)
  }, [texto, cat])

  const lleno = elegidos.length >= MAX
  const esta = (id: number) => elegidos.some(e => e.id === id)
  const alternar = (p: ProductoElegible) => setElegidos(l => (esta(p.id) ? l.filter(e => e.id !== p.id) : lleno ? l : [...l, p]))
  const mover = (i: number, dir: -1 | 1) => setElegidos(l => {
    const j = i + dir
    if (j < 0 || j >= l.length) return l
    const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; return n
  })

  const guardar = async () => {
    setGuardando(true)
    try { await guardarDestacados(elegidos.map(e => e.id)); toast.success('Destacados guardados'); onGuardado() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
    finally { setGuardando(false) }
  }

  return (
    <Dialogo abierto titulo="Elegir destacados" onCerrar={onCerrar} ancho="w-[920px]"
      acciones={<>
        <span className="mr-auto self-center text-[12.5px] text-texto-2">Si un destacado se queda sin stock, se oculta solo del carrusel hasta que vuelva a entrar.</span>
        <Boton onClick={onCerrar}>Cancelar</Boton>
        <Boton principal disabled={guardando} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar destacados'}</Boton>
      </>}>
      <p className="mb-3 text-[13px] text-texto-2">Son los productos del carrusel de arriba de tu catálogo. Elegí hasta 8 y ordenalos como quieras.</p>
      <div className="grid grid-cols-1 gap-4 pb-2 md:grid-cols-[1.3fr_1fr]">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex gap-2">
            <label className="flex flex-1 items-center gap-2 rounded-control border border-borde-fuerte px-3 focus-within:border-texto">
              <Search size={15} className="text-texto-3" aria-hidden="true" />
              <input type="search" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar por nombre o código" aria-label="Buscar productos"
                className="h-10 min-w-0 flex-1 bg-transparent outline-none" />
            </label>
            <select value={cat ?? ''} onChange={e => setCat(e.target.value ? Number(e.target.value) : null)} aria-label="Categoría" className={cn(campo, 'w-[180px]')}>
              <option value="">Categoría: Todas</option>
              {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div className="flex max-h-[420px] flex-col overflow-y-auto rounded-[12px] border border-borde">
            {resultados.map((p, k) => {
              const on = esta(p.id)
              const sin = p.tipo === 'simple' && p.stock <= 0
              return (
                <div key={p.id} className={cn('flex items-center gap-3 px-3.5 py-2.5', k && 'border-t border-borde', on && 'bg-superficie-suave')}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b className="truncate text-[13.5px] font-semibold">{p.nombre}</b>
                    <span className="text-[12px] text-texto-2">{p.categoria} · <span className="font-mono">{formatearPesos(p.precio, { sinCentavosSiCero: true })}</span> · <span className={sin ? 'text-error' : ''}>{sin ? 'Sin stock' : `Stock ${p.stock}`}</span></span>
                  </span>
                  <button type="button" onClick={() => alternar(p)} aria-pressed={on} disabled={!on && lleno}
                    className={cn('min-h-9 min-w-[104px] shrink-0 rounded-control border px-3 text-[13px] font-semibold',
                      on ? 'border-ok bg-ok-suave text-ok' : lleno ? 'cursor-default border-borde bg-superficie-suave text-texto-3' : 'border-borde-fuerte bg-superficie text-texto')}>
                    {on ? '✓ Agregado' : lleno ? 'Máximo 8' : 'Agregar'}
                  </button>
                </div>
              )
            })}
            {!resultados.length && <div className="px-3.5 py-6 text-center text-[13px] text-texto-2">No encontramos productos con esa búsqueda.</div>}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <b className="text-[14px]">En el carrusel</b>
            <span className={cn('text-[13px] font-semibold', lleno ? 'text-acento-texto' : 'text-texto-2')}>{elegidos.length} de {MAX}</span>
          </div>
          <span className="text-[12.5px] text-texto-2">El primero es el que se ve al entrar. Usá las flechas para ordenar.</span>
          <div className="flex flex-col gap-1.5">
            {elegidos.map((d, i) => (
              <div key={d.id} className="flex items-center gap-2 rounded-[12px] border border-borde px-3 py-2">
                <b className="w-5 font-mono text-[13px] text-texto-3">{i + 1}</b>
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate text-[13px] font-semibold">{d.nombre}</b>
                  <span className="font-mono text-[12px] text-texto-2">{formatearPesos(d.precio, { sinCentavosSiCero: true })}{d.tipo === 'simple' && d.stock <= 0 ? ' · sin stock, no se muestra' : ''}</span>
                </span>
                <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => mover(i, -1)} className="rounded-control p-1.5 text-texto-2 hover:bg-superficie-suave disabled:opacity-35"><ArrowUp size={14} /></button>
                <button type="button" aria-label="Bajar" disabled={i === elegidos.length - 1} onClick={() => mover(i, 1)} className="rounded-control p-1.5 text-texto-2 hover:bg-superficie-suave disabled:opacity-35"><ArrowDown size={14} /></button>
                <button type="button" aria-label="Quitar" onClick={() => setElegidos(l => l.filter(e => e.id !== d.id))} className="rounded-control p-1.5 text-texto-2 hover:bg-superficie-suave"><X size={14} /></button>
              </div>
            ))}
            {!elegidos.length && <div className="rounded-[12px] border border-dashed border-borde-fuerte px-3 py-6 text-center text-[13px] text-texto-2">Tocá «Agregar» en los productos de la izquierda.</div>}
          </div>
        </div>
      </div>
    </Dialogo>
  )
}
