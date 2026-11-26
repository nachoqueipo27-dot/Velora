import { cn } from '../../../lib/utils'
import { ArrowUp, ArrowDown, Minus } from 'lucide-react'
import type { PuntoComparativo } from '../../../store/dashboardStore'
import { formatearPesos } from '../../../lib/dinero'

interface ComparativoTablaProps {
  periodoActual: PuntoComparativo
  periodoAnterior: PuntoComparativo
}

interface Fila {
  label: string
  actual: number
  anterior: number
  esMoneda: boolean
  // Para egresos, "subir" es malo → invertir el color
  invertirColor?: boolean
}

const Variacion = ({ actual, anterior, invertir }: { actual: number; anterior: number; invertir?: boolean }) => {
  if (anterior === 0 && actual === 0) return <span className="text-[13px] text-texto-3">—</span>
  const pct = anterior === 0 ? 100 : Math.round(((actual - anterior) / Math.abs(anterior)) * 100)
  const sube = pct > 0
  const neutro = pct === 0
  // Bueno = sube (salvo invertir, donde subir es malo)
  const positivo = neutro ? false : (invertir ? !sube : sube)
  const color = neutro ? 'text-texto-3' : positivo ? 'text-ok' : 'text-error'
  const Icon = neutro ? Minus : sube ? ArrowUp : ArrowDown
  return (
    <span className={cn('inline-flex items-center gap-1 font-mono text-[13px] font-medium tabular-nums', color)}>
      <Icon size={12} />{pct > 0 ? '+' : ''}{pct}%
    </span>
  )
}

export const ComparativoTabla = ({ periodoActual: a, periodoAnterior: b }: ComparativoTablaProps) => {
  const filas: Fila[] = [
    { label: 'Ingresos',         actual: a.ingresos,         anterior: b.ingresos,         esMoneda: true },
    { label: 'Egresos',          actual: a.gastos,           anterior: b.gastos,           esMoneda: true, invertirColor: true },
    { label: 'Margen',           actual: a.ingresos - a.gastos, anterior: b.ingresos - b.gastos, esMoneda: true },
    { label: 'OTs completadas',  actual: a.otsCompletadas,   anterior: b.otsCompletadas,   esMoneda: false },
    { label: 'Ticket promedio',  actual: a.ticketPromedio,   anterior: b.ticketPromedio,   esMoneda: true },
  ]
  const fmt = (n: number, plata: boolean) => (plata ? formatearPesos(n) : String(n))

  return (
    <div className="overflow-hidden rounded-panel border border-borde bg-superficie">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
            <th className="px-4 py-2.5 font-normal"></th>
            <th className="px-4 py-2.5 text-right font-normal">Actual</th>
            <th className="px-4 py-2.5 text-right font-normal">Anterior</th>
            <th className="px-4 py-2.5 text-right font-normal">Variación</th>
          </tr>
        </thead>
        <tbody>
          {filas.map(f => {
            const pct = f.anterior === 0 ? (f.actual === 0 ? 0 : 100) : Math.round(((f.actual - f.anterior) / Math.abs(f.anterior)) * 100)
            const resaltar = Math.abs(pct) > 20
            return (
              <tr key={f.label} className={cn('border-b border-borde last:border-0', resaltar && 'bg-fondo')}>
                <td className="px-4 py-2.5 text-texto-2">{f.label}</td>
                <td className="px-4 py-2.5 text-right font-mono font-medium tabular-nums text-texto">{fmt(f.actual, f.esMoneda)}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-texto-3">{fmt(f.anterior, f.esMoneda)}</td>
                <td className="px-4 py-2.5 text-right"><Variacion actual={f.actual} anterior={f.anterior} invertir={f.invertirColor} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
