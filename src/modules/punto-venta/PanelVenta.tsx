import { useEffect, useState } from 'react'
import { ScanBarcode, UserRound, X } from 'lucide-react'
import { conCaja } from '../../lib/numeracion'
import { cn } from '../../lib/utils'
import { getDb } from '../../db'
import { usePosStore } from '../../store/posStore'
import { useSessionStore } from '../../store/sessionStore'
import { FORMAS_PAGO } from '../../types/pos'
import { permiteDecimales } from '../../types/inventario'
import { useMPStore } from '../../lib/mercadopago'
import { CuentaTransferencia } from './CobroTransferenciaBanco'
import { aCentavos, aPesos, formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { numeroVenta } from '../../lib/ticket/contenido'
import { ElegirCliente } from '../../components/ui/ElegirCliente'
import { DialogoCambioASaldo, type CambioAConvertir } from './CambiosPendientes'
import { PremiosFidelidad } from './PremiosFidelidad'
import { BotonEnEspera, ListaEnEspera } from './VentasEnEspera'
import { LineaVenta } from './components/LineaVenta'
import { useComprobanteVenta, type ValorComprobante } from './comprobante'
import { usePermisosVenta } from './permisosVenta'
import { toast } from '../../store/toastStore'

// La venta (42e, PosNuevo.dc.html, a la derecha): "Venta #N", En espera (F8) y Vaciar; el cliente
// (Consumidor final → Cambiar abre el buscador de clientes de siempre; con un cliente, su saldo a
// favor, el crédito del cambio y la fidelidad); Comprobante, Lista y Vendedor; las líneas; y abajo
// el subtotal, "+ Descuento a toda la venta", "Paga con" y Cobrar (F2 o doble Enter), que abre el
// cobro de siempre. Quien no puede cobrar ve la venta pero no el botón.

const selector = 'h-9 w-full min-w-0 rounded-[9px] border border-borde-fuerte bg-superficie px-1.5 text-[13px] text-texto'
const etiquetaSel = 'flex min-w-0 flex-col gap-[3px] font-mono text-[10.5px] uppercase tracking-[0.06em] text-texto-3'

export interface ListaVenta { id: number | null; nombre: string }

export const PanelVenta = ({ numero, hora, puedeCobrar, onCobrar, listas, listaId, onLista }: {
  numero: number | null; hora: string; puedeCobrar: boolean
  onCobrar: (comprobante: ValorComprobante) => void
  /** Fase 2: las listas de precios activas (con Minorista). El desplegable aparece con más de una. */
  listas: ListaVenta[]; listaId: number | null; onLista: (id: number | null) => void
}) => {
  const s = usePosStore()
  const { carrito, cliente, saldoCliente, saldoUsado, credito, turno, pedido, mesa, cupon, abierto } = s
  const ed = useEdicion('punto-venta')
  const permisos = usePermisosVenta()
  const puedeClientes = usePermiso('clientes') === 'editar'
  const usuario = useSessionStore(x => x.usuario)
  const comp = useComprobanteVenta()
  const mpConectado = useMPStore(x => x.cuenta.conectada)
  const formas = FORMAS_PAGO.filter(f => f.value !== 'qr' || mpConectado)
  const [eligiendoCliente, setEligiendoCliente] = useState(false)
  const [conDescuento, setConDescuento] = useState(false)
  const [quitarCredito, setQuitarCredito] = useState(false)
  const [aSaldo, setASaldo] = useState<CambioAConvertir | null>(null)
  const [empleados, setEmpleados] = useState<{ id: number; nombre: string }[]>([])
  useEffect(() => {
    void getDb().then(db => db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM empleados WHERE activo = 1 ORDER BY nombre'))
      .then(setEmpleados).catch(() => setEmpleados([]))
  }, [])
  useEffect(() => { if (s.descuentoGlobal > 0) setConDescuento(true) }, [s.descuentoGlobal])

  const subtotal = s.calcularSubtotal()
  const desc = s.calcularDescuentoGlobal()
  const total = s.calcularTotal()
  const promoMedio = s.calcularPromoMedio()
  const ahorro = s.calcularAhorroPromos()
  const creditoAplicado = s.calcularCredito()
  const sena = s.calcularSena()
  const pagadoPedido = s.calcularPagadoPedido()
  const [creandoCliente, setCreandoCliente] = useState(false)
  const crearCliente = async () => {
    setCreandoCliente(true)
    try { await s.crearClientePedido() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo crear el cliente') } finally { setCreandoCliente(false) }
  }
  const saldo = s.calcularSaldo()
  const diferido = s.calcularDiferido()
  const aCobrar = s.calcularACobrar()
  const excedente = s.calcularExcedente()
  const vacio = carrito.length === 0
  const restoParaSaldo = Math.max(0, total - creditoAplicado - sena - pagadoPedido)
  // Los de kg (o metros, litros) cuentan como 1.
  const unidades = carrito.reduce((t, i) => t + (permiteDecimales(i.unidadMedida) ? 1 : i.cantidad), 0)
  const presupuesto = comp.valor === 'presupuesto'

  const valorVendedor = s.sinVendedor ? 'ninguno' : s.empleadoPOS ? String(s.empleadoPOS.id) : 'yo'
  const cambiarVendedor = (v: string) => {
    if (v === 'ninguno') { s.setSinVendedor(true); s.setEmpleadoPOS(null) }
    else if (v === 'yo') { s.setSinVendedor(false); s.setEmpleadoPOS(null) }
    else { s.setSinVendedor(false); s.setEmpleadoPOS(empleados.find(e => String(e.id) === v) ?? null) }
  }
  const pagaCon = s.variosMedios ? 'varios' : s.formaPago

  return (
    <aside aria-label="Venta actual" className="flex w-[clamp(360px,32vw,430px)] shrink-0 flex-col overflow-hidden rounded-[18px] border border-borde bg-superficie">
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-borde px-4 pb-3 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[17px] font-semibold">Venta {numero !== null ? <span className="font-mono">{numeroVenta(numero)}</span> : 'actual'}</div>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-texto-3">Hoy · {hora}</div>
          </div>
          <span className="flex shrink-0 gap-1.5">
            <BotonEnEspera />
            <button type="button" onClick={s.limpiarCarrito} disabled={vacio}
              className="h-[34px] rounded-pastilla border border-borde-fuerte px-3 text-[13px] hover:bg-superficie-suave disabled:opacity-40">Vaciar</button>
          </span>
        </div>

        {/* Cliente: el buscador de clientes de siempre (nombre, DNI o teléfono). */}
        {eligiendoCliente ? (
          <div className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1"><ElegirCliente valor={cliente} autoFocus onCambiar={c => { void s.setCliente(c); setEligiendoCliente(false) }} /></div>
            <button type="button" onClick={() => setEligiendoCliente(false)} aria-label="Cerrar el buscador de clientes" className="rounded-control p-1.5 text-texto-3 hover:text-texto"><X size={15} /></button>
          </div>
        ) : (
          <div className="flex h-12 items-center gap-2.5 rounded-[12px] border border-borde bg-fondo px-3">
            <UserRound size={18} className="shrink-0 text-texto-2" aria-hidden="true" />
            <button type="button" onClick={() => setEligiendoCliente(true)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-[14px] font-semibold">{cliente?.nombre ?? 'Consumidor final'}</span>
              <span className="block truncate text-[11.5px] text-texto-2">{cliente ? (saldoCliente > 0 ? `Tiene ${formatearPesos(saldoCliente)} a favor` : 'Cliente de la venta') : 'Tocá para elegir un cliente o buscar por DNI'}</span>
            </button>
            {cliente && <button type="button" onClick={() => void s.setCliente(null)} aria-label="Sacar el cliente" title="Volver a consumidor final" className="rounded-control p-1 text-texto-3 hover:text-texto"><X size={14} /></button>}
            <button type="button" onClick={() => setEligiendoCliente(true)} className="text-[13px] font-medium text-acento-texto">Cambiar</button>
          </div>
        )}
        {cliente && saldoCliente > 0 && (saldoUsado === 0 ? (
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="text-texto-2">Tiene <span className="font-mono font-medium text-ok">{formatearPesos(saldoCliente)}</span> a favor</span>
            <button type="button" onClick={() => s.setSaldoUsado(Math.min(saldoCliente, restoParaSaldo))} disabled={vacio || restoParaSaldo === 0}
              className="h-7 rounded-pastilla border border-borde-fuerte px-3 text-[12px] font-medium hover:bg-superficie-suave disabled:opacity-40">Usar</button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-control border border-ok/30 bg-ok-suave px-3 py-1.5 text-[13px]">
            <span className="truncate">Saldo a favor <span className="text-[12px] text-texto-2">(de {formatearPesos(saldoCliente)})</span></span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="font-mono text-texto-2">− $</span>
              <input type="number" min={0} step="0.01" value={aPesos(saldo)} aria-label="Saldo a favor a usar" onChange={e => s.setSaldoUsado(aCentavos(Number(e.target.value) || 0))}
                className="h-7 w-24 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] outline-none focus:border-texto" />
              <button type="button" onClick={() => s.setSaldoUsado(0)} aria-label="No usar el saldo a favor" className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
            </span>
          </div>
        ))}
        {/* 42c: premios de fidelidad de la clienta. */}
        {cliente && <PremiosFidelidad />}

        <div className={cn('grid gap-1.5', listas.length > 1 ? 'grid-cols-3' : 'grid-cols-2')}>
          <label className={etiquetaSel}>Comprobante
            <select value={String(comp.valor)} onChange={e => comp.elegir(/^\d+$/.test(e.target.value) ? Number(e.target.value) : e.target.value as ValorComprobante)} className={cn(selector, 'font-sans normal-case tracking-normal')}>
              {comp.opciones.map(o => <option key={String(o.valor)} value={String(o.valor)}>{o.nombre}</option>)}
            </select>
          </label>
          {listas.length > 1 && (
            <label className={etiquetaSel}>Lista
              <select value={listaId ?? ''} onChange={e => onLista(e.target.value ? Number(e.target.value) : null)} className={cn(selector, 'font-sans normal-case tracking-normal')}>
                {listas.map(l => <option key={l.id ?? 'base'} value={l.id ?? ''}>{l.nombre}</option>)}
              </select>
            </label>
          )}
          <label className={etiquetaSel}>Vendedor
            <select value={valorVendedor} onChange={e => cambiarVendedor(e.target.value)} className={cn(selector, 'font-sans normal-case tracking-normal')}>
              <option value="yo">{usuario?.nombre ? `${usuario.nombre} (yo)` : 'Yo'}</option>
              {empleados.filter(e => e.id !== usuario?.id).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
              <option value="ninguno">Sin vendedor</option>
            </select>
          </label>
        </div>
      </div>

      <ListaEnEspera />

      {/* Crédito de un cambio (Devolución → Cambio por otro producto) */}
      {credito && (
        <div className="mx-4 mt-2.5 flex shrink-0 flex-col gap-1 rounded-control border border-acento/30 bg-acento-suave px-3 py-2 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium">Cambio · Devolución #{conCaja(credito.numero, 3)}</span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="font-mono tabular-nums">− {formatearPesos(creditoAplicado)}</span>
              {quitarCredito ? <button type="button" onClick={() => setQuitarCredito(false)} className="rounded-control px-1.5 text-[12px] text-texto-2 hover:underline">Cancelar</button>
                : <button type="button" onClick={() => setQuitarCredito(true)} aria-label="Quitar el crédito del cambio" className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>}
            </span>
          </div>
          {quitarCredito && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-texto-2">El crédito no se pierde: queda pendiente para otra venta, o pasa a saldo a favor del cliente.</span>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => { s.setCredito(null); setQuitarCredito(false) }} className="h-7 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] hover:bg-superficie-suave">Dejar para después</button>
                <button type="button" {...ed} onClick={() => setASaldo({ id: credito.cambioId, numero: credito.numero, monto: credito.monto, cliente })}
                  className="h-7 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] hover:bg-superficie-suave disabled:opacity-40">Pasar a saldo a favor</button>
              </div>
            </div>
          )}
          {!quitarCredito && (vacio ? <span className="text-[12px] text-texto-2">Crédito de {formatearPesos(credito.monto)}: agregá lo que se lleva.</span>
            : excedente > 0 && <span className="text-[12px] text-texto-2">Sobran {formatearPesos(excedente)}: al cobrar elegís devolverlos o dejarlos como saldo a favor.</span>)}
        </div>
      )}
      {/* 39b: el turno que se cobra; su seña ya está en la caja y se descuenta. */}
      {turno && (
        <div className="mx-4 mt-2.5 flex shrink-0 items-center justify-between gap-2 rounded-control border border-acento/30 bg-acento-suave px-3 py-2 text-[13px]">
          <span className="min-w-0 truncate font-medium">Turno · {turno.titulo}</span>
          <span className="flex shrink-0 items-center gap-1.5">
            {sena > 0 && <span className="font-mono tabular-nums">Seña − {formatearPesos(sena)}</span>}
            <button type="button" onClick={s.quitarTurno} aria-label="Sacar el turno de la venta" title="El turno no queda cobrado y la seña sigue pagada" className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
          </span>
        </div>
      )}

      {/* 52: el pedido online que se pasa a venta; lo ya pagado se descuenta y entra a la caja con la venta. */}
      {pedido && (
        <div className="mx-4 mt-2.5 flex shrink-0 flex-col gap-1 rounded-control border border-acento/30 bg-acento-suave px-3 py-2 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-medium">Pedido online #{pedido.numero} · {pedido.titulo}</span>
            <span className="flex shrink-0 items-center gap-1.5">
              {pagadoPedido > 0 && <span className="font-mono tabular-nums">Pagado − {formatearPesos(pagadoPedido)}</span>}
              <button type="button" onClick={s.quitarPedido} aria-label="Sacar el pedido de la venta" title="Vacía la venta. El pedido no cambia: sigue esperando su venta." className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
            </span>
          </div>
          {pagadoPedido > 0 && <span className="text-[12px] text-texto-2">Ya pagó {pedido.forma === 'qr' ? 'con Mercado Pago' : 'por transferencia'}: entra a la caja al cobrar, sin pedir el QR.</span>}
          {pedido.clienteNuevo && !cliente && (
            <div className="flex items-center justify-between gap-2 text-[12px] text-texto-2">
              <span className="min-w-0 truncate">{pedido.clienteNuevo.nombre} no está en Clientes.</span>
              <button type="button" onClick={() => void crearCliente()} disabled={creandoCliente || !puedeClientes}
                className="h-7 shrink-0 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] font-medium text-texto hover:bg-superficie-suave disabled:opacity-40">Crear cliente</button>
            </div>
          )}
        </div>
      )}

      {/* 55: la mesa de la carta que se cobra; lo pagado desde el celular se descuenta y la propina va aparte. */}
      {mesa && (
        <div className="mx-4 mt-2.5 flex shrink-0 flex-col gap-1 rounded-control border border-acento/30 bg-acento-suave px-3 py-2 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-medium">{mesa.titulo}{mesa.mozo ? ` · ${mesa.mozo}` : ''}</span>
            <span className="flex shrink-0 items-center gap-1.5">
              {pagadoPedido > 0 && <span className="font-mono tabular-nums">Pagado − {formatearPesos(pagadoPedido)}</span>}
              <button type="button" onClick={s.quitarMesa} aria-label="Sacar la mesa de la venta" title="Vacía la venta. La mesa no cambia: sigue abierta en El salón." className="rounded-control p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
            </span>
          </div>
          {pagadoPedido > 0 && <span className="text-[12px] text-texto-2">Ya pagaron con Mercado Pago desde el celular: entra a la caja al cobrar, sin pedir el QR.</span>}
          {mesa.propinas.length > 0 && <span className="text-[12px] text-texto-2">Propina {formatearPesos(mesa.propinas.reduce((t, p) => t + p.monto, 0))}: entra a la caja aparte, no es de la venta.</span>}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {vacio ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 p-8 text-center text-texto-2">
            <ScanBarcode size={44} strokeWidth={1.5} className="text-borde-fuerte" aria-hidden="true" />
            <span className="text-[15px] font-medium text-texto">Escaneá o tocá un producto</span>
            <span className="text-[13px]">Las etiquetas de balanza entran solas, con su peso.</span>
          </div>
        ) : carrito.map(i => <LineaVenta key={i.productoId} item={i} abierta={abierto === i.productoId} permisos={permisos} />)}
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-t border-borde bg-fondo px-4 pb-3.5 pt-3">
        <div className="flex items-center justify-between text-[13.5px] text-texto-2">
          <span className="flex items-center gap-2">Subtotal <span className="rounded-pastilla bg-superficie-suave px-2 py-0.5 text-[11.5px] font-semibold text-texto">{unidades.toLocaleString('es-AR')} producto{unidades === 1 ? '' : 's'}</span></span>
          <span className="font-mono tabular-nums">{formatearPesos(subtotal)}</span>
        </div>
        {cupon && (
          <div className="flex items-center justify-between gap-2 rounded-control border border-acento/30 bg-acento-suave px-3 py-1.5 text-[12px]">
            <span>Cupón <span className="font-mono font-medium">{cupon.codigo}</span> · {cupon.pct}% de descuento</span>
            <button type="button" onClick={s.quitarCupon} className="text-texto-2 hover:text-texto hover:underline">Quitar</button>
          </div>
        )}
        {conDescuento && (
          <div className="flex items-center justify-between gap-2 text-[13px] text-texto-2">
            <span>{pedido?.conDescuento ? 'Promos del catálogo' : 'Descuento a toda la venta'}</span>
            <span className="flex items-center gap-2">
              {desc > 0 && <span className="font-mono tabular-nums text-texto">− {formatearPesos(desc)}</span>}
              <input type="number" min={0} value={s.descuentoGlobal || ''} placeholder="0" aria-label="Descuento de la venta" autoFocus={s.descuentoGlobal === 0}
                onChange={e => s.setDescuentoGlobal(Number(e.target.value), s.tipoDescuentoGlobal)}
                className="h-8 w-20 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] text-texto outline-none focus:border-texto" />
              <span role="radiogroup" aria-label="Tipo de descuento" className="flex gap-0.5 rounded-control bg-superficie-suave p-0.5">
                {(['porcentaje', 'monto'] as const).map(t => (
                  <button key={t} type="button" role="radio" aria-checked={s.tipoDescuentoGlobal === t} onClick={() => s.setDescuentoGlobal(s.descuentoGlobal, t)}
                    className={cn('h-7 w-7 rounded-[8px] text-[12px]', s.tipoDescuentoGlobal === t ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2')}>
                    {t === 'porcentaje' ? '%' : '$'}
                  </button>
                ))}
              </span>
            </span>
          </div>
        )}
        {diferido > 0 && <div className="flex justify-between text-[13px] text-texto-2"><span>Queda en la cuenta corriente <span className="text-[12px]">(paquete)</span></span><span className="font-mono tabular-nums text-texto">− {formatearPesos(diferido)}</span></div>}
        {promoMedio && <div className="flex justify-between text-[13px] text-texto-2"><span>{promoMedio.nombre} <span className="text-[12px]">({promoMedio.etiqueta})</span></span><span className="font-mono tabular-nums text-texto">− {formatearPesos(promoMedio.ahorro)}</span></div>}
        {ahorro > 0 && <div className="flex justify-end"><span className="rounded-pastilla bg-ok-suave px-2.5 py-0.5 text-[12px] font-medium text-ok">Ahorraste {formatearPesos(ahorro)} con las promos</span></div>}
        {(creditoAplicado > 0 || saldo > 0 || sena > 0 || diferido > 0 || pagadoPedido > 0) && (
          <div className="flex justify-between text-[13px] text-texto-2"><span>Total de la venta</span><span className="font-mono tabular-nums text-texto">{formatearPesos(total)}</span></div>
        )}
        <div className="flex items-center justify-between gap-2">
          {!conDescuento ? <button type="button" onClick={() => setConDescuento(true)} className="text-[13.5px] text-acento-texto hover:underline">+ Descuento a toda la venta</button> : <span />}
          {!presupuesto && (
            <label className="flex items-center gap-1.5 text-[12.5px] text-texto-2">Paga con
              <select value={pagaCon} data-ayuda="forma-pago" aria-label="Paga con"
                onChange={e => {
                  const v = e.target.value
                  if (v === 'varios') s.setVariosMedios(true)
                  else { s.setVariosMedios(false); s.setFormaPago(v as never) }
                }}
                className="h-8 rounded-[9px] border border-borde-fuerte bg-superficie px-1.5 text-[13px] text-texto">
                {formas.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                <option value="varios">Varios medios</option>
              </select>
            </label>
          )}
        </div>
        {/* 4.0.4: con «Transferencia» y otra cuenta cargada, a cuál transfiere el cliente. */}
        {!presupuesto && <CuentaTransferencia className="justify-end" />}
        {puedeCobrar && (
          <button type="button" onClick={() => onCobrar(comp.valor)} disabled={vacio} {...ed} data-ayuda="boton-cobrar"
            className="flex h-16 items-center justify-between rounded-[16px] bg-texto px-5 text-superficie transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
            <span className="text-left">
              <span className="block text-[18px] font-semibold">{presupuesto ? 'Guardar presupuesto' : 'Cobrar'}</span>
              <span className="block text-[11.5px] text-borde-fuerte">{presupuesto ? 'No cobra: queda en Presupuestos' : 'F2 o doble Enter'}</span>
            </span>
            <span className="font-mono text-[28px] font-semibold tracking-[-0.02em] tabular-nums">{formatearPesos(presupuesto ? total : aCobrar)}</span>
          </button>
        )}
      </div>

      <DialogoCambioASaldo cambio={aSaldo} onCerrar={() => setASaldo(null)} onListo={() => { setASaldo(null); setQuitarCredito(false); s.setCredito(null) }} />
    </aside>
  )
}
