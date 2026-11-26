import { useCallback, useEffect, useState } from 'react'
import { formatearPesos } from '../../lib/dinero'
import { listarPorPagar, vencida, type PorPagar } from '../../lib/finanzas/deudas'
import { AYUDA_SOLO_VER, usePermiso } from '../../lib/permisos'
import { DialogoPagar } from './Dialogos'

const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : 'Sin vencimiento')

/** Ficha del proveedor: "Le debés $ X" con lo que queda a pagar y el botón Pagar (solo con Finanzas). */
export const DeudasProveedor = ({ proveedorId }: { proveedorId: number }) => {
  const nivel = usePermiso('finanzas')
  const [deudas, setDeudas] = useState<PorPagar[]>([])
  const [pagando, setPagando] = useState<PorPagar | null>(null)
  const cargar = useCallback(() => {
    listarPorPagar({ proveedorId }).then(setDeudas).catch(e => console.error('deudas con el proveedor', e))
  }, [proveedorId])
  useEffect(() => { if (nivel !== 'sin_acceso') cargar() }, [cargar, nivel])

  if (nivel === 'sin_acceso' || deudas.length === 0) return null
  const total = deudas.reduce((s, d) => s + d.saldo, 0)

  return (
    <section className="flex flex-col gap-2 rounded-panel border border-alerta/30 bg-superficie p-5 text-cuerpo text-texto">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-seccion font-semibold">Cuentas a pagar</h3>
        <span className="text-[18px] font-semibold text-alerta">Le debés {formatearPesos(total)}</span>
      </div>
      {deudas.map(d => (
        <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-2">
          <span>
            <span className="font-medium">{d.descripcion || 'Cuenta a pagar'}</span>
            <span className={`ml-2 text-[12px] ${vencida(d.vencimiento) ? 'text-error' : 'text-texto-2'}`}>
              {vencida(d.vencimiento) ? 'Venció el ' : 'Vence '}{fecha(d.vencimiento)}
            </span>
            {d.pagado > 0 && <span className="ml-2 text-[12px] text-texto-3">pagaste {formatearPesos(d.pagado)} de {formatearPesos(d.monto)}</span>}
          </span>
          <span className="flex items-center gap-2">
            <span className="font-semibold tabular-nums">{formatearPesos(d.saldo)}</span>
            <button type="button" onClick={() => setPagando(d)} disabled={nivel !== 'editar'} title={nivel === 'editar' ? undefined : AYUDA_SOLO_VER}
              className="h-8 rounded-pastilla bg-texto px-3 text-[12px] font-medium text-superficie hover:opacity-90 disabled:opacity-40">Pagar</button>
          </span>
        </div>
      ))}
      {pagando && <DialogoPagar deuda={pagando} onCerrar={() => setPagando(null)} onListo={() => { setPagando(null); cargar() }} />}
    </section>
  )
}
