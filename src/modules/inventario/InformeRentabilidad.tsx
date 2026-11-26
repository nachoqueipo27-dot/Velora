import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { Boton, campo } from '../../components/ui/kit'
import { useInventarioStore } from '../../store/inventarioStore'
import { FileSpreadsheet, ArrowUpDown, BarChart3 } from 'lucide-react'
import { formatearPesos } from '../../lib/dinero'

type Col = 'productoNombre' | 'categoria' | 'precioCosto' | 'precioVenta' | 'margenUnitario' | 'margenPorcentaje' | 'unidadesVendidas' | 'margenAcumulado'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos

export const InformeRentabilidad = () => {
  const { informe, categorias, cargarInformeRentabilidad } = useInventarioStore()
  const [filtroCat, setFiltroCat] = useState('Todas')
  const [orden, setOrden] = useState<{ col: Col; dir: 'asc' | 'desc' }>({ col: 'margenAcumulado', dir: 'desc' })

  useEffect(() => { cargarInformeRentabilidad() }, [cargarInformeRentabilidad])

  const filas = useMemo(() => {
    let arr = informe.filter(f => filtroCat === 'Todas' || f.categoria === filtroCat)
    arr = [...arr].sort((a, b) => {
      const va = a[orden.col], vb = b[orden.col]
      const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))
      return orden.dir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [informe, filtroCat, orden])

  const totales = useMemo(() => ({
    unidades: filas.reduce((s, f) => s + f.unidadesVendidas, 0),
    margen: filas.reduce((s, f) => s + f.margenAcumulado, 0),
  }), [filas])

  const sort = (col: Col) => setOrden(o => o.col === col ? { col, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'desc' })

  const Th = ({ col, label, align = 'left' }: { col: Col; label: string; align?: 'left' | 'right' }) => (
    <th className={cn('font-normal px-3 py-2.5 cursor-pointer select-none', align === 'right' ? 'text-right' : 'text-left')} onClick={() => sort(col)}>
      <span className={cn('inline-flex items-center gap-1', align === 'right' && 'flex-row-reverse')}>
        {label}<ArrowUpDown size={10} className={cn(orden.col === col ? 'text-texto' : 'text-texto-3')} />
      </span>
    </th>
  )

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between mb-4">
        <select value={filtroCat} onChange={e => setFiltroCat(e.target.value)} aria-label="Categoría" className={cn(campo, 'h-9 w-auto')}>
          <option value="Todas">Todas las categorías</option>
          {categorias.map(c => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
        </select>
        <Boton className="h-9" onClick={() => console.log('Exportar rentabilidad:', filas)}>
          <FileSpreadsheet size={14} /> Excel
        </Boton>
      </div>

      <div className="flex-1 overflow-y-auto rounded-panel border border-borde bg-superficie">
        {filas.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 py-16">
            <div className="w-12 h-12 rounded-full flex items-center justify-center bg-superficie-suave"><BarChart3 size={20} className="text-texto-3" /></div>
            <p className="text-seccion text-texto-2">Sin datos de rentabilidad</p>
          </div>
        ) : (
          <table className="w-full border-collapse text-seccion tabular-nums">
            <thead>
              <tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
                <Th col="productoNombre" label="Producto" />
                <Th col="categoria" label="Categoría" />
                <Th col="precioCosto" label="Costo" align="right" />
                <Th col="precioVenta" label="Venta" align="right" />
                <Th col="margenUnitario" label="Margen $" align="right" />
                <Th col="margenPorcentaje" label="Margen %" align="right" />
                <Th col="unidadesVendidas" label="Unid." align="right" />
                <Th col="margenAcumulado" label="Margen acum." align="right" />
              </tr>
            </thead>
            <tbody>
              {filas.map(f => (
                <tr key={f.productoId} className={cn('border-t border-borde', f.margenUnitario < 0 && 'bg-error/10')}>
                  <td className="px-3 py-2.5 text-texto font-medium">{f.productoNombre}</td>
                  <td className="px-3 py-2.5 text-texto-2">{f.categoria || '—'}</td>
                  <td className="px-3 py-2.5 text-right text-texto-2">{money(f.precioCosto)}</td>
                  <td className="px-3 py-2.5 text-right text-texto-2">{money(f.precioVenta)}</td>
                  <td className={cn('px-3 py-2.5 text-right font-medium', f.margenUnitario < 0 ? 'text-error' : 'text-ok')}>{money(f.margenUnitario)}</td>
                  <td className="px-3 py-2.5 text-right text-texto-2">{f.margenPorcentaje.toFixed(0)}%</td>
                  <td className="px-3 py-2.5 text-right text-texto-2">{f.unidadesVendidas}</td>
                  <td className={cn('px-3 py-2.5 text-right font-medium', f.margenAcumulado < 0 ? 'text-error' : 'text-texto')}>{money(f.margenAcumulado)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-borde">
                <td className="px-3 py-2.5 font-semibold text-texto" colSpan={6}>Totales</td>
                <td className="px-3 py-2.5 text-right font-semibold text-texto">{totales.unidades}</td>
                <td className="px-3 py-2.5 text-right font-semibold text-texto">{money(totales.margen)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  )
}
