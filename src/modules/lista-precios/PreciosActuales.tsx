import { useEffect, useMemo, useRef, useState } from 'react'
import { Percent, Search, Tag } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useListaPreciosStore } from '../../store/listaPreciosStore'
import { aCentavos, aPesos, formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { Boton, Segmentado, cabeceraTabla, panel } from '../../components/ui/kit'
import { margenDe, textoMargen } from './comun'

interface PreciosActualesProps {
  seleccion: Set<number>
  onSeleccion: (s: Set<number>) => void
  /** Ir a "Actualizar por porcentaje" con los elegidos. */
  onAumentarSeleccion: () => void
}

/** Lista de precios: buscador, categoría, precio editable y, con permiso, costo y margen. */
export const PreciosActuales = ({ seleccion, onSeleccion, onAumentarSeleccion }: PreciosActualesProps) => {
  const { items, loading, cargarItems, editarPrecioIndividual } = useListaPreciosStore()
  const ed = useEdicion('lista-precios')
  // Costo y margen: solo quien edita Inventario.
  const verCostos = usePermiso('inventario') === 'editar'
  const [busqueda, setBusqueda] = useState('')
  const [categoria, setCategoria] = useState('')
  const [filtro, setFiltro] = useState<'todos' | 'margen' | 'sincosto'>('todos')
  const [editId, setEditId] = useState<number | null>(null)
  const [editValor, setEditValor] = useState('')
  const [flashId, setFlashId] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { void cargarItems() }, [cargarItems])
  useEffect(() => { if (editId !== null) inputRef.current?.focus() }, [editId])

  const categorias = useMemo(() => Array.from(new Set(items.map(i => i.categoria).filter(Boolean))).sort(), [items])
  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return items.filter(i =>
      (!categoria || i.categoria === categoria) &&
      (filtro !== 'margen' || (i.precioCosto > 0 && margenDe(i.precioActual, i.precioCosto) < 20)) &&
      (filtro !== 'sincosto' || i.precioCosto <= 0) &&
      (q === '' || i.nombre.toLowerCase().includes(q)))
  }, [items, busqueda, categoria, filtro])

  const confirmarEdicion = async (productoId: number) => {
    const nuevo = aCentavos(Number(editValor))
    setEditId(null)
    if (nuevo > 0) {
      await editarPrecioIndividual(productoId, nuevo)
      setFlashId(productoId)
      setTimeout(() => setFlashId(null), 800)
    }
  }

  const todos = filtrados.length > 0 && filtrados.every(i => seleccion.has(i.productoId))
  const alternar = (id: number) => { const s = new Set(seleccion); if (s.has(id)) s.delete(id); else s.add(id); onSeleccion(s) }
  const alternarTodos = () => {
    const s = new Set(seleccion)
    filtrados.forEach(i => (todos ? s.delete(i.productoId) : s.add(i.productoId)))
    onSeleccion(s)
  }

  return (
    <section className={cn(panel, 'flex min-h-0 flex-col overflow-hidden')}>
      <div className="flex flex-wrap items-center gap-2 border-b border-borde px-[18px] py-3.5">
        <label className="flex h-[38px] min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
          <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
          <span className="sr-only">Buscar producto</span>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar producto"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
        </label>
        <select value={categoria} onChange={e => setCategoria(e.target.value)} aria-label="Categoría"
          className="h-[38px] rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto">
          <option value="">Todas las categorías</option>
          {categorias.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        {verCostos && (
          <Segmentado etiqueta="Filtro" chico valor={filtro} onCambiar={setFiltro}
            opciones={[{ id: 'todos', label: 'Todos' }, { id: 'margen', label: 'Margen bajo' }, { id: 'sincosto', label: 'Sin costo' }]} />
        )}
        {seleccion.size > 0 && (
          <span className="flex items-center gap-2 text-[13px]">
            <span className="text-texto-2">{seleccion.size} elegido{seleccion.size === 1 ? '' : 's'}</span>
            <Boton className="h-[34px] px-3" onClick={() => onSeleccion(new Set())}>Quitar</Boton>
            <Boton principal className="h-[34px] px-3" onClick={onAumentarSeleccion} {...ed}><Percent size={13} />Actualizar por %</Boton>
          </span>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {loading && items.length === 0 ? (
          <div className="flex flex-col gap-2 p-[18px]">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-10 animate-pulse rounded-control bg-superficie-suave" />)}</div>
        ) : filtrados.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
            <Tag size={22} aria-hidden="true" /><p className="text-[13px]">No hay productos que coincidan.</p>
          </div>
        ) : (
          <table className="w-full min-w-[640px] border-collapse text-seccion tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="w-10 py-3.5 pl-[18px]"><input type="checkbox" checked={todos} onChange={alternarTodos} aria-label="Elegir todos" className="accent-acento" /></th>
                <th className="px-2 py-3.5 font-normal">Producto</th>
                <th className="px-2 py-3.5 font-normal">Categoría</th>
                {verCostos && <th className="px-2 py-3.5 text-right font-normal">Costo</th>}
                <th className="px-2 py-3.5 text-right font-normal">Precio</th>
                {verCostos && <th className="px-[18px] py-3.5 text-right font-normal">Margen</th>}
              </tr>
            </thead>
            <tbody>
              {filtrados.map(i => {
                const m = margenDe(i.precioActual, i.precioCosto)
                const bajo = verCostos && i.precioCosto > 0 && m < 20
                return (
                  <tr key={i.productoId} className={cn('border-b border-borde transition-colors duration-700 last:border-0', flashId === i.productoId && 'bg-ok-suave', seleccion.has(i.productoId) && 'bg-acento-suave/50')}>
                    <td className="py-2.5 pl-[18px]"><input type="checkbox" checked={seleccion.has(i.productoId)} onChange={() => alternar(i.productoId)} aria-label={`Elegir ${i.nombre}`} className="accent-acento" /></td>
                    <td className="px-2 py-2.5">
                      <div className="font-medium">{i.nombre}</div>
                      {i.tipo === 'conjunto' && <div className="text-[12px] text-texto-3">Conjunto</div>}
                    </td>
                    <td className="px-2 py-2.5 text-[13px] text-texto-2">{i.categoria || '—'}</td>
                    {verCostos && <td className="px-2 py-2.5 text-right font-mono text-[13px] text-texto-2">{i.precioCosto > 0 ? formatearPesos(i.precioCosto) : '—'}</td>}
                    <td className="px-2 py-2.5 text-right">
                      {editId === i.productoId ? (
                        <input ref={inputRef} type="number" value={editValor} onChange={e => setEditValor(e.target.value)} aria-label={`Precio de ${i.nombre}`}
                          onBlur={() => void confirmarEdicion(i.productoId)}
                          onKeyDown={e => { if (e.key === 'Enter') void confirmarEdicion(i.productoId); if (e.key === 'Escape') setEditId(null) }}
                          className="h-8 w-28 rounded-control border border-texto bg-superficie px-2 text-right font-mono text-[13px] outline-none" />
                      ) : (
                        <button type="button" onClick={() => { setEditId(i.productoId); setEditValor(String(aPesos(i.precioActual))) }} {...ed}
                          title="Tocá para cambiar el precio" className="font-mono font-medium decoration-dotted underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:no-underline">
                          {formatearPesos(i.precioActual)}
                        </button>
                      )}
                    </td>
                    {verCostos && <td className={cn('px-[18px] py-2.5 text-right font-mono text-[13px]', m < 0 ? 'text-error' : bajo ? 'text-alerta' : 'text-texto')}>{i.precioCosto > 0 ? textoMargen(m) : '—'}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="border-t border-borde px-[18px] py-2.5 text-[12px] text-texto-3">Tocá un precio para cambiarlo. Elegí productos con la casilla para actualizarlos juntos por porcentaje.</p>
    </section>
  )
}
