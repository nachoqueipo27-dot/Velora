import { useCallback, useEffect, useState } from 'react'
import { Check, MessageCircle, Printer } from 'lucide-react'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { ETIQUETA_FORMA, type VentaPOS } from '../../types/pos'
import { ticketConfig, type TicketConfig } from '../../lib/ticket/config'
import { imprimirTicketCambio, imprimirVenta, verTicketEnPantalla } from '../../lib/ticket/imprimir'
import { ventaParaTicket } from '../../lib/ticket/datos'
import { enviarPorWhatsApp } from '../../lib/ticket/whatsapp'
import { numeroVenta } from '../../lib/ticket/contenido'
import { Boton } from '../../components/ui/kit'
import { FacturaDeVenta } from './FacturaDeVenta'

// Cierre del cobro (Cobro.dc.html / TransferenciaRecibida.dc.html): la venta ya quedó registrada;
// según Configuración → Ticket se imprime sola ("Imprimiendo el ticket…"), se ofrece imprimirla
// o no. Si la impresora falla, la venta no se pierde: Reintentar o Ver ticket en pantalla.

type Estado = 'cargando' | 'imprimiendo' | 'impreso' | 'error' | 'preguntar' | 'sin'

export const CobroListo = ({ venta, vuelto, onCerrar }: { venta: VentaPOS | null; vuelto: number; onCerrar: () => void }) => {
  const [estado, setEstado] = useState<Estado>('cargando')
  const [error, setError] = useState('')
  const [cfg, setCfg] = useState<TicketConfig | null>(null)
  const [reimpreso, setReimpreso] = useState(false)

  const imprimir = useCallback(async (reimpresion = false) => {
    if (!venta) return
    setEstado('imprimiendo')
    const r = await imprimirVenta(venta.id, { reimpresion })
    if (r.ok) { setEstado('impreso'); if (reimpresion) setReimpreso(true) } else { setError(r.mensaje); setEstado('error') }
  }, [venta])

  useEffect(() => {
    if (!venta) return
    setEstado('cargando'); setError(''); setReimpreso(false)
    let vivo = true
    ticketConfig().then(c => {
      if (!vivo) return
      setCfg(c)
      if (c.alConfirmar === 'siempre') void imprimir()
      else setEstado(c.alConfirmar === 'preguntar' ? 'preguntar' : 'sin')
    }).catch(() => setEstado('sin'))
    return () => { vivo = false }
  }, [venta, imprimir])

  useEffect(() => {
    if (!venta) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [venta, onCerrar])

  if (!venta) return null
  const cobrado = venta.cobrado ?? venta.totalFinal
  const forma = (ETIQUETA_FORMA[venta.formaPago] ?? venta.formaPago).toUpperCase()

  const cambio = async () => {
    const r = await imprimirTicketCambio(venta.id)
    if (r.ok) toast.success('Ticket de cambio impreso'); else toast.error(r.mensaje)
  }
  const pantalla = async () => {
    const r = await verTicketEnPantalla(venta.id)
    if (!r.ok) toast.error(r.mensaje)
  }
  const whatsapp = async () => {
    const v = await ventaParaTicket(venta.id)
    if (v) await enviarPorWhatsApp(v).catch(() => toast.error('No se pudo abrir WhatsApp'))
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/30 p-6 animate-overlay-in" onMouseDown={onCerrar}>
      <section role="dialog" aria-modal="true" aria-labelledby="cobro-listo" onMouseDown={e => e.stopPropagation()}
        className="flex w-[520px] max-w-full flex-col gap-[18px] rounded-panel border border-borde bg-superficie p-[26px] text-cuerpo text-texto shadow-lg animate-modal-in">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] tracking-[0.08em] text-texto-3">VENTA {numeroVenta(venta.numero)} · {forma}</div>
            <h2 id="cobro-listo" className="mt-1.5 text-[22px] font-semibold tracking-[-0.01em]">Venta registrada</h2>
          </div>
          <span className="font-mono text-[26px] font-semibold tabular-nums">{formatearPesos(cobrado)}</span>
        </div>

        <div className="flex items-center gap-[18px] rounded-tarjeta bg-fondo p-4" role="status" aria-live="polite">
          {estado === 'error' ? (
            <div className="flex flex-col gap-1 text-[14px] leading-normal">
              <strong className="font-semibold text-error">No se pudo imprimir el ticket.</strong>
              <span className="text-texto-2">{error}</span>
              <span className="text-texto-2">La venta ya quedó registrada: no hace falta cobrarla de nuevo.</span>
            </div>
          ) : (
            <>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ok-suave text-ok">
                {estado === 'imprimiendo' ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-ok border-t-transparent" aria-hidden="true" /> : <Check size={20} />}
              </span>
              <div className="text-[14px] leading-normal text-texto-2">
                <strong className="font-semibold text-texto">Venta registrada.</strong>{' '}
                {estado === 'imprimiendo' ? 'Imprimiendo el ticket…'
                  : estado === 'impreso' ? (reimpreso ? 'Ticket reimpreso.' : cfg?.modo === 'ventana' ? 'El ticket se abrió para imprimir.' : 'Ticket impreso.')
                  : estado === 'preguntar' ? '¿Imprimimos el ticket?'
                  : estado === 'sin' ? 'Sin ticket impreso (podés reimprimirlo desde la Caja).' : ''}
                {vuelto > 0 && <span className="mt-1 block">Vuelto: <span className="font-mono font-semibold text-texto">{formatearPesos(vuelto)}</span></span>}
              </div>
            </>
          )}
        </div>

        {/* 40: la factura de ARCA de esta venta (o "Emitir factura" si salió con ticket). */}
        <div className="flex justify-end"><FacturaDeVenta ventaId={venta.id} /></div>

        <div className="flex flex-wrap justify-end gap-2">
          {estado === 'error' && <>
            <Boton onClick={() => void pantalla()}>Ver ticket en pantalla</Boton>
            <Boton onClick={() => void imprimir()}><Printer size={14} />Reintentar</Boton>
          </>}
          {estado === 'preguntar' && <Boton onClick={() => void imprimir()}><Printer size={14} />Imprimir ticket</Boton>}
          {(estado === 'impreso' || estado === 'sin') && <Boton onClick={() => void imprimir(true)}><Printer size={14} />Reimprimir</Boton>}
          {cfg?.regalo === 'preguntar' && estado !== 'imprimiendo' && <Boton onClick={() => void cambio()}>Ticket de cambio</Boton>}
          <Boton onClick={() => void whatsapp()}><MessageCircle size={14} />Enviar por WhatsApp</Boton>
          <Boton principal autoFocus onClick={onCerrar}>Nueva venta</Boton>
        </div>
      </section>
    </div>
  )
}
