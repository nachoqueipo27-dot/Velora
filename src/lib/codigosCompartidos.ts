import { create } from 'zustand'
import { getDb } from '../db'
import { verificadorValido } from './barras'
import { llamarConLicencia, soporteVigente } from './licencia'

// Base compartida de códigos de Velora (desde 3.4.0).
// Al escanear un código desconocido, si hay internet y el soporte está al día, Velora busca el
// nombre en Supabase (base compartida, solo código y nombre) y en Open Food Facts (lo consulta la
// Edge Function, no la PC). Y aporta en segundo plano el código y el nombre de los productos con
// código de fabricante. Nunca precios, costos, stock ni nada más del comercio.

export type FuenteNombre = 'velora' | 'off'
export interface Sugerencia { nombre: string; fuente: FuenteNombre }

export const TEXTO_FUENTE: Record<FuenteNombre, string> = {
  velora: 'Sugerido por la base de Velora',
  off: 'Sugerido por Open Food Facts',
}

/** Lo máximo que se espera la búsqueda antes de seguir a mano. */
export const ESPERA_BUSQUEDA_MS = 3000

/**
 * ¿Es un código de fabricante? EAN-13, EAN-8 o UPC-A con dígito verificador válido, sin los
 * prefijos de uso interno: 20–29 (balanza y códigos propios, como los 29… de Velora), 02 y 04
 * (circulación restringida) y, en EAN-8, los que empiezan con 0 o 2. Lo mismo valida Supabase.
 */
export function esCodigoFabricante(codigo: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(codigo) || !verificadorValido(codigo)) return false
  if (codigo.length === 8) return !/^[02]/.test(codigo)
  const ean = codigo.length === 12 ? '0' + codigo : codigo
  return !/^(2\d|02|04)/.test(ean)
}

/** Nombre que vale la pena compartir (no un borrador —PREFIJO_BORRADOR de inventarioStore— ni algo de una letra). */
const nombreValido = (n: string) => n.trim().length >= 3 && !n.startsWith('Producto sin nombre')

// ── Configuración (Configuración → Inventario) ───────────────────────────────

const CLAVE_COMPARTIR = 'codigos_compartir'
const CLAVE_BUSCAR = 'codigos_buscar_nombre'
const CLAVE_PENDIENTES = 'codigos_por_aportar'

interface ConfigCodigos { compartir: boolean; buscar: boolean }

async function leerKV(clave: string): Promise<string | null> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [clave])
  return f[0]?.valor ?? null
}
async function escribirKV(clave: string, valor: string): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [clave, valor])
}

export const useCodigosStore = create<ConfigCodigos & { cargada: boolean; cargar: () => Promise<void>; guardar: (c: Partial<ConfigCodigos>) => Promise<void> }>((set, get) => ({
  // Los dos prendidos por defecto.
  compartir: true,
  buscar: true,
  cargada: false,
  cargar: async () => {
    const [c, b] = await Promise.all([leerKV(CLAVE_COMPARTIR), leerKV(CLAVE_BUSCAR)])
    set({ compartir: c !== '0', buscar: b !== '0', cargada: true })
  },
  guardar: async (c) => {
    if (c.compartir !== undefined) await escribirKV(CLAVE_COMPARTIR, c.compartir ? '1' : '0')
    if (c.buscar !== undefined) await escribirKV(CLAVE_BUSCAR, c.buscar ? '1' : '0')
    set({ ...get(), ...c })
    if (c.compartir === false) await escribirKV(CLAVE_PENDIENTES, '[]')
  },
}))

async function config(): Promise<ConfigCodigos> {
  const s = useCodigosStore.getState()
  if (!s.cargada) await s.cargar().catch(e => console.error('config códigos', e))
  const { compartir, buscar } = useCodigosStore.getState()
  return { compartir, buscar }
}

// ── Buscar el nombre ─────────────────────────────────────────────────────────

