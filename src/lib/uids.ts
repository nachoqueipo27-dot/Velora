import { UUID_SQL } from '../sync/uid'

// Referencias guardadas en Configuración (desde 3.8.0): en lugar del id entero de la fila se guarda
// su uid, que es el mismo en todas las PCs de una licencia multi-local y no cambia cuando una PC se
// suma (ahí se rehacen los ids). Con 1 PC el uid se crea en el momento si la fila no lo tenía.

interface Base {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>
  select: <T = any>(sql: string, params?: unknown[]) => Promise<T>
}

const TABLA = /^[a-z_]+$/

/** uid de cada id (en el mismo orden; los que ya no existen se omiten). */
export async function uidsDe(db: Base, tabla: string, ids: number[]): Promise<string[]> {
  if (!TABLA.test(tabla)) throw new Error('Tabla inválida.')
  const limpios = [...new Set(ids.filter(n => Number.isInteger(n)))]
  if (!limpios.length) return []
  const lista = limpios.join(', ')
  await db.execute(`UPDATE ${tabla} SET uid = ${UUID_SQL} WHERE id IN (${lista}) AND uid IS NULL`)
  const f = await db.select<{ id: number; uid: string }[]>(`SELECT id, uid FROM ${tabla} WHERE id IN (${lista})`)
  const porId = new Map(f.map(x => [x.id, x.uid]))
  return limpios.map(id => porId.get(id)).filter((u): u is string => !!u)
}

/** id local de cada referencia guardada: uid (texto) o, si quedó de antes, el id (número). */
export async function idsDe(db: Base, tabla: string, refs: unknown[]): Promise<number[]> {
  if (!TABLA.test(tabla)) throw new Error('Tabla inválida.')
  const uids = refs.filter((r): r is string => typeof r === 'string' && /^[0-9a-f-]{8,64}$/i.test(r))
  const viejos = refs.filter((r): r is number => Number.isInteger(r))
  const r: number[] = [...viejos]
  for (let i = 0; i < uids.length; i += 400) {
    const parte = uids.slice(i, i + 400)
    const f = await db.select<{ id: number }[]>(`SELECT id FROM ${tabla} WHERE uid IN (${parte.map(() => '?').join(', ')})`, parte)
    r.push(...f.map(x => x.id))
  }
  return [...new Set(r)]
}
