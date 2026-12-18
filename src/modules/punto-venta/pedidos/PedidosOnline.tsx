import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, FileText, MessageCircle } from 'lucide-react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { cn } from '../../../lib/utils'
import { formatearPesos } from '../../../lib/dinero'
import { toast } from '../../../store/toastStore'
import { usePosStore } from '../../../store/posStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { useNegocioStore } from '../../../store/negocioStore'
import { useVentaEscaneadaStore } from '../../../lib/ticket/escaneo'
import { autorizar } from '../../../lib/autorizacion'
import { puede, useEdicion, usePermiso } from '../../../lib/permisos'
import { useRecarga } from '../../../lib/refrescar'
import { normalizarTelefono, mostrarTelefono } from '../../../lib/whatsapp/telefono'
import { linkWhatsApp } from '../../../lib/whatsapp'
import { generarYAbrirPDF } from '../../../lib/pdf/generarPDF'
import { PDFPedidoOnline } from '../../../lib/pdf/documentos/PDFPedidoOnline'
import { leerGuardadoCatalogo, type EstadoPedido, type PedidoOnline } from '../../../lib/catalogo/catalogoOnline'
import {
  ORIGEN, cambiarEstadoPedido, descuentoCupon, devolverPagoMP, esEmail, haceTanto, horaPedido, linkProductoCatalogo, listarAvisame, listarPedidos,
  marcarAvisados, marcarVisto, nombreCliente, nombreDelLocal, nombreEstado, pagado, resumenPedido, stockDeProductos, textoEntrega, textoPago,
  traerPedidos, usePedidosOnline, type GrupoAvisame, type PedidoGuardado,
} from '../../../lib/catalogo/pedidos'
import { Boton, Dialogo, campo } from '../../../components/ui/kit'
import { cuitConGuiones } from '../../configuracion/catalogo/comunes'
import { ModalComprobante } from './ModalComprobante'
import { PestanasPedidos } from '../../gastronomia/PestanasPedidos'

// Ventas → Pedidos online (52, PedidosOnline.dc.html): los pedidos del catálogo, el mayorista,
// WhatsApp y la carta para llevar. Filtros por estado, la lista y el detalle: los pasos, el cliente,
// la entrega, los ítems con el stock de ahora, los totales y los botones (siguiente paso, Pasar a
// venta, Imprimir y Cancelar). Pasar a venta lleva el pedido al punto de venta (posStore.cargarPedidoOnline).
// Cancelar y confirmar un pago piden el permiso de anular ventas; devolver por Mercado Pago, el de
// Devoluciones (el mismo del flujo de devolución).

type Filtro = EstadoPedido | 'avisame'
const FILTROS: { id: EstadoPedido; nombre: string }[] = [
  { id: 'nuevo', nombre: 'Nuevos' }, { id: 'en_preparacion', nombre: 'En preparación' }, { id: 'listo', nombre: 'Listos' },
  { id: 'entregado', nombre: 'Entregados' }, { id: 'cancelado', nombre: 'Cancelados' },
]
const PASOS: EstadoPedido[] = ['nuevo', 'en_preparacion', 'listo', 'entregado']
const TONO_ESTADO: Record<EstadoPedido, string> = {
  nuevo: 'bg-acento-suave text-acento-texto', en_preparacion: 'bg-alerta-suave text-alerta', listo: 'bg-ok-suave text-ok',
  entregado: 'bg-superficie-suave text-texto-2', cancelado: 'bg-superficie-suave text-texto-3',
}
const MEDIO: Record<string, string> = { qr: 'Mercado Pago', transferencia: 'Transferencia', efectivo: 'Efectivo', tarjeta: 'Tarjeta', saldo_favor: 'Saldo a favor' }
const pesos = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })

const nombrePaso = (e: EstadoPedido, p: PedidoOnline) => (e === 'listo' && p.entrega === 'envio' ? 'Salió el envío' : nombreEstado(e))
const siguienteTxt = (p: PedidoOnline) =>
  p.estado === 'nuevo' ? 'Empezar a preparar'
    : p.estado === 'en_preparacion' ? (p.entrega === 'retiro' ? 'Listo para retirar' : p.entrega === 'envio' ? 'Salió el envío' : 'Listo para entregar')
      : p.estado === 'listo' ? 'Entregado' : 'Entregado'

