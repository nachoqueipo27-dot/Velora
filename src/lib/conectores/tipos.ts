// Conectores de tiendas online (42): Tiendanube y Mercado Libre. La misma forma que arma el servidor
// (supabase/functions/_shared/conectores-core.ts): montos en centavos.

export type TipoConector = 'tiendanube' | 'mercadolibre'
export const TIPOS_CONECTOR: TipoConector[] = ['tiendanube', 'mercadolibre']
export const NOMBRE_CONECTOR: Record<TipoConector, string> = { tiendanube: 'Tiendanube', mercadolibre: 'Mercado Libre' }

export type EstadoConector = 'sin_conectar' | 'vinculando' | 'activo' | 'desconectado'

export interface OpcionesConector {
  /** Cada venta del local baja el stock online. */
  stock: boolean
  /** Mismo precio que en el local (apagado de fábrica: online se puede cobrar distinto). */
  precios: boolean
  /** Las ventas online se registran en Velora. */
  ventas: boolean
  /** Pausar la publicación cuando queda sin stock (y reactivarla al reponer). */
  pausar: boolean
  /** Mercado Libre con stock por depósito (deshabilitado por ahora). */
  depositos: boolean
}
export const OPCIONES_FABRICA: OpcionesConector = { stock: true, precios: false, ventas: true, pausar: true, depositos: false }

export interface Conector {
  id: number
  tipo: TipoConector
  cuenta: string | null
  cuentaUrl: string | null
  estado: EstadoConector
  opciones: OpcionesConector
  /** Locales cuyo stock se publica (sumados). null = el de la PC que procesa. */
  localesStock: string[] | null
  stockSeguridad: number
  /** dispositivo_uid de la PC que procesa ('local' con 1 PC). */
  pcProcesa: string | null
  confirmadoEn: string | null
  ultimaSync: string | null
}

export interface FilaCatalogo {
  externo: string
  variante: string
  nombre: string
  sku: string | null
  codigo: string | null
  stock: number | null
  precio: number | null
  estado: 'activo' | 'pausado'
  url: string | null
  full: boolean
  pack: boolean
}

export interface ItemOrden { externo: string; variante: string; sku: string | null; nombre: string; cantidad: number; precioUnitario: number }
export type EstadoOrden = 'pagada' | 'pendiente' | 'cancelada' | 'devuelta'
export interface OrdenOnline {
  externo: string
  numero: string
  estado: EstadoOrden
  fecha: string
  items: ItemOrden[]
  total: number
  comision: number | null
  envio: number
  cliente: { externo: string | null; nombre: string; documento: string | null; email: string | null; telefono: string | null } | null
}

export interface EventoConector {
  id: number
  version: string
  recurso: 'orden' | 'producto' | 'cuenta'
  externo: string
  datos: unknown
}

export interface CambioOnline { clave: string; externo: string; variante: string; stock?: number; precio?: number; pausar?: boolean; reactivar?: boolean }
export interface ResultadoCambio { clave: string; ok: boolean; error?: string; estadoOnline?: 'activo' | 'pausado' }

export type EstadoVinculo = 'vinculado' | 'revisar' | 'ignorado'
export type MotivoRevisar = 'sin_codigo' | 'no_encontrado' | 'stock_distinto' | 'pack' | 'borrado' | 'nuevo'

export interface Vinculo {
  id: number
  conector: TipoConector
  externo: string
  variante: string
  productoId: number | null
  productoNombre: string | null
  nombreExterno: string
  sku: string | null
  codigo: string | null
  url: string | null
  estado: EstadoVinculo
  motivo: MotivoRevisar | null
  como: 'sku' | 'codigo' | 'manual' | null
  unidades: number
  esFull: boolean
  stockOnline: number | null
  estadoOnline: 'activo' | 'pausado' | null
  pausado: boolean
  stockPublicado: number | null
}
