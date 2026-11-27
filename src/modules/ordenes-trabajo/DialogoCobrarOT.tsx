import { useEffect, useState } from 'react'
import { useOTStore } from '../../store/otStore'
import { toast } from '../../store/toastStore'
import { saldoDeCliente } from '../../lib/saldoClientes'
import { aCentavos, aPesos, formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { FORMAS_PAGO, type FormaPago } from '../../types/pos'
import type { OrdenTrabajo } from '../../types/ordenesTrabajo'
import { Boton, Dialogo, Segmentado, campo } from '../../components/ui/kit'
import { numeroOT } from './comun'
import { ticketConfig, type AlConfirmar } from '../../lib/ticket/config'
import { imprimirTicketOT } from '../../lib/ticket/imprimir'
import { asegurarCajaAbierta } from '../../lib/caja/apertura'

/**
 * Cobrar la OT en el momento, como el cobro del punto de venta: forma de pago, saldo a favor
 * del cliente y, en efectivo, el vuelto. El cobro entra a la Caja del día con la OT.
 */
export const DialogoCobrarOT = ({ ot, onCerrar }: { ot: OrdenTrabajo | null; onCerrar: () => void }) => {
  const { cobrarOT } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const [forma, setForma] = useState<FormaPago>('efectivo')
  const [saldoCliente, setSaldoCliente] = useState(0)
  const [saldoUsado, setSaldoUsado] = useState(0)
  const [recibido, setRecibido] = useState('')
  const [cobrando, setCobrando] = useState(false)
  // Ticket del cobro, según Configuración → Ticket (siempre: tildado; preguntar: sin tildar; no: oculto).
  const [alConfirmar, setAlConfirmar] = useState<AlConfirmar>('no')
  const [imprimir, setImprimir] = useState(false)

  useEffect(() => {
    if (!ot) return
    setForma('efectivo'); setSaldoUsado(0); setRecibido(''); setCobrando(false); setSaldoCliente(0)
    saldoDeCliente(ot.clienteId).then(s => setSaldoCliente(Math.max(0, s))).catch(() => setSaldoCliente(0))
    ticketConfig().then(c => { setAlConfirmar(c.alConfirmar); setImprimir(c.alConfirmar === 'siempre') }).catch(() => {})
  }, [ot])

  if (!ot) return null
  const total = ot.totalFinal
  const saldo = Math.min(saldoUsado, saldoCliente, total)
  const aCobrar = total - saldo
  const recibidoNum = aCentavos(Number(recibido) || 0)
  const enEfectivo = forma === 'efectivo' && aCobrar > 0
  const insuficiente = enEfectivo && recibido !== '' && recibidoNum < aCobrar

  const confirmar = async () => {
    if (!(await asegurarCajaAbierta())) return
    setCobrando(true)
    try {
      await cobrarOT(ot.id, { formaPago: forma, saldoUsado: saldo })
      toast.success(`OT ${numeroOT(ot.numero)} cobrada`)
      onCerrar()
      if (imprimir) {
        const vence = ot.garantiaVence ?? (ot.garantiaDias > 0 ? new Date(Date.now() + ot.garantiaDias * 86400000).toISOString() : null)
        const r = await imprimirTicketOT({
          numero: ot.numero, fecha: new Date().toISOString(), cliente: ot.clienteNombre, tecnico: ot.empleadoNombre,
          trabajo: ot.productoNombre, descripcion: ot.descripcion, precio: ot.precio, total, saldoUsado: saldo,
          formaPago: aCobrar > 0 ? forma : 'saldo_favor', recibido: enEfectivo && recibido !== '' ? recibidoNum : null, garantiaVence: vence,
        })
        if (!r.ok) toast.error(`No se pudo imprimir el ticket (la OT ya quedó cobrada): ${r.mensaje}`)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo cobrar la OT')
      setCobrando(false)
    }
  }

  return (
    <Dialogo abierto titulo={`Cobrar la OT ${numeroOT(ot.numero)}`} onCerrar={onCerrar}
      acciones={<>
        <Boton onClick={onCerrar} disabled={cobrando}>Ahora no</Boton>
        <Boton principal onClick={() => void confirmar()} disabled={cobrando || insuficiente} {...ed}>
          {cobrando ? 'Cobrando…' : `Cobrar ${formatearPesos(aCobrar)}`}
        </Boton>
      </>}>
      <div className="flex flex-col gap-3 pb-1">
        <div className="flex justify-between gap-3 text-[13px]">
          <span className="truncate text-texto-2">{ot.productoNombre} · {ot.clienteNombre}</span>
        </div>
        <div className="flex items-baseline justify-between border-t border-borde pt-3">
          <span className="text-[15px] font-medium">Total</span>
          <span className="font-mono text-[26px] font-semibold tracking-[-0.02em] tabular-nums">{formatearPesos(total)}</span>
        </div>

        {saldoCliente > 0 && (saldoUsado === 0 ? (
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="text-texto-2">Tiene <span className="font-mono font-medium text-ok">{formatearPesos(saldoCliente)}</span> a favor</span>
            <button type="button" onClick={() => setSaldoUsado(Math.min(saldoCliente, total))}
              className="h-7 rounded-pastilla border border-borde-fuerte px-3 text-[12px] font-medium hover:bg-superficie-suave">Usar</button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-control border border-ok/30 bg-ok-suave px-3 py-1.5 text-[13px]">
            <span>Saldo a favor</span>
            <span className="flex items-center gap-1.5">
              <span className="font-mono text-texto-2">− $</span>
              <input type="number" min={0} step="0.01" value={aPesos(saldo)} aria-label="Saldo a favor a usar"
                onChange={e => setSaldoUsado(aCentavos(Number(e.target.value) || 0))}
                className="h-7 w-24 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] outline-none focus:border-texto" />
              <button type="button" onClick={() => setSaldoUsado(0)} className="text-[12px] text-texto-2 hover:underline">No usar</button>
            </span>
          </div>
        ))}
        {saldo > 0 && (
          <div className="flex items-baseline justify-between">
            <span className="text-seccion font-medium">A cobrar</span>
            <span className="font-mono text-[20px] font-semibold tabular-nums">{formatearPesos(aCobrar)}</span>
          </div>
        )}

        {aCobrar > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-texto-2">Forma de pago</span>
            <Segmentado etiqueta="Forma de pago" valor={forma} onCambiar={setForma} opciones={FORMAS_PAGO.filter(f => f.value !== 'qr').map(f => ({ id: f.value, label: f.label }))} />
          </div>
        )}

        {enEfectivo && (
          <div className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-fondo p-3">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="ot-recibido" className="text-[13px] text-texto-2">Monto recibido</label>
              <input id="ot-recibido" type="number" min={0} value={recibido} onChange={e => setRecibido(e.target.value)} autoFocus
                className={cn(campo, 'h-9 w-36 text-right font-mono')} />
            </div>
            {recibido !== '' && (insuficiente
              ? <span className="text-right text-[13px] text-error">Monto insuficiente</span>
              : <div className="flex items-center justify-between"><span className="text-[13px] text-texto-2">Vuelto</span><span className="font-mono text-[16px] font-semibold text-ok">{formatearPesos(recibidoNum - aCobrar)}</span></div>)}
          </div>
        )}
        {alConfirmar !== 'no' && (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={imprimir} onChange={e => setImprimir(e.target.checked)} className="h-4 w-4 accent-texto" />
            Imprimir el ticket del cobro
          </label>
        )}
        <span className="text-[12px] text-texto-3">Entra a la Caja de hoy como cobro de la OT. Si no paga ahora, usá "Dejar a cobrar".</span>
      </div>
    </Dialogo>
  )
}