export const PedidosOnline = ({ abrir, onVenta }: { abrir: string | null; onVenta: () => void }) => {
  const version = usePedidosOnline(s => s.version)
  const recibiendo = usePedidosOnline(s => s.recibiendo)
  const errorTraer = usePedidosOnline(s => s.error)
  const [lista, setLista] = useState<PedidoGuardado[] | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('nuevo')
  const [sel, setSel] = useState<string | null>(abrir)
  const [avisame, setAvisame] = useState<GrupoAvisame[]>([])
  const [alias, setAlias] = useState<string | null>(null)
  const puedeConfig = usePermiso('configuracion') !== 'sin_acceso'

  const cargar = useCallback(() => listarPedidos().then(setLista).catch(e => { console.error('pedidos online', e); setLista([]) }), [])
  const cargarAvisame = useCallback(() => listarAvisame().then(setAvisame).catch(() => setAvisame([])), [])
  useEffect(() => { void cargar() }, [cargar, version])
  useEffect(() => {
    void traerPedidos()
    void cargarAvisame()
    void leerGuardadoCatalogo().then(g => setAlias(g.local?.catalogo_config?.transferencia?.alias ?? null)).catch(() => {})
  }, [cargarAvisame])
  useRecarga('punto-venta', async () => { await traerPedidos(); await cargar(); await cargarAvisame() })

  // Ir a un pedido (el aviso "Ver pedido" o la Ayuda): su filtro y el pedido elegido.
  useEffect(() => { if (abrir) setSel(abrir) }, [abrir])
  useEffect(() => {
    if (!lista || !sel) return
    const g = lista.find(x => x.pedido.id === sel)
    if (g && filtro !== 'avisame' && g.pedido.estado !== filtro) setFiltro(g.pedido.estado)
  }, [sel, lista]) // eslint-disable-line react-hooks/exhaustive-deps

  const cuenta = (e: EstadoPedido) => (lista ?? []).filter(g => g.pedido.estado === e).length
  const visibles = useMemo(() => (lista ?? []).filter(g => g.pedido.estado === filtro), [lista, filtro])
  const elegido = (lista ?? []).find(g => g.pedido.id === sel && g.pedido.estado === filtro) ?? (filtro === 'avisame' ? null : visibles[0] ?? null)
  useEffect(() => { if (elegido && !elegido.visto) void marcarVisto(elegido.pedido.id).then(cargar) }, [elegido?.pedido.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto bg-fondo px-8 py-7 text-texto" data-ayuda="pedidos-pantalla">
      <PestanasPedidos activa="internet" />
      <div className="flex items-end justify-between gap-5">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-texto-2">Ventas</span>
          <h2 className="text-[34px] font-semibold leading-none tracking-[-0.03em]">Pedidos <span className="text-acento">online</span></h2>
        </div>
        <div className="flex items-center gap-2.5">
          <span className={cn('inline-flex h-9 items-center gap-2 rounded-pastilla px-3.5 text-[13px] font-semibold', recibiendo ? 'bg-ok-suave text-ok' : 'bg-superficie-suave text-texto-2')}>
            <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', recibiendo ? 'bg-ok' : 'bg-texto-3')} />
            {recibiendo ? 'Recibiendo pedidos' : 'El catálogo está apagado'}
          </span>
          {puedeConfig && <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'catalogo' })}>Configurar catálogo</Boton>}
        </div>
      </div>
      {errorTraer && <span role="status" className="rounded-[12px] bg-alerta-suave px-3.5 py-2.5 text-[13px] text-alerta">{errorTraer}</span>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar pedidos" data-ayuda="pedidos-filtros">
        {FILTROS.map(f => <Filtro key={f.id} activo={filtro === f.id} nombre={f.nombre} n={cuenta(f.id)} onClick={() => setFiltro(f.id)} />)}
        {avisame.length > 0 && <Filtro activo={filtro === 'avisame'} nombre="Avisame cuando llegue" n={avisame.reduce((t, g) => t + g.pedidos.length, 0)} onClick={() => setFiltro('avisame')} />}
      </div>

      {filtro === 'avisame' ? <Avisame grupos={avisame} onListo={() => void cargarAvisame()} /> : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-start gap-[18px]">
          <div className="flex flex-col gap-2" data-ayuda="pedidos-lista">
            {lista === null ? <span className="text-[13px] text-texto-3">Cargando…</span>
              : !visibles.length ? <span className="rounded-[14px] border border-dashed border-borde-fuerte px-4 py-6 text-center text-[13px] text-texto-2">No hay pedidos {FILTROS.find(f => f.id === filtro)?.nombre.toLowerCase()}.</span>
              : visibles.map(g => <FilaPedido key={g.pedido.id} g={g} activo={elegido?.pedido.id === g.pedido.id} onClick={() => setSel(g.pedido.id)} />)}
          </div>
          {elegido ? <Detalle key={elegido.pedido.id} g={elegido} alias={alias} onVenta={onVenta} onCambio={() => void cargar()} />
            : <div className="rounded-[18px] border border-borde bg-superficie p-6 text-[13px] text-texto-2">Elegí un pedido para ver el detalle.</div>}
        </div>
      )}
    </div>
  )
}

