import { deMiCaja } from '../../../lib/miCaja'
import { useEffect, useRef, useState } from 'react'
import { cn } from '../../../lib/utils'
import type { ResumenCaja } from '../../../types/caja'
import { formatearPesos } from '../../../lib/dinero'
import { comparacionesDelDia, type ComparacionesDelDia } from '../../../lib/inicio'
import { Comparacion } from '../../dashboard/components/Comparacion'

function useCountUp(target: number, duration = 600) {
  const [value, setValue] = useState(0)
  const raf = useRef<number | undefined>(undefined)
  useEffect(() => {
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration)
      setValue(target * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => { if (raf.current) cancelAnimationFrame(raf.current) }
  }, [target, duration])
  return value
}

const Tarjeta = ({ label, valor, nota, tono, extra }: { label: string; valor: number; nota: string; tono?: 'error'; extra?: React.ReactNode }) => {
  const animado = useCountUp(valor)
  return (
    <div className="min-w-0 rounded-tarjeta border border-borde bg-superficie p-4">
      <div className="truncate font-mono text-etiqueta uppercase text-texto-3">{label}</div>
      <div className={cn('mt-2 truncate font-mono text-[24px] font-semibold tracking-[-0.02em] tabular-nums', tono === 'error' ? 'text-error' : 'text-texto')}>
        {formatearPesos(animado)}
      </div>
      <div className="mt-1 truncate text-[12px] text-texto-2">{nota}</div>
      {extra && <div className="mt-0.5 truncate">{extra}</div>}
    </div>
  )
}

/** Resumen del día de la Caja (Caja.dc.html): ingresos, gastos, saldo neto y ticket promedio. */
export const ResumenDia = ({ resumen }: { resumen: ResumenCaja }) => {
  // Los reintegros de devoluciones no cuentan como cobros (se muestran aparte).
  const nCobros = resumen.cobros.filter(c => c.monto > 0).length
  const nGastos = resumen.gastos.length
  const ticket = nCobros > 0 ? Math.round(resumen.totalIngresos / nCobros) : 0
  // Contra el mismo día de la semana pasada, hasta la misma hora (se recalcula al cambiar el día).
  const [comp, setComp] = useState<ComparacionesDelDia | null>(null)
  useEffect(() => {
    comparacionesDelDia({ cobros: deMiCaja(), gastos: deMiCaja() }).then(setComp).catch(e => console.error('caja: comparaciones', e))
  }, [resumen.totalIngresos, resumen.totalGastos])
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Tarjeta label="Ingresos" valor={resumen.totalIngresos} nota={`${nCobros} cobro${nCobros === 1 ? '' : 's'}`} extra={<Comparacion c={comp?.ingresos} />} />
      <Tarjeta label="Gastos" valor={resumen.totalGastos} nota={`${nGastos} gasto${nGastos === 1 ? '' : 's'}`} extra={<Comparacion c={comp?.gastos} invertir />} />
      <Tarjeta label="Saldo neto" valor={resumen.saldoNeto} nota={`Efectivo ${formatearPesos(resumen.totalEfectivo)}`} tono={resumen.saldoNeto < 0 ? 'error' : undefined} extra={<Comparacion c={comp?.saldo} />} />
      <Tarjeta label="Ticket promedio" valor={ticket} nota="Ingresos ÷ cobros del día" extra={<Comparacion c={comp?.ticket} />} />
      {(resumen.totalDevoluciones > 0 || resumen.saldoFavorUsado > 0) && (
        <div className="col-span-full flex flex-wrap gap-x-6 gap-y-1 rounded-tarjeta border border-borde bg-fondo px-4 py-2.5 text-[13px] text-texto-2">
          {resumen.totalDevoluciones > 0 && (
            <span>Devoluciones <span className="font-mono font-semibold text-error">− {formatearPesos(resumen.totalDevoluciones)}</span> · salieron de la caja y ya están restadas del saldo y de su medio</span>
          )}
          {resumen.saldoFavorUsado > 0 && (
            <span>Saldo a favor usado <span className="font-mono font-semibold text-texto">{formatearPesos(resumen.saldoFavorUsado)}</span> · no es dinero: no suma a la caja</span>
          )}
        </div>
      )}
    </div>
  )
}
