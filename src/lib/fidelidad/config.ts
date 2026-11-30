import { getDb } from '../../db'

// Configuración → Fidelidad (42c): cómo se decide el estado de cada clienta y cuántos avisos de
// fidelidad puede recibir. Se guarda en `configuracion` (de esta PC) y se copia con el catálogo.

/** Desde cuántas visitas es frecuente. */
export type FrecuenteDesde = 3 | 4 | 5
/** Cuánto se tiene que atrasar (sobre su ritmo) para estar en riesgo. */
export type RiesgoSi = 'mitad' | 'ritmo' | 'doble'
/** Cuándo se la da por perdida. */
export type PerdidaSi = 'x3' | '6m' | '12m'
/** Máximo de avisos de fidelidad por clienta (todos los avisos de fidelidad juntos). */
export type MaxAvisos = 'semana' | '15d' | 'mes'

export interface ConfigFidelidad {
  frecuenteDesde: FrecuenteDesde
  riesgo: RiesgoSi
  perdida: PerdidaSi
  maxAvisos: MaxAvisos
}

export const CONFIG_FIDELIDAD_FABRICA: ConfigFidelidad = { frecuenteDesde: 3, riesgo: 'mitad', perdida: 'x3', maxAvisos: 'semana' }

export const CLAVE_FIDELIDAD = 'fidelidad'

export async function leerConfigFidelidad(): Promise<ConfigFidelidad> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_FIDELIDAD])
  try { return { ...CONFIG_FIDELIDAD_FABRICA, ...(f[0] ? JSON.parse(f[0].valor) : {}) } } catch { return { ...CONFIG_FIDELIDAD_FABRICA } }
}

export async function guardarConfigFidelidad(c: ConfigFidelidad): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_FIDELIDAD, JSON.stringify(c)])
}

/** Días entre avisos de fidelidad a la misma clienta. */
export const diasEntreAvisos = (m: MaxAvisos) => (m === 'semana' ? 7 : m === '15d' ? 15 : 30)