const Filtro = ({ activo, nombre, n, onClick }: { activo: boolean; nombre: string; n: number; onClick: () => void }) => (
  <button type="button" aria-pressed={activo} onClick={onClick}
    className={cn('inline-flex min-h-10 items-center gap-2 rounded-pastilla border px-3.5 text-[13.5px] font-semibold',
      activo ? 'border-texto bg-texto text-superficie' : 'border-borde-fuerte bg-superficie text-texto')}>
    {nombre}
    <span className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded-pastilla px-1.5 text-[11.5px]', activo ? 'bg-acento text-white' : 'bg-superficie-suave text-texto-2')}>{n}</span>
  </button>
)

const FilaPedido = ({ g, activo, onClick }: { g: PedidoGuardado; activo: boolean; onClick: () => void }) => {
  const p = g.pedido
  return (
    <button type="button" aria-pressed={activo} onClick={onClick}
      className={cn('flex w-full flex-col gap-2 rounded-[14px] bg-superficie px-4 py-3.5 text-left',
        activo ? 'border-[1.5px] border-acento shadow-md' : 'border border-borde', !g.visto && !activo && 'border-l-4 border-l-acento')}>
      <span className="flex w-full items-center gap-2">
        <b className="font-mono text-[14.5px]">#{p.numero}</b>
        <span className="min-w-0 flex-1 truncate text-[14px]">{nombreCliente(p)}</span>
        <b className="font-mono text-[14.5px] tabular-nums">{pesos(p.total)}</b>
      </span>
      <span className="flex w-full flex-wrap items-center gap-1.5">
        <span className={cn('rounded-pastilla px-2 py-0.5 text-[11.5px] font-bold', TONO_ESTADO[p.estado])}>{nombrePaso(p.estado, p)}</span>
        {p.canal === 'mayorista' && <span className="rounded-pastilla bg-texto px-2 py-0.5 text-[11.5px] font-semibold text-superficie">Mayorista</span>}
        <span className="text-[12.5px] text-texto-2">{ORIGEN[p.canal]} · {resumenPedido(p)}</span>
        <span className="flex-1" />
        <span className="text-[12px] text-texto-2">{haceTanto(p.creado_en)}</span>
      </span>
    </button>
  )
}

