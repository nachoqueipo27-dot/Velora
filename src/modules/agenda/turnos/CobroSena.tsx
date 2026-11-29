import { useEffect, useRef, useState } from 'react'
import { toast } from '../../../store/toastStore'
import { asegurarCajaAbierta } from '../../../lib/caja/apertura'
import { formatearPesos } from '../../../lib/dinero'
import { mensajeMP } from '../../../lib/mercadopago'
import { mensajeDeCita } from '../../../lib/whatsapp/mensajes'
import { useConfigAgenda } from '../../../lib/agenda/config'
import { pagarSena, pedirLinkSena, type FormaSena } from '../../../lib/agenda/senas'
import { useNegocioStore } from '../../../store/negocioStore'
import { DialogoAviso } from '../../../components/whatsapp/DialogoAviso'
import { CobroQR } from '../../punto-venta/CobroQR'
import { CobroTransferencia } from '../../punto-venta/CobroTransferencia'
import type { Turno } from '../../../lib/agenda/turnos'

// Cobrar la seña de un turno (39b, TurnoNuevo.dc.html) con el medio elegido:
//  - Link de pago por WhatsApp: se crea el link (Mercado Pago Checkout) y se manda con el aviso
//    del turno; queda "Esperando el pago del link" y se confirma solo cuando paga.
//  - QR de Mercado Pago y Transferencia al alias: los mismos cobros del punto de venta.
//  - Efectivo: entra a la caja abierta (si no hay, se pide abrirla). Tarjeta: con el cupón.

export interface PedidoSena { turno: Turno; senaId: number; monto: number; forma: FormaSena; cupon?: string }

/** El texto del aviso con el link de la seña. */
export const textoConLink = (plantilla: string, link: string, monto: number, horas: number) =>
  `${plantilla}\n\nPara confirmarlo, pagá la seña de ${formatearPesos(monto)} acá: ${link}\nEl link vence en ${horas} h.`

export const CobroSena = ({ pedido, onTerminar }: {
  pedido: PedidoSena | null
  /** 'pagada', 'esperando' (link enviado) o null (canceló). */
  onTerminar: (estado: 'pagada' | 'esperando' | null) => void
}) => {
  const config = useConfigAgenda(s => s.config)
  const negocio = useNegocioStore(s => s.datos.nombreNegocio)
  const [link, setLink] = useState<string | null>(null)
  const corriendo = useRef<number | null>(null)

  const registrar = async (p: Parameters<typeof pagarSena>[2]) => {
    if (!pedido) return
    try {
      await pagarSena(pedido.senaId, pedido.turno, p)
      toast.success(`Seña de ${formatearPesos(pedido.monto)} registrada`)
      onTerminar('pagada')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo registrar la seña')
      onTerminar(null)
    }
  }

  useEffect(() => {
    if (!pedido || corriendo.current === pedido.senaId) return
    corriendo.current = pedido.senaId
    setLink(null)
    void (async () => {
      if (pedido.forma === 'efectivo') {
        if (!(await asegurarCajaAbierta())) { onTerminar(null); return }
        await registrar({ forma: 'efectivo' })
      } else if (pedido.forma === 'tarjeta') {
        await registrar({ forma: 'tarjeta', referencia: pedido.cupon?.trim() || null })
      } else if (pedido.forma === 'link') {
        try {
          setLink(await pedirLinkSena(pedido.senaId, pedido.turno, negocio || 'el local', config.venceLinkHoras))
        } catch (e) {
          const c = (e as { codigo?: string }).codigo
          toast.error(c ? mensajeMP(c) : e instanceof Error ? e.message : 'No se pudo crear el link de pago')
          onTerminar(null)
        }
      }
    })()
  }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!pedido) corriendo.current = null }, [pedido])

  if (!pedido) return null
  return (
    <>
      <CobroQR abierto={pedido.forma === 'qr'} monto={pedido.monto} numero={null}
        onCobrado={pago => void registrar({ forma: 'qr', mp: pago.mp ?? null })} onCambiarForma={() => onTerminar(null)} onCancelar={() => onTerminar(null)} />
      <CobroTransferencia abierto={pedido.forma === 'transferencia'} monto={pedido.monto}
        onCobrado={pagos => { const p = pagos.find(x => x.monto > 0) ?? pagos[0]; void registrar({ forma: 'transferencia', mp: p?.mp ?? null }) }}
        onCambiarForma={() => onTerminar(null)} onCancelar={() => onTerminar(null)} />
      {pedido.forma === 'link' && link && (
        <DialogoAviso abierto cargar={() => mensajeDeCita(pedido.turno.id)}
          armarTexto={pl => textoConLink(pl, link, pedido.monto, config.venceLinkHoras)}
          onCerrar={() => onTerminar('esperando')} onEnviado={() => onTerminar('esperando')} />
      )}
    </>
  )
}
