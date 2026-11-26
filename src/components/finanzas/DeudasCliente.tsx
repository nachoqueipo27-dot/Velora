import { useCallback, useEffect, useState } from 'react'
import { formatearPesos } from '../../lib/dinero'
import { listarPorCobrar, vencida, type PorCobrar } from '../../lib/finanzas/deudas'
import { AYUDA_SOLO_VER, usePermiso } from '../../lib/permisos'
import { DialogoCobrar } from './Dialogos'

const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : 'Sin vencimiento')

/** Ficha del cliente: "Debe $ X" con lo que tiene a cobrar y el botón Cobrar. */
export const DeudasCliente = ({ clienteId }: { clienteId: number }) => {
  const [deudas, setDeudas] = useState<PorCobrar[]>([])
  const [cobrando, setCobrando] = useState<PorCobrar | null>(null)
  const puedeCobrar = usePermiso('caja-diaria') === 'editar'
  const cargar = useCallback(() => {
    listarPorCobrar({ clienteId }).then(setDeudas).catch(e => console.error('deudas del cliente', e))
  }, [clienteId])
  useEffect(cargar, [cargar])

  if (deudas.length === 0) return null
  const total = deudas.reduce((s, d) => s + d.saldo, 0)

  return (
    <section className="mb-4 flex flex-col gap-2 rounded-panel border border-alerta/30 bg-superficie p-4 text-cuerpo text-texto">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-etiqueta uppercase text-texto-3">Cuenta corriente</span>
        <span className="text-[18px] font-semibold text-alerta">Debe {formatearPesos(total)}</span>
      </div>
      {deudas.map(d => (
        <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-2">
          <span>
            <span className="font-medium">{d.descripcion || 'Deuda'}</span>
            <span className={`ml-2 text-[12px] ${vencida(d.vencimiento) ? 'text-error' : 'text-texto-2'}`}>
              {vencida(d.vencimiento) ? 'Venció el ' : 'Vence '}{fecha(d.vencimiento)}
            </span>
            {d.cobrado > 0 && <span className="ml-2 text-[12px] text-texto-3">pagó {formatearPesos(d.cobrado)} de {formatearPesos(d.monto)}</span>}
          </span>
          <span className="flex items-center gap-2">
            <span className="font-semibold tabular-nums">{formatearPesos(d.saldo)}</span>
            <button type="button" onClick={() => setCobrando(d)} disabled={!puedeCobrar} title={puedeCobrar ? undefined : AYUDA_SOLO_VER}
              className="h-8 rounded-pastilla bg-texto px-3 text-[12px] font-medium text-superficie hover:opacity-90 disabled:opacity-40">Cobrar</button>
          </span>
        </div>
      ))}
      {cobrando && <DialogoCobrar deuda={cobrando} onCerrar={() => setCobrando(null)} onListo={() => { setCobrando(null); cargar() }} />}
    </section>
  )
}
