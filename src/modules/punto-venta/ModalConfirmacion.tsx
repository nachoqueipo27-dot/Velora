import { conCaja } from '../../lib/numeracion'
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { usePosStore } from '../../store/posStore'
import { useSessionStore } from '../../store/sessionStore'
import { FORMAS_PAGO, type DestinoExcedente, type VentaPOS } from '../../types/pos'
import { aCentavos, formatearPesos, porCantidad } from '../../lib/dinero'
import { autorizar, leerUmbralDescuento } from '../../lib/autorizacion'
import { useInventarioStore } from '../../store/inventarioStore'
import { useTicketStore } from '../../lib/ticket/config'
import { CobroQR } from './CobroQR'
import { CobroTransferencia } from './CobroTransferencia'
import { transferenciaMPLista, useMPStore } from '../../lib/mercadopago'
import { bancoListo, useCuentaBanco } from '../../lib/transferenciaBanco'
import { CobroTransferenciaBanco, CuentaTransferencia } from './CobroTransferenciaBanco'
import type { PagoVenta } from '../../types/pos'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { cn } from '../../lib/utils'
import { ComprobanteCobro, type EleccionComprobante } from './ComprobanteCobro'
import { facturarVenta } from '../../lib/arca/facturar'
import { nombreComprobante } from '../../lib/arca/ticket'

interface ModalConfirmacionProps {
  open: boolean
  /** 42e: el comprobante elegido en la venta (Ticket o una factura de ARCA). */
  comprobante?: number | 'ticket' | null
  onClose: () => void
  /** La venta registrada y el vuelto (centavos) para el cierre del cobro. */
  onVenta: (v: VentaPOS, vuelto: number) => void
}

