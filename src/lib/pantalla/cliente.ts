import { useEffect } from 'react'
import { create } from 'zustand'
import { emit, listen } from '@tauri-apps/api/event'
import { usePosStore } from '../../store/posStore'
import { useNegocioStore } from '../../store/negocioStore'
import { useTicketStore, ticketConfig } from '../ticket/config'
import { llevaResena } from '../ticket/contenido'
import { linkResenas } from '../ticket/resenas'
import { useMPStore } from '../mercadopago'
import { promocionesVigentes } from '../promociones'
import { etiquetaPromo } from '../promociones/motor'
import { permiteDecimales, UNIDAD_ABREVIADA } from '../../types/inventario'
import type { VentaPOS } from '../../types/pos'
import { usePantallaStore } from './monitores'
import { ESTADO_VACIO, EV_ESTADO, EV_PEDIR, type EstadoCliente, type Momento } from './tipos'

// Lo que ve el cliente (desde 3.3.0). La ventana del cajero arma el estado con el carrito del POS
// (nombre, cantidad, subtotal y promo: nunca costos ni datos de caja) y el momento del cobro, y lo
// manda por evento a las pantallas externas, que solo escuchan.
//
// El momento sale del carrito (vacío = reposo, con productos = escaneando) salvo que el cobro
// marque otro: QR (cobrando / procesando / rechazado), transferencia (esperando / recibida) o el
// "Gracias" del final, que dura 8 s o hasta que se escanea el primer producto de la venta nueva.

interface Marca {
  momento: Momento
  /** Centavos: el monto que se está cobrando (si no, el total de la venta). */
  total?: number
  qr?: EstadoCliente['qr']
  transferencia?: EstadoCliente['transferencia']
  medio?: string
  gracias?: EstadoCliente['gracias']
  /** El "Gracias" de una venta ya registrada: cede apenas entra un producto nuevo. */
  final?: boolean
  /** Vence sola (ms). */
  hasta?: number
}

const GRACIAS_MS = 8000
const SEGURIDAD_MS = 20_000

interface ClienteStore {
  marca: Marca | null
  /** El último estado armado (para la vista previa de la configuración). */
  ultimo: EstadoCliente
  poner: (m: Marca) => void
  /** Saca la marca si es de alguno de estos momentos (y no es el "Gracias" final). */
  quitar: (momentos: Momento[]) => void
}

export const useClienteStore = create<ClienteStore>((set, get) => ({
  marca: null,
  ultimo: ESTADO_VACIO,
  poner: (m) => set({ marca: m }),
  quitar: (momentos) => {
    const m = get().marca
    if (m && !m.final && momentos.includes(m.momento)) set({ marca: null })
  },
}))

// Promociones vigentes para el reposo (se refrescan cada 5 minutos).
let vigentes: EstadoCliente['promosVigentes'] = []
async function cargarVigentes() {
  try { vigentes = (await promocionesVigentes()).map(p => ({ nombre: p.nombre, etiqueta: etiquetaPromo(p) })) } catch { /* sin promos */ }
}

const textoCantidad = (cantidad: number, unidad: Parameters<typeof permiteDecimales>[0]) => {
  const n = cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })
  return permiteDecimales(unidad) ? `${n} ${UNIDAD_ABREVIADA[unidad]}` : `× ${n}`
}

export function armarEstado(): EstadoCliente {
  const pos = usePosStore.getState()
  const neg = useNegocioStore.getState().datos
  const mp = useMPStore.getState().cuenta
  const items = pos.carrito.map(i => ({ nombre: i.nombre, cantidad: textoCantidad(i.cantidad, i.unidadMedida), subtotal: i.subtotal, promo: i.promo?.etiqueta ?? null }))
  const medio = pos.carrito.length ? pos.calcularPromoMedio() : null
  const promosVenta = [...new Set([
    ...pos.carrito.filter(i => i.promo).map(i => `${i.promo!.etiqueta} · ${i.nombre}`),
    ...(medio ? [`${medio.etiqueta} · ${medio.nombre}`] : []),
  ])]
  let m = useClienteStore.getState().marca
  if (m && ((m.hasta && Date.now() > m.hasta) || (m.final && items.length > 0))) m = null
  const momento: Momento = m?.momento ?? (items.length ? 'escaneando' : 'reposo')
  return {
    momento, items,
    total: m?.total ?? (items.length ? pos.calcularTotal() : 0),
    ahorro: items.length ? pos.calcularAhorroPromos() + (medio?.ahorro ?? 0) : 0,
    promosVenta,
    qr: m?.qr ?? null, transferencia: m?.transferencia ?? null, medio: m?.medio ?? null, gracias: m?.gracias ?? null,
    negocio: {
      nombre: neg.nombreNegocio, logo: neg.logo, mensaje: useTicketStore.getState().config.mensajeDia,
      aceptamos: `Aceptamos efectivo, tarjetas, transferencias${mp.conectada ? ' y QR de cualquier banco' : ''}`,
    },
    promosVigentes: vigentes,
  }
}

