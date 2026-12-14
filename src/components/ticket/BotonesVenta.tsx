import { useState } from 'react'
import { MessageCircle, Printer, RotateCcw } from 'lucide-react'
import { toast } from '../../store/toastStore'
import { useNavigationStore } from '../../store/navigationStore'
import { imprimirVenta } from '../../lib/ticket/imprimir'
import { ventaParaTicket } from '../../lib/ticket/datos'
import { enviarPorWhatsApp } from '../../lib/ticket/whatsapp'
import { Boton } from '../ui/kit'
import { registrarEventoDoc } from '../../lib/documentos/eventos'
import { BotonComprobantesMesa } from '../../modules/punto-venta/ComprobantesMesa'

/** Reimprimir el ticket (dice REIMPRESIÓN arriba). */
export async function reimprimirVenta(ventaId: number): Promise<void> {
  const r = await imprimirVenta(ventaId, { reimpresion: true })
  if (r.ok) toast.success('Ticket reimpreso'); else toast.error(r.mensaje)
}

export async function whatsappDeVenta(ventaId: number): Promise<void> {
  const v = await ventaParaTicket(ventaId)
  if (!v) { toast.error('No se encontró esa venta'); return }
  const ok = await enviarPorWhatsApp(v).then(() => true).catch(() => { toast.error('No se pudo abrir WhatsApp'); return false })
  if (ok) void registrarEventoDoc('ticket', ventaId, 'enviado_whatsapp')
}

/** Reimprimir, Enviar por WhatsApp, Comprobantes de la mesa (56, si tiene partes) y (opcional) Devolución o cambio, para una venta del POS. */
export const BotonesVenta = ({ ventaId, numero, devolucion = true, onAccion }: { ventaId: number; numero: number; devolucion?: boolean; onAccion?: () => void }) => {
  const verDevoluciones = useNavigationStore(s => s.modulosVisibles.includes('devoluciones'))
  const [imprimiendo, setImprimiendo] = useState(false)
  const h = 'h-[34px] px-3.5'
  return (
    <>
      <Boton className={h} disabled={imprimiendo} onClick={() => { setImprimiendo(true); void reimprimirVenta(ventaId).finally(() => setImprimiendo(false)) }}>
        <Printer size={14} />{imprimiendo ? 'Imprimiendo…' : 'Reimprimir ticket'}
      </Boton>
      <Boton className={h} onClick={() => void whatsappDeVenta(ventaId)}><MessageCircle size={14} />WhatsApp</Boton>
      {/* 56: la venta de una mesa: el ticket y la factura de cada pago. */}
      <BotonComprobantesMesa ventaId={ventaId} className={h} />
      {devolucion && verDevoluciones && (
        <Boton className={h} onClick={() => { onAccion?.(); useNavigationStore.getState().pedir({ modulo: 'devoluciones', seccion: 'venta', id: numero }) }}>
          <RotateCcw size={14} />Devolución o cambio
        </Boton>
      )}
    </>
  )
}
