import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { formatearPesos } from '../../lib/dinero'
import { cn } from '../../lib/utils'
import { ETIQUETA_ORIGEN_SALDO, movimientosSaldo, type MovimientoSaldo } from '../../lib/saldoClientes'

const fecha = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

/**
 * Ficha del cliente: "A favor $ X" con su historial (devoluciones y diferencias de cambio que
 * suman, ventas donde lo usó). Va junto a "Debe $ X". No se muestra si nunca tuvo saldo.
 */
export const SaldoFavorCliente = ({ clienteId, recargar = 0 }: { clienteId: number; recargar?: number }) => {
  const [movs, setMovs] = useState<MovimientoSaldo[] | null>(null)
  const [abierto, setAbierto] = useState(false)
  useEffect(() => {
    movimientosSaldo(clienteId).then(setMovs).catch(e => { console.error('saldo a favor', e); setMovs([]) })
  }, [clienteId, recargar])

  if (!movs || movs.length === 0) return null
  const saldo = movs.reduce((s, m) => s + m.monto, 0)

  return (
    <section className="flex flex-col rounded-panel border border-ok/30 bg-superficie text-cuerpo text-texto">
      <button type="button" onClick={() => setAbierto(a => !a)} aria-expanded={abierto}
        className="flex items-baseline justify-between gap-3 px-4 py-3 text-left">
        <span className="font-mono text-etiqueta uppercase text-texto-3">Saldo a favor</span>
        <span className="flex items-center gap-2">
          <span className={cn('text-[18px] font-semibold tabular-nums', saldo > 0 ? 'text-ok' : 'text-texto-2')}>A favor {formatearPesos(saldo)}</span>
          <ChevronDown size={15} aria-hidden="true" className={cn('text-texto-3 transition-transform', abierto && 'rotate-180')} />
        </span>
      </button>
      {abierto && (
        <div className="flex flex-col px-4 pb-3">
          {movs.map(m => (
            <div key={m.id} className="flex items-baseline justify-between gap-3 border-t border-borde py-2 text-[13px]">
              <span className="min-w-0">
                <span className="font-mono text-[12px] text-texto-3">{fecha(m.fecha)}</span>
                <span className="ml-2">{m.nota || ETIQUETA_ORIGEN_SALDO[m.origen]}</span>
              </span>
              <span className={cn('shrink-0 font-mono font-medium tabular-nums', m.monto > 0 ? 'text-ok' : 'text-texto-2')}>
                {m.monto > 0 ? '+' : '−'} {formatearPesos(Math.abs(m.monto))}
              </span>
            </div>
          ))}
          <p className="border-t border-borde pt-2 text-[12px] text-texto-3">Se usa en el punto de venta: al elegir al cliente aparece «Tiene $ X a favor · Usar».</p>
        </div>
      )}
    </section>
  )
}
