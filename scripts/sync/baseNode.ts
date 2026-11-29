// Base de Velora sobre node:sqlite con la misma forma que tauri-plugin-sql (execute / select con '?').
// Solo para las pruebas de la sincronización.
import { DatabaseSync } from 'node:sqlite'

type Valor = string | number | bigint | null | Uint8Array
const limpiar = (p: unknown[]): Valor[] => p.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v as Valor))

export interface BaseNode {
  execute: (sql: string, params?: unknown[]) => Promise<{ rowsAffected: number; lastInsertId: number }>
  select: <T = any>(sql: string, params?: unknown[]) => Promise<T>
  cerrar: () => void
}

export function abrirBase(ruta: string): BaseNode {
  const d = new DatabaseSync(ruta)
  d.exec('PRAGMA journal_mode = WAL')
  return {
    execute: async (sql, params = []) => {
      if (!params.length) {
        // Varias sentencias (scripts BEGIN … COMMIT).
        const antes = Number((d.prepare('SELECT total_changes() AS n').get() as { n: number }).n)
        d.exec(sql)
        const despues = Number((d.prepare('SELECT total_changes() AS n').get() as { n: number }).n)
        const id = Number((d.prepare('SELECT last_insert_rowid() AS id').get() as { id: number }).id)
        return { rowsAffected: despues - antes, lastInsertId: id }
      }
      const r = d.prepare(sql).run(...limpiar(params))
      return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) }
    },
    select: async (sql, params = []) => d.prepare(sql).all(...limpiar(params)).map(o => ({ ...o })) as any,
    cerrar: () => d.close(),
  }
}