/** Confirmación de la venta: ítems, total, forma de pago y, en efectivo, el vuelto. */
export const ModalConfirmacion = ({ open, onClose, onVenta, comprobante: comprobanteInicial = null }: ModalConfirmacionProps) => {
  const {
    carrito, formaPago, procesando, calcularTotal, confirmarVenta, empleadoPOS, credito, cliente,
    calcularCredito, calcularSaldo, calcularACobrar, calcularExcedente, pedido, mesa, calcularPagadoPedido,
  } = usePosStore()
  const ed = useEdicion('punto-venta')
  const puedeCaja = usePermiso('caja-diaria') === 'editar'
  const { usuario } = useSessionStore()
  const [recibido, setRecibido] = useState('')
  const [destino, setDestino] = useState<DestinoExcedente | null>(null)
  // Con Mercado Pago (QR): primero se cobra en su ventana; la venta se registra cuando entra el pago.
  // 'banco' (4.0.4): la transferencia a la cuenta de otro banco, que el cajero confirma a mano.
  const [cobroMP, setCobroMP] = useState<'qr' | 'transferencia' | 'banco' | null>(null)
  // Con Mercado Pago conectado y el alias y el titular cargados, la transferencia se verifica (entra al alias); si no,
  // es a mano como antes (sin alias ni titular la pantalla de espera no tiene qué mostrarle al cliente).
  const mpConectado = useMPStore(s => transferenciaMPLista(s.cuenta))
  const cuentaBanco = useCuentaBanco(s => s.cuenta)
  const aBanco = usePosStore(s => s.transferenciaBanco) && formaPago === 'transferencia' && bancoListo(cuentaBanco)

  // Garantía impresa: el número de serie de los productos con trazabilidad por serie.
  const garantia = useTicketStore(s => s.config.garantia)
  const { cargado: ticketCargado, cargar: cargarTicket } = useTicketStore()
  const productos = useInventarioStore(s => s.productos)
  const [series, setSeries] = useState<Record<number, string>>({})
  // 40 (ARCA): el comprobante elegido y, si faltan datos, el motivo.
  const [comprobante, setComprobante] = useState<EleccionComprobante | null>(null)
  const [errorComprobante, setErrorComprobante] = useState<string | null>(null)
  // 42e: "Varios medios": cuánto se paga con cada uno (tienen que sumar lo que se cobra).
  const variosMedios = usePosStore(s => s.variosMedios)
  const [partes, setPartes] = useState<Record<'efectivo' | 'transferencia' | 'tarjeta', string>>({ efectivo: '', transferencia: '', tarjeta: '' })
  useEffect(() => { if (open) { setRecibido(''); setDestino(null); setSeries({}); setPartes({ efectivo: '', transferencia: '', tarjeta: '' }) } }, [open])
  useEffect(() => { if (open && !ticketCargado) cargarTicket().catch(() => {}) }, [open, ticketCargado, cargarTicket])

  // Esc cierra (igual que el resto de los diálogos).
  useEffect(() => {
    if (!open) return
    // Con el QR a la vista, Esc no cierra (la orden se cancela desde su ventana).
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !cobroMP) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, cobroMP])

  if (!open) return null

  const total = calcularTotal() // centavos
  const creditoAplicado = calcularCredito()
  const saldo = calcularSaldo()
  const pagadoPedido = calcularPagadoPedido()
  const aCobrar = calcularACobrar()
  const excedente = calcularExcedente()
  const recibidoNum = aCentavos(Number(recibido) || 0) // el cajero tipea pesos
  const vuelto = recibidoNum - aCobrar
  const enEfectivo = formaPago === 'efectivo' && aCobrar > 0 && !variosMedios
  const pagosVarios = (['efectivo', 'transferencia', 'tarjeta'] as const).map(f => ({ forma: f, monto: aCentavos(Number(partes[f].replace(',', '.')) || 0) })).filter(p => p.monto > 0)
  const faltaVarios = variosMedios && aCobrar > 0 ? aCobrar - pagosVarios.reduce((t, p) => t + p.monto, 0) : 0
  const insuficiente = enEfectivo && recibido !== '' && recibidoNum < aCobrar
  const empleadoNombre = empleadoPOS?.nombre ?? usuario?.nombre ?? 'Sistema'
  const formaLabel = variosMedios ? 'Varios medios' : aBanco ? `Transferencia ${cuentaBanco.banco}` : FORMAS_PAGO.find(f => f.value === formaPago)?.label
  const conSerie = garantia ? carrito.filter(it => it.tipoItem !== 'libre' && productos.find(p => p.id === it.productoId)?.trazabilidad === 'serie') : []

  const puedeConfirmar = !procesando && carrito.length > 0 && !insuficiente && faltaVarios === 0 && (excedente === 0 || destino !== null) && !(comprobante && comprobante.tipo !== 'ticket' && errorComprobante)

  // Acciones sensibles (Usuarios y permisos): un descuento grande y vender más de lo que hay
  // en stock pueden necesitar el PIN de un superior.
  const autorizarVenta = async (): Promise<boolean> => {
    const pos = usePosStore.getState()
    const bruto = pos.carrito.reduce((s, i) => s + porCantidad(i.precioUnitario, i.cantidad), 0)
    const conDescuento = pos.calcularTotal()
    // El descuento de un cupón ya está autorizado (lo dio el comercio): no cuenta para el tope.
    const pctCupon = pos.cupon && pos.tipoDescuentoGlobal === 'porcentaje' && pos.descuentoGlobal === pos.cupon.pct ? pos.cupon.pct : 0
    // Las promociones automáticas tampoco cuentan para el tope; un descuento manual encima, sí.
    const manual = bruto - pos.calcularAhorroPromos() - conDescuento
    const pct = (bruto > 0 ? (manual / bruto) * 100 : 0) - pctCupon
    // 42e: un descuento ya autorizado con PIN en la línea no se vuelve a pedir (hasta ese %).
    // 52: el descuento de un pedido online lo dieron las promos y el cupón del catálogo: no pide PIN.
    if (!pos.pedido && pct > Math.max(await leerUmbralDescuento(), pos.pctAutorizado) + 1e-9) {
      const ok = await autorizar({
        accion: 'descuento', titulo: `Descuento del ${pct.toLocaleString('es-AR', { maximumFractionDigits: 1 })}% en la venta`,
        resumen: [`Total ${formatearPesos(bruto)}`, `Con descuento ${formatearPesos(conDescuento)}`],
      })
      if (!ok) return false
    }
    const productos = useInventarioStore.getState().productos
    const sinStock = pos.carrito.filter(i => { const p = productos.find(x => x.id === i.productoId); return i.tipoItem === 'simple' && p?.controlaStock !== false && i.cantidad > (p?.stock ?? Infinity) })
    if (sinStock.length > 0) {
      const p = sinStock[0]
      const hay = productos.find(x => x.id === p.productoId)?.stock ?? 0
      const ok = await autorizar({
        accion: 'vender_sin_stock',
        titulo: sinStock.length === 1 ? `Vender ${p.nombre} sin stock` : `Vender ${sinStock.length} productos sin stock`,
        resumen: sinStock.length === 1 ? [`Hay ${hay.toLocaleString('es-AR')}`, `Se venden ${p.cantidad.toLocaleString('es-AR')}`] : undefined,
      })
      if (!ok) return false
    }
    return true
  }

  const registrar = async (pagos?: PagoVenta[], aviso?: string) => {
    try {
      const venta = await confirmarVenta({
        ...(destino ? { excedente: destino } : {}),
        recibido: enEfectivo && recibido !== '' ? recibidoNum : null,
        series,
        ...(pagos ? { pagos } : {}),
      })
      setCobroMP(null)
      if (aviso) toast.info(aviso)
      // 40: la venta ya está registrada; la factura va después (si ARCA no responde, queda en cola).
      // 42c: una venta en $ 0 (todo con premios) no se factura.
      if (venta && comprobante && comprobante.tipo !== 'ticket' && venta.totalFinal <= 0) toast.info('Venta en $ 0 (premio): no se factura.')
      else if (venta && comprobante && comprobante.tipo !== 'ticket') {
        try {
          const c = await facturarVenta(venta.id, comprobante.tipo, comprobante.receptor)
          if (c.estado === 'autorizado') toast.success(`${nombreComprobante(c)} autorizada`)
          else if (c.estado === 'pendiente') toast.info('Sin conexión con ARCA: la factura quedó en cola y sale sola al volver.')
          else toast.error(`ARCA rechazó la factura: ${c.errores ? JSON.parse(c.errores).texto : ''} Se corrige en Configuración → Facturación.`)
        } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo facturar: la venta quedó registrada igual.') }
      }
      if (venta) onVenta(venta, enEfectivo && recibido !== '' && vuelto > 0 ? vuelto : 0)
    } catch (e) {
      setCobroMP(null)
      toast.error(e instanceof Error ? e.message : 'No se pudo registrar la venta')
    }
  }

  const handleConfirmar = async () => {
    if (!(await autorizarVenta())) return
    if (variosMedios && aCobrar > 0) { await registrar(pagosVarios); return }
    if (formaPago === 'qr' && aCobrar > 0) { setCobroMP('qr'); return }
    if (aBanco && aCobrar > 0) { setCobroMP('banco'); return }
    if (formaPago === 'transferencia' && mpConectado && aCobrar > 0) { setCobroMP('transferencia'); return }
    await registrar()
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

          {credito && creditoAplicado > 0 && (
            <div className="flex justify-between text-[13px]">
              <span className="text-texto-2">Cambio · Devolución #{conCaja(credito.numero, 3)}</span>
              <span className="font-mono tabular-nums">− {formatearPesos(creditoAplicado)}</span>
            </div>
          )}
          {saldo > 0 && (
            <div className="flex justify-between text-[13px]">
              <span className="text-texto-2">Saldo a favor{cliente ? ` de ${cliente.nombre}` : ''}</span>
              <span className="font-mono tabular-nums">− {formatearPesos(saldo)}</span>
            </div>
          )}
          {pedido && pagadoPedido > 0 && (
            <div className="flex justify-between text-[13px]">
              <span className="text-texto-2">Pedido online #{pedido.numero} · ya pagó {pedido.forma === 'qr' ? 'con Mercado Pago' : 'por transferencia'}</span>
              <span className="font-mono tabular-nums">− {formatearPesos(pagadoPedido)}</span>
            </div>
          )}
          {mesa && pagadoPedido > 0 && (
            <div className="flex justify-between text-[13px]">
              <span className="text-texto-2">{mesa.titulo} · ya pagaron con Mercado Pago</span>
              <span className="font-mono tabular-nums">− {formatearPesos(pagadoPedido)}</span>
            </div>
          )}
          {(creditoAplicado > 0 || saldo > 0 || pagadoPedido > 0) && (
            <div className="flex items-baseline justify-between">
              <span className="text-seccion font-medium">A cobrar</span>
              <span className="font-mono text-[20px] font-semibold tabular-nums">{formatearPesos(aCobrar)}</span>
            </div>
          )}

          {aCobrar > 0 && (
            <div className="flex justify-between text-[13px]">
              <span className="text-texto-2">Forma de pago</span>
              <span className="font-medium">{formaLabel}</span>
            </div>
          )}
          {aCobrar > 0 && <CuentaTransferencia className="justify-end" />}

          {/* El crédito del cambio supera la venta: qué se hace con la diferencia */}
          {excedente > 0 && (
            <fieldset className="m-0 flex flex-col gap-1.5 rounded-tarjeta border border-acento/30 bg-acento-suave p-3">
              <legend className="float-left mb-1 p-0 text-[13px] font-medium">Sobran {formatearPesos(excedente)} del cambio</legend>
              <label className={cn('clear-both flex items-center gap-2 text-[13px]', !puedeCaja && 'cursor-not-allowed opacity-50')}
                title={!puedeCaja ? 'Necesitás permiso para editar la Caja diaria' : undefined}>
                <input type="radio" name="excedente" checked={destino === 'dinero'} disabled={!puedeCaja} onChange={() => setDestino('dinero')} className="accent-acento" />
                Devolver la diferencia en efectivo (sale de la caja)
              </label>
              <label className={cn('flex items-center gap-2 text-[13px]', !cliente && 'cursor-not-allowed opacity-50')}>
                <input type="radio" name="excedente" checked={destino === 'saldo'} disabled={!cliente} onChange={() => setDestino('saldo')} className="accent-acento" />
                Dejarla como saldo a favor{cliente ? ` de ${cliente.nombre}` : ''}
              </label>
              {!cliente && <span className="text-[12px] text-texto-3">Para dejarla como saldo a favor, elegí el cliente en la venta.</span>}
            </fieldset>
          )}

          {/* 42e: Varios medios: cuánto con cada uno. */}
          {variosMedios && aCobrar > 0 && (
            <div className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-fondo p-3">
              {(['efectivo', 'transferencia', 'tarjeta'] as const).map((f, i) => (
                <label key={f} className="flex items-center justify-between gap-3 text-[13px] text-texto-2">
                  {FORMAS_PAGO.find(x => x.value === f)?.label}
                  <input value={partes[f]} inputMode="decimal" autoFocus={i === 0} placeholder="0" aria-label={`Con ${f}`}
                    onChange={e => setPartes(p => ({ ...p, [f]: e.target.value }))}
                    className="h-9 w-36 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-seccion text-texto outline-none focus:border-texto" />
                </label>
              ))}
              <span className={cn('text-right text-[13px]', faltaVarios === 0 ? 'text-ok' : 'text-error')}>
                {faltaVarios === 0 ? 'Suma justo lo que se cobra' : faltaVarios > 0 ? `Faltan ${formatearPesos(faltaVarios)}` : `Sobran ${formatearPesos(-faltaVarios)}`}
              </span>
            </div>
          )}

          {/* Efectivo: vuelto */}
          {enEfectivo && (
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

          {conSerie.length > 0 && (
            <div className="flex flex-col gap-2 rounded-tarjeta border border-borde p-3">
              <span className="text-[13px] font-medium">Número de serie (sale en la garantía del ticket)</span>
              {conSerie.map(it => (
                <label key={it.productoId} className="flex items-center justify-between gap-3 text-[13px] text-texto-2">
                  <span className="truncate">{it.nombre}</span>
                  <input value={series[it.productoId] ?? ''} onChange={e => setSeries(s => ({ ...s, [it.productoId]: e.target.value }))} maxLength={60}
                    placeholder="Serie" aria-label={`Número de serie de ${it.nombre}`}
                    className="h-9 w-44 rounded-control border border-borde-fuerte bg-superficie px-2 font-mono text-[13px] text-texto outline-none focus:border-texto" />
                </label>
              ))}
            </div>
          )}

          <ComprobanteCobro formaPago={formaPago} clienteId={cliente?.id ?? null} total={total} inicial={comprobanteInicial}
            onCambio={(e, err) => { setComprobante(e); setErrorComprobante(err) }} />
          {comprobante && comprobante.tipo !== 'ticket' && errorComprobante && <span className="-mt-1 text-[12.5px] text-error">{errorComprobante}</span>}
          {/* 56: la mesa con pagos separados: cada uno se lleva su ticket y, si la pide, su factura. */}
          {comprobante?.tipo === 'ticket' && !!mesa?.partes?.length && <span className="-mt-1 text-[12.5px] text-texto-2">Las facturas de cada uno se hacen después, en Comprobantes de la mesa.</span>}

          <div className="flex justify-between text-[12px] text-texto-3">
            <span>Vendedor</span><span className="text-texto-2">{empleadoNombre}</span>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-6 pb-5 pt-4">
          <button type="button" onClick={onClose} disabled={procesando}
            className="h-10 rounded-pastilla border border-borde-fuerte px-4 hover:bg-superficie-suave disabled:opacity-50">Cancelar</button>
          <button type="button" onClick={handleConfirmar} disabled={!puedeConfirmar} {...ed}
            className="h-10 rounded-pastilla bg-texto px-5 font-medium text-superficie hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
            {procesando ? 'Cobrando…' : variosMedios ? 'Confirmar y cobrar' : formaPago === 'qr' ? 'Mostrar el QR' : formaPago === 'transferencia' && (aBanco || mpConectado) ? 'Esperar la transferencia' : 'Confirmar y cobrar'}
          </button>
        </div>
      </div>
      <div onMouseDown={e => e.stopPropagation()}>
        <CobroQR abierto={cobroMP === 'qr'} monto={aCobrar} numero={null}
          onCobrado={(p, aviso) => void registrar([p], aviso)} onCambiarForma={() => setCobroMP(null)} onCancelar={() => { setCobroMP(null); onClose() }} />
        <CobroTransferencia abierto={cobroMP === 'transferencia'} monto={aCobrar}
          onCobrado={pagos => void registrar(pagos)} onCambiarForma={() => setCobroMP(null)} onCancelar={() => { setCobroMP(null); onClose() }} />
        <CobroTransferenciaBanco abierto={cobroMP === 'banco'} monto={aCobrar} cuenta={cuentaBanco}
          onCobrado={pagos => void registrar(pagos)} onCambiarForma={() => setCobroMP(null)} onCancelar={() => { setCobroMP(null); onClose() }} />
      </div>
    </div>
  )
}
