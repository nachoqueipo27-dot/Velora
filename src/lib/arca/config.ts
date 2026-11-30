import { create } from 'zustand'
import { getDb } from '../../db'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import type { Alicuota, CondicionComercio } from './tipos'
import { TIPOS_DE, PROXIMAMENTE } from './tipos'

// Configuración de la facturación electrónica (40). En `configuracion` (de esta PC): cada PC tiene
// su certificado y su punto de venta. Los parámetros fiscales (umbral del consumidor final, QR)
// están en la tabla parametros_fiscales.

export type Entorno = 'produccion' | 'homologacion'

export interface DatosFiscales {
  cuit: string
  razonSocial: string
  fantasia: string
  condicion: CondicionComercio
  iibb: string
  inicioActividades: string
  domicilio: string
}

export interface Conexion {
  entorno: Entorno
  alias: string
  ptoVta: number | null
  /** El asistente llegó al final (probado). */
  conectado: boolean
  /** Vencimiento del certificado (segundos Unix). */
  certVence: number | null
  /** Asistente avanzado: ver Homologación. */
  avanzado: boolean
}

export type Cuando = 'siempre' | 'preguntar' | 'pide' | 'medios'
export type QueEntregar = 'factura' | 'ticket' | 'preguntar'

export interface Facturacion {
  modo: 'velora' | 'arca'
  cuando: Cuando
  porMedio: Record<string, QueEntregar>
  /** Tipos que aparecen al cobrar. */
  tipos: number[]
  porDefecto: number
  ivaDefecto: Alicuota
  clienteDefecto: 'cf' | 'datos'
  ncDevolucion: 'sola' | 'preguntar'
  concepto: 'auto' | 'productos' | 'servicios'
  senas: 'turno' | 'sena'
  envio: 'imprimir' | 'imprimir_whatsapp' | 'whatsapp'
  /** 40b: categoría del Monotributo ('A'…'K'; '' sin elegir). */
  categoriaMono: string
  /** 42: las ventas de Tiendanube y Mercado Libre: facturar solas, no facturar o preguntar (Inicio las lista). */
  online: 'factura' | 'no' | 'preguntar'
}

export const FISCAL_VACIO: DatosFiscales = { cuit: '', razonSocial: '', fantasia: '', condicion: 'mono', iibb: '', inicioActividades: '', domicilio: '' }
export const CONEXION_VACIA: Conexion = { entorno: 'produccion', alias: 'velora', ptoVta: null, conectado: false, certVence: null, avanzado: false }
export const FACTURACION_FABRICA: Facturacion = {
  modo: 'velora', cuando: 'preguntar',
  porMedio: { efectivo: 'preguntar', tarjeta: 'factura', qr: 'factura', transferencia: 'factura', cuenta_corriente: 'preguntar' },
  tipos: [], porDefecto: 0, ivaDefecto: '21', clienteDefecto: 'cf', ncDevolucion: 'sola', concepto: 'auto', senas: 'turno', envio: 'imprimir', categoriaMono: '',
  online: 'preguntar',
}

export const CLAVE_FISCAL = 'arca_fiscal'
export const CLAVE_CONEXION = 'arca_conexion'
export const CLAVE_FACTURACION = 'arca_facturacion'
/** Token y firma del WSAA (caché de ~12 h). No se copia a otra PC. */
export const CLAVE_TICKET = 'arca_ticket_acceso'
/** Condiciones de IVA del receptor por clase (de FEParamGetCondicionIvaReceptor). */
export const CLAVE_CONDICIONES = 'arca_condiciones_receptor'

async function leer<T>(clave: string, base: T): Promise<T> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [clave])
  try { return { ...base, ...(f[0] ? JSON.parse(f[0].valor) : {}) } } catch { return { ...base } }
}
async function guardar(clave: string, v: unknown) {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [clave, JSON.stringify(v)])
}

export const leerFiscal = () => leer(CLAVE_FISCAL, FISCAL_VACIO)
export const leerConexion = () => leer(CLAVE_CONEXION, CONEXION_VACIA)
export async function leerFacturacion(): Promise<Facturacion> {
  const f = await leer(CLAVE_FACTURACION, FACTURACION_FABRICA)
  return { ...f, porMedio: { ...FACTURACION_FABRICA.porMedio, ...f.porMedio } }
}
/** Conectar o cambiar la configuración de ARCA: solo el dueño. */
function soloDueno() {
  if (!useAuthGlobalStore.getState().usuario?.esAdminGeneral) throw new Error('Solo el dueño puede cambiar la configuración de ARCA.')
}
export async function guardarFiscal(d: DatosFiscales) { soloDueno(); await guardar(CLAVE_FISCAL, d); await useArca.getState().cargar() }
export async function guardarConexion(c: Conexion) { soloDueno(); await guardar(CLAVE_CONEXION, c); await useArca.getState().cargar() }
export async function guardarFacturacion(f: Facturacion) { soloDueno(); await guardar(CLAVE_FACTURACION, f); await useArca.getState().cargar() }

/** Tipos habilitados al cobrar: los elegidos (o, si no se eligió nada, los de su condición sin los "próximamente"). */
export function tiposHabilitados(fiscal: DatosFiscales, f: Facturacion): number[] {
  const posibles = TIPOS_DE[fiscal.condicion].filter(t => !PROXIMAMENTE.has(t))
  const elegidos = f.tipos.filter(t => posibles.includes(t))
  return elegidos.length ? elegidos : posibles.filter(t => ![9, 4, 15, 7, 2, 12].includes(t))
}
export const tipoPorDefecto = (fiscal: DatosFiscales, f: Facturacion) => {
  const h = tiposHabilitados(fiscal, f)
  return h.includes(f.porDefecto) ? f.porDefecto : h[0] ?? (fiscal.condicion === 'ri' ? 6 : 11)
}

/** ¿Esta PC factura con ARCA? (modo ARCA, conectada y con punto de venta). */
export const factura = (c: Conexion, f: Facturacion) => f.modo === 'arca' && c.conectado && !!c.ptoVta

export const useArca = create<{ listo: boolean; fiscal: DatosFiscales; conexion: Conexion; facturacion: Facturacion; cargar: () => Promise<void> }>(set => ({
  listo: false, fiscal: FISCAL_VACIO, conexion: CONEXION_VACIA, facturacion: FACTURACION_FABRICA,
  cargar: async () => {
    const [fiscal, conexion, facturacion] = await Promise.all([leerFiscal(), leerConexion(), leerFacturacion()])
    set({ fiscal, conexion, facturacion, listo: true })
  },
}))

// ── Parámetros fiscales ──────────────────────────────────────────────────────
export async function parametro(clave: string, porDefecto: string): Promise<string> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM parametros_fiscales WHERE clave = ?', [clave])
  return f[0]?.valor ?? porDefecto
}
/** Desde este total (centavos) hay que identificar al consumidor final. */
export const umbralConsumidorFinal = async () => Number(await parametro('umbral_identificar_cf', '1000000000'))
export const prefijoQR = () => parametro('qr_url', 'https://www.arca.gob.ar/fe/qr/?p=')
