import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { diasEntre, hoyIso, lotesDeProducto, type Lote } from '../../../lib/lotes'

const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : 'Sin vencimiento')

/** Ficha del producto: lotes con su stock y vencimiento (solo si el producto tiene lotes). */
export const LotesProducto = ({ productoId, unidad, version }: { productoId: number; unidad: string; version: string }) => {
  const [lotes, setLotes] = useState<Lote[]>([])
  const [verAgotados, setVerAgotados] = useState(false)

  useEffect(() => {
    lotesDeProducto(productoId).then(setLotes).catch(e => console.error('lotes del producto', e))
  }, [productoId, version])

  if (lotes.length === 0) return null
  const hoy = hoyIso()
  const conStock = lotes.filter(l => l.cantidadActual > 0)
  const visibles = verAgotados ? lotes : conStock
  const enLotes = conStock.reduce((s, l) => s + l.cantidadActual, 0)
  const n = (x: number) => `${x.toLocaleString('es-AR', { maximumFractionDigits: 3 })}${unidad ? ` ${unidad}` : ''}`

  return (
    <section className="mb-4 rounded-panel border border-borde bg-superficie p-4 text-cuerpo text-texto">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono text-etiqueta uppercase text-texto-3">Lotes · {n(enLotes)} en {conStock.length} lote{conStock.length === 1 ? '' : 's'}</span>
        {lotes.length > conStock.length && (
          <button type="button" onClick={() => setVerAgotados(v => !v)} className="text-[12px] text-texto-2 hover:text-texto">
            {verAgotados ? 'Ocultar agotados' : `Ver agotados (${lotes.length - conStock.length})`}
          </button>
        )}
      </div>
      <table className="w-full border-collapse tabular-nums">
        <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase text-texto-3">
          <th className="px-2 py-2 font-normal">Lote</th><th className="px-2 py-2 font-normal">Vence</th>
          <th className="px-2 py-2 text-right font-normal">Stock</th><th className="px-2 py-2 text-right font-normal">Entró</th>
        </tr></thead>
        <tbody>
          {visibles.map(l => {
            const dias = l.vencimiento ? diasEntre(hoy, l.vencimiento) : null
            return (
              <tr key={l.id} className={cn('border-b border-borde last:border-0', l.cantidadActual <= 0 && 'text-texto-3')}>
                <td className="px-2 py-2 font-mono">{l.codigo || '—'}</td>
                <td className={cn('px-2 py-2', l.cantidadActual > 0 && dias !== null && (dias < 0 ? 'text-error' : dias <= 15 ? 'text-alerta' : ''))}>
                  {fecha(l.vencimiento)}{l.cantidadActual > 0 && dias !== null && dias < 0 ? ' · vencido' : ''}
                </td>
                <td className="px-2 py-2 text-right font-medium">{n(l.cantidadActual)}</td>
                <td className="px-2 py-2 text-right text-texto-2">{n(l.cantidadInicial)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
