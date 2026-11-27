import { create } from 'zustand'
import { useNavigationStore } from '../../store/navigationStore'
import { usePosStore } from '../../store/posStore'
import { toast } from '../../store/toastStore'
import { puede } from '../permisos'
import { FORMATO_CUPON } from '../cupones'
import { numeroDeCodigoOT, numeroDeCodigoVenta } from './contenido'

// Escanear lo que imprime el ticket (desde 2.8.0), desde cualquier pantalla:
//  - El código de la venta (VTA…): abre la venta con "Devolución o cambio" (en Devoluciones, la
//    busca directo).
//  - El de una OT (OTR…): abre la devolución de esa OT.
//  - Un cupón (VLR…): en el Punto de venta lo aplica a la venta; en otra pantalla, avisa.

/** La venta escaneada que se muestra (DialogoVentaEscaneada, en Layout). */
export const useVentaEscaneadaStore = create<{ numero: number | null }>(() => ({ numero: null }))

/** ¿Era un código de ticket? Si lo era, ya lo atendió (no se busca como producto). */
export function atenderCodigoDeTicket(codigoCrudo: string): boolean {
  const codigo = codigoCrudo.trim().toUpperCase()
  const nav = useNavigationStore.getState()

  const venta = numeroDeCodigoVenta(codigo)
  if (venta !== null) {
    if (nav.activeModule === 'devoluciones' && puede('devoluciones', 'editar')) nav.pedir({ modulo: 'devoluciones', seccion: 'venta', id: venta })
    else useVentaEscaneadaStore.setState({ numero: venta })
    return true
  }

  const ot = numeroDeCodigoOT(codigo)
  if (ot !== null) {
    if (puede('devoluciones', 'editar') && nav.modulosVisibles.includes('devoluciones')) nav.pedir({ modulo: 'devoluciones', seccion: 'ot', id: ot })
    else toast.info(`Es el ticket de la OT #${String(ot).padStart(4, '0')}: buscala en Órdenes de trabajo.`)
    return true
  }

  if (FORMATO_CUPON.test(codigo)) {
    if (nav.activeModule !== 'punto-venta') { toast.info('Es un cupón de descuento: escanealo en el Punto de venta, con la venta armada.'); return true }
    void usePosStore.getState().aplicarCupon(codigo).then(error => {
      if (error) toast.error(error)
      else toast.success(`Cupón aplicado: ${usePosStore.getState().cupon?.pct ?? ''}% de descuento`)
    })
    return true
  }
  return false
}
