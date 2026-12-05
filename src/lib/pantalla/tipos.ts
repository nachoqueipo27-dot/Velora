// Pantalla externa (desde 3.3.0). Tipos y valores puros: los usan la ventana del cajero y las
// ventanas externas (que no tienen acceso a la base). Nada de costos, márgenes ni datos de caja.

/** Lo que el cliente ve en una pantalla de Pagos. */
export type Momento =
  | 'escaneando' | 'cobrando' | 'transferencia' | 'transferencia-recibida'
  | 'procesando' | 'rechazado' | 'gracias' | 'reposo'

export interface ItemCliente {
  nombre: string
  /** Ya formateada: "× 2", "0,250 kg". */
  cantidad: string
  /** Centavos. */
  subtotal: number
  /** Etiqueta de la promo aplicada ("2x1"), si hay. */
  promo: string | null
}

export interface EstadoCliente {
  momento: Momento
  items: ItemCliente[]
  /** Centavos. */
  total: number
  /** Lo que ahorró con promociones (centavos). */
  ahorro: number
  /** Promos aplicadas en la venta ("2x1 · Galletitas"). */
  promosVenta: string[]
  /** Cobrando con QR: los datos del QR (los mismos que ve el cajero) y cuándo vence (ISO). */
  qr: { datos: string; vence: string } | null
  /** Transferencia al alias. Con `banco` (4.0.4): la cuenta de otro banco, que el cajero confirma a mano. */
  transferencia: { alias: string; titular: string; banco?: string; cbu?: string } | null
  /** Procesando / rechazado: el medio ("QR Mercado Pago"). */
  medio: string | null
  /** Gracias: vuelto en efectivo, cupón y link de reseñas (si están activados). */
  gracias: { vuelto: number; cuponPct: number | null; resena: string | null } | null
  /** Reposo y pie: datos públicos del negocio. */
  negocio: { nombre: string; logo: string | null; mensaje: string; aceptamos: string }
  promosVigentes: { nombre: string; etiqueta: string }[]
}

export const ESTADO_VACIO: EstadoCliente = {
  momento: 'reposo', items: [], total: 0, ahorro: 0, promosVenta: [], qr: null, transferencia: null, medio: null, gracias: null,
  negocio: { nombre: '', logo: null, mensaje: '', aceptamos: '' }, promosVigentes: [],
}

// ── Configuración (Configuración → Punto de venta → Pantalla externa) ────────

export type UsoMonitor = 'pagos' | 'videos' | 'off'

export interface OpcionesMonitor {
  uso: UsoMonitor
  /** Pagos: muestra la venta en curso (si no, queda en reposo). */
  duplicar: boolean
  orientacion: 'horizontal' | 'vertical'
  letraGrande: boolean
  /** Pagos: el QR de Mercado Pago grande al cobrar. */
  qrGrande: boolean
  /** Pagos: cupón y QR de reseña en el "Gracias". */
  cuponResena: boolean
  /** Videos: muestra el QR o el alias mientras se cobra y vuelve a los videos. */
  pasarAPagos: boolean
  bucle: boolean
  sinSonido: boolean
  /** Por qué parlante suena esta pantalla (38c): los videos y el ding del cobro. null = la
   *  predeterminada de Windows. Se guarda el nombre además del id: el id de Chromium puede cambiar. */
  salidaAudio: SalidaAudio | null
  /** Volumen de los videos de esta pantalla (0 a 100). null = el del sonido del cobro. */
  volumen: number | null
}

/** Un parlante de la PC, como lo ve la ventana de la pantalla externa. */
export interface SalidaAudio { id: string; nombre: string }

/** Lo que la ventana de una pantalla le cuenta a la del cajero sobre su sonido (38c). */
export interface EstadoAudio {
  clave: string
  /** Los parlantes que ve esa ventana (sin "predeterminado" ni "comunicaciones"). */
  salidas: SalidaAudio[]
  /** Windows dio los nombres (si no, son "Salida 1, Salida 2…"). */
  conNombres: boolean
  /** id de la salida que está usando ('' = la predeterminada de Windows). */
  usada: string
  /** Se eligió un parlante que no está conectado (suena por la predeterminada). */
  elegidaNoEsta: boolean
  /** Windows no dejó reproducir con sonido sin un clic: la causa (los videos siguen, mudos). */
  bloqueado: string | null
}

export const OPCIONES_POR_DEFECTO: OpcionesMonitor = {
  uso: 'off', duplicar: true, orientacion: 'horizontal', letraGrande: false, qrGrande: true, cuponResena: true,
  pasarAPagos: true, bucle: true, sinSonido: true, salidaAudio: null, volumen: null,
}

