import { create } from 'zustand'
import { getDb } from '../db'
import { exigirEditar } from '../lib/permisos'
import { registrarActividad } from '../lib/registrarActividad'
import { BALANZA_POR_DEFECTO, type ConfigBalanza } from '../lib/balanza'

// Opciones del lector de códigos. Viven en configuracion → clave 'escaneo' (JSON).
// Layout las carga al arrancar porque el lector las usa en todas las pantallas.

/** Qué hace Enter sobre la barra de "código desconocido" del punto de venta. */
export type AccionDesconocido = 'opciones' | 'alta' | 'borrador' | 'producto_x'

export interface EscaneoConfig {
  /** Sonido al escanear (encontrado / desconocido). */
  sonido: boolean
  accionDesconocido: AccionDesconocido
  /** Códigos de balanza (3.5.0), apagados por defecto. */
  balanza: ConfigBalanza
  /** «Lector o PC lenta» (4.2.2): acepta pausas más largas entre los caracteres de un escaneo. */
  lectorLento: boolean
}

export const ESCANEO_DEFAULT: EscaneoConfig = { sonido: true, accionDesconocido: 'opciones', balanza: BALANZA_POR_DEFECTO, lectorLento: false }

const CLAVE = 'escaneo'

interface EscaneoStore {
  config: EscaneoConfig
  cargar: () => Promise<void>
  guardar: (cambios: Partial<EscaneoConfig>) => Promise<void>
  /** Código para el que se pidió "Darlo de alta" desde otra pantalla (lo toma Inventario). */
  altaPendiente: string | null
  pedirAlta: (codigo: string) => void
  tomarAltaPendiente: () => string | null
  /** Ya hubo al menos un escaneo en esta sesión de la app (el aparato no se puede detectar, solo sus escaneos). */
  lectorVisto: boolean
}

export const useEscaneoStore = create<EscaneoStore>((set, get) => ({
  config: ESCANEO_DEFAULT,
  altaPendiente: null,
  lectorVisto: false,
  pedirAlta: (codigo) => set({ altaPendiente: codigo }),
  tomarAltaPendiente: () => {
    const codigo = get().altaPendiente
    if (codigo) set({ altaPendiente: null })
    return codigo
  },

  cargar: async () => {
    const db = await getDb()
    const filas = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
    let config = ESCANEO_DEFAULT
    if (filas.length) {
      try {
        const leido = JSON.parse(filas[0].valor)
        config = { ...ESCANEO_DEFAULT, ...leido, balanza: { ...BALANZA_POR_DEFECTO, ...(leido?.balanza ?? {}) } }
      } catch { /* valor corrupto: default */ }
    }
    set({ config })
  },

  guardar: async (cambios) => {
    exigirEditar('configuracion')
    const config = { ...get().config, ...cambios }
    const db = await getDb()
    await db.execute(
      `INSERT INTO configuracion (clave, valor) VALUES (?, ?)
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
      [CLAVE, JSON.stringify(config)]
    )
    set({ config })
    await registrarActividad({ modulo: 'Configuración', accion: 'Editó las opciones del lector de códigos' })
  },
}))
