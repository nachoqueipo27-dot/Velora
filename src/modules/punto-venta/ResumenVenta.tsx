import { conCaja } from '../../lib/numeracion'
import { useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { usePosStore } from '../../store/posStore'
import { FORMAS_PAGO } from '../../types/pos'
import { useMPStore } from '../../lib/mercadopago'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { aCentavos, aPesos } from '../../lib/dinero'
import { ElegirCliente } from '../../components/ui/ElegirCliente'
import { DialogoCambioASaldo, type CambioAConvertir } from './CambiosPendientes'
import { PremiosFidelidad } from './PremiosFidelidad'

interface ResumenVentaProps { onConfirmar: () => void }

/** Pie de la venta (Main.dc.html): subtotal, descuento, total, forma de pago y Cobrar. */
export const ResumenVenta = ({ onConfirmar }: ResumenVentaProps) => {
  const {
    carrito, descuentoGlobal, tipoDescuentoGlobal, formaPago, credito, cliente, saldoCliente, saldoUsado,
    setDescuentoGlobal, setFormaPago, setCredito, setCliente, setSaldoUsado, calcularSubtotal, calcularDescuentoGlobal, calcularTotal,
    calcularCredito, calcularSaldo, calcularACobrar, calcularExcedente, cupon, quitarCupon, calcularPromoMedio, calcularAhorroPromos,
    turno, calcularSena, quitarTurno,
  } = usePosStore()
  const ed = useEdicion('punto-venta')
  // "QR Mercado Pago" aparece con la cuenta conectada (Configuración → Conectores).
  const mpConectado = useMPStore(s => s.cuenta.conectada)
  const formas = FORMAS_PAGO.filter(f => f.value !== 'qr' || mpConectado)
  const [quitarCredito, setQuitarCredito] = useState(false)
  const [aSaldo, setASaldo] = useState<CambioAConvertir | null>(null)

  const subtotal = calcularSubtotal()
  const desc = calcularDescuentoGlobal()
  const total = calcularTotal()
  // Promociones automáticas: la del medio de pago y lo que ahorra el cliente en total.
  const promoMedio = calcularPromoMedio()
  const ahorro = calcularAhorroPromos()
  const creditoAplicado = calcularCredito()
  // 39b: la seña del turno que se cobra (pago ya hecho).
  const sena = calcularSena()
  const saldo = calcularSaldo()
  // 39c: lo que queda en la cuenta corriente por un paquete en mitad y mitad o a cuenta.
  const diferido = usePosStore.getState().calcularDiferido()
  const aCobrar = calcularACobrar()
  const excedente = calcularExcedente()
  const vacio = carrito.length === 0
  // Lo que todavía se puede pagar con saldo (después del crédito del cambio).
  const restoParaSaldo = Math.max(0, total - creditoAplicado - sena)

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

      {cupon && (
        <div className="-mt-1 flex items-center justify-between gap-2 rounded-control border border-acento/30 bg-acento-suave px-3 py-1.5 text-[12px]">
          <span>Cupón <span className="font-mono font-medium">{cupon.codigo}</span> · {cupon.pct}% de descuento</span>
          <button type="button" onClick={quitarCupon} className="text-texto-2 hover:text-texto hover:underline">Quitar</button>
        </div>
      )}

      {/* Cliente (opcional): si tiene saldo a favor, se puede usar como forma de pago */}
      <div className="flex flex-col gap-1.5">
        <ElegirCliente valor={cliente} onCambiar={c => void setCliente(c)} placeholder="Cliente (opcional)" />
        {cliente && saldoCliente > 0 && (saldoUsado === 0 ? (
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="text-texto-2">Tiene <span className="font-mono font-medium text-ok">{formatearPesos(saldoCliente)}</span> a favor</span>
            <button type="button" onClick={() => setSaldoUsado(Math.min(saldoCliente, restoParaSaldo))} disabled={vacio || restoParaSaldo === 0}
              className="h-7 rounded-pastilla border border-borde-fuerte px-3 text-[12px] font-medium hover:bg-superficie-suave disabled:opacity-40">Usar</button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-control border border-ok/30 bg-ok-suave px-3 py-1.5 text-[13px]">
            <span className="truncate">Saldo a favor <span className="text-[12px] text-texto-2">(de {formatearPesos(saldoCliente)})</span></span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="font-mono text-texto-2">− $</span>
              <input type="number" min={0} step="0.01" value={aPesos(saldo)} aria-label="Saldo a favor a usar"
                onChange={e => setSaldoUsado(aCentavos(Number(e.target.value) || 0))}
                className="h-7 w-24 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] outline-none focus:border-texto" />
              <button type="button" onClick={() => setSaldoUsado(0)} aria-label="No usar el saldo a favor"
                className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
            </span>
          </div>
        ))}
        {/* 42c: premios de fidelidad de la clienta. */}
        {cliente && <PremiosFidelidad />}
      </div>

      {/* Crédito de un cambio (Devolución → Cambio por otro producto) */}
      {credito && (
        <div className="flex flex-col gap-1 rounded-control border border-acento/30 bg-acento-suave px-3 py-2 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium">Cambio · Devolución #{conCaja(credito.numero, 3)}</span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="font-mono tabular-nums">− {formatearPesos(creditoAplicado)}</span>
              {quitarCredito ? (
                <button type="button" onClick={() => setQuitarCredito(false)} className="rounded-control px-1.5 text-[12px] text-texto-2 hover:underline">Cancelar</button>
              ) : (
                <button type="button" onClick={() => setQuitarCredito(true)} aria-label="Quitar el crédito del cambio"
                  className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
              )}
            </span>
          </div>
          {quitarCredito && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-texto-2">El crédito no se pierde: queda pendiente para otra venta, o pasa a saldo a favor del cliente.</span>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => { setCredito(null); setQuitarCredito(false) }}
                  className="h-7 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] hover:bg-superficie-suave">Dejar para después</button>
                <button type="button" {...ed} onClick={() => setASaldo({ id: credito.cambioId, numero: credito.numero, monto: credito.monto, cliente })}
                  className="h-7 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] hover:bg-superficie-suave disabled:opacity-40">Pasar a saldo a favor</button>
              </div>
            </div>
          )}
          {!quitarCredito && (vacio
            ? <span className="text-[12px] text-texto-2">Crédito de {formatearPesos(credito.monto)}: agregá lo que se lleva.</span>
            : excedente > 0 && <span className="text-[12px] text-texto-2">Sobran {formatearPesos(excedente)}: al cobrar elegís devolverlos o dejarlos como saldo a favor.</span>)}
        </div>
      )}

      {/* 39b: el turno que se cobra; su seña ya está en la caja y se descuenta. */}
      {turno && (
        <div className="flex items-center justify-between gap-2 rounded-control border border-acento/30 bg-acento-suave px-3 py-2 text-[13px]">
          <span className="min-w-0 truncate font-medium">Turno · {turno.titulo}</span>
          <span className="flex shrink-0 items-center gap-1.5">
            {sena > 0 && <span className="font-mono tabular-nums">Seña − {formatearPesos(sena)}</span>}
            <button type="button" onClick={quitarTurno} aria-label="Sacar el turno de la venta" title="El turno no queda cobrado y la seña sigue pagada"
              className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
          </span>
        </div>
      )}

      {diferido > 0 && (
        <div className="flex justify-between text-seccion text-texto-2">
          <span>Queda en la cuenta corriente <span className="text-[12px]">(paquete)</span></span>
          <span className="font-mono tabular-nums text-texto">− {formatearPesos(diferido)}</span>
        </div>
      )}

      {promoMedio && (
        <div className="flex justify-between text-seccion text-texto-2">
          <span>{promoMedio.nombre} <span className="text-[12px]">({promoMedio.etiqueta})</span></span>
          <span className="font-mono tabular-nums text-texto">− {formatearPesos(promoMedio.ahorro)}</span>
        </div>
      )}

      {/* Total */}
      <div className="flex items-baseline justify-between pt-1">
        <span className="text-[15px] font-medium">Total</span>
        <span className="font-mono text-[30px] font-semibold tracking-[-0.02em] tabular-nums">{formatearPesos(total)}</span>
      </div>
      {ahorro > 0 && (
        <div className="-mt-1 flex justify-end">
          <span className="rounded-pastilla bg-ok-suave px-2.5 py-0.5 text-[12px] font-medium text-ok">Ahorraste {formatearPesos(ahorro)} con las promos</span>
        </div>
      )}
      {(creditoAplicado > 0 || saldo > 0 || sena > 0) && (
        <div className="-mt-1 flex items-baseline justify-between text-seccion">
          <span className="text-texto-2">A cobrar</span>
          <span className="font-mono text-[18px] font-semibold tabular-nums">{formatearPesos(aCobrar)}</span>
        </div>
      )}

      {/* Forma de pago */}
      <div role="radiogroup" aria-label="Forma de pago" data-ayuda="forma-pago" className={cn('mt-1 grid gap-1 rounded-[12px] bg-superficie-suave p-1', formas.length > 3 ? 'grid-cols-2' : 'grid-cols-3', !vacio && aCobrar === 0 && 'opacity-40')}>
        {formas.map(f => (
          <button key={f.value} type="button" role="radio" aria-checked={formaPago === f.value} onClick={() => setFormaPago(f.value)}
            className={cn('h-9 truncate rounded-[9px] px-1 text-[13px] transition-colors',
              formaPago === f.value ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
            {f.label}
          </button>
        ))}
      </div>

      <DialogoCambioASaldo cambio={aSaldo} onCerrar={() => setASaldo(null)}
        onListo={() => { setASaldo(null); setQuitarCredito(false); setCredito(null) }} />

      <button type="button" onClick={onConfirmar} disabled={vacio} {...ed} data-ayuda="boton-cobrar"
        className="mt-1 flex h-[52px] w-full items-center justify-center gap-2.5 rounded-pastilla bg-texto text-[15px] font-medium text-superficie transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
        {vacio ? 'Cobrar' : <>Cobrar <span className="font-mono tabular-nums">{formatearPesos(aCobrar)}</span></>}
        <kbd className="rounded-[4px] bg-texto-2 px-1.5 py-px font-mono text-[11px] text-superficie">F2</kbd>
      </button>
    </div>
  )
}