const Detalle = ({ g, alias, onVenta, onCambio }: { g: PedidoGuardado; alias: string | null; onVenta: () => void; onCambio: () => void }) => {
  const [p, setP] = useState(g.pedido)
  useEffect(() => setP(g.pedido), [g.pedido])
  const ed = useEdicion('punto-venta')
  const puedeVender = !('disabled' in ed)
  const [stock, setStock] = useState<Map<string, { stock: number | null }>>(new Map())
  const [comprobante, setComprobante] = useState(false)
  const [cancelar, setCancelar] = useState(false)
  const [reemplazar, setReemplazar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const negocio = useNegocioStore(s => s.datos.nombreNegocio)
  useEffect(() => { void stockDeProductos((p.pedidos_online_items ?? []).map(i => i.producto_uid)).then(setStock).catch(() => {}) }, [p.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const vendido = !!g.venta
  const otraCaja = !g.venta && !!p.venta_uid
  const cancelado = p.estado === 'cancelado'
  const cambiar = async (estado: EstadoPedido) => {
    if (estado === p.estado || ocupado) return
    setOcupado(true)
    try { setP(await cambiarEstadoPedido(p, estado)); onCambio() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cambiar el estado.') } finally { setOcupado(false) }
  }
  const siguiente = () => { const i = PASOS.indexOf(p.estado); if (i >= 0 && i < PASOS.length - 1) void cambiar(PASOS[i + 1]) }
  const pasarAVenta = async (forzar = false) => {
    if (otraCaja) { toast.error('Ya lo pasó a venta otra caja.'); return }
    const pos = usePosStore.getState()
    if (!forzar && pos.carrito.length && pos.pedido?.id !== p.id) { setReemplazar(true); return }
    try { await pos.cargarPedidoOnline(p); onVenta() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo pasar a venta.') }
  }
  const imprimir = async () => {
    const ok = await generarYAbrirPDF(<PDFPedidoOnline pedido={p} negocio={negocio || 'Pedido online'} />, `Pedido-${p.numero}.pdf`)
    if (!ok) toast.error('No se pudo armar la hoja del pedido.')
  }
  const devolver = async () => {
    if (!puede('devoluciones', 'editar')) { toast.error('Devolver un cobro de Mercado Pago necesita el permiso de Devoluciones.'); return }
    setOcupado(true)
    try { await devolverPagoMP(p); setP({ ...p, pago_estado: 'devuelto' }); onCambio(); toast.success('Listo: Mercado Pago le devuelve la plata al cliente.') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo devolver por Mercado Pago.') } finally { setOcupado(false) }
  }

  const tel = normalizarTelefono(p.cliente_whatsapp ? `+${p.cliente_whatsapp.replace(/\D/g, '')}` : null) ?? (p.cliente_whatsapp?.replace(/\D/g, '') || null)
  const promosTotal = (p.promos ?? []).reduce((t, x) => t + (Number(x.descuento) || 0), 0)
  const entregaDet = p.entrega === 'retiro'
    ? (p.reserva_hasta ? `Reservado hasta ${horaPedido(p.reserva_hasta).replace(/^Hoy /, 'hoy ').replace(/^Ayer /, 'ayer ')}` : 'Sin horario de reserva')
    : p.entrega === 'envio' ? (p.direccion ?? 'Sin dirección') : (p.direccion ?? 'Se coordina con el cliente')

  return (
    <div className="flex flex-col gap-4 rounded-[18px] border border-borde bg-superficie p-[22px]" data-ayuda="pedidos-detalle">
      <div className="flex items-start justify-between gap-3">
        <span className="flex flex-col gap-1">
          <span className="text-[13px] text-texto-2">{p.canal === 'mayorista' ? 'Catálogo mayorista' : ORIGEN[p.canal]} · {horaPedido(p.creado_en)}</span>
          <b className="text-[30px] font-semibold leading-none tracking-[-0.02em]">Pedido #{p.numero}</b>
        </span>
        <span className="flex flex-col items-end gap-1">
          <b className="font-mono text-[24px] tabular-nums">{pesos(p.total)}</b>
          <span className={cn('rounded-pastilla px-2.5 py-0.5 text-[12px] font-semibold', pagado(p) ? 'bg-ok-suave text-ok' : 'bg-alerta-suave text-alerta')}>{textoPago(p)}</span>
          {p.comprobante_path && (
            <button type="button" onClick={() => setComprobante(true)} className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-control border border-borde-fuerte bg-superficie px-3 text-[13px] font-semibold hover:bg-superficie-suave">
              <FileText size={14} aria-hidden="true" />Ver comprobante
            </button>
          )}
        </span>
      </div>

      {cancelado ? (
        <div className="rounded-[12px] bg-superficie-suave px-3.5 py-2.5 text-[13.5px] text-texto-2"><b className="text-texto">Cancelado</b>{p.motivo ? ` · ${p.motivo}` : ''}</div>
      ) : (
        <div className="flex gap-1.5" data-ayuda="pedidos-pasos">
          {PASOS.map((e, i) => {
            const actual = PASOS.indexOf(p.estado)
            const on = i === actual, hecho = i < actual
            return (
              <button key={e} type="button" aria-pressed={on} onClick={() => void cambiar(e)} disabled={!puedeVender || ocupado} title={ed.title}
                className={cn('inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-control border px-2.5 text-[13px] font-semibold disabled:cursor-not-allowed',
                  on ? 'border-texto bg-texto text-superficie' : hecho ? 'border-borde bg-fondo text-texto' : 'border-borde bg-superficie text-texto-3')}>
                {hecho && <span className="flex h-[18px] w-[18px] items-center justify-center rounded-pastilla bg-ok text-superficie"><Check size={12} strokeWidth={3} /></span>}
                {nombrePaso(e, p)}
              </button>
            )
          })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1 rounded-[12px] bg-fondo p-3.5">
          <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-texto-2">Cliente</span>
          <b className="text-[15px]">{nombreCliente(p)}</b>
          {p.mayoristas?.cuit && <span className="font-mono text-[13px] text-texto-2">CUIT {cuitConGuiones(p.mayoristas.cuit)}</span>}
          {p.mayoristas && p.cliente_nombre && <span className="text-[13px] text-texto-2">{p.cliente_nombre}</span>}
          {tel && <span className="text-[13.5px] text-texto-2">{tel.startsWith('549') ? mostrarTelefono(tel) : `+${tel}`}</span>}
          {tel && (
            <button type="button" onClick={() => void openUrl(`https://wa.me/${tel}`).catch(() => toast.error('No se pudo abrir WhatsApp.'))}
              className="mt-1.5 inline-flex h-[38px] w-fit items-center gap-1.5 rounded-control border border-borde-fuerte bg-superficie px-3.5 text-[13px] font-semibold hover:bg-superficie-suave">
              <MessageCircle size={14} aria-hidden="true" />Escribirle
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1 rounded-[12px] bg-fondo p-3.5">
          <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-texto-2">Entrega</span>
          <b className="text-[15px]">{textoEntrega(p)}</b>
          <span className="text-[13.5px] text-texto-2">{entregaDet}</span>
        </div>
      </div>

      <div className="overflow-hidden rounded-[12px] border border-borde">
        {(p.pedidos_online_items ?? []).map((i, k) => {
          const s = stock.get(i.producto_uid)?.stock ?? null
          const detalle = [i.variante, i.promo, ...(i.opciones ?? []).map(o => o.nombre)].filter(Boolean).join(' · ')
          return (
            <div key={k} className={cn('flex items-center gap-2.5 px-3.5 py-2.5', k > 0 && 'border-t border-borde')}>
              <span className="w-9 shrink-0 font-mono text-[14px] font-bold">{Number(i.cantidad).toLocaleString('es-AR')}×</span>
              <span className="flex min-w-0 flex-1 flex-col gap-px">
                <span className="text-[14px] font-medium">{i.nombre}</span>
                {detalle && <span className="text-[12px] text-texto-2">{detalle}</span>}
                {i.observacion && <span className="w-fit rounded-[6px] bg-alerta-suave px-1.5 text-[12px] text-alerta">{i.observacion}</span>}
              </span>
              {vendido ? <span className="rounded-pastilla bg-superficie-suave px-2 py-0.5 text-[11.5px] font-semibold text-texto-2">Descontado</span>
                : s !== null && (s <= 0
                  ? <span className="rounded-pastilla bg-error/10 px-2 py-0.5 text-[11.5px] font-semibold text-error">Sin stock</span>
                  : <span className="rounded-pastilla bg-superficie-suave px-2 py-0.5 text-[11.5px] font-semibold text-info">Quedan {s.toLocaleString('es-AR')}</span>)}
              <b className="w-[92px] text-right font-mono text-[14px] tabular-nums">{pesos(i.total)}</b>
            </div>
          )
        })}
      </div>

      <div className="flex flex-col gap-1 self-end text-[13.5px] sm:w-[280px]">
        <Linea t="Subtotal" v={pesos(p.subtotal)} />
        {(p.promos ?? []).map((x, k) => <Linea key={k} t={x.nombre} v={`− ${pesos(x.descuento)}`} />)}
        {p.cupon && <Linea t={`Cupón ${p.cupon}`} v={descuentoCupon(p) ? `− ${pesos(descuentoCupon(p))}` : 'Envío gratis'} />}
        {!p.promos?.length && !p.cupon && p.descuento > 0 && <Linea t="Descuentos" v={`− ${pesos(p.descuento - promosTotal)}`} />}
        {p.entrega === 'envio' && <Linea t="Envío" v={p.envio ? pesos(p.envio) : 'Gratis'} />}
        {p.iva > 0 && <Linea t="IVA" v={pesos(p.iva)} />}
        <div className="mt-1 flex justify-between border-t border-borde pt-1.5 font-semibold"><span>Total</span><span className="font-mono tabular-nums">{pesos(p.total)}</span></div>
      </div>

      {p.observaciones && <div className="rounded-[12px] bg-acento-suave px-3.5 py-3 text-[13.5px]"><b>Observaciones:</b> {p.observaciones}</div>}

      {g.venta && (
        <div className="flex items-center gap-2.5 rounded-[12px] border border-ok/30 bg-ok-suave px-3.5 py-3 text-[13.5px] text-ok">
          <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-pastilla bg-ok text-superficie"><Check size={14} strokeWidth={3} /></span>
          <span className="flex-1"><b>Venta #{g.venta.numero}</b> · descontó el stock y entró a {g.venta.caja ? `Caja ${g.venta.caja}` : 'la caja'} como {MEDIO[g.venta.forma] ?? g.venta.forma}.</span>
          <button type="button" onClick={() => useVentaEscaneadaStore.setState({ numero: g.venta!.numero })} className="font-semibold underline">Ver venta</button>
        </div>
      )}
      {otraCaja && <div className="rounded-[12px] bg-superficie-suave px-3.5 py-3 text-[13.5px] text-texto-2">Ya lo pasó a venta otra caja.</div>}

      <div className="flex items-center gap-2.5 border-t border-borde pt-4" data-ayuda="pedidos-botones">
        {!vendido && !otraCaja && !cancelado && (
          <Boton principal className="h-[46px] bg-acento px-5 text-[14.5px]" onClick={() => void pasarAVenta()} disabled={!puedeVender} title={ed.title}>Pasar a venta</Boton>
        )}
        {!cancelado && (
          <Boton className="h-[46px]" onClick={siguiente} disabled={!puedeVender || ocupado || p.estado === 'entregado'} title={ed.title}>{siguienteTxt(p)}</Boton>
        )}
        <Boton className="h-[46px]" onClick={() => void imprimir()}>Imprimir</Boton>
        <span className="flex-1" />
        {!cancelado && p.estado !== 'entregado' && (
          <button type="button" onClick={() => setCancelar(true)} disabled={!puedeVender} className="h-[46px] px-3 text-[13px] font-semibold text-error disabled:opacity-40">Cancelar pedido</button>
        )}
        {cancelado && p.pago === 'mp' && p.pago_estado === 'pagado' && !vendido && (
          <Boton onClick={() => void devolver()} disabled={ocupado}>Devolver el pago por Mercado Pago</Boton>
        )}
      </div>
      <span className="-mt-1.5 text-[12.5px] leading-[1.45] text-texto-2">
        {vendido || otraCaja ? 'El cliente ve en su link en qué paso está el pedido.'
          : 'Pasar a venta descuenta el stock, emite el comprobante y lo suma a la caja. Hasta entonces, el stock queda reservado.'}
      </span>

      {comprobante && <ModalComprobante pedido={p} alias={alias} onCerrar={() => setComprobante(false)} onCambio={n => { setP(n); onCambio() }} />}
      <DialogoCancelar abierto={cancelar} g={{ ...g, pedido: p }} onCerrar={() => setCancelar(false)} onListo={n => { setP(n); setCancelar(false); onCambio() }} />
      <Dialogo abierto={reemplazar} titulo="Hay una venta abierta" onCerrar={() => setReemplazar(false)}
        acciones={<>
          <Boton onClick={() => setReemplazar(false)}>Volver</Boton>
          <Boton principal onClick={() => { setReemplazar(false); void pasarAVenta(true) }}>Reemplazarla</Boton>
        </>}>
        <p className="pb-2 text-[13.5px] text-texto-2">El punto de venta tiene productos cargados. Si pasás el pedido, se reemplazan. Para no perderlos, dejá esa venta en espera (F8) y volvé.</p>
      </Dialogo>
    </div>
  )
}

const Linea = ({ t, v }: { t: string; v: string }) => (
  <div className="flex justify-between gap-3 text-texto-2"><span className="truncate">{t}</span><span className="font-mono tabular-nums text-texto">{v}</span></div>
)

/** Cancelar el pedido: el motivo (lo ve el cliente) y, si estaba pagado, la devolución. */
const DialogoCancelar = ({ abierto, g, onCerrar, onListo }: { abierto: boolean; g: PedidoGuardado; onCerrar: () => void; onListo: (p: PedidoOnline) => void }) => {
  const p = g.pedido
  const [motivo, setMotivo] = useState('')
  const [devolverMP, setDevolverMP] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const puedeDevolver = usePermiso('devoluciones') === 'editar'
  useEffect(() => { if (abierto) { setMotivo(''); setDevolverMP(true) } }, [abierto])
  const conMP = p.pago === 'mp' && p.pago_estado === 'pagado' && !!p.mp_payment_id && !g.venta
  const conTransferencia = p.pago === 'transferencia' && p.pago_estado === 'pagado' && !g.venta
  const confirmar = async () => {
    const ok = await autorizar({ accion: 'anular_venta', titulo: `Cancelar el pedido #${p.numero}`, resumen: [nombreCliente(p), formatearPesos(p.total)] })
    if (!ok) return
    setOcupado(true)
    try {
      let nuevo = await cambiarEstadoPedido(p, 'cancelado', motivo.trim() || undefined)
      if (conMP && devolverMP && puedeDevolver) {
        try { await devolverPagoMP(nuevo); nuevo = { ...nuevo, pago_estado: 'devuelto' }; toast.success('Pedido cancelado. Mercado Pago le devuelve la plata al cliente.') }
        catch (e) { toast.error(`El pedido se canceló, pero no se pudo devolver por Mercado Pago: ${e instanceof Error ? e.message : ''} Probá de nuevo con «Devolver el pago».`) }
      } else toast.success('Pedido cancelado. El cliente lo ve en su link.')
      onListo(nuevo)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cancelar el pedido.') } finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto={abierto} titulo={`Cancelar el pedido #${p.numero}`} onCerrar={onCerrar}
      acciones={<>
        <Boton onClick={onCerrar}>Volver</Boton>
        <Boton peligro onClick={() => void confirmar()} disabled={ocupado}>{ocupado ? 'Cancelando…' : 'Cancelar pedido'}</Boton>
      </>}>
      <div className="flex flex-col gap-3 pb-2 text-[13.5px]">
        <label className="flex flex-col gap-1.5 text-[12px] text-texto-2">Motivo (lo ve el cliente en su link)
          <input className={campo} value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={200} placeholder="Por ejemplo: nos quedamos sin stock" autoFocus />
        </label>
        {conMP && (
          <label className={cn('flex items-start gap-2', !puedeDevolver && 'opacity-50')}>
            <input type="checkbox" className="mt-0.5 accent-acento" checked={devolverMP && puedeDevolver} disabled={!puedeDevolver} onChange={e => setDevolverMP(e.target.checked)} />
            <span>Devolverle {pesos(p.total)} por Mercado Pago{!puedeDevolver && ' (necesita el permiso de Devoluciones)'}</span>
          </label>
        )}
        {conTransferencia && <span className="rounded-[12px] bg-alerta-suave px-3 py-2 text-alerta">Pagó por transferencia: la devolución la hacés vos desde tu banco.</span>}
        {g.venta && <span className="rounded-[12px] bg-alerta-suave px-3 py-2 text-alerta">Ya se pasó a venta (Venta #{g.venta.numero}). Si hay que devolver plata o mercadería, hacelo desde Devoluciones.</span>}
      </div>
    </Dialogo>
  )
}

/** «Avisame cuando llegue»: los pedidos agrupados por producto, con el stock de ahora. */
const Avisame = ({ grupos, onListo }: { grupos: GrupoAvisame[]; onListo: () => void }) => {
  const [abierto, setAbierto] = useState<GrupoAvisame | null>(null)
  if (!grupos.length) return <span className="text-[13px] text-texto-2">Nadie está esperando un producto.</span>
  return (
    <div className="flex flex-col gap-2" data-ayuda="pedidos-avisame">
      {grupos.map(g => (
        <div key={g.productoUid} className="flex items-center gap-3 rounded-[14px] border border-borde bg-superficie px-4 py-3.5">
          <span className="min-w-0 flex-1 text-[14px]">
            <b>{g.nombre}</b> · {g.pedidos.length} {g.pedidos.length === 1 ? 'persona espera' : 'personas esperan'} · stock ahora: {g.stock === null ? '—' : g.stock.toLocaleString('es-AR')}
          </span>
          {(g.stock ?? 0) > 0 && <Boton principal onClick={() => setAbierto(g)}><MessageCircle size={14} aria-hidden="true" />Avisar por WhatsApp</Boton>}
        </div>
      ))}
      {abierto && <DialogoAvisar grupo={abierto} onCerrar={() => setAbierto(null)} onListo={() => { setAbierto(null); onListo() }} />}
    </div>
  )
}

const DialogoAvisar = ({ grupo, onCerrar, onListo }: { grupo: GrupoAvisame; onCerrar: () => void; onListo: () => void }) => {
  const [texto, setTexto] = useState('')
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set())
  const [ocupado, setOcupado] = useState(false)
  const emails = grupo.pedidos.filter(a => esEmail(a.contacto))
  useEffect(() => {
    void (async () => {
      const [local, link] = await Promise.all([nombreDelLocal(), linkProductoCatalogo(grupo.productoUid)])
      setTexto(`Hola, ya llegó ${grupo.nombre} a ${local}.${link ? ` Lo ves acá: ${link}` : ''}`)
    })()
  }, [grupo])
  const copiarEmails = async () => {
    try { await navigator.clipboard.writeText(emails.map(a => a.contacto.trim()).join(', ')); toast.success(`${emails.length} email${emails.length === 1 ? '' : 's'} copiado${emails.length === 1 ? '' : 's'}: pegalos en tu correo.`) }
    catch { toast.error('No se pudieron copiar los emails.') }
  }
  const terminar = async () => {
    setOcupado(true)
    try { await marcarAvisados(grupo.pedidos.map(a => a.id)); toast.success('Listo: quedaron avisados.'); onListo() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo marcar como avisados.') } finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto titulo={`Avisar que llegó ${grupo.nombre}`} onCerrar={onCerrar} ancho="w-[520px]"
      acciones={<>
        <Boton onClick={onCerrar}>Después</Boton>
        <Boton principal onClick={() => void terminar()} disabled={ocupado}>Ya les avisé</Boton>
      </>}>
      <div className="flex flex-col gap-3 pb-2 text-[13.5px]">
        <span className="rounded-[12px] bg-fondo px-3 py-2 text-texto-2">{texto || '…'}</span>
        {grupo.pedidos.filter(a => !esEmail(a.contacto)).map(a => {
          const link = linkWhatsApp(a.contacto, texto)
          return (
            <div key={a.id} className="flex items-center justify-between gap-3">
              <span className="font-mono text-[13px]">{a.contacto}</span>
              {link ? (
                <Boton className="h-9" onClick={() => { void openUrl(link).catch(() => toast.error('No se pudo abrir WhatsApp.')); setAbiertos(s => new Set(s).add(a.id)) }}>
                  {abiertos.has(a.id) ? <><Check size={14} aria-hidden="true" />Abierto</> : 'Abrir WhatsApp'}
                </Boton>
              ) : <span className="text-[12px] text-texto-3">No es un WhatsApp válido</span>}
            </div>
          )
        })}
        {emails.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-borde pt-3">
            <span className="text-texto-2">{emails.length} por email</span>
            <Boton className="h-9" onClick={() => void copiarEmails()}>Copiar los emails</Boton>
          </div>
        )}
        <span className="text-[12px] text-texto-3">Abrí WhatsApp de a uno y mandá el mensaje. Al terminar, tocá «Ya les avisé».</span>
      </div>
    </Dialogo>
  )
}