export interface ArchivoPantalla {
  /** Nombre del archivo dentro de <datos de la app>/pantalla/. */
  archivo: string
  /** Nombre original, para mostrar. */
  nombre: string
  tipo: 'video' | 'imagen'
  /** Segundos (videos), si se pudo leer. */
  duracion: number | null
  /** No se pudo reproducir (se saltea). */
  error: string | null
}

export interface ConfigPantalla {
  monitores: Record<string, OpcionesMonitor>
  /** Volumen del sonido de "Gracias" y "Recibimos tu transferencia" (0 a 100). */
  volumen: number
  silencio: boolean
  /** Cuánto dura cada imagen en Videos. */
  segundosImagen: number
  archivos: ArchivoPantalla[]
  /** Opciones para la próxima pantalla que se configure (38b: se copiaron de otra PC que no tenía
   *  dónde aplicarse porque esta no tenía una segunda pantalla). null = las de fábrica. */
  predeterminadas?: OpcionesMonitor | null
}

export const CONFIG_POR_DEFECTO: ConfigPantalla = { monitores: {}, volumen: 60, silencio: false, segundosImagen: 8, archivos: [], predeterminadas: null }

/** Lo que reciben las ventanas externas (sin nada de la base): la config y la carpeta de archivos. */
export interface ConfigPublica extends ConfigPantalla { carpeta: string }

export interface MonitorInfo {
  clave: string
  nombre: string
  ancho: number
  alto: number
  x: number
  y: number
  escala: number
  principal: boolean
  /** Modelo que informa el monitor ("LG TV"), si Windows lo sabe (38c). */
  modelo?: string | null
}

/** Etiqueta de la ventana de un monitor (Tauri admite letras, números y guiones). */
export const etiquetaVentana = (clave: string) => `pantalla-${clave.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`

// Eventos entre ventanas.
export const EV_ESTADO = 'pantalla:estado'
export const EV_CONFIG = 'pantalla:config'
export const EV_PEDIR = 'pantalla:pedir'
export const EV_DEMO = 'pantalla:demo'
export const EV_ERROR_ARCHIVO = 'pantalla:error-archivo'
export const EV_DESCONECTADA = 'pantalla:desconectada'
/** 38c: la ventana externa cuenta sus parlantes y cuál usa (EstadoAudio). */
export const EV_AUDIO = 'pantalla:audio'
/** 38c: la del cajero pide que todas vuelvan a contar su sonido. */
export const EV_PEDIR_AUDIO = 'pantalla:pedir-audio'
/** 38c: "Probar sonido": un tono corto por la salida de esa pantalla ({ clave }). */
export const EV_PROBAR_SONIDO = 'pantalla:probar-sonido'

/** Momentos en que una pantalla de Videos con "Pasar a Pagos durante el cobro" muestra el cobro. */
export const MOMENTOS_DE_COBRO: Momento[] = ['cobrando', 'transferencia', 'transferencia-recibida', 'procesando', 'rechazado']

/** Venta de ejemplo para "Probar" y la vista previa (sin datos reales). */
export function ejemploCliente(momento: Momento, base: EstadoCliente): EstadoCliente {
  const items: ItemCliente[] = [
    { nombre: 'Gaseosa cola 1,5 L', cantidad: '× 2', subtotal: 600000, promo: null },
    { nombre: 'Pan lactal grande', cantidad: '× 1', subtotal: 250000, promo: null },
    { nombre: 'Galletitas de agua', cantidad: '× 2', subtotal: 180000, promo: '2x1' },
    { nombre: 'Yerba mate 1 kg', cantidad: '× 1', subtotal: 480000, promo: null },
  ]
  return {
    ...base, momento, items, total: 1510000, ahorro: 180000, promosVenta: ['2x1 · Galletitas de agua'],
    qr: momento === 'cobrando' ? { datos: 'https://www.mercadopago.com.ar/ejemplo-velora', vence: new Date(Date.now() + 15 * 60_000).toISOString() } : null,
    transferencia: { alias: 'mi.negocio.mp', titular: base.negocio.nombre || 'Tu negocio' },
    medio: 'QR Mercado Pago',
    gracias: { vuelto: 490000, cuponPct: 10, resena: null },
  }
}

/** Carpeta de los videos e imágenes, dentro de los datos de la app. */
export const CARPETA_PANTALLA = 'pantalla'
