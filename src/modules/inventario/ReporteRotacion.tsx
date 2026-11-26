import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { Boton, Segmentado, campo } from '../../components/ui/kit'
import { useInventarioStore } from '../../store/inventarioStore'
import { StockBadge } from './components/StockBadge'
import { FileSpreadsheet, TrendingUp } from 'lucide-react'

type Tab = 'masusados' | 'sinmov' | 'bajomin'

const PERIODOS = [
  { value: 30, label: 'Últimos 30 días' },
  { value: 90, label: 'Últimos 90 días' },
  { value: 0, label: 'Todo el historial' },
]

export const ReporteRotacion = () => {
  const { productos, obtenerSalidasPorProducto } = useInventarioStore()
  const [tab, setTab] = useState<Tab>('masusados')
  const [dias, setDias] = useState(30)
  const [salidas, setSalidas] = useState<Map<number, number>>(new Map())
  const [salidas30, setSalidas30] = useState<Map<number, number>>(new Map())

  useEffect(() => {
    const desde = dias === 0 ? undefined : new Date(Date.now() - dias * 86400000).toISOString()
    obtenerSalidasPorProducto(desde).then(setSalidas)
  }, [dias, obtenerSalidasPorProducto])

  useEffect(() => {
    const desde = new Date(Date.now() - 30 * 86400000).toISOString()
    obtenerSalidasPorProducto(desde).then(setSalidas30)
  }, [obtenerSalidasPorProducto])

  const masUsados = useMemo(() =>
    productos
      .map(p => ({ p, total: salidas.get(p.id) ?? 0 }))
      .filter(x => x.total > 0)
      .sort((a, b) => b.total - a.total),
    [productos, salidas])

  const sinMovimiento = useMemo(() =>
    productos.filter(p => p.tipo === 'simple' && (salidas30.get(p.id) ?? 0) === 0),
    [productos, salidas30])

  const bajoMinimo = useMemo(() =>
    productos.filter(p => p.tipo === 'simple' && p.stock <= p.stockMinimo),
    [productos])

  const exportar = () => console.log('Exportar rotación:', { tab, masUsados, sinMovimiento, bajoMinimo })

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between mb-4">
        <Segmentado etiqueta="Reporte" valor={tab} onCambiar={setTab}
          opciones={[{ id: 'masusados', label: 'Más usados' }, { id: 'sinmov', label: 'Sin movimiento' }, { id: 'bajomin', label: 'Bajo mínimo' }]} />
        <div className="flex items-center gap-2">
          {tab === 'masusados' && (
            <select value={dias} onChange={e => setDias(Number(e.target.value))} aria-label="Período" className={cn(campo, 'h-9 w-auto')}>
              {PERIODOS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          )}
          <Boton className="h-9" onClick={exportar}><FileSpreadsheet size={14} /> Excel</Boton>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto rounded-panel border border-borde bg-superficie">
        {tab === 'masusados' && (
          masUsados.length === 0 ? <Empty texto="Sin salidas registradas en el período" /> : (
            <table className="w-full border-collapse text-seccion tabular-nums">
              <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
                <th className="text-left font-normal px-3 py-2.5">#</th>
                <th className="text-left font-normal px-3 py-2.5">Producto</th>
                <th className="text-left font-normal px-3 py-2.5">Categoría</th>
                <th className="text-right font-normal px-3 py-2.5">Unidades salidas</th>
              </tr></thead>
              <tbody>
                {masUsados.map((x, i) => (
                  <tr key={x.p.id} className="border-t border-borde">
                    <td className="px-3 py-2.5 text-texto-3">{i + 1}</td>
                    <td className="px-3 py-2.5 text-texto font-medium">{x.p.nombre}</td>
                    <td className="px-3 py-2.5 text-texto-2">{x.p.categoriaNombre || '—'}</td>
                    <td className="px-3 py-2.5 text-right text-ok font-medium">{x.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'sinmov' && (
          sinMovimiento.length === 0 ? <Empty texto="Todos los productos tuvieron movimiento" /> : (
            <table className="w-full border-collapse text-seccion tabular-nums">
              <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
                <th className="text-left font-normal px-3 py-2.5">Producto</th>
                <th className="text-left font-normal px-3 py-2.5">Categoría</th>
                <th className="text-right font-normal px-3 py-2.5">Stock</th>
              </tr></thead>
              <tbody>
                {sinMovimiento.map(p => (
                  <tr key={p.id} className="border-t border-borde">
                    <td className="px-3 py-2.5 text-texto font-medium">{p.nombre}</td>
                    <td className="px-3 py-2.5 text-texto-2">{p.categoriaNombre || '—'}</td>
                    <td className="px-3 py-2.5 text-right text-texto-2">{p.stock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'bajomin' && (
          bajoMinimo.length === 0 ? <Empty texto="Ningún producto bajo el mínimo" /> : (
            <table className="w-full border-collapse text-seccion tabular-nums">
              <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
                <th className="text-left font-normal px-3 py-2.5">Producto</th>
                <th className="text-right font-normal px-3 py-2.5">Stock</th>
                <th className="text-right font-normal px-3 py-2.5">Mínimo</th>
                <th className="text-left font-normal px-3 py-2.5">Estado</th>
              </tr></thead>
              <tbody>
                {bajoMinimo.map(p => (
                  <tr key={p.id} className="border-t border-borde">
                    <td className="px-3 py-2.5 text-texto font-medium">{p.nombre}</td>
                    <td className="px-3 py-2.5 text-right text-texto-2">{p.stock}</td>
                    <td className="px-3 py-2.5 text-right text-texto-2">{p.stockMinimo}</td>
                    <td className="px-3 py-2.5"><StockBadge stock={p.stock} stockMinimo={p.stockMinimo} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>
    </div>
  )
}

const Empty = ({ texto }: { texto: string }) => (
  <div className="flex flex-col items-center justify-center h-full gap-2 py-16">
    <div className="w-12 h-12 rounded-full flex items-center justify-center bg-superficie-suave"><TrendingUp size={20} className="text-texto-3" /></div>
    <p className="text-seccion text-texto-2">{texto}</p>
  </div>
)
