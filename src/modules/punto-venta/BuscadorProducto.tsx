import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { useInventarioStore } from '../../store/inventarioStore'
import { usePosStore } from '../../store/posStore'
import { useNavigationStore } from '../../store/navigationStore'
import { ProductoCard } from './components/ProductoCard'
import { PackageX } from 'lucide-react'

/** Buscador y grilla de productos del Punto de venta (Main.dc.html). */
/** `aviso`: va entre el buscador y la grilla (la barra de código desconocido). */
export const BuscadorProducto = ({ aviso }: { aviso?: React.ReactNode }) => {
  const { productos, loading, cargarProductos } = useInventarioStore()
  const { agregarProducto } = usePosStore()
  const setModule = useNavigationStore(s => s.setModule)
  const [busqueda, setBusqueda] = useState('')
  const [tipo, setTipo] = useState<'simple' | 'conjunto'>('simple')

  useEffect(() => { cargarProductos() }, [cargarProductos])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    // Los borradores (sin nombre ni precio) no se venden hasta completarlos en Inventario.
    return productos.filter(p => p.tipo === tipo && p.activo && !p.borrador &&
      (q === '' || p.nombre.toLowerCase().includes(q) || p.codigoSku.toLowerCase().includes(q)))
  }, [productos, tipo, busqueda])

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <label className="flex h-[52px] shrink-0 items-center gap-2.5 rounded-tarjeta border border-borde bg-superficie px-3.5 focus-within:border-texto">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
          aria-hidden="true" className="shrink-0 text-texto-3"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M17 6v12M20 6v12" /></svg>
        <span className="sr-only">Buscar producto</span>
        <input className="min-w-0 flex-1 bg-transparent text-[15px] text-texto outline-none placeholder:text-texto-3"
          placeholder="Buscar por nombre o SKU" value={busqueda} onChange={e => setBusqueda(e.target.value)} autoFocus />
      </label>

      {aviso}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-1 pt-1">
        <div className="flex items-center gap-3">
          <span className="font-mono text-etiqueta uppercase text-texto-3">Productos</span>
          <div role="radiogroup" aria-label="Tipo de producto" className="flex gap-0.5 rounded-control bg-superficie-suave p-0.5">
            {(['simple', 'conjunto'] as const).map(t => (
              <button key={t} type="button" role="radio" aria-checked={tipo === t} onClick={() => setTipo(t)}
                className={cn('h-7 rounded-[8px] px-3 text-[12px] transition-colors',
                  tipo === t ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
                {t === 'simple' ? 'Simples' : 'Conjuntos'}
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => setModule('inventario')} className="text-[13px] text-texto-2 underline-offset-2 hover:text-texto hover:underline">
          Ver inventario
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-1 pr-1">
        {loading && productos.length === 0 ? (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-4">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[104px] rounded-tarjeta animate-shimmer" />)}</div>
        ) : filtrados.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-16">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-superficie-suave"><PackageX size={20} className="text-texto-3" /></div>
            <p className="text-seccion text-texto-2">No hay productos que coincidan</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-4">
            {filtrados.map(p => <ProductoCard key={p.id} producto={p} onAgregar={() => agregarProducto(p.id, p.tipo)} />)}
          </div>
        )}
      </div>
    </div>
  )
}