const buscados = new Map<string, Promise<Sugerencia | null>>()

/** ¿Tiene sentido buscar este código? (config, soporte, internet y código de fabricante) */
export async function sePuedeBuscar(codigo: string): Promise<boolean> {
  return esCodigoFabricante(codigo) && soporteVigente() && navigator.onLine && (await config()).buscar
}

/**
 * Nombre sugerido para un código desconocido, o null (sin internet, sin soporte, no lo encontró o
 * tardó más de 3 segundos). Nunca lanza. Se recuerda por código mientras la app está abierta.
 */
export function buscarNombre(codigo: string): Promise<Sugerencia | null> {
  const conTope = (p: Promise<Sugerencia | null>) => Promise.race([p, new Promise<null>(r => setTimeout(() => r(null), ESPERA_BUSQUEDA_MS))])
  const previo = buscados.get(codigo)
  if (previo) return conTope(previo)
  const p = (async (): Promise<Sugerencia | null> => {
    if (!(await sePuedeBuscar(codigo))) return null
    const r = await llamarConLicencia('buscar-codigo', { codigo })
    if (!r.ok || typeof r.nombre !== 'string' || !r.nombre.trim()) return null
    return { nombre: r.nombre.trim().slice(0, 120), fuente: r.fuente === 'off' ? 'off' : 'velora' }
  })().catch(e => { console.error('buscar código', e); return null })
  buscados.set(codigo, p)
  // Si no se encontró (o falló), se puede volver a intentar más tarde.
  void p.then(s => { if (!s) setTimeout(() => buscados.delete(codigo), 60_000) })
  return conTope(p)
}

// ── Aportar ──────────────────────────────────────────────────────────────────

interface Aporte { codigo: string; nombre: string }

const MAX_PENDIENTES = 2000
const POR_PEDIDO = 200
let cola: Aporte[] = []
let temporizador: ReturnType<typeof setTimeout> | null = null
let enviando = false

/**
 * Suma código y nombre a la base compartida, en segundo plano (no espera ni avisa). Solo los
 * códigos de fabricante, y solo si «Compartir nombres de productos» está prendido.
 */
export function aportarCodigos(lista: Aporte[]): void {
  const validos = lista
    .map(a => ({ codigo: a.codigo.trim(), nombre: a.nombre.replace(/\s+/g, ' ').trim().slice(0, 120) }))
    .filter(a => esCodigoFabricante(a.codigo) && nombreValido(a.nombre))
  if (!validos.length) return
  cola.push(...validos)
  if (temporizador) clearTimeout(temporizador)
  temporizador = setTimeout(() => void enviar(), 2000)
}

/** Manda lo pendiente (lo que no salió por falta de internet queda guardado para la próxima). */
export async function enviar(): Promise<void> {
  if (enviando) return
  enviando = true
  try {
    const { compartir } = await config()
    if (!compartir || !soporteVigente()) { cola = []; return }
    let guardados: Aporte[] = []
    try { guardados = JSON.parse((await leerKV(CLAVE_PENDIENTES)) ?? '[]') } catch { guardados = [] }
    // El último nombre de cada código.
    const unicos = new Map<string, Aporte>()
    for (const a of [...guardados, ...cola]) unicos.set(a.codigo, a)
    cola = []
    let pendientes = [...unicos.values()].slice(-MAX_PENDIENTES)
    while (pendientes.length) {
      const tanda = pendientes.slice(0, POR_PEDIDO)
      const r = await llamarConLicencia('aportar-codigos', { lista: tanda })
      if (!r.ok && (r.error === 'sin_conexion' || r.error === 'error_interno' || r.error === 'demasiados_intentos')) break
      pendientes = pendientes.slice(POR_PEDIDO)
    }
    await escribirKV(CLAVE_PENDIENTES, JSON.stringify(pendientes))
  } catch (e) {
    console.error('aportar códigos', e)
  } finally {
    enviando = false
  }
}
