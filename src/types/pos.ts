import type { PremioEnLinea } from '../lib/fidelidad/cobro'
import type { UnidadMedida } from './inventario'

/** 'qr': QR de Mercado Pago por el monto (desde 3.0.0). */
export type FormaPago = 'efectivo' | 'transferencia' | 'tarjeta' | 'qr'

export const FORMAS_PAGO: { value: FormaPago; label: string }[] = [
  { value: 'efectivo',      label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta',       label: 'Tarjeta' },
  { value: 'qr',            label: 'QR Mercado Pago' },
]

/** Un pago de la venta (con Mercado Pago, verificado o no). Varios si se cobra la diferencia aparte. */
export interface PagoVenta {
  forma: FormaPago
  /** Centavos (negativo: vuelto en efectivo de una transferencia que entró de más). */
  monto: number
  mp?: { orderId?: string | null; paymentId?: string | null; comision?: number | null; verificado: boolean } | null
}

/**
 * Forma de pago guardada en la venta: la del cobro, o si no hubo nada que cobrar,
 * 'saldo_favor' (la pagó el saldo del cliente) o 'cambio' (la cubrió el crédito de una devolución).
 */
export type FormaVenta = FormaPago | 'saldo_favor' | 'cambio' | 'sena'

export const ETIQUETA_FORMA: Record<string, string> = {
  efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', qr: 'QR Mercado Pago', saldo_favor: 'Saldo a favor', cambio: 'Cambio', sena: 'Seña del turno',
}

/** Crédito de una devolución "Cambio por otro producto" que se descuenta del carrito (centavos). */
export interface CreditoCambio {
  /** cambios_pendientes.id: el crédito está guardado en la base hasta que se usa. */
  cambioId: number
  devolucionId: number
  numero: number
  monto: number
}

/** Si el crédito del cambio supera la venta: la diferencia se devuelve en efectivo o queda como saldo a favor. */
export type DestinoExcedente = 'dinero' | 'saldo'

export interface ItemCarrito {
  /** En 'libre' (Producto X) es negativo y único dentro del carrito; se guarda como 0. */
  productoId: number
  tipoItem: 'simple' | 'conjunto' | 'servicio' | 'paquete' | 'libre'
  /** Código escaneado (solo 'libre': un producto que no está en el inventario). */
  codigo?: string
  nombre: string
  /** Centavos. */
  precioUnitario: number
  cantidad: number
  /** Número tal como lo tipeó el cajero: % o pesos según el tipo global del carrito. */
  descuentoItem: number
  /** Centavos. */
  subtotal: number
  imagen: string | null
  unidadMedida: UnidadMedida
  /** Promoción automática aplicada (desde 2.9.0); su ahorro ya está restado del subtotal. */
  promo?: { promoId: number; nombre: string; etiqueta: string; ahorro: number } | null
  /** Etiquetas de balanza con precio (3.5.0): el importe exacto de las etiquetas (centavos), en lugar
   *  de precio × cantidad. Se borra si el cajero cambia la cantidad o el precio a mano. */
  importeFijo?: number | null
  /** Servicio (39b): el profesional que lo hizo (para su comisión). Opcional. */
  empleadoId?: number | null
  /** 39c: servicio que el cliente tiene en un paquete: si `usar`, va a $ 0 y se descuenta la sesión. */
  sesion?: { paqueteClienteId: number; nombre: string; restan: number; valorSesion: number; usar: boolean } | null
  /** 39c: venta de un paquete: cómo se paga (mitad y mitad o a cuenta: una parte va a la cuenta corriente). */
  formaPaquete?: 'todo' | 'mitad' | 'cuenta'
  /** 42c: premio de fidelidad usado en la línea (bonificación); su ahorro ya está restado del subtotal. */
  premio?: PremioEnLinea | null
  /** 42e: el precio se cambió a mano en esta venta (cambiar la lista de precios no lo pisa). */
  precioManual?: boolean
  /** 42e: nota de la línea (sale en el ticket junto al nombre). */
  nota?: string | null
  /** 52: línea de un pedido online: va con el precio que vio el cliente, sin promociones automáticas ni premios. */
  fijo?: boolean
}

/** El turno que se cobra (39b): su seña pagada se descuenta como pago ya hecho. */
export interface TurnoEnVenta { citaId: number; titulo: string; senaId: number | null; sena: number; premioProgramaId?: number | null }

/**
 * El pedido online que se pasa a venta (52). Lo que el cliente ya pagó (Mercado Pago o una
 * transferencia confirmada) se descuenta como pago ya hecho y entra a la caja con la venta.
 */
export interface PedidoEnVenta {
  /** El id del pedido (Supabase). */
  id: string
  numero: number
  titulo: string
  estado: string
  /** Centavos ya pagados (0 si se cobra en el POS). */
  pagado: number
  /** Cómo se pagó: 'qr' (Mercado Pago) o 'transferencia'. */
  forma: 'qr' | 'transferencia' | null
  mpPaymentId: string | null
  /** Cupón del pedido (si es uno de Velora, queda usado por esta venta). */
  cupon: string | null
  /** Hay descuento del catálogo (promos y cupón): el descuento de la venta se llama "Promos del catálogo". */
  conDescuento: boolean
  /** Sin cliente en Velora: los datos del pedido para crearlo. */
  clienteNuevo: { nombre: string; whatsapp: string | null; documento: string | null; email: string | null } | null
}

/**
 * La mesa de la carta que se cobra (55). Lo pagado con Mercado Pago desde el celular se descuenta
 * como pago ya hecho; las propinas entran a la caja aparte (no son de la venta).
 */
export interface MesaEnVenta {
  /** La sesión de la mesa (Supabase). */
  sesionId: string
  mesaUid: string
  /** "Mesa 7 · Salón": la referencia de la venta. */
  titulo: string
  mozo: string | null
  /** Pagos con Mercado Pago ya acreditados (sin la propina). */
  pagos: { id: string; monto: number; mpPaymentId: string | null; nombre: string | null }[]
  pagado: number
  propinas: { id: string; monto: number; mpPaymentId: string | null; nombre: string | null }[]
  /** La propina va al mozo de la mesa o al turno (sin mozo en el concepto). */
  propinaAlTurno: boolean
  /** "Pago en la mesa" pendientes (quedan pagados al confirmar). */
  enMesa: string[]
  /** 56: las partes que vienen de la carta (cada pago, con su ticket y su factura); lo cobrado acá es la de caja. */
  partes: import('../lib/gastronomia/partes').ParteNueva[]
}

export interface ItemVentaPOS {
  id: number
  ventaId: number
  /** 0 en 'libre' (Producto X). */
  productoId: number
  tipoItem: 'simple' | 'conjunto' | 'servicio' | 'paquete' | 'libre'
  codigo?: string | null
  nombre: string
  cantidad: number
  /** Centavos. */
  precioUnitario: number
  /** Centavos si tipoDescuentoItem = 'monto'; % si 'porcentaje'. */
  descuentoItem: number
  tipoDescuentoItem: 'porcentaje' | 'monto'
  /** Centavos. */
  subtotal: number
}

/** Montos en centavos. */
export interface VentaPOS {
  id: number
  numero: number
  empleadoId: number | null
  empleadoNombre: string | null
  subtotal: number
  descuento: number
  totalFinal: number
  formaPago: FormaVenta
  fecha: string
  items: ItemVentaPOS[]
  clienteId?: number | null
  /** Crédito del cambio aplicado y saldo a favor usado (centavos). */
  credito?: number
  saldoUsado?: number
  /** Lo que se cobró de verdad (total − crédito − saldo). */
  cobrado?: number
}
