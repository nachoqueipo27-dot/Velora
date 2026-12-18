import { conCaja } from '../lib/numeracion'
import { nombreConNota } from '../lib/pos'
import { create } from 'zustand'
import { sincronizarPronto } from '../sync/motor'
import { getDb } from '../db'
import { verificarClaveEmpleado } from '../db/claves'
import { useSessionStore } from './sessionStore'
import { useInventarioStore } from './inventarioStore'
import { permiteDecimales } from '../types/inventario'
import { ETIQUETA_FORMA } from '../types/pos'
import type { CreditoCambio, DestinoExcedente, FormaPago, FormaVenta, ItemCarrito, MesaEnVenta, PagoVenta, PedidoEnVenta, TurnoEnVenta, VentaPOS } from '../types/pos'
import type { Turno } from '../lib/agenda/turnos'
import type { Producto } from '../types/inventario'
import { aCentavos, aPesos, aplicarPorcentaje, porCantidad } from '../lib/dinero'
import { exigirEditar } from '../lib/permisos'
import { descontarDeLotes } from '../lib/lotes'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlMovimientoDeCobro, sqlMovimientoDeReintegro, textoSql } from '../lib/finanzas/sql'
import { saldoDeCliente, sqlMovimientoSaldo } from '../lib/saldoClientes'
import { estadoDeCambio, sqlUsarCambio } from '../lib/cambiosPendientes'
import { crearCupon, validarCupon } from '../lib/cupones'
import { ticketConfig } from '../lib/ticket/config'
import { promoMedioPago, promosDelCarrito, usePromosStore, type PromoAplicada } from '../lib/promociones'
import { sqlInsertarMovimiento, sqlMovimientoStock } from '../sync/stock'
import { proximoNumero } from '../lib/numeracion'
import { insumosDeServicio } from '../lib/agenda/servicios'
import { toast } from './toastStore'
import { condicionesDeVenta, diferidoPorUnidad, sesionDisponible, sqlSesion, sqlVentaPaquetes } from '../lib/agenda/paquetes'
import { exigirCobrarAca } from '../lib/agenda/localTurnos'
import { ahorroPremio, asignarPremios, comisionConPremio, datosFidelidad, ofertasDe, sqlFidelidadDeVenta, usarPremio, type DatosFidelidad, type LineaCobro } from '../lib/fidelidad/cobro'
import { despuesDeVenta } from '../lib/fidelidad/procesos'
import { useAlcanceStore } from '../lib/alcance'
import { listaDeCliente, useListasPrecio } from '../lib/listasPrecio'
import { usePresupuestosStore } from './presupuestosStore'
import { carritoDePedido, type ProductoParaPedido } from '../lib/catalogo/pedidoVenta'
import type { PedidoOnline } from '../lib/catalogo/catalogoOnline'

interface PosStore {
  carrito: ItemCarrito[]
  descuentoGlobal: number
  tipoDescuentoGlobal: 'porcentaje' | 'monto'
  formaPago: FormaPago
  /** 4.0.4: la transferencia va a la cuenta de otro banco (Configuración → Formas de cobro), confirmada a mano. */
  transferenciaBanco: boolean
  empleadoPOS: { id: number; nombre: string } | null
  procesando: boolean
  errorPIN: string | null
  // productoId del ítem cuyo input de cantidad debe recibir foco — lo dispara
  // agregarProducto() al re-tocar un producto fraccionable ya en el carrito;
  // ItemCarrito.tsx lo consume y lo limpia después de enfocar.
  itemEnEdicion: number | null
  /** Cliente de la venta (opcional). Con saldo a favor, se puede usar para pagar. */
  cliente: { id: number; nombre: string } | null
  /** Saldo a favor que tiene el cliente elegido (centavos). */
  saldoCliente: number
  /** Saldo a favor que se usa en esta venta (centavos; se recorta a lo que falta pagar). */
  saldoUsado: number
  /** Crédito de una devolución "Cambio por otro producto" (guardado en cambios_pendientes). */
  credito: CreditoCambio | null
  /** Cupón de un ticket anterior aplicado como descuento de la venta (desde 2.8.0). */
  cupon: { codigo: string; pct: number } | null
  /** 39b: el turno que se cobra (servicios, cliente, profesional y la seña ya pagada). */
  turno: TurnoEnVenta | null
  /** Carga el turno en la venta: sus servicios con el profesional, el cliente y la seña. */
  cargarTurno: (t: Turno) => Promise<void>
  quitarTurno: () => void
  /** 52: el pedido online que se pasa a venta (lo ya pagado se descuenta y entra a la caja con la venta). */
  pedido: PedidoEnVenta | null
  /** 52: carga el pedido online: sus productos con el precio del pedido, el descuento, el envío y el cliente. */
  cargarPedidoOnline: (p: PedidoOnline) => Promise<void>
  quitarPedido: () => void
  /** 52: crea el cliente con los datos del pedido (nombre, WhatsApp, documento) y lo pone en la venta. */
  crearClientePedido: () => Promise<void>
  /** 52: lo que el cliente ya pagó del pedido (hasta lo que queda después del crédito y la seña). 55: o la mesa con Mercado Pago. */
  calcularPagadoPedido: () => number
  /** 55: la mesa de la carta que se cobra (lo pagado desde el celular se descuenta; las propinas van aparte). */
  mesa: MesaEnVenta | null
  /** 55: carga la mesa: lo que pidió (sin rondas rechazadas ni platos en 0), lo ya pagado y las propinas. */
  cargarMesaCarta: (sesionId: string) => Promise<void>
  quitarMesa: () => void
  /** El profesional de un servicio del carrito (venta sin turno: para que cuente la comisión). */
  setProfesionalItem: (productoId: number, empleadoId: number | null) => void
  /** Seña del turno que se descuenta (hasta lo que queda después del crédito). */
  calcularSena: () => number
  /** 39c: usar (o no) la sesión del paquete del cliente para ese servicio. */
  setUsarSesion: (productoId: number, usar: boolean) => void
  /** 39c: busca si el cliente tiene en un paquete los servicios del carrito. */
  ofrecerSesiones: () => Promise<void>
  /** 39c: lo que queda en la cuenta corriente por paquetes en mitad y mitad o a cuenta. */
  calcularDiferido: () => number
  /** 42c: premios de la clienta elegida y los que se usan en esta venta (programas, en orden). */
  fidelidad: { datos: DatosFidelidad; usados: number[] } | null
  /** 42c: usar un premio (si no se suma con otros, los saca) o dejar de usarlo. */
  usarPremioFidelidad: (programaId: number) => void
  quitarPremioFidelidad: (programaId: number) => void

  // ── 42e: la pantalla nueva del punto de venta ──
  /** La línea abierta de la venta (productoId). Una sola a la vez; la última agregada queda abierta. */
  abierto: number | null
  setAbierto: (productoId: number | null) => void
  /** El último agregado, para el aviso "Agregado: X · cantidad" con Deshacer. */
  ultimoAgregado: { productoId: number; texto: string; antes: ItemCarrito[]; n: number } | null
  deshacerAgregado: () => void
  cerrarAgregado: () => void
  /** Comprobante elegido en la venta: un tipo de ARCA, el ticket o un presupuesto. null = el de siempre (según Facturación). */
  comprobante: number | 'ticket' | 'presupuesto' | null
  setComprobante: (c: number | 'ticket' | 'presupuesto' | null) => void
  /** "Paga con: Varios medios": el cobro reparte el total entre efectivo, transferencia y tarjeta. */
  variosMedios: boolean
  setVariosMedios: (v: boolean) => void
  /** Vendedor "Sin vendedor": la venta queda sin vendedor (el cobro sigue a nombre de quien atiende). */
  sinVendedor: boolean
  setSinVendedor: (v: boolean) => void
  /** % de descuento ya autorizado con PIN en esta venta (al cobrar no se vuelve a pedir hasta ese %). */
  pctAutorizado: number
  setPctAutorizado: (pct: number) => void
  /** Nota de una línea. */
  setNotaItem: (productoId: number, nota: string) => void
  /** 42e: comprobante "Presupuesto": guarda un presupuesto con los mismos productos (no cobra) y vacía la venta. Devuelve su id. */
  guardarComoPresupuesto: () => Promise<number>
  /** 42e: la lista de precios de la venta (null = Minorista, el precio de siempre). */
  listaId: number | null
  /** Cambia la lista: recalcula los precios que no se cambiaron a mano. */
  setLista: (listaId: number | null) => void

