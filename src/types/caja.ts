import type { UnidadMedida } from './inventario'

/** 'qr': QR de Mercado Pago por el monto (desde 3.0.0). */
export type FormaPago = 'efectivo' | 'transferencia' | 'tarjeta' | 'qr'

/** Ítem de una venta del POS, para ver desde la caja qué se vendió. */
export interface ItemVentaCaja {
  id: number
  ventaId: number
  nombre: string
  cantidad: number
  unidadMedida: UnidadMedida
  precioUnitario: number
  subtotal: number
  /** Solo "Producto X": el código escaneado, si lo hubo. */
  codigo: string | null
  libre: boolean
}

export interface CobroCaja {
  id: number
  fecha: string
  monto: number
  formaPago: FormaPago
  concepto: string | null
  otId: number | null
  ventaPosId: number | null
  empleadoId: number | null
  /** Reintegro de una devolución (monto negativo: sale de la caja). */
  devolucionId?: number | null
  /** Mercado Pago (desde 3.0.0): pago u orden, y si se verificó (null = no es de Mercado Pago). */
  mpPaymentId?: string | null
  mpOrderId?: string | null
  mpVerificado?: boolean | null
  /** 55: propina de una mesa de la carta (es del mozo o del turno, no de la venta). */
  propina?: boolean
}

export interface GastoOperativo {
  id: number
  fecha: string
  monto: number
  categoria: string
  descripcion: string | null
  comprobante: string | null
  empleadoId: number | null
  /** "Pagado con": cuenta de Finanzas (null = Caja). */
  cuentaId: number | null
  /** Multi-local: a qué local se imputa (null = el de la caja, 'general' = gasto general). */
  localGasto?: string | null
}

export interface ResumenCaja {
  totalEfectivo: number
  totalTransferencia: number
  totalTarjeta: number
  /** QR de Mercado Pago (desde 3.0.0). */
  totalQr: number
  /** Transferencias verificadas con Mercado Pago (al alias). */
  totalTransferenciaMp: number
  /** Cobros con Mercado Pago que se registraron sin verificar (sin internet o sin soporte). */
  sinVerificar: CobroCaja[]
  /** Solo cobros (sin los reintegros de devoluciones). */
  totalIngresos: number
  /** 55: propinas de las mesas (entraron con su medio, pero no son ingresos: van a los mozos). */
  totalPropinas: number
  /** Reintegros de devoluciones del día, en positivo (restan del saldo y de su medio). */
  totalDevoluciones: number
  totalGastos: number
  saldoNeto: number
  cobros: CobroCaja[]
  gastos: GastoOperativo[]
  /** Saldo a favor de clientes usado en ventas del día (no es dinero: no suma a la caja). */
  saldoFavorUsado: number
}

export interface CierreCaja {
  id: number
  fecha: string
  totalEfectivo: number
  totalTransferencia: number
  totalTarjeta: number
  totalIngresos: number
  totalGastos: number
  saldoNeto: number
  cerradoPor: string
  notas: string | null
  // Cierre ciego (desde 2.9.0). En los cierres de antes quedan en null.
  fondoInicial: number | null
  efectivoEsperado: number | null
  efectivoContado: number | null
  transferenciaContado: number | null
  tarjetaContado: number | null
  /** Mercado Pago / QR contado (hoy se compara junto con Transferencias). */
  mpContado: number | null
  diferenciaEfectivo: number | null
  diferenciaTransferencia: number | null
  diferenciaTarjeta: number | null
  /** Mercado Pago (desde 3.0.0): esperado de los cobros verificados y su diferencia. */
  mpEsperado: number | null
  diferenciaMp: number | null
  motivoDiferencia: string | null
  fondoManana: number | null
  retiro: number | null
  /** Cuenta de Finanzas del retiro (id) o 'dueno'. */
  retiroDestino: string | null
  contadoPor: string | null
}

export interface CierreMes {
  id: number
  anio: number
  mes: number
  totalIngresos: number
  totalGastos: number
  margenOperativo: number
  otsCompletadas: number
  otsCanceladas: number
  productoMasVendido: string | null
  empleadoDestacado: string | null
  cerradoPor: string
  creadoEn: string
  /** Multi-local (3.9.0): 'todos', el local o la caja del cierre; null con 1 PC. */
  alcance?: string | null
}

export interface ResumenMes {
  anio: number
  mes: number
  totalIngresos: number
  totalGastos: number
  margenOperativo: number
  otsCompletadas: number
  otsCanceladas: number
  productoMasVendido: string | null
  empleadoDestacado: string | null
}

export interface DatosComparativo {
  ingresos: number
  gastos: number
  otsCompletadas: number
  ticketPromedio: number
}

export const CATEGORIAS_GASTO = [
  'Servicios',
  'Alquiler',
  'Insumos',
  'Transporte',
  'Personal',
  'Impuestos',
  'Mantenimiento',
  'Marketing',
  'Otro',
] as const

export const FORMAS_PAGO_CAJA: { value: FormaPago; label: string }[] = [
  { value: 'efectivo',      label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta',       label: 'Tarjeta' },
]

export const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
] as const
