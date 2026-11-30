import { getDb } from '../../db'
import { URL_FUNCIONES } from '../funcionesNube'

// Topes del Monotributo (40b). NO van en el código: están en la tabla monotributo_categorias de
// Supabase (Ignacio los actualiza) y la app los baja como las cotizaciones, una vez por día, y los
// guarda en caché para usarlos sin internet.

export const CLAVE_TOPES = 'monotributo_categorias'
export const CATEGORIAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'] as const

export interface Tope { categoria: string; tope: number; vigenteDesde: string }
interface Cache { categorias: Tope[]; actualizado: string | null }

async function leerCache(): Promise<Cache> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_TOPES])
  try { return f[0] ? JSON.parse(f[0].valor) : { categorias: [], actualizado: null } } catch { return { categorias: [], actualizado: null } }
}

/** Baja los topes de Supabase (como mucho una vez por día) y los guarda. Sin internet, lo guardado. */
export async function topesMonotributo(forzar = false): Promise<Cache> {
  const c = await leerCache()
  const hoy = new Date().toISOString().slice(0, 10)
  if (!forzar && c.actualizado === hoy && c.categorias.length) return c
  try {
    const control = new AbortController()
    const t = setTimeout(() => control.abort(), 15000)
    const r = await (await fetch(`${URL_FUNCIONES}/monotributo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: control.signal })).json()
    clearTimeout(t)
    if (!r?.ok || !Array.isArray(r.categorias)) return c
    const nuevo: Cache = { categorias: r.categorias.map((x: any) => ({ categoria: String(x.categoria), tope: Number(x.tope_anual), vigenteDesde: String(x.vigente_desde) })), actualizado: hoy }
    const db = await getDb()
    await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_TOPES, JSON.stringify(nuevo)])
    return nuevo
  } catch { return c }
}

/** El tope vigente de una categoría en una fecha (el de vigente_desde más reciente que ya empezó). */
export function topeVigente(topes: Tope[], categoria: string, fecha = new Date().toISOString().slice(0, 10)): Tope | null {
  return topes.filter(t => t.categoria === categoria && t.vigenteDesde <= fecha).sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde))[0] ?? null
}
