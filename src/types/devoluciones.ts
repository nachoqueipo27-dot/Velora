export type TipoDevolucion = 'ot' | 'pos'

/** Cómo se le devuelve al cliente (desde 2.3.0; null en las devoluciones anteriores). */
export type ResolucionDevolucion = 'dinero' | 'cambio' | 'saldo'

/** Por qué un ítem devuelto no vuelve al stock. */
export const MOTIVOS_SIN_STOCK = ['Dañado', 'Abierto', 'Vencido'] as const

export const MOTIVOS_DEVOLUCION = [
  'Producto defectuoso',
  'Producto incorrecto',
  'Cambio de opinión',
  'Exceso de cantidad',
  'Otro',
] as const

export interface ItemDevolucion {
  id: number
  devolucionId: number
  productoId: number
  nombre: string
  cantidadOriginal: number
  cantidadDevuelta: number
  precioUnitario: number
  subtotalDevuelto: number
  vuelveStock: boolean
  motivoSinStock: string | null
}

export interface Devolucion {
  id: number
  numero: number
  tipo: TipoDevolucion
  otId: number | null
  ventaPosId: number | null
  clienteId: number | null
  clienteNombre: string | null
  motivo: string
  observacion: string | null
  totalDevuelto: number
  procesadoPor: string
  fecha: string
  resolucion: ResolucionDevolucion | null
  /** Forma de pago del reintegro (solo 'dinero'). */
  formaDevolucion: string | null
  /** Si se hizo fuera del plazo de cambio: cuántos días habían pasado y quién lo autorizó. */
  fueraPlazoDias: number | null
  autorizadoPor: string | null
  items: ItemDevolucion[]
}

// ─── Origen encontrado al buscar (paso 1 del modal) ────────────

export interface OrigenItem {
  /** Clave del ítem en el origen: items_venta_pos.id (POS) u ordenes_trabajo.id (OT, un solo ítem).
   *  No se usa productoId: dos "Producto X" de la misma venta tienen productoId 0. */
  itemId: number
  productoId: number
  nombre: string
  cantidadOriginal: number
  /** Lo que se pagó por unidad (centavos): con el descuento del ítem, las promos y el descuento general prorrateado. */
  precioUnitario: number
  /** Lo que se pagó por todo el ítem (para devolverlo entero sin perder centavos). */
  pagadoTotal?: number
  /** Precio de lista por unidad (para mostrar). */
  precioLista?: number
}

export interface OrigenDevolucion {
  tipo: TipoDevolucion
  otId: number | null
  ventaPosId: number | null
  clienteId: number | null
  clienteNombre: string | null
  numeroOrigen: number
  fecha: string
  totalOriginal: number
  /** Forma de pago con que se cobró (para devolver por el mismo medio). */
  formaPago: string | null
  items: OrigenItem[]
  /** Multi-local (3.8.0): "Caja 2 · Local Norte" si la venta es de otra caja (null si es de esta). */
  otraCaja?: string | null
  /** Multi-local (3.9.0): el local de la venta (para el reintegro de Mercado Pago). */
  localId?: string | null
}

// ─── Payload para crear una devolución ─────────────────────────

export interface ItemNuevaDevolucion {
  /** OrigenItem.itemId del que sale (para no confundir ítems con el mismo producto). */
  itemOrigenId: number
  productoId: number
  nombre: string
  cantidadOriginal: number
  cantidadDevuelta: number
  precioUnitario: number
  subtotalDevuelto: number
  vuelveStock: boolean
  motivoSinStock: string | null
}

export interface NuevaDevolucion {
  tipo: TipoDevolucion
  otId: number | null
  ventaPosId: number | null
  clienteId: number | null
  clienteNombre: string | null
  motivo: string
  observacion: string | null
  resolucion: ResolucionDevolucion
  /** 'dinero': forma de pago del reintegro. */
  formaDevolucion: string | null
  fueraPlazoDias: number | null
  /** Fuera de plazo: quién lo autorizó (el superior que puso su PIN, o quien atiende si su rol puede). */
  autorizadoPor?: string | null
  items: ItemNuevaDevolucion[]
}