  agregarProducto: (productoId: number, tipoItem: Producto['tipo']) => Promise<void>
  /** Escaneo: suma `cantidad` (un pack suma sus unidades; kg/metros con decimales). */
  sumarProducto: (producto: Producto, cantidad: number) => void
  /** Etiqueta de balanza (3.5.0): suma el peso y, si la etiqueta trae precio, su importe exacto. */
  sumarEtiqueta: (producto: Producto, cantidad: number, importe: number | null) => void
  /** "Producto X": código desconocido vendido sin dar de alta. No descuenta stock. */
  agregarLibre: (datos: { descripcion: string; precio: number; codigo: string }) => void
  quitarProducto: (productoId: number) => void
  actualizarCantidad: (productoId: number, cantidad: number) => void
  limpiarItemEnEdicion: () => void
  actualizarDescuentoItem: (productoId: number, descuento: number) => void
  /** Precio de un ítem solo para esta venta (centavos); el inventario no cambia. Antes, `autorizar`. */
  cambiarPrecioItem: (productoId: number, precio: number) => void
  setDescuentoGlobal: (descuento: number, tipo: 'porcentaje' | 'monto') => void
  /** `banco`: «Transferencia a <banco>» (la segunda opción de transferencia). */
  setFormaPago: (forma: FormaPago, banco?: boolean) => void
  setEmpleadoPOS: (empleado: { id: number; nombre: string } | null) => void
  limpiarCarrito: () => void
  setCliente: (cliente: { id: number; nombre: string } | null) => Promise<void>
  setSaldoUsado: (centavos: number) => void
  setCredito: (credito: CreditoCambio | null) => void
  /** Vuelve a aplicar las promociones (al cargarlas o al retomar una venta). */
  recalcularPromos: () => void
  /** Promo por medio de pago que corresponde al medio elegido, con su ahorro. */
  calcularPromoMedio: () => PromoAplicada | null
  /** Lo que ahorran las promociones automáticas en esta venta (productos + medio de pago). */
  calcularAhorroPromos: () => number
  /** Escaneo de un cupón: lo valida y pone su % como descuento de la venta. Devuelve un mensaje si no se pudo. */
  aplicarCupon: (codigo: string) => Promise<string | null>
  quitarCupon: () => void

  calcularSubtotal: () => number
  calcularDescuentoGlobal: () => number
  calcularTotal: () => number
  /** Crédito del cambio que se aplica a esta venta (hasta el total). */
  calcularCredito: () => number
  /** Saldo a favor aplicado (hasta lo que queda después del crédito). */
  calcularSaldo: () => number
  /** Lo que se cobra de verdad: total − crédito − saldo. */
  calcularACobrar: () => number
  /** Crédito del cambio que sobra (el nuevo producto cuesta menos). */
  calcularExcedente: () => number

  /** Con excedente de crédito hay que decir qué se hace con la diferencia. Lanza Error con mensaje. */
  /** recibido: efectivo que entregó el cliente (vuelto del ticket); series: n.º de serie por producto (garantía). */
  /** pagos: cómo se cobró (Mercado Pago, o la diferencia de otra forma). Sin pagos, todo con la forma elegida. */
  confirmarVenta: (opciones?: { excedente?: DestinoExcedente; recibido?: number | null; series?: Record<number, string>; pagos?: PagoVenta[] }) => Promise<VentaPOS | null>
  verificarPIN: (pin: string) => Promise<boolean>
}

// El "Desc" de cada item sigue el mismo tipo (%/$) que el descuento global del carrito.
// En el carrito, descuentoItem y descuentoGlobal guardan el número tal como lo tipeó el
// cajero (% o pesos según el tipo), así cambiar el tipo no lo reinterpreta en centavos.
// Precios y subtotales: centavos.
const descuentoEnCentavos = (bruto: number, valor: number, tipo: 'porcentaje' | 'monto') =>
  tipo === 'porcentaje' ? aplicarPorcentaje(bruto, valor || 0) : aCentavos(valor || 0)

// El ahorro de la promoción automática (si hay) también se resta del subtotal del ítem; un
// descuento manual se puede sumar encima.
const netoSinPremio = (
  it: { precioUnitario: number; cantidad: number; descuentoItem: number; promo?: { ahorro: number } | null; importeFijo?: number | null },
  tipo: 'porcentaje' | 'monto',
) => {
  // 39c: el servicio que sale de una sesión del paquete no se cobra.
  if ((it as { sesion?: { usar: boolean } | null }).sesion?.usar) return 0
  const bruto = it.importeFijo ?? porCantidad(it.precioUnitario, it.cantidad)
  return Math.max(0, bruto - descuentoEnCentavos(bruto, it.descuentoItem, tipo) - (it.promo?.ahorro ?? 0))
}
// 42c: el premio de fidelidad (bonificación de la línea) va después de todo lo demás.
const subtotalItem = (it: Parameters<typeof netoSinPremio>[0] & { premio?: ItemCarrito['premio'] }, tipo: 'porcentaje' | 'monto') => {
  const neto = netoSinPremio(it, tipo)
  return neto - ahorroPremio(neto, it.premio)
}

/** 42c: las líneas del carrito con su importe antes del premio (para calcular los premios). */
export const lineasCobro = (items: ItemCarrito[], tipo: 'porcentaje' | 'monto'): LineaCobro[] =>
  items.filter(i => i.tipoItem !== 'libre').map(i => ({ productoId: i.productoId, tipoItem: i.tipoItem, nombre: i.nombre, neto: netoSinPremio(i, tipo) }))

/**
 * 39d: lo que se cobra de verdad por unidad de un ítem: su subtotal (con su descuento y la promoción
 * del producto) con el descuento de toda la venta prorrateado (descuento general, cupón y promoción
 * del medio de pago). Es el precio que queda en el paquete del cliente (y el valor de cada sesión).
 */
function precioCobradoPorUnidad(i: ItemCarrito, s: { calcularSubtotal: () => number; calcularTotal: () => number }): number {
  const sub = s.calcularSubtotal()
  const cobrado = sub > 0 ? Math.round((i.subtotal * s.calcularTotal()) / sub) : i.subtotal
  return Math.round(cobrado / Math.max(1, Math.round(i.cantidad)))
}

/** "9,5 kg" o "2": la cantidad que se agregó, para el aviso. */
export const textoCantidad = (cantidad: number, unidad: ItemCarrito['unidadMedida']) =>
  permiteDecimales(unidad) ? `${cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })} ${unidad === 'kilogramo' ? 'kg' : unidad === 'metro' ? 'm' : unidad === 'litro' ? 'L' : ''}`.trim() : String(cantidad)

/** Recalcula subtotales y promociones automáticas (la mejor por producto, sin acumular). */
const recomputar = (items: ItemCarrito[], tipo: 'porcentaje' | 'monto'): ItemCarrito[] => {
  const promos = usePromosStore.getState().promos
  let mapa = new Map<number, PromoAplicada>()
  if (promos.length) {
    const productos = useInventarioStore.getState().productos
    mapa = promosDelCarrito(items.filter(i => i.tipoItem !== 'libre').map(i => ({
      productoId: i.productoId, cantidad: i.cantidad, precioUnitario: i.precioUnitario,
      categoriaId: productos.find(p => p.id === i.productoId)?.categoriaId ?? null,
    })), promos)
  }
  // 52: las líneas de un pedido online van con el precio que vio el cliente (sin promos ni premios de Velora).
  const conPromo = items.map(i => ({ ...i, promo: i.tipoItem === 'libre' || i.fijo ? null : mapa.get(i.productoId) ?? null }))
  // 42c: premios de fidelidad de la clienta elegida (los que se eligieron, si siguen valiendo).
  const fid = usePosStore.getState().fidelidad
  const premios = fid ? asignarPremios(ofertasDe(fid.datos, lineasCobro(conPromo, tipo)), fid.usados) : new Map()
  return conPromo.map(i => {
    const p = i.fijo ? null : premios.get(i.productoId)
    const premio = p ? { ...p, ahorro: ahorroPremio(netoSinPremio(i, tipo), p) } : null
    return { ...i, premio, subtotal: subtotalItem({ ...i, premio }, tipo) }
  })
}

// El movimiento primero y después el stock (sync/stock): con 1 PC no baja de 0, como siempre; con
// multi-local sale de los movimientos de este local y puede quedar negativo (no se bloquea la venta).
async function descontarStock(db: Awaited<ReturnType<typeof getDb>>, productoId: number, tipoItem: string, cantidad: number, numero: number, now: string) {
  // Servicio (39b): no tiene stock; descuenta sus insumos ("Consumo de servicio"), en el local de
  // esta PC. Si falta, avisa pero no frena el cobro.
  // Paquete (39c): no lleva stock (las sesiones se usan en los turnos).
  if (tipoItem === 'paquete') return
  if (tipoItem === 'servicio') { await consumirInsumos(db, productoId, cantidad, `Consumo de servicio · Venta POS #${conCaja(numero, 3)}`, now); return }
  const motivo = `Venta POS #${conCaja(numero, 3)}`
  const salidas: { id: number; cantidad: number }[] = tipoItem === 'conjunto'
    ? (await db.select<any[]>('SELECT componente_id, cantidad FROM conjunto_componentes WHERE conjunto_id = ?', [productoId]))
        .map(c => ({ id: c.componente_id, cantidad: c.cantidad * cantidad }))
    : [{ id: productoId, cantidad }]
  for (const s of salidas) {
    // Productos por lote: sale del que vence primero (sin preguntar al cajero).
    const lote = await descontarDeLotes(db, s.id, s.cantidad)
    // 61: un plato que no controla stock queda anotado (para la rotación), sin descontar nada.
    const [p] = await db.select<{ controla_stock: number | null }[]>('SELECT controla_stock FROM productos WHERE id = ?', [s.id])
    if (p?.controla_stock === 0) {
      await ejecutarScript(db, [sqlInsertarMovimiento({ productoId: entero(s.id, 'producto'), tipo: 'salida', cantidad: s.cantidad, motivo, ahora: now }, { suma: 0 })])
      continue
    }
    await ejecutarScript(db, sqlMovimientoStock({ productoId: entero(s.id, 'producto'), tipo: 'salida', cantidad: s.cantidad, motivo, lote: textoSql(lote), ahora: now }, { resta: s.cantidad }))
  }
}

/**
 * Comisión de cada servicio del carrito (39b), calculada al cobrar: la propia del servicio para
 * ese profesional (% o monto fijo por unidad) o, si no tiene, el % general del profesional.
 */