const hayPantallas = () => Object.values(usePantallaStore.getState().config.monitores).some(o => o.uso !== 'off')

let pendiente: ReturnType<typeof setTimeout> | null = null
let vence: ReturnType<typeof setTimeout> | null = null
/** Arma y manda el estado (agrupa los cambios seguidos en uno). */
function avisar(inmediato = false) {
  if (pendiente) clearTimeout(pendiente)
  pendiente = setTimeout(() => {
    pendiente = null
    const e = armarEstado()
    useClienteStore.setState({ ultimo: e })
    if (hayPantallas()) void emit(EV_ESTADO, e).catch(() => {})
    // Si la marca vence sola, vuelve a mandar el estado en ese momento.
    if (vence) clearTimeout(vence)
    const h = useClienteStore.getState().marca?.hasta
    if (h && h > Date.now()) vence = setTimeout(() => avisar(true), h - Date.now() + 20)
  }, inmediato ? 0 : 60)
}

/** En la ventana del cajero (Layout): manda el estado a las pantallas externas. */
export function usePantallaCliente(activo: boolean) {
  useEffect(() => {
    if (!activo) return
    if (!useTicketStore.getState().cargado) void useTicketStore.getState().cargar().catch(() => {})
    void cargarVigentes().then(() => avisar())
    const t = setInterval(() => { void cargarVigentes().then(() => avisar()) }, 5 * 60_000)
    const subs = [
      usePosStore.subscribe(() => avisar()),
      useClienteStore.subscribe((s, a) => { if (s.marca !== a.marca) avisar() }),
      useNegocioStore.subscribe(() => avisar()),
      useTicketStore.subscribe(() => avisar()),
      useMPStore.subscribe(() => avisar()),
      usePantallaStore.subscribe((s, a) => { if (s.config !== a.config) avisar() }),
    ]
    // Una pantalla que recién abre (o se reconectó) pide el estado actual.
    const pedido = listen(EV_PEDIR, () => avisar(true))
    avisar()
    return () => { clearInterval(t); subs.forEach(f => f()); void pedido.then(f => f()) }
  }, [activo])
}

/** Venta registrada: "Gracias" (o "Recibimos tu transferencia") con vuelto, cupón y reseña. */
export function mostrarGracias(venta: VentaPOS, vuelto: number) {
  const { marca, poner } = useClienteStore.getState()
  const momento: Momento = marca?.momento === 'transferencia-recibida' ? 'transferencia-recibida' : 'gracias'
  const total = venta.cobrado ?? venta.totalFinal
  const base = { momento, total, final: true, hasta: Date.now() + GRACIAS_MS }
  poner({ ...base, gracias: { vuelto, cuponPct: null, resena: null } })
  void ticketConfig().then(cfg => {
    const link = useNegocioStore.getState().datos.linkResenas ?? ''
    const resena = llevaResena(cfg, { linkResenas: link }, venta.numero) ? linkResenas(link) : null
    // Solo si sigue siendo el "Gracias" de esta venta.
    if (useClienteStore.getState().marca?.final) poner({ ...base, gracias: { vuelto, cuponPct: cfg.cupon ? cfg.cuponPct : null, resena } })
  }).catch(() => {})
}

/** Marca de un cobro en curso que no se puede quedar pegada si algo falla (vence a los 20 s). */
export const conSeguridad = (m: Marca): Marca => ({ ...m, hasta: Date.now() + SEGURIDAD_MS })
