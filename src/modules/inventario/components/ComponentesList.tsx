import { useMemo, useState } from 'react'
import { cn } from '../../../lib/utils'
import { permiteDecimales, type Producto } from '../../../types/inventario'
import type { ComponenteInput } from '../../../store/inventarioStore'
import { Search, Plus, Minus, X, AlertTriangle } from 'lucide-react'

interface ComponentesListProps {
  productosSimples: Producto[]
  value: ComponenteInput[]
  onChange: (next: ComponenteInput[]) => void
}

export const ComponentesList = ({ productosSimples, value, onChange }: ComponentesListProps) => {
  const [busqueda, setBusqueda] = useState('')

  const prodById = useMemo(() => {
    const m = new Map<number, Producto>()
    productosSimples.forEach(p => m.set(p.id, p))
    return m
  }, [productosSimples])

  const disponibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    const yaAgregados = new Set(value.map(v => v.componenteId))
    return productosSimples
      .filter(p => !yaAgregados.has(p.id) && (q === '' || p.nombre.toLowerCase().includes(q)))
      .slice(0, 6)
  }, [productosSimples, value, busqueda])

  const agregar = (id: number) => {
    onChange([...value, { componenteId: id, cantidad: 1 }])
    setBusqueda('')
  }
  const quitar = (id: number) => onChange(value.filter(v => v.componenteId !== id))
  // El mínimo y el redondeo dependen de la unidad de medida del componente: si no admite
  // decimales (Unidad/Caja) se fuerza a entero, igual que en el formulario de producto.
  const setCant = (id: number, cant: number, permite: boolean) =>
    onChange(value.map(v => (v.componenteId === id
      ? { ...v, cantidad: permite ? Math.max(0.01, cant) : Math.max(1, Math.round(cant)) }
      : v)))

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[12px] text-texto-2">Componentes del conjunto</span>

      {/* Buscador */}
      <div className="relative">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-texto-3" />
        <input
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          placeholder="Buscar producto simple para agregar..."
          className={cn(
            'h-10 w-full rounded-control border border-borde-fuerte bg-superficie pl-8 pr-3 text-[13px] text-texto outline-none',
            'placeholder:text-texto-3 focus:border-texto',
          )}
        />
        {busqueda && disponibles.length > 0 && (
          <div className={cn('absolute z-10 mt-1 w-full overflow-hidden rounded-tarjeta border border-borde bg-superficie shadow-lg')}>
            {disponibles.map(p => (
              <button key={p.id} type="button" onClick={() => agregar(p.id)}
                className="w-full px-3 py-2 text-left text-[13px] text-texto-2 transition-colors hover:bg-superficie-suave hover:text-texto">
                {p.nombre} <span className="font-mono text-[11px] text-texto-3">· stock {p.stock}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Lista agregados */}
      {value.length === 0 ? (
        <p className="py-2 text-[12px] text-texto-3">Agregá al menos un componente.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {value.map(v => {
            const p = prodById.get(v.componenteId)
            const bajo = p ? p.stock <= p.stockMinimo : false
            const permite = p ? permiteDecimales(p.unidadMedida) : false
            const minCant = permite ? 0.01 : 1
            return (
              <div key={v.componenteId} className={cn('flex items-center gap-2 rounded-control border border-borde px-2 py-1.5')}>
                <div className="flex items-center gap-1">
                  <button type="button" disabled={v.cantidad <= minCant} onClick={() => setCant(v.componenteId, v.cantidad - 1, permite)}
                    className="flex h-6 w-6 items-center justify-center rounded text-texto-2 hover:bg-superficie-suave hover:text-texto disabled:opacity-30">
                    <Minus size={12} />
                  </button>
                  <input
                    type="number" step={permite ? '0.01' : '1'} min={minCant} value={v.cantidad}
                    onChange={e => setCant(v.componenteId, Number(e.target.value), permite)}
                    className="w-12 bg-transparent text-center font-mono text-[13px] text-texto outline-none"
                  />
                  <button type="button" onClick={() => setCant(v.componenteId, v.cantidad + 1, permite)}
                    className="flex h-6 w-6 items-center justify-center rounded text-texto-2 hover:bg-superficie-suave hover:text-texto">
                    <Plus size={12} />
                  </button>
                </div>
                <span className="flex-1 truncate text-[13px] text-texto">{p?.nombre ?? `#${v.componenteId}`}</span>
                {bajo && (
                  <span title="Stock bajo" className="text-alerta"><AlertTriangle size={13} /></span>
                )}
                <button type="button" onClick={() => quitar(v.componenteId)}
                  className="flex h-6 w-6 items-center justify-center rounded text-texto-3 hover:bg-error/10 hover:text-error">
                  <X size={12} />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
