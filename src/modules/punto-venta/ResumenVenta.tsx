import { cn } from '../../lib/utils'
import { usePosStore } from '../../store/posStore'
import { FORMAS_PAGO } from '../../types/pos'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'

interface ResumenVentaProps { onConfirmar: () => void }

/** Pie de la venta (Main.dc.html): subtotal, descuento, total, forma de pago y Cobrar. */
export const ResumenVenta = ({ onConfirmar }: ResumenVentaProps) => {
  const {
    carrito, descuentoGlobal, tipoDescuentoGlobal, formaPago,
    setDescuentoGlobal, setFormaPago, calcularSubtotal, calcularDescuentoGlobal, calcularTotal,
  } = usePosStore()
  const ed = useEdicion('punto-venta')

  const subtotal = calcularSubtotal()
  const desc = calcularDescuentoGlobal()
  const total = calcularTotal()
  const vacio = carrito.length === 0

  return (
    <div className="flex shrink-0 flex-col gap-2.5 border-t border-borde px-5 py-4">
      <div className="flex justify-between text-seccion text-texto-2">
        <span>Subtotal</span>
        <span className="font-mono tabular-nums">{formatearPesos(subtotal)}</span>
      </div>

      {/* Descuento global */}
      <div className="flex items-center justify-between gap-2 text-seccion text-texto-2">
        <span>Descuento</span>
        <div className="flex items-center gap-2">
          {desc > 0 && <span className="font-mono text-[13px] tabular-nums text-texto">− {formatearPesos(desc)}</span>}
          <input type="number" min={0} value={descuentoGlobal || ''} placeholder="0" aria-label="Descuento de la venta"
            onChange={e => setDescuentoGlobal(Number(e.target.value), tipoDescuentoGlobal)}
            className="h-8 w-20 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] text-texto outline-none focus:border-texto" />
          <div role="radiogroup" aria-label="Tipo de descuento" className="flex gap-0.5 rounded-control bg-superficie-suave p-0.5">
            {(['porcentaje', 'monto'] as const).map(t => (
              <button key={t} type="button" role="radio" aria-checked={tipoDescuentoGlobal === t} onClick={() => setDescuentoGlobal(descuentoGlobal, t)}
                className={cn('h-7 w-7 rounded-[8px] text-[12px] transition-colors',
                  tipoDescuentoGlobal === t ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2')}>
                {t === 'porcentaje' ? '%' : '$'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Total */}
      <div className="flex items-baseline justify-between pt-1">
        <span className="text-[15px] font-medium">Total</span>
        <span className="font-mono text-[30px] font-semibold tracking-[-0.02em] tabular-nums">{formatearPesos(total)}</span>
      </div>

      {/* Forma de pago */}
      <div role="radiogroup" aria-label="Forma de pago" className="mt-1 grid grid-cols-3 gap-1 rounded-[12px] bg-superficie-suave p-1">
        {FORMAS_PAGO.map(f => (
          <button key={f.value} type="button" role="radio" aria-checked={formaPago === f.value} onClick={() => setFormaPago(f.value)}
            className={cn('h-9 truncate rounded-[9px] px-1 text-[13px] transition-colors',
              formaPago === f.value ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
            {f.label}
          </button>
        ))}
      </div>

      <button type="button" onClick={onConfirmar} disabled={vacio} {...ed}
        className="mt-1 flex h-[52px] w-full items-center justify-center gap-2.5 rounded-pastilla bg-texto text-[15px] font-medium text-superficie transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
        {vacio ? 'Cobrar' : <>Cobrar <span className="font-mono tabular-nums">{formatearPesos(total)}</span></>}
        <kbd className="rounded-[4px] bg-texto-2 px-1.5 py-px font-mono text-[11px] text-superficie">F2</kbd>
      </button>
    </div>
  )
}
