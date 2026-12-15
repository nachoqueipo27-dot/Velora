import { create } from 'zustand'
import { getDb } from '../../db'

// Gastronomía (53): los modos de atención y los mozos.
//  - Los modos van en la configuración (clave `gastronomia`): por ahora solo cambian lo que se ve
//    (sin "Salón con mesas" no aparecen el plano ni los QR).
//  - Los mozos son los empleados con empleados.mozo = 1 (viajan con los empleados).

export const CLAVE_GASTRONOMIA = 'gastronomia'
/** Si el plano del salón falta publicar (lib/gastronomia/plano.ts). */
export const CLAVE_PLANO = 'gastronomia_plano'

export type ModoGastronomia = 'salon' | 'mostrador' | 'llevar'

export interface ConfigGastronomia {
  modos: ModoGastronomia[]
  /**
   * 58: por qué estación sale cada categoría (id de la categoría en esta PC → uid de la estación).
   * Cada categoría sale por una sola. null = todavía no se armó (la primera vez se arma desde el
   * sector que tenían los productos: lib/gastronomia/estaciones.ts).
   */
  categorias: Record<string, string> | null
}

export const GASTRONOMIA_FABRICA: ConfigGastronomia = { modos: ['salon'], categorias: null }

export const MODOS: { id: ModoGastronomia; titulo: string; ayuda: string }[] = [
  { id: 'salon', titulo: 'Salón con mesas', ayuda: 'La gente se sienta y el mozo la atiende. Prende el plano del salón y el QR de cada mesa.' },
  { id: 'mostrador', titulo: 'Mostrador', ayuda: 'Piden y pagan en la caja, y retiran en el mostrador o se sientan donde quieren.' },
  { id: 'llevar', titulo: 'Para llevar y delivery', ayuda: 'Pedidos para retirar o para mandar, también los de la carta online.' },
]

const normalizar = (c: Partial<ConfigGastronomia> | null | undefined): ConfigGastronomia => {
  const modos = Array.isArray(c?.modos) ? c!.modos.filter((m): m is ModoGastronomia => MODOS.some(x => x.id === m)) : GASTRONOMIA_FABRICA.modos
  const cats = c?.categorias && typeof c.categorias === 'object' && !Array.isArray(c.categorias)
    ? Object.fromEntries(Object.entries(c.categorias).filter(([k, v]) => /^\d+$/.test(k) && typeof v === 'string' && !!v))
    : null
  return { modos: modos.length ? [...new Set(modos)] : GASTRONOMIA_FABRICA.modos, categorias: cats }
}

interface EstadoGastronomia { config: ConfigGastronomia; cargada: boolean }
export const useGastronomia = create<EstadoGastronomia>(() => ({ config: GASTRONOMIA_FABRICA, cargada: false }))

export async function leerConfigGastronomia(): Promise<ConfigGastronomia> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_GASTRONOMIA])
  let c: ConfigGastronomia
  try { c = normalizar(f[0] ? JSON.parse(f[0].valor) : null) } catch { c = normalizar(null) }
  useGastronomia.setState({ config: c, cargada: true })
  return c
}

/** Guarda lo que cambió (lo que no viene queda como estaba: los modos y las categorías se guardan por separado). */
export async function guardarConfigGastronomia(c: Partial<ConfigGastronomia>): Promise<void> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_GASTRONOMIA])
  let actual: Partial<ConfigGastronomia> = {}
  try { actual = f[0] ? JSON.parse(f[0].valor) : {} } catch { actual = {} }
  const limpia = normalizar({ ...actual, ...c })
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_GASTRONOMIA, JSON.stringify(limpia)])
  useGastronomia.setState({ config: limpia, cargada: true })
}

export const conSalon = (c: ConfigGastronomia) => c.modos.includes('salon')

// ── Los mozos ────────────────────────────────────────────────────────────────

export interface EmpleadoMozo { id: number; nombre: string; mozo: boolean }

/** Los empleados activos y si atienden mesas. */
export async function listarMozos(): Promise<EmpleadoMozo[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; mozo: number | null }[]>('SELECT id, nombre, mozo FROM empleados WHERE activo = 1 ORDER BY nombre COLLATE NOCASE')
  return f.map(e => ({ id: e.id, nombre: e.nombre, mozo: e.mozo === 1 }))
}

export async function marcarMozo(id: number, mozo: boolean): Promise<void> {
  const db = await getDb()
  await db.execute('UPDATE empleados SET mozo = ?, actualizado_en = ? WHERE id = ?', [mozo ? 1 : 0, new Date().toISOString(), id])
}
