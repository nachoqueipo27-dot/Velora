import { useEffect, useState } from 'react'
import { formatearPesos } from '../../../lib/dinero'
import { hoyMasDias, plazoDelProveedor, registrarPagoRecepcion } from '../../../lib/finanzas/deudas'
import { usePermiso } from '../../../lib/permisos'
import { numeroRecepcion, type RecepcionAbierta } from '../../../store/recepcionStore'
import { toast } from '../../../store/toastStore'
import { CampoMonto, campo, etiqueta, useCuentas } from '../../../components/finanzas/Dialogos'

/**
 * Paso "¿Cómo se paga?" al confirmar una recepción: Pagado ahora (egreso de la cuenta
 * elegida) o Queda a pagar (vencimiento: hoy + plazo del proveedor).
 */
export const ComoSePaga = ({ recepcion: r, totalCobrado }: { recepcion: RecepcionAbierta; totalCobrado: number }) => {
  const puedePagar = usePermiso('finanzas') === 'editar'
  const cuentas = useCuentas()
  const [modo, setModo] = useState<'pagado' | 'a_pagar'>(puedePagar ? 'pagado' : 'a_pagar')
  const [monto, setMonto] = useState(totalCobrado)
  const [cuentaId, setCuentaId] = useState<number | null>(null)
  const [plazo, setPlazo] = useState(0)
  const [vencimiento, setVencimiento] = useState(hoyMasDias(0))
  const [guardando, setGuardando] = useState(false)
  const [hecho, setHecho] = useState<string | null>(null)

  useEffect(() => {
    plazoDelProveedor(r.proveedorId).then(p => {
      setPlazo(p)
      setVencimiento(hoyMasDias(p))
      if (p > 0) setModo('a_pagar')
    }).catch(() => {})
  }, [r.proveedorId])
  useEffect(() => { if (cuentaId === null && cuentas.length) setCuentaId(cuentas[0].id) }, [cuentas, cuentaId])

  const guardar = async () => {
    setGuardando(true)
    try {
      await registrarPagoRecepcion({
        recepcionId: r.id, proveedorId: r.proveedorId, descripcion: numeroRecepcion(r.numero), monto,
        modo: modo === 'pagado' ? { tipo: 'pagado', cuentaId: cuentaId! } : { tipo: 'a_pagar', vencimiento },
      })
      const cuenta = cuentas.find(c => c.id === cuentaId)?.nombre ?? ''
      setHecho(modo === 'pagado'
        ? `Pagado ${formatearPesos(monto)} desde ${cuenta}.`
        : `Queda a pagar ${formatearPesos(monto)}, vence el ${vencimiento.split('-').reverse().join('/')}. Lo ves en Finanzas y en la ficha del proveedor.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-panel border border-borde bg-superficie p-5">
      <div>
        <h2 className="text-titulo font-semibold">¿Cómo se paga?</h2>
        <p className="mt-0.5 text-[13px] text-texto-2">
          {r.proveedorNombre} cobró {formatearPesos(totalCobrado)}{plazo > 0 ? ` · plazo de pago ${plazo} días` : ' · contado'}.
        </p>
      </div>
      {hecho ? <p className="text-seccion font-medium text-ok">{hecho}</p> : (
        <>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cómo se paga">
            {([['pagado', 'Pagado ahora'], ['a_pagar', 'Queda a pagar']] as const).map(([id, texto]) => (
              <button key={id} type="button" role="radio" aria-checked={modo === id} onClick={() => setModo(id)}
                disabled={id === 'pagado' && !puedePagar}
                title={id === 'pagado' && !puedePagar ? 'Registrar un pago necesita permiso de Finanzas: queda a pagar y lo paga el encargado' : undefined}
                className={`h-10 rounded-pastilla px-4 ${modo === id ? 'bg-texto font-medium text-superficie' : 'border border-borde-fuerte hover:bg-superficie-suave'} disabled:opacity-40`}>
                {texto}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={etiqueta}>Monto<CampoMonto valor={monto} onCambiar={setMonto} /></label>
            {modo === 'pagado' ? (
              <label className={etiqueta}>Sale de la cuenta
                <select value={cuentaId ?? ''} onChange={e => setCuentaId(Number(e.target.value))} className={campo}>
                  {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre} · {formatearPesos(c.saldo)}</option>)}
                </select>
              </label>
            ) : (
              <label className={etiqueta}>Vence el
                <input type="date" value={vencimiento} onChange={e => setVencimiento(e.target.value)} className={campo} />
              </label>
            )}
          </div>
          <button type="button" onClick={() => void guardar()} disabled={guardando || !(monto > 0) || (modo === 'pagado' && cuentaId === null)}
            className="self-start h-10 rounded-pastilla bg-texto px-4 font-medium text-superficie hover:opacity-90 disabled:opacity-40">
            {guardando ? 'Guardando…' : modo === 'pagado' ? 'Registrar el pago' : 'Dejar a pagar'}
          </button>
        </>
      )}
    </section>
  )
}
