export interface Cliente {
  id: number
  nombre: string
  telefono: string
  email: string
  direccion: string
  categoria: CategoriaCliente
  notas: string
  /** DNI o CUIT (opcional, '' si no se cargó). */
  documento: string
  /** 40 (ARCA): tipo de documento (80 CUIT, 86 CUIL, 96 DNI) y condición frente al IVA (códigos de ARCA). */
  tipoDoc?: number | null
  condicionIva?: number | null
  /** Acepta avisos por WhatsApp (39). null = según tenga teléfono (ver aceptaAvisos). */
  aceptaAvisos: boolean | null
  /** 39c: cumpleaños ('YYYY-MM-DD', opcional; año 1900 = no se sabe). */
  fechaNacimiento?: string | null
  /** 42e: lista de precios por defecto (null = Minorista). */
  listaPrecioId?: number | null
  creadoEn: string
  actualizadoEn: string
}

/** ¿Se le pueden mandar avisos por WhatsApp? Sin marcar, sí si tiene teléfono. */
export const aceptaAvisos = (c: Pick<Cliente, 'aceptaAvisos' | 'telefono'>) => c.aceptaAvisos ?? !!c.telefono?.trim()

export type CategoriaCliente =
  | 'General'
  | 'Frecuente'
  | 'VIP'
  | 'Mayorista'
  | 'Ocasional'

export const CATEGORIAS_CLIENTE: CategoriaCliente[] = [
  'General',
  'Frecuente',
  'VIP',
  'Mayorista',
  'Ocasional',
]

export interface LogComunicacion {
  id: number
  clienteId: number
  fecha: string
  responsable: string
  resumen: string
  creadoEn: string
}

export interface ClienteIndicadores {
  totalGastado: number
  cantidadOTs: number
  ultimaVisita: string | null
  productosMasComprados: string[]
}