async function comisionesDe(carrito: ItemCarrito[]): Promise<Map<number, number>> {
  const res = new Map<number, number>()
  const servicios = carrito.filter(i => i.tipoItem === 'servicio' && i.empleadoId)
  if (!servicios.length) return res
  const db = await getDb()
  for (const it of servicios) {
    const [sp] = await db.select<{ comision_tipo: string; comision_valor: number }[]>(
      'SELECT comision_tipo, comision_valor FROM servicio_profesionales WHERE servicio_id = ? AND empleado_id = ?', [it.productoId, it.empleadoId])
    const [e] = await db.select<{ comision_pct: number | null }[]>('SELECT comision_pct FROM empleados WHERE id = ?', [it.empleadoId])
    // 39c: con una sesión de paquete, sobre el valor de la sesión (el del paquete, ese día).
    const base = it.sesion?.usar ? it.sesion.valorSesion * it.cantidad : it.subtotal
    const normal = (b: number) => sp?.comision_tipo === 'fijo' ? Math.round(sp.comision_valor * it.cantidad)
      : sp?.comision_tipo === 'pct' ? Math.round((b * sp.comision_valor) / 100)
      : e?.comision_pct ? Math.round((b * e.comision_pct) / 100) : 0
    // 42c: con un premio, según el premio (completa o mitad: sobre el precio de lista; nada; monto fijo).
    const c = it.premio && !it.sesion?.usar
      ? comisionConPremio(it.premio, it.importeFijo ?? porCantidad(it.precioUnitario, it.cantidad), it.cantidad, normal)
      : normal(base)
    res.set(it.productoId, Math.max(0, c))
  }
  return res
}

/** 42c: carga los premios de la clienta; el nivel se aplica solo y, si el turno es "el gratis", su premio. */
async function cargarFidelidad(clienteId: number): Promise<void> {
  const s = usePosStore
  try {
    const datos = await datosFidelidad(clienteId, useAlcanceStore.getState().info?.localId ?? null)
    if (s.getState().cliente?.id !== clienteId) return
    const ofertas = ofertasDe(datos, lineasCobro(s.getState().carrito, s.getState().tipoDescuentoGlobal))
    let usados = ofertas.filter(o => o.automatico).map(o => o.programaId)
    const delTurno = s.getState().turno?.premioProgramaId
    if (delTurno && ofertas.some(o => o.programaId === delTurno && o.listo)) usados = usarPremio(ofertas, usados, delTurno)
    s.setState({ fidelidad: { datos, usados } })
    s.setState({ carrito: recomputar(s.getState().carrito, s.getState().tipoDescuentoGlobal) })
  } catch (e) { console.error('fidelidad de la clienta', e) }
}

/** Insumos de un servicio vendido: un movimiento de salida por insumo. Avisa si alguno quedó sin stock. */
export async function consumirInsumos(db: Awaited<ReturnType<typeof getDb>>, servicioId: number, cantidad: number, motivo: string, now: string): Promise<void> {
  const faltan: string[] = []
  for (const i of await insumosDeServicio(servicioId, cantidad)) {
    const lote = await descontarDeLotes(db, i.productoId, i.cantidad)
    await ejecutarScript(db, sqlMovimientoStock({ productoId: entero(i.productoId, 'insumo'), tipo: 'salida', cantidad: i.cantidad, motivo, lote: textoSql(lote), ahora: now }, { resta: i.cantidad }))
    const [p] = await db.select<{ nombre: string; stock: number }[]>('SELECT nombre, stock FROM productos WHERE id = ?', [i.productoId])
    if (p && p.stock < 0) faltan.push(p.nombre)
  }
  if (faltan.length) toast.info(`Sin stock suficiente de ${faltan.join(', ')}: el insumo se descontó igual. Revisá el inventario.`)
}

/** 42e: el precio de un producto en la lista de precios de la venta. */
const precioVenta = (p: Producto) => useListasPrecio.getState().precio(p.precio, p.id, usePosStore.getState().listaId)

/** 42e: el aviso "Agregado: X · cantidad" (con Deshacer). La línea entra plegada: se abre tocándola. */
function anotarAgregado(productoId: number, nombre: string, cantidad: string, antes: ItemCarrito[]) {
  const u = usePosStore.getState().ultimoAgregado
  usePosStore.setState({ ultimoAgregado: { productoId, texto: `${nombre} · ${cantidad}`, antes, n: (u?.n ?? 0) + 1 } })
}
/** Corre `f` después del set de la función que llama (sumarProducto y sumarEtiqueta ponen el carrito al final). */
const anotarDespues = (f: () => void) => queueMicrotask(f)

