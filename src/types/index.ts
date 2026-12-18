import type { RubroId } from '../lib/rubros'

export interface OnboardingData {
  // Paso 1
  nombreNegocio: string
  direccion: string
  telefono: string
  email: string
  logo: string | null
  // Paso 2
  adminNombre: string
  adminDni: string
  adminPassword: string
  adminPreguntaId: string
  adminRespuestaSeguridad: string
  // Paso 3 (59): ¿Qué negocio tenés?
  rubro: RubroId | ''
  rubroSecundario: RubroId | null
  // Paso 4
  moneda: 'ARS' | 'USD'
  tema: 'dark' | 'light'
  /** Solo en onboardings de antes de 59 (se convierte a módulos). */
  funcionesHabilitadas?: string[]
}

export interface Usuario {
  id: number
  nombre: string
  rol: string
  avatar: string | null
}

export type EstadoOT =
  | 'recepcion'
  | 'en_proceso'
  | 'finalizado'
  | 'entregado'
  | 'cancelado'
