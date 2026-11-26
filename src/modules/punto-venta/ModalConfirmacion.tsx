import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { usePosStore } from '../../store/posStore'
import { useSessionStore } from '../../store/sessionStore'
import { FORMAS_PAGO, type VentaPOS } from '../../types/pos'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'

interface ModalConfirmacionProps {
  open: boolean
  onClose: () => void
  onVenta: (v: VentaPOS) => void
}

/** Confirmación de la venta: ítems, total, forma de pago y, en efectivo, el vuelto. */
export const ModalConfirmacion = ({ open, onClose, onVenta }: ModalConfirmacionProps) => {
  const { carrito, formaPago, procesando, calcularTotal, confirmarVenta, empleadoPOS } = usePosStore()
  const ed = useEdicion('punto-venta')
  const { usuario } = useSessionStore()
  const [recibido, setRecibido] = useState('')

  useEffect(() => { if (open) setRecibido('') }, [open])

  // Esc cierra (igual que el resto de los diálogos).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const total = calcularTotal() // centavos
  const recibidoNum = aCentavos(Number(recibido) || 0) // el cajero tipea pesos
  const vuelto = recibidoNum - total
  const insuficiente = formaPago === 'efectivo' && recibido !== '' && recibidoNum < total
  const empleadoNombre = empleadoPOS?.nombre ?? usuario?.nombre ?? 'Sistema'
  const formaLabel = FORMAS_PAGO.find(f => f.value === formaPago)?.label

  const puedeConfirmar = !procesando && carrito.length > 0 && !insuficiente

  const handleConfirmar = async () => {
    const venta = await confirmarVenta()
    if (venta) onVenta(venta)
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/30 p-6 animate-overlay-in" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Confirmar venta" onMouseDown={e => e.stopPropagation()}
        className="flex max-h-[90vh] w-[440px] max-w-full flex-col rounded-panel border border-borde bg-superficie text-cuerpo text-texto shadow-lg animate-modal-in">
        <div className="flex items-center justify-between px-6 pb-3 pt-5">
          <h2 className="text-titulo font-semibold">Confirmar venta</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-control p-1 text-texto-3 hover:bg-superficie-suave hover:text-texto"><X size={16} /></button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6">
          {/* Ítems */}
          <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
            {carrito.map(it => (
              <div key={it.productoId} className="flex items-center justify-between gap-3 text-[13px]">
                <span className="truncate text-texto-2"><span className="font-mono">{it.cantidad}×</span> {it.nombre}</span>
                <span className="font-mono tabular-nums">{formatearPesos(it.subtotal)}</span>
              </div>
            ))}
          </div>

          <div className="flex items-baseline justify-between border-t border-borde pt-3">
            <span className="text-[15px] font-medium">Total</span>
            <span className="font-mono text-[26px] font-semibold tracking-[-0.02em] tabular-nums">{formatearPesos(total)}</span>
          </div>

          <div className="flex justify-between text-[13px]">
            <span className="text-texto-2">Forma de pago</span>
            <span className="font-medium">{formaLabel}</span>
          </div>

          {/* Efectivo: vuelto */}
          {formaPago === 'efectivo' && (
            <div className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-fondo p-3">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="pos-recibido" className="text-[13px] text-texto-2">Monto recibido</label>
                <input id="pos-recibido" type="number" min={0} value={recibido} onChange={e => setRecibido(e.target.value)} autoFocus
                  className="h-9 w-36 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-seccion text-texto outline-none focus:border-texto" />
              </div>
              {recibido !== '' && (
                insuficiente
                  ? <span className="text-right text-[13px] text-error">Monto insuficiente</span>
                  : <div className="flex items-center justify-between"><span className="text-[13px] text-texto-2">Vuelto</span><span className="font-mono text-[16px] font-semibold tabular-nums text-ok">{formatearPesos(vuelto)}</span></div>
              )}
            </div>
          )}

          <div className="flex justify-between text-[12px] text-texto-3">
            <span>Vendedor</span><span className="text-texto-2">{empleadoNombre}</span>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-6 pb-5 pt-4">
          <button type="button" onClick={onClose} disabled={procesando}
            className="h-10 rounded-pastilla border border-borde-fuerte px-4 hover:bg-superficie-suave disabled:opacity-50">Cancelar</button>
          <button type="button" onClick={handleConfirmar} disabled={!puedeConfirmar} {...ed}
            className="h-10 rounded-pastilla bg-texto px-5 font-medium text-superficie hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
            {procesando ? 'Cobrando…' : 'Confirmar y cobrar'}
          </button>
        </div>
      </div>
    </div>
  )
}