export const usePosStore = create<PosStore>((set, get) => ({
  carrito: [],
  descuentoGlobal: 0,
  tipoDescuentoGlobal: 'porcentaje',
  formaPago: 'efectivo',
  transferenciaBanco: false,
  empleadoPOS: null,
  procesando: false,
  errorPIN: null,
  itemEnEdicion: null,
  cliente: null,
  saldoCliente: 0,
  saldoUsado: 0,
  credito: null,
  cupon: null,
  turno: null,
  pedido: null,
  mesa: null,
  fidelidad: null,
  abierto: null,
  ultimoAgregado: null,
  comprobante: null,
  variosMedios: false,
  sinVendedor: false,
  pctAutorizado: 0,
  listaId: null,

  guardarComoPresupuesto: async () => {
    const s = get()
    if (!s.cliente) throw new Error('Elegí el cliente: el presupuesto queda a su nombre.')
    const items = s.carrito.filter(i => i.tipoItem !== 'libre')
    if (!items.length) throw new Error('Los productos que no están en el inventario (Producto X) no van en un presupuesto.')
    const enCentavos = s.tipoDescuentoGlobal === 'monto'
    const id = await usePresupuestosStore.getState().crearPresupuesto({
      clienteId: s.cliente.id, descripcion: 'Desde el punto de venta', vigenciaDias: 15,
      descuento: enCentavos ? aCentavos(s.descuentoGlobal) : s.descuentoGlobal, tipoDescuento: s.tipoDescuentoGlobal,
      items: items.map(i => ({ productoId: i.productoId, tipoItem: i.tipoItem as 'simple', nombre: i.nota ? `${i.nombre} — ${i.nota}` : i.nombre, cantidad: i.cantidad,
        precioUnitario: i.precioUnitario, descuentoItem: enCentavos ? aCentavos(i.descuentoItem) : i.descuentoItem })),
    })
    get().limpiarCarrito()
    set({ comprobante: null })
    return id
  },

  setLista: (listaId) => {
    const productos = useInventarioStore.getState().productos
    const precio = useListasPrecio.getState().precio
    set({
      listaId,
      carrito: recomputar(get().carrito.map(i => {
        if (i.tipoItem === 'libre' || i.precioManual || i.importeFijo != null) return i
        const p = productos.find(x => x.id === i.productoId)
        return p ? { ...i, precioUnitario: precio(p.precio, p.id, listaId) } : i
      }), get().tipoDescuentoGlobal),
    })
  },

  setAbierto: (productoId) => set({ abierto: productoId }),
  deshacerAgregado: () => {
    const u = get().ultimoAgregado
    if (!u) return
    set({ carrito: recomputar(u.antes, get().tipoDescuentoGlobal), ultimoAgregado: null, abierto: null })
  },
  cerrarAgregado: () => set({ ultimoAgregado: null }),
  setComprobante: (c) => set({ comprobante: c }),
  setVariosMedios: (v) => set({ variosMedios: v }),
  setSinVendedor: (v) => set({ sinVendedor: v }),
  setPctAutorizado: (pct) => set({ pctAutorizado: Math.max(get().pctAutorizado, pct) }),
  setNotaItem: (productoId, nota) => set({ carrito: get().carrito.map(i => (i.productoId === productoId ? { ...i, nota: nota.trim() || null } : i)) }),

  usarPremioFidelidad: (programaId) => {
    const fid = get().fidelidad
    if (!fid) return
    const ofertas = ofertasDe(fid.datos, lineasCobro(get().carrito, get().tipoDescuentoGlobal))
    set({ fidelidad: { ...fid, usados: usarPremio(ofertas, fid.usados, programaId) } })
    set({ carrito: recomputar(get().carrito, get().tipoDescuentoGlobal) })
  },
  quitarPremioFidelidad: (programaId) => {
    const fid = get().fidelidad
    if (!fid) return
    set({ fidelidad: { ...fid, usados: fid.usados.filter(id => id !== programaId) } })
    set({ carrito: recomputar(get().carrito, get().tipoDescuentoGlobal) })
  },

  cargarTurno: async (t) => {
    // 39d: el turno de otro local se cobra en una caja de ese local (la venta es de esa caja).
    await exigirCobrarAca(t)
    const items: ItemCarrito[] = t.servicios
      .filter(s => (s.servicioId ?? 0) > 0)
      .map(s => ({
        productoId: s.servicioId!, tipoItem: 'servicio' as const, nombre: s.nombre, precioUnitario: s.precio, cantidad: 1,
        descuentoItem: 0, subtotal: s.precio, imagen: null, unidadMedida: 'unidad' as const, empleadoId: s.empleadoId ?? t.empleadoId,
        precioManual: true, // 42e: el precio del turno no cambia con la lista
      }))
    const pagada = t.sena?.estado === 'pagada'
    set({ carrito: recomputar(items, get().tipoDescuentoGlobal), descuentoGlobal: 0, cupon: null, saldoUsado: 0, pedido: null, mesa: null,
      turno: { citaId: t.id, titulo: t.clienteNombre ?? t.titulo, senaId: pagada ? t.sena!.id : null, sena: pagada ? t.sena!.monto : 0, premioProgramaId: t.premioProgramaId ?? null } })
    if (t.clienteId && t.clienteNombre) await get().setCliente({ id: t.clienteId, nombre: t.clienteNombre })
    await get().ofrecerSesiones()
  },
  setUsarSesion: (productoId, usar) => set({ carrito: recomputar(get().carrito.map(i => (i.productoId === productoId && i.sesion ? { ...i, sesion: { ...i.sesion, usar } } : i)), get().tipoDescuentoGlobal) }),
  ofrecerSesiones: async () => {
    const cli = get().cliente
    const nuevos: ItemCarrito[] = []
    for (const i of get().carrito) {
      if (i.tipoItem !== 'servicio') { nuevos.push(i); continue }
      const d = cli ? await sesionDisponible(cli.id, i.productoId).catch(() => null) : null
      nuevos.push({ ...i, sesion: d ? { paqueteClienteId: d.paquete.id, nombre: d.paquete.nombre, restan: d.restan, valorSesion: d.paquete.valorSesion, usar: i.sesion?.paqueteClienteId === d.paquete.id ? i.sesion.usar : true } : null })
    }
    if (get().cliente?.id === cli?.id) set({ carrito: recomputar(nuevos, get().tipoDescuentoGlobal) })
  },
  calcularDiferido: () => Math.min(
    get().carrito.filter(i => i.tipoItem === 'paquete' && i.formaPaquete && i.formaPaquete !== 'todo')
      .reduce((a, i) => a + diferidoPorUnidad(i.formaPaquete!, precioCobradoPorUnidad(i, get())) * Math.round(i.cantidad), 0),
    Math.max(0, get().calcularTotal() - get().calcularCredito() - get().calcularSena() - get().calcularPagadoPedido() - get().calcularSaldo())),
  quitarTurno: () => set({ turno: null }),

  cargarPedidoOnline: async (p) => {
    const db = await getDb()
    if (p.estado === 'cancelado') throw new Error('El pedido está cancelado: no se puede pasar a venta.')
    // No se pasa dos veces: la venta de esta PC o la de otra caja (que llega sincronizada).
    const [ya] = await db.select<{ numero: number }[]>('SELECT numero FROM ventas_pos WHERE pedido_online_id = ? OR (? IS NOT NULL AND uid = ?) LIMIT 1', [p.id, p.venta_uid, p.venta_uid])
    if (ya) throw new Error(`Este pedido ya se pasó a venta (Venta #${conCaja(ya.numero, 3)}).`)
    if (p.venta_uid) throw new Error('Ya lo pasó a venta otra caja.')
    // Los productos del pedido, por su uid.
    const uids = [...new Set((p.pedidos_online_items ?? []).map(i => i.producto_uid).filter(Boolean))]
    const filas = uids.length ? await db.select<{ id: number; uid: string }[]>(`SELECT id, uid FROM productos WHERE uid IN (${uids.map(() => '?').join(', ')}) AND activo = 1`, uids) : []
    if (filas.length && !useInventarioStore.getState().productos.length) await useInventarioStore.getState().cargarProductos()
    const inventario = useInventarioStore.getState().productos
    const productos = new Map<string, ProductoParaPedido>()
    for (const f of filas) {
      const x = inventario.find(q => q.id === f.id)
      if (x) productos.set(f.uid, { id: x.id, tipo: x.tipo, nombre: x.nombre, imagen: x.imagen, unidadMedida: x.unidadMedida })
    }
    const armado = carritoDePedido(p, productos)
    const ya_pagado = p.pago_estado === 'pagado' && (p.pago === 'mp' || p.pago === 'transferencia')
    set({
      carrito: recomputar(armado.items, 'monto'), descuentoGlobal: aPesos(armado.descuento), tipoDescuentoGlobal: 'monto',
      cupon: null, saldoUsado: 0, turno: null, listaId: null, variosMedios: false, abierto: null, ultimoAgregado: null, pctAutorizado: 0, mesa: null,
      pedido: {
        id: p.id, numero: p.numero, estado: p.estado, titulo: p.mayoristas?.razon_social?.trim() || p.cliente_nombre?.trim() || 'Cliente',
        pagado: ya_pagado ? p.total : 0, forma: ya_pagado ? (p.pago === 'mp' ? 'qr' : 'transferencia') : null,
        mpPaymentId: ya_pagado && p.pago === 'mp' ? p.mp_payment_id : null, cupon: p.cupon?.trim() || null, conDescuento: armado.descuento > 0,
        clienteNuevo: null,
      },
    })
    if (armado.faltantes.length) toast.info(`${armado.faltantes.join(', ')} ya no ${armado.faltantes.length === 1 ? 'está' : 'están'} en Velora: ${armado.faltantes.length === 1 ? 'va' : 'van'} como Producto X.`)
    // El cliente: el del mayorista o el encontrado por WhatsApp. Si no hay, se ofrece crearlo.
    const { clienteDelPedido } = await import('../lib/catalogo/pedidos')
    const clienteId = await clienteDelPedido(p)
    const [cli] = clienteId ? await db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM clientes WHERE id = ?', [clienteId]) : []
    if (cli) await get().setCliente({ id: cli.id, nombre: cli.nombre })
    else {
      await get().setCliente(null)
      const nombre = p.mayoristas?.razon_social?.trim() || p.cliente_nombre?.trim() || ''
      if (nombre) set({ pedido: { ...get().pedido!, clienteNuevo: { nombre, whatsapp: p.cliente_whatsapp, documento: p.mayoristas?.cuit ?? p.cliente_doc, email: p.cliente_email } } })
    }
  },
  quitarPedido: () => {
    if (!get().pedido) return
    get().limpiarCarrito()
  },
  cargarMesaCarta: async (sesionId) => {
    const db = await getDb()
    const { leerSesion } = await import('../lib/gastronomia/salon')
    const { armarCarritoMesa } = await import('../lib/gastronomia/mesaVenta')
    const { partesDeCarta } = await import('../lib/gastronomia/partes')
    const d = await leerSesion(sesionId)
    if (!d) throw new Error('No se encontró la mesa: actualizá El salón y probá de nuevo.')
    // No se cobra dos veces: la venta de esta PC o la de otra caja (que llega sincronizada).
    const [ya] = await db.select<{ numero: number }[]>('SELECT numero FROM ventas_pos WHERE carta_sesion_id = ? OR (? IS NOT NULL AND uid = ?) LIMIT 1', [sesionId, d.sesion.venta_uid, d.sesion.venta_uid])
    if (ya) throw new Error(`Esta mesa ya se cobró (Venta #${conCaja(ya.numero, 3)}).`)
    if (d.sesion.venta_uid) throw new Error('Esta mesa ya la cobró otra caja.')
    if (!d.sesion.mesas?.uid) throw new Error('La mesa ya no está en el plano: no se puede cobrar desde El salón.')
    const uids = [...new Set(d.rondas.flatMap(r => (r.mesa_items ?? []).map(i => i.producto_uid)).filter((u): u is string => !!u))]
    const filas = uids.length ? await db.select<{ id: number; uid: string }[]>(`SELECT id, uid FROM productos WHERE uid IN (${uids.map(() => '?').join(', ')}) AND activo = 1`, uids) : []
    if (filas.length && !useInventarioStore.getState().productos.length) await useInventarioStore.getState().cargarProductos()
    const inventario = useInventarioStore.getState().productos
    const productos = new Map<string, ProductoParaPedido>()
    for (const f of filas) {
      const x = inventario.find(q => q.id === f.id)
      if (x) productos.set(f.uid, { id: x.id, tipo: x.tipo, nombre: x.nombre, imagen: x.imagen, unidadMedida: x.unidadMedida })
    }
    const armado = armarCarritoMesa(d.rondas, d.pagos, productos)
    if (!armado.items.length && !armado.pagado) throw new Error('La mesa no pidió nada todavía: no hay nada para cobrar.')
    const { leerGuardadoCarta, completarCarta } = await import('../lib/gastronomia/cartaOnline')
    const cfg = completarCarta((await leerGuardadoCarta()).local?.carta_config)
    set({
      carrito: recomputar(armado.items, 'monto'), descuentoGlobal: 0, tipoDescuentoGlobal: 'monto',
      cupon: null, saldoUsado: 0, turno: null, pedido: null, listaId: null, variosMedios: false, abierto: null, ultimoAgregado: null, pctAutorizado: 0,
      mesa: {
        sesionId, mesaUid: d.sesion.mesas.uid, titulo: `Mesa ${d.sesion.mesas?.numero ?? '?'}${d.salon ? ` · ${d.salon}` : ''}`,
        mozo: d.sesion.mozo, pagos: armado.pagosMp, pagado: armado.pagado, propinas: armado.propinas,
        propinaAlTurno: cfg.cuenta.propina.destino === 'turno', enMesa: armado.enMesa,
        partes: partesDeCarta(d.rondas, d.pagos, new Map(filas.map(f => [f.uid, f.id]))),
      },
    })
    await get().setCliente(null)
    if (armado.faltantes.length) toast.info(`${armado.faltantes.join(', ')} ya no ${armado.faltantes.length === 1 ? 'está' : 'están'} en Velora: ${armado.faltantes.length === 1 ? 'va' : 'van'} como Producto X.`)
  },
  quitarMesa: () => {
    if (!get().mesa) return
    get().limpiarCarrito()
  },
  crearClientePedido: async () => {
    const d = get().pedido?.clienteNuevo
    if (!d) return
    const { useClientesStore } = await import('./clientesStore')
    const doc = (d.documento ?? '').replace(/\D/g, '')
    const tel = (d.whatsapp ?? '').replace(/\D/g, '')
    await useClientesStore.getState().crearCliente({
      nombre: d.nombre.slice(0, 120), telefono: tel ? `+${tel}` : '', email: d.email?.trim() ?? '', direccion: '', categoria: 'General',
      notas: 'Llegó por un pedido online', documento: doc, tipoDoc: doc.length === 11 ? 80 : doc.length >= 7 ? 96 : null,
    })
    const db = await getDb()
    const [c] = await db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM clientes WHERE nombre = ? ORDER BY id DESC LIMIT 1', [d.nombre.slice(0, 120)])
    if (!c) return
    if (get().pedido) set({ pedido: { ...get().pedido!, clienteNuevo: null } })
    await get().setCliente({ id: c.id, nombre: c.nombre })
  },
  setProfesionalItem: (productoId, empleadoId) => set({ carrito: get().carrito.map(i => (i.productoId === productoId ? { ...i, empleadoId } : i)) }),

  agregarProducto: async (productoId, tipoItem) => {
    const { productos, cargarProductos } = useInventarioStore.getState()
    let prod = productos.find(p => p.id === productoId)
    if (!prod) { await cargarProductos(); prod = useInventarioStore.getState().productos.find(p => p.id === productoId) }
    if (!prod) return
    const antes = get().carrito
    const existe = antes.find(i => i.productoId === productoId)
    if (existe) {
      if (permiteDecimales(existe.unidadMedida)) {
        // Fraccionable: sumar 1 "a ciegas" no tiene sentido (¿1 metro más sobre los
        // 2.5 ya cargados?). En vez de eso, se abre la línea y se lleva el foco a su
        // cantidad para que el cajero escriba/corrija el valor exacto.
        set({ itemEnEdicion: productoId, abierto: productoId })
      } else {
        set({ carrito: recomputar(get().carrito.map(i => i.productoId === productoId ? { ...i, cantidad: i.cantidad + 1, importeFijo: i.importeFijo == null ? null : i.importeFijo + i.precioUnitario } : i), get().tipoDescuentoGlobal) })
        anotarAgregado(productoId, prod.nombre, '1', antes)
      }
    } else {
      const nuevo: ItemCarrito = {
        productoId: prod.id, tipoItem, nombre: prod.nombre, precioUnitario: precioVenta(prod),
        // La cantidad inicial siempre es 1 (una unidad de medida completa, ej. "1 metro"),
        // sea la unidad fraccionable o no — el cajero ajusta el valor exacto desde ahí.
        cantidad: 1, descuentoItem: 0, subtotal: precioVenta(prod), imagen: prod.imagen,
        unidadMedida: prod.unidadMedida,
      }
      // 39c: un paquete trae cómo se paga; un servicio busca si el cliente lo tiene en un paquete.
      if (tipoItem === 'paquete') nuevo.formaPaquete = (await condicionesDeVenta([prod.id]).catch(() => new Map())).get(prod.id)?.formaPago ?? 'todo'
      set({ carrito: recomputar([...get().carrito, nuevo], get().tipoDescuentoGlobal) })
      anotarAgregado(prod.id, prod.nombre, '1', antes)
      if (tipoItem === 'servicio' && get().cliente) await get().ofrecerSesiones()
    }
  },

  sumarProducto: (prod, cantidad) => {
    const fraccionable = permiteDecimales(prod.unidadMedida)
    const n = fraccionable ? Math.max(0.001, Math.round(cantidad * 1000) / 1000) : Math.max(1, Math.round(cantidad))
    const antes = get().carrito
    anotarDespues(() => anotarAgregado(prod.id, prod.nombre, textoCantidad(n, prod.unidadMedida), antes))
    const existe = get().carrito.find(i => i.productoId === prod.id)
    if (existe) {
      set({ carrito: recomputar(get().carrito.map(i => i.productoId === prod.id
        ? { ...i, cantidad: i.cantidad + n, importeFijo: i.importeFijo == null ? null : i.importeFijo + porCantidad(i.precioUnitario, n) }
        : i), get().tipoDescuentoGlobal) })
    } else {
      const nuevo: ItemCarrito = {
        productoId: prod.id, tipoItem: prod.tipo, nombre: prod.nombre, precioUnitario: precioVenta(prod),
        cantidad: n, descuentoItem: 0, subtotal: 0, imagen: prod.imagen, unidadMedida: prod.unidadMedida,
      }
      set({ carrito: recomputar([...get().carrito, nuevo], get().tipoDescuentoGlobal) })
    }
  },

  sumarEtiqueta: (prod, cantidad, importe) => {
    const n = Math.max(0.001, Math.round(cantidad * 1000) / 1000)
    const antes = get().carrito
    anotarDespues(() => anotarAgregado(prod.id, prod.nombre, textoCantidad(n, prod.unidadMedida), antes))
    const existe = get().carrito.find(i => i.productoId === prod.id)
    if (existe) {
      // Varias etiquetas del mismo producto: se suman los pesos y los importes.
      const importeFijo = importe === null ? null : (existe.importeFijo ?? porCantidad(existe.precioUnitario, existe.cantidad)) + importe
      set({ carrito: recomputar(get().carrito.map(i => i.productoId === prod.id
        ? { ...i, cantidad: Math.round((i.cantidad + n) * 1000) / 1000, importeFijo: importe === null ? (i.importeFijo == null ? null : i.importeFijo + porCantidad(i.precioUnitario, n)) : importeFijo }
        : i), get().tipoDescuentoGlobal) })
    } else {
      const nuevo: ItemCarrito = {
        productoId: prod.id, tipoItem: prod.tipo, nombre: prod.nombre, precioUnitario: precioVenta(prod),
        cantidad: n, descuentoItem: 0, subtotal: 0, imagen: prod.imagen, unidadMedida: prod.unidadMedida, importeFijo: importe,
      }
      set({ carrito: recomputar([...get().carrito, nuevo], get().tipoDescuentoGlobal) })
    }
  },

  agregarLibre: ({ descripcion, precio, codigo }) => {
    // Id negativo y único en el carrito (quitar/cambiar cantidad usan productoId).
    const id = Math.min(0, ...get().carrito.map(i => i.productoId)) - 1
    const nuevo: ItemCarrito = {
      productoId: id, tipoItem: 'libre', codigo, nombre: descripcion.trim() || 'Producto X',
      precioUnitario: precio, cantidad: 1, descuentoItem: 0, subtotal: precio, imagen: null, unidadMedida: 'unidad',
    }
    const antes = get().carrito
    set({ carrito: recomputar([...get().carrito, nuevo], get().tipoDescuentoGlobal) })
    anotarAgregado(id, nuevo.nombre, '1', antes)
  },

  quitarProducto: (productoId) => set({ carrito: recomputar(get().carrito.filter(i => i.productoId !== productoId), get().tipoDescuentoGlobal), ...(get().abierto === productoId ? { abierto: null } : {}) }),
  recalcularPromos: () => set({ carrito: recomputar(get().carrito, get().tipoDescuentoGlobal) }),
  calcularPromoMedio: () => {
    if (get().variosMedios) return null // 42e: con varios medios no hay promo de un medio
    if (get().pedido) return null // 52: el pedido online ya trae sus promos
    const sub = get().calcularSubtotal()
    return promoMedioPago(sub - get().calcularDescuentoGlobal(), get().formaPago, usePromosStore.getState().promos)
  },
  calcularAhorroPromos: () => get().carrito.reduce((t, i) => t + (i.promo?.ahorro ?? 0), 0) + (get().calcularPromoMedio()?.ahorro ?? 0),

  limpiarItemEnEdicion: () => set({ itemEnEdicion: null }),

  actualizarCantidad: (productoId, cantidad) =>
    set({
      carrito: recomputar(get().carrito.map(i => {
        if (i.productoId !== productoId) return i
        const cantidadFinal = permiteDecimales(i.unidadMedida) ? Math.max(0.01, cantidad) : Math.max(1, Math.round(cantidad))
        return { ...i, cantidad: cantidadFinal, importeFijo: null }
      }), get().tipoDescuentoGlobal),
    }),

  actualizarDescuentoItem: (productoId, descuento) =>
    set({ carrito: recomputar(get().carrito.map(i => i.productoId === productoId ? { ...i, descuentoItem: Math.max(0, descuento) } : i), get().tipoDescuentoGlobal) }),

  cambiarPrecioItem: (productoId, precio) =>
    set({ carrito: recomputar(get().carrito.map(i => i.productoId === productoId ? { ...i, precioUnitario: Math.max(0, Math.round(precio)), importeFijo: null, precioManual: true } : i), get().tipoDescuentoGlobal) }),

  setDescuentoGlobal: (descuento, tipo) =>
    set({ descuentoGlobal: Math.max(0, descuento), tipoDescuentoGlobal: tipo, carrito: recomputar(get().carrito, tipo) }),
  setFormaPago: (forma, banco = false) => set({ formaPago: forma, transferenciaBanco: forma === 'transferencia' && banco }),
  setEmpleadoPOS: (empleado) => set({ empleadoPOS: empleado }),
  // Vaciar el carrito no saca el cliente ni el crédito del cambio (siguen esperando la venta).
  // 52: el pedido online sale con lo que se vacía (el pedido no cambia: sigue esperando su venta).
  limpiarCarrito: () => set({ carrito: [], descuentoGlobal: 0, tipoDescuentoGlobal: 'porcentaje', itemEnEdicion: null, saldoUsado: 0, cupon: null, abierto: null, ultimoAgregado: null, pctAutorizado: 0, variosMedios: false, pedido: null, mesa: null }),

  aplicarCupon: async (codigo) => {
    const r = await validarCupon(codigo)
    if (!r.ok) return r.mensaje
    set({ cupon: { codigo: r.cupon.codigo, pct: r.cupon.porcentaje } })
    get().setDescuentoGlobal(r.cupon.porcentaje, 'porcentaje')
    return null
  },
  quitarCupon: () => {
    if (!get().cupon) return
    set({ cupon: null })
    get().setDescuentoGlobal(0, 'porcentaje')
  },

  setCliente: async (cliente) => {
    const cambia = get().cliente?.id !== cliente?.id
    set({ cliente, saldoCliente: 0, saldoUsado: 0, ...(cambia ? { fidelidad: null } : {}) })
    if (cambia) set({ carrito: recomputar(get().carrito, get().tipoDescuentoGlobal) })
    void get().ofrecerSesiones()
    if (!cliente) return
    // 42e: su lista de precios por defecto (si tiene una activa).
    if (cambia) {
      const lid = await listaDeCliente(cliente.id).catch(() => null)
      const l = useListasPrecio.getState().porId(lid)
      if (l?.activa && get().cliente?.id === cliente.id) get().setLista(l.id)
    }
    // 42c: sus premios. El nivel se aplica solo; si el turno es "el gratis", su premio también.
    if (cambia) await cargarFidelidad(cliente.id)
    try {
      const saldo = await saldoDeCliente(cliente.id)
      if (get().cliente?.id === cliente.id) set({ saldoCliente: Math.max(0, saldo) })
    } catch (e) { console.error('saldo del cliente', e) }
  },
  setSaldoUsado: (centavos) => set({ saldoUsado: Math.max(0, Math.min(Math.round(centavos) || 0, get().saldoCliente)) }),
  setCredito: (credito) => set({ credito }),

  calcularSubtotal: () => get().carrito.reduce((s, i) => s + subtotalItem(i, get().tipoDescuentoGlobal), 0),

  calcularDescuentoGlobal: () => {
    const sub = get().calcularSubtotal()
    const { descuentoGlobal, tipoDescuentoGlobal } = get()
    const d = descuentoEnCentavos(sub, descuentoGlobal, tipoDescuentoGlobal)
    return Math.min(sub, Math.max(0, d))
  },

  // El descuento por medio de pago (si hay) se aplica sobre lo que queda después del descuento de la venta.
  calcularTotal: () => Math.max(0, get().calcularSubtotal() - get().calcularDescuentoGlobal() - (get().calcularPromoMedio()?.ahorro ?? 0)),
  calcularCredito: () => Math.min(get().credito?.monto ?? 0, get().calcularTotal()),
  calcularSena: () => Math.min(get().turno?.sena ?? 0, Math.max(0, get().calcularTotal() - get().calcularCredito())),
  calcularPagadoPedido: () => Math.min((get().pedido?.pagado ?? 0) + (get().mesa?.pagado ?? 0), Math.max(0, get().calcularTotal() - get().calcularCredito() - get().calcularSena())),
  calcularSaldo: () => Math.min(get().saldoUsado, get().saldoCliente, Math.max(0, get().calcularTotal() - get().calcularCredito() - get().calcularSena() - get().calcularPagadoPedido())),
  calcularACobrar: () => Math.max(0, get().calcularTotal() - get().calcularCredito() - get().calcularSena() - get().calcularPagadoPedido() - get().calcularSaldo() - get().calcularDiferido()),
  calcularExcedente: () => Math.max(0, (get().credito?.monto ?? 0) - get().calcularTotal()),

  confirmarVenta: async (opciones = {}) => {
    exigirEditar('punto-venta')
    const { carrito, tipoDescuentoGlobal, cliente, credito } = get()
    // El cupón sigue aplicado solo si el descuento de la venta es el suyo (si lo cambiaron a mano, no se usa).
    const cupon = get().cupon && tipoDescuentoGlobal === 'porcentaje' && get().descuentoGlobal === get().cupon!.pct ? get().cupon : null
    if (cupon) {
      const v = await validarCupon(cupon.codigo)
      if (!v.ok) { set({ cupon: null }); throw new Error(`${v.mensaje} Sacá el descuento del cupón para cobrar.`) }
    }
    if (carrito.length === 0) return null
    // El cambio puede haberse usado o pasado a saldo a favor en otra pantalla.
    if (credito && await estadoDeCambio(credito.cambioId) !== 'pendiente') {
      set({ credito: null })
      throw new Error('Ese cambio ya se usó o pasó a saldo a favor. Revisá el total y volvé a cobrar.')
    }
    const excedente = get().calcularExcedente()
    if (excedente > 0) {
      if (!opciones.excedente) throw new Error('Elegí qué hacer con la diferencia del cambio.')
      if (opciones.excedente === 'dinero') exigirEditar('caja-diaria')
      if (opciones.excedente === 'saldo' && !cliente) throw new Error('Para dejar la diferencia como saldo a favor, elegí el cliente.')
    }
    // 39c: un paquete queda a nombre del cliente (y lo que queda a cuenta, en su cuenta corriente).
    const paquetesVendidos = carrito.filter(i => i.tipoItem === 'paquete')
    if (paquetesVendidos.length && !cliente) throw new Error('Elegí el cliente: el paquete queda a su nombre.')
    const condiciones = await condicionesDeVenta(paquetesVendidos.map(i => i.productoId))
    const diferido = get().calcularDiferido()
    const saldo = get().calcularSaldo()
    if (saldo > 0) {
      if (!cliente) throw new Error('Elegí el cliente para usar su saldo a favor.')
      // Por si cambió desde que se eligió el cliente (otra venta en otra pantalla).
      if (saldo > await saldoDeCliente(cliente.id)) throw new Error('El cliente ya no tiene ese saldo a favor. Volvé a elegirlo.')
    }
    // En la base: centavos si el descuento del ítem es monto, el % tal cual si es porcentaje.
    const descuentoItemGuardado = (valor: number) =>
      tipoDescuentoGlobal === 'monto' ? aCentavos(valor || 0) : (valor || 0)
    set({ procesando: true })
    try {
      const db = await getDb()
      const now = new Date().toISOString()
      const subtotal = get().calcularSubtotal()
      const promoMedio = get().calcularPromoMedio()
      // El descuento de la venta incluye el del medio de pago: subtotal − descuento = total.
      const descuento = get().calcularDescuentoGlobal() + (promoMedio?.ahorro ?? 0)
      const totalFinal = get().calcularTotal()
      const creditoAplicado = get().calcularCredito()
      const aCobrar = get().calcularACobrar()
      // Sin nada que cobrar, la venta queda con la forma que la pagó.
      const pagos: PagoVenta[] = opciones.pagos?.length ? opciones.pagos : [{ forma: get().formaPago, monto: Math.round(aCobrar) }]
      if (aCobrar > 0 && pagos.reduce((t, p) => t + p.monto, 0) !== Math.round(aCobrar)) throw new Error('Los pagos no suman el total a cobrar.')
      // 39b: el turno que se cobra y su seña (ya está en la caja: no se cobra de nuevo).
      const turno = get().turno
      const senaAplicada = get().calcularSena()
      // 52: el pedido online y lo que ya pagó el cliente (entra a la caja con esta venta, sin pedir QR).
      const pedido = get().pedido
      const pagadoPedido = get().calcularPagadoPedido()
      if (pedido) {
        const [ya] = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM ventas_pos WHERE pedido_online_id = ?', [pedido.id])
        if (ya?.n) throw new Error('Este pedido ya se pasó a venta.')
      }
      // 55: la mesa de la carta no se cobra dos veces (esta caja u otra, con la venta sincronizada).
      const mesa = get().mesa
      if (mesa) {
        const [ya] = await db.select<{ numero: number }[]>('SELECT numero FROM ventas_pos WHERE carta_sesion_id = ? LIMIT 1', [mesa.sesionId])
        if (ya) throw new Error(`Esta mesa ya se cobró (Venta #${conCaja(ya.numero, 3)}).`)
      }
      const formaPrevia: FormaVenta | null = pedido?.forma ?? (mesa ? 'qr' : null)
      const formaPago: FormaVenta = aCobrar > 0
        ? [...pagos, ...(formaPrevia && pagadoPedido > 0 ? [{ forma: formaPrevia, monto: pagadoPedido }] : [])].reduce((a, b) => (b.monto > a.monto ? b : a)).forma
        : formaPrevia && pagadoPedido > 0 ? formaPrevia : saldo > 0 ? 'saldo_favor' : senaAplicada > 0 ? 'sena' : 'cambio'
      const comisiones = await comisionesDe(carrito)
      const empleado = get().empleadoPOS ?? (() => {
        const u = useSessionStore.getState().usuario
        return u ? { id: u.id, nombre: u.nombre } : null
      })()
      // 42e: "Sin vendedor": la venta no tiene vendedor; el cobro sigue a nombre de quien atiende.
      const vendedor = get().sinVendedor ? null : empleado

      // Multi-local: caja × 1.000.000 + secuencia (lib/numeracion); con 1 PC, como siempre.
      const numero = await proximoNumero(db, 'ventas_pos')

      const res = await db.execute(
        `INSERT INTO ventas_pos (numero, empleado_id, empleado_nombre, subtotal, descuento, total_final, forma_pago, fecha, creado_en,
                                 cliente_id, credito, credito_devolucion_id, saldo_usado, recibido, cupon_codigo, cupon_pct, promo_medio, promo_medio_ahorro, caja,
                                 cita_id, sena_aplicada, lista_precio_id, pedido_online_id, carta_sesion_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                 CASE WHEN (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1) = 'local' THEN NULL ELSE (SELECT nro_caja FROM _sync_estado WHERE id = 1) END, ?, ?, ?, ?, ?)`,
        [numero, vendedor?.id ?? null, vendedor?.nombre ?? null, subtotal, descuento, totalFinal, formaPago, now, now,
         cliente?.id ?? null, creditoAplicado, credito?.devolucionId ?? null, saldo,
         formaPago === 'efectivo' && opciones.recibido != null ? Math.round(opciones.recibido) : null,
         cupon?.codigo ?? null, cupon?.pct ?? null, promoMedio?.nombre ?? null, promoMedio?.ahorro ?? 0,
         turno?.citaId ?? null, senaAplicada, get().listaId, pedido?.id ?? null, mesa?.sesionId ?? null]
      )
      const ventaId = Number(res.lastInsertId)

      // 42c: cada línea con su uid desde el alta (los sellos de fidelidad se cuentan por línea).
      const uids = new Map<number, string>()
      // 61: si con esta venta un plato de la carta se queda sin porciones, pasa solo a agotado.
      const { cuidandoPorciones } = await import('../lib/gastronomia/porciones')
      await cuidandoPorciones(async () => { for (const it of carrito) {
        const libre = it.tipoItem === 'libre'
        const uid = crypto.randomUUID()
        uids.set(it.productoId, uid)
        await db.execute(
          `INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, descuento_item, subtotal, tipo_descuento_item, codigo, serie, promo_nombre, promo_ahorro, empleado_id, comision, premio_programa_id, premio_ahorro, uid, nota)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          // 42e: la nota de la línea; desde la 4.0 (43) en su columna, no pegada al nombre (el ticket las junta).
          [ventaId, libre ? 0 : it.productoId, it.tipoItem, it.nombre, it.cantidad, it.precioUnitario,
           descuentoItemGuardado(it.descuentoItem), it.subtotal, tipoDescuentoGlobal, it.codigo ?? null,
           opciones.series?.[it.productoId]?.trim() || null, it.promo?.etiqueta ? `${it.promo.etiqueta} · ${it.promo.nombre}` : null, it.promo?.ahorro ?? 0,
           it.tipoItem === 'servicio' ? it.empleadoId ?? null : null, it.tipoItem === 'servicio' ? comisiones.get(it.productoId) ?? 0 : 0,
           it.premio?.programaId ?? null, it.premio?.ahorro ?? 0, uid, it.nota?.trim() || null]
        )
        // "Producto X" no está en el inventario: no descuenta stock.
        if (!libre) await descontarStock(db, it.productoId, it.tipoItem, it.cantidad, numero, now)
      } })

      // La plata, en un solo script: el cobro de lo que falta pagar (con su movimiento de Finanzas
      // y la comisión del medio), el saldo a favor usado (no entra a la caja) y, si el crédito del
      // cambio sobra, su diferencia (reintegro en efectivo o saldo a favor).
      const etiquetaVenta = `Venta POS #${conCaja(numero, 3)}`
      const script: string[] = []
      if (aCobrar > 0) {
        for (const p of pagos) {
          if (p.monto === 0) continue
          const mp = p.mp ?? null
          script.push(
            `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, venta_pos_id, empleado_id, creado_en, mp_payment_id, mp_order_id, mp_verificado)
             VALUES (${fechaSql(now)}, ${entero(p.monto, 'pago')}, ${textoSql(p.forma)}, ${textoSql(p.monto < 0 ? `Vuelto · ${etiquetaVenta}` : etiquetaVenta)},
                     ${entero(ventaId, 'venta')}, ${enteroONull(empleado?.id, 'empleado')}, ${fechaSql(now)},
                     ${textoSql(mp?.paymentId ?? null)}, ${textoSql(mp?.orderId ?? null)}, ${mp ? (mp.verificado ? 1 : 0) : 'NULL'});`)
          if (p.monto < 0) {
            // Vuelto en efectivo de una transferencia que entró de más: sale de la caja.
            script.push(`INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
              SELECT c.fecha, COALESCE(m.cuenta_id, (SELECT id FROM cuentas WHERE tipo = 'efectivo' ORDER BY activa DESC, orden, id LIMIT 1)), 'egreso', -c.monto, 0, 'cobro', c.id,
                     'Ventas', c.concepto, c.empleado_id, ${fechaSql(now)}
              FROM cobros_caja c LEFT JOIN medios_pago m ON m.forma_pago = c.forma_pago WHERE c.id = last_insert_rowid();`)
            continue
          }
          script.push(sqlMovimientoDeCobro('last_insert_rowid()', now))
          // La comisión real que informó Mercado Pago reemplaza la estimada.
          if (mp?.comision != null) script.push(`UPDATE movimientos_fin SET comision = ${entero(mp.comision, 'comisión')} WHERE id = last_insert_rowid();`)
          // Una transferencia verificada entró a la cuenta de Mercado Pago (no al banco).
          if (mp?.verificado && p.forma === 'transferencia') {
            script.push(`UPDATE movimientos_fin SET cuenta_id = COALESCE((SELECT id FROM cuentas WHERE tipo = 'mercadopago' AND activa = 1 ORDER BY orden, id LIMIT 1), cuenta_id) WHERE id = last_insert_rowid();`)
          }
        }
      }
      // 52: lo que el cliente ya pagó del pedido online entra a la caja con la venta, como un cobro ya
      // hecho: Mercado Pago (verificado, con su pago) o la transferencia que se confirmó en el pedido.
      if (pedido?.forma && pagadoPedido > 0) {
        script.push(
          `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, venta_pos_id, empleado_id, creado_en, mp_payment_id, mp_verificado)
           VALUES (${fechaSql(now)}, ${entero(pagadoPedido, 'pedido')}, ${textoSql(pedido.forma)}, ${textoSql(`${etiquetaVenta} · Pedido online #${pedido.numero}`)},
                   ${entero(ventaId, 'venta')}, ${enteroONull(empleado?.id, 'empleado')}, ${fechaSql(now)},
                   ${textoSql(pedido.mpPaymentId)}, ${pedido.forma === 'qr' && pedido.mpPaymentId ? 1 : 'NULL'});`,
          sqlMovimientoDeCobro('last_insert_rowid()', now))
      }
      // 55: lo que la mesa pagó con Mercado Pago desde el celular: un cobro ya hecho por pago (verificado),
      // hasta lo que se descuenta de la venta. La propina de cada pago es otro cobro, sin venta: entra a
      // Mercado Pago pero no es de la venta (Finanzas, categoría Propinas; en el cierre, su propia línea).
      if (mesa) {
        let falta = pagadoPedido
        for (const p of mesa.pagos) {
          const monto = Math.min(p.monto, falta)
          if (monto <= 0) break
          falta -= monto
          script.push(
            `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, venta_pos_id, empleado_id, creado_en, mp_payment_id, mp_verificado)
             VALUES (${fechaSql(now)}, ${entero(monto, 'mesa')}, 'qr', ${textoSql(`${etiquetaVenta} · ${mesa.titulo}${p.nombre ? ` · ${p.nombre}` : ''}`)},
                     ${entero(ventaId, 'venta')}, ${enteroONull(empleado?.id, 'empleado')}, ${fechaSql(now)}, ${textoSql(p.mpPaymentId)}, ${p.mpPaymentId ? 1 : 'NULL'});`,
            sqlMovimientoDeCobro('last_insert_rowid()', now))
        }
        const conceptoPropina = `Propina · ${mesa.titulo.split(' · ')[0]}${!mesa.propinaAlTurno && mesa.mozo ? ` · ${mesa.mozo}` : ''}`
        for (const p of mesa.propinas) {
          script.push(
            `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, empleado_id, creado_en, mp_payment_id, mp_verificado, propina)
             VALUES (${fechaSql(now)}, ${entero(p.monto, 'propina')}, 'qr', ${textoSql(conceptoPropina)}, ${enteroONull(empleado?.id, 'empleado')}, ${fechaSql(now)},
                     ${textoSql(p.mpPaymentId)}, ${p.mpPaymentId ? 1 : 'NULL'}, 1);`,
            sqlMovimientoDeCobro('last_insert_rowid()', now),
            `UPDATE movimientos_fin SET categoria = 'Propinas' WHERE id = last_insert_rowid();`)
        }
      }
      // 56: las partes de la mesa (un ticket y una factura opcional por cada pago): las de la carta
      // y lo cobrado acá, que es la parte de caja. Solo para los comprobantes: la venta es una.
      if (mesa) {
        const { completarPartes, sqlGuardarPartes } = await import('../lib/gastronomia/partes')
        const formas = aCobrar > 0 ? [...new Set(pagos.filter(p => p.monto > 0).map(p => ETIQUETA_FORMA[p.forma] ?? p.forma))] : []
        const medioCaja = formas.length ? formas.join(' y ') : null
        script.push(...sqlGuardarPartes(String(entero(ventaId, 'venta')), mesa.titulo, completarPartes(mesa.partes ?? [], totalFinal, medioCaja), now))
      }
      if (pedido) {
        script.push(`UPDATE pedidos_online SET venta_id = ${entero(ventaId, 'venta')}, visto = 1 WHERE id = ${textoSql(pedido.id)};`)
        // El cupón del pedido, si es uno de Velora, queda usado por esta venta.
        if (pedido.cupon) script.push(`UPDATE cupones SET usado_venta_id = ${entero(ventaId, 'venta')}, usado_en = ${fechaSql(now)} WHERE UPPER(codigo) = ${textoSql(pedido.cupon.toUpperCase())} AND usado_venta_id IS NULL;`)
      }
      if (saldo > 0 && cliente) {
        script.push(sqlMovimientoSaldo({
          clienteId: cliente.id, monto: -saldo, origen: 'venta', origenIdSql: String(entero(ventaId, 'venta')),
          nota: etiquetaVenta, empleadoId: empleado?.id ?? null, fecha: now,
        }))
      }
      // El crédito del cambio queda usado por esta venta.
      if (credito) script.push(sqlUsarCambio(credito.cambioId))
      // 39c: paquetes vendidos (con la copia de sus condiciones) y sesiones usadas de los del cliente.
      if (paquetesVendidos.length && cliente) {
        script.push(...sqlVentaPaquetes({
          ventaId, clienteId: cliente.id, ahora: now,
          items: paquetesVendidos.filter(i => condiciones.has(i.productoId)).map(i => ({ paquete: condiciones.get(i.productoId)!, cantidad: Math.max(1, Math.round(i.cantidad)), precioUnidad: precioCobradoPorUnidad(i, get()) })),
        }))
      }
      for (const it of carrito.filter(i => i.tipoItem === 'servicio' && i.sesion?.usar)) {
        for (let k = 0; k < Math.max(1, Math.round(it.cantidad)); k++) {
          script.push(...sqlSesion({ paqueteClienteId: it.sesion!.paqueteClienteId, servicioId: it.productoId, citaId: turno?.citaId ?? null, ventaIdSql: String(entero(ventaId, 'venta')),
            empleadoId: it.empleadoId ?? null, motivo: 'usada', fecha: now, valor: it.sesion!.valorSesion, ahora: now }))
        }
      }
      void diferido
      // 42c: sellos, premios usados y puntos de la clienta (con los premios que había al elegirla).
      const fid = get().fidelidad
      if (cliente && fid && fid.datos.clienteId === cliente.id) {
        script.push(...sqlFidelidadDeVenta({
          ventaIdSql: String(entero(ventaId, 'venta')), clienteId: cliente.id, programas: fid.datos.programas,
          local: useAlcanceStore.getState().info?.localId ?? null, usuario: empleado?.nombre ?? null, ahora: now,
          lineas: carrito.filter(i => i.tipoItem !== 'libre').map(i => ({ uid: uids.get(i.productoId)!, productoId: i.productoId, tipoItem: i.tipoItem, subtotal: i.subtotal, premio: i.premio })),
          subtotalVenta: subtotal, totalVenta: totalFinal,
        }))
      }
      // 39b: el turno queda Cobrado (con su venta) y la seña, descontada.
      if (turno) {
        script.push(`UPDATE citas SET estado = 'cobrado', venta_pos_id = ${entero(ventaId, 'venta')}, actualizado_en = ${fechaSql(now)} WHERE id = ${entero(turno.citaId, 'turno')};`)
        if (turno.senaId && senaAplicada > 0) script.push(`UPDATE senas_turno SET estado = 'aplicada', venta_pos_id = ${entero(ventaId, 'venta')}, resuelta_en = ${fechaSql(now)} WHERE id = ${entero(turno.senaId, 'seña')} AND estado = 'pagada';`)
      }
      // Promociones aplicadas (para los reportes): por promo, lo vendido con ella y lo descontado.
      const porPromo = new Map<number, { nombre: string; vendido: number; ahorro: number }>()
      for (const it of carrito) {
        if (!it.promo) continue
        const p = porPromo.get(it.promo.promoId) ?? { nombre: it.promo.nombre, vendido: 0, ahorro: 0 }
        p.vendido += it.subtotal; p.ahorro += it.promo.ahorro
        porPromo.set(it.promo.promoId, p)
      }
      if (promoMedio) porPromo.set(promoMedio.promoId, { nombre: promoMedio.nombre, vendido: totalFinal, ahorro: promoMedio.ahorro })
      for (const [pid, p] of porPromo) {
        script.push(`INSERT INTO venta_promociones (venta_id, promocion_id, nombre, vendido, ahorro, fecha)
          VALUES (${entero(ventaId, 'venta')}, ${entero(pid, 'promo')}, ${textoSql(p.nombre)}, ${entero(p.vendido, 'vendido')}, ${entero(p.ahorro, 'ahorro')}, ${fechaSql(now)});`)
      }
      // El cupón usado no vale más.
      if (cupon) script.push(`UPDATE cupones SET usado_venta_id = ${entero(ventaId, 'venta')}, usado_en = ${fechaSql(now)} WHERE codigo = ${textoSql(cupon.codigo)} AND usado_venta_id IS NULL;`)
      if (excedente > 0 && credito) {
        const nota = `Diferencia de cambio · Devolución #${conCaja(credito.numero, 3)}`
        if (opciones.excedente === 'dinero') {
          script.push(
            `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, devolucion_id, empleado_id, creado_en)
             VALUES (${fechaSql(now)}, ${-entero(excedente, 'diferencia')}, 'efectivo', ${textoSql(nota)}, ${entero(credito.devolucionId, 'devolución')},
                     ${enteroONull(empleado?.id, 'empleado')}, ${fechaSql(now)});`,
            sqlMovimientoDeReintegro('last_insert_rowid()', now))
        } else if (cliente) {
          script.push(sqlMovimientoSaldo({
            clienteId: cliente.id, monto: excedente, origen: 'devolucion', origenIdSql: String(entero(credito.devolucionId, 'devolución')),
            nota, empleadoId: empleado?.id ?? null, fecha: now,
          }))
        }
      }
      if (script.length) await ejecutarScript(db, script)

      // Multi-local: la venta sube enseguida (no espera el próximo ciclo).
      sincronizarPronto()

      // Cupón para la próxima compra (Configuración → Ticket): se imprime en este ticket.
      try {
        const cfg = await ticketConfig()
        if (cfg.cupon) await crearCupon(ventaId, cfg.cuponPct, cfg.cuponDias)
      } catch (e) { console.error('cupón de la venta', e) }

      const venta: VentaPOS = {
        id: ventaId, numero, empleadoId: vendedor?.id ?? null, empleadoNombre: vendedor?.nombre ?? null,
        subtotal, descuento, totalFinal, formaPago, fecha: now,
        items: carrito.map((it, idx) => ({
          id: idx, ventaId, productoId: it.tipoItem === 'libre' ? 0 : it.productoId, tipoItem: it.tipoItem, nombre: nombreConNota(it.nombre, it.nota),
          codigo: it.codigo ?? null,
          cantidad: it.cantidad, precioUnitario: it.precioUnitario, descuentoItem: descuentoItemGuardado(it.descuentoItem),
          tipoDescuentoItem: tipoDescuentoGlobal, subtotal: it.subtotal,
        })),
        clienteId: cliente?.id ?? null, credito: creditoAplicado, saldoUsado: saldo, cobrado: aCobrar,
      }

      get().limpiarCarrito()
      set({ cliente: null, saldoCliente: 0, saldoUsado: 0, credito: null, turno: null, fidelidad: null, listaId: null })
      // 52: Supabase sabe qué venta salió del pedido (y si seguía Nuevo, pasa a En preparación).
      if (pedido) void import('../lib/catalogo/pedidos').then(m => m.despuesDePasarAVenta(pedido.id, ventaId)).catch(e => console.error('pedido online', e))
      // 55: los "pago en la mesa" quedan pagados, la mesa se cierra con su venta y queda por limpiar.
      if (mesa) void import('../lib/gastronomia/salon').then(m => m.despuesDeCobrarMesa(mesa.sesionId, mesa.mesaUid, ventaId)).catch(e => console.error('mesa de la carta', e))
      // 42c: visitas, ritmo, estado y nivel de la clienta (no frena la venta si falla).
      if (cliente) await despuesDeVenta(cliente.id)
      await useInventarioStore.getState().cargarProductos()
      return venta
    } catch (e) {
      console.error('confirmarVenta', e)
      throw e instanceof Error ? e : new Error('No se pudo registrar la venta.')
    } finally {
      set({ procesando: false })
    }
  },

  verificarPIN: async (pin) => {
    set({ errorPIN: null })
    try {
      const db = await getDb()
      // El PIN se valida contra la contraseña del empleado (bcrypt) — reutiliza el esquema de empleados.
      // Cada hash tiene su propia sal: hay que comparar uno por uno. Se recorren todos para
      // detectar un PIN repetido.
      const rows = await db.select<any[]>(
        `SELECT id, nombre, password FROM empleados WHERE activo = 1`
      )
      const coinciden: { id: number; nombre: string }[] = []
      for (const r of rows) {
        try {
          if (await verificarClaveEmpleado(db, r, pin)) coinciden.push({ id: r.id, nombre: r.nombre })
        } catch (e) {
          // Un hash dañado no tiene que dejar sin PIN al resto.
          console.error('verificarPIN: no se pudo verificar al empleado', r.id, e)
        }
      }
      if (coinciden.length > 1) {
        set({ errorPIN: 'PIN repetido: pedile al administrador que cambie uno' })
        return false
      }
      if (coinciden.length === 1) { get().setEmpleadoPOS(coinciden[0]); return true }
      set({ errorPIN: 'PIN incorrecto' })
      return false
    } catch (e) {
      console.error('verificarPIN', e)
      set({ errorPIN: 'No se pudo verificar el PIN' })
      return false
    }
  },
}))
