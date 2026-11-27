import type { UnidadMedida } from './inventario'

export type FormaPago = 'efectivo' | 'transferencia' | 'tarjeta'

export const FORMAS_PAGO: { value: FormaPago; label: string }[] = [
  { value: 'efectivo',      label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta',       label: 'Tarjeta' },
]

/**
 * Forma de pago guardada en la venta: la del cobro, o si no hubo nada que cobrar,
 * 'saldo_favor' (la pagó el saldo del cliente) o 'cambio' (la cubrió el crédito de una devolución).
 */
export type FormaVenta = FormaPago | 'saldo_favor' | 'cambio'

export const ETIQUETA_FORMA: Record<string, string> = {
  efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', saldo_favor: 'Saldo a favor', cambio: 'Cambio',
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
  tipoItem: 'simple' | 'conjunto' | 'libre'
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
}

export interface ItemVentaPOS {
  id: number
  ventaId: number
  /** 0 en 'libre' (Producto X). */
  productoId: number
  tipoItem: 'simple' | 'conjunto' | 'libre'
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
