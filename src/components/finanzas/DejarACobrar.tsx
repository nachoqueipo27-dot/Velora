import { useCallback, useEffect, useState } from 'react'
import { formatearPesos } from '../../lib/dinero'
import { listarPorCobrar, type PorCobrar } from '../../lib/finanzas/deudas'
import { AYUDA_SOLO_VER } from '../../lib/permisos'
import { DialogoDejarACobrar } from './Dialogos'

/**
 * Presupuesto aprobado u OT entregada sin cobrar: botón "Dejar a cobrar" o, si ya quedó,
 * cuánto falta cobrar.
 */
export const DejarACobrar = ({ origen, origenId, clienteId, clienteNombre, descripcion, monto, puedeEditar }: {
  origen: 'presupuesto' | 'ot'; origenId: number; clienteId: number | null; clienteNombre: string
  descripcion: string; monto: number; puedeEditar: boolean
}) => {
  const [deuda, setDeuda] = useState<PorCobrar | null | undefined>(undefined)
  const [abierto, setAbierto] = useState(false)
  const cargar = useCallback(() => {
    listarPorCobrar({ origen: { tipo: origen, id: origenId }, todas: true })
      .then(l => setDeuda(l.find(d => d.estado !== 'anulado') ?? null))
      .catch(e => { console.error('por cobrar', e); setDeuda(null) })
  }, [origen, origenId])
  useEffect(cargar, [cargar])

  if (deuda === undefined) return null
  if (deuda) {
    return (
      <span className={`inline-flex h-8 items-center rounded-pastilla px-3 text-[12px] font-medium ${deuda.estado === 'cobrado' ? 'bg-ok-suave text-ok' : 'bg-alerta-suave text-alerta'}`}>
        {deuda.estado === 'cobrado' ? 'Cobrado' : `A cobrar · falta ${formatearPesos(deuda.saldo)}`}
      </span>
    )
  }
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} disabled={!puedeEditar} title={puedeEditar ? 'Queda como deuda del cliente: se cobra después, total o en partes' : AYUDA_SOLO_VER}
        className="h-8 rounded-pastilla border border-borde-fuerte px-3 text-[12px] font-medium hover:bg-superficie-suave disabled:opacity-40">
        Dejar a cobrar
      </button>
      {abierto && (
        <DialogoDejarACobrar origen={origen} origenId={origenId} clienteId={clienteId} clienteNombre={clienteNombre}
          descripcion={descripcion} montoSugerido={monto} onCerrar={() => setAbierto(false)}
          onListo={() => { setAbierto(false); cargar() }} />
      )}
    </>
  )
}
