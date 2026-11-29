// Corre prepararBase (tablas + migraciones) sobre una copia de una base existente y muestra el resultado.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { TABLAS_SYNC } from '../../src/sync/esquema'

const db = abrirBase(process.argv[2])
;(globalThis as any).__baseVelora = db
const antes = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM cierres_caja')
await prepararBase(db as any)
const despues = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM cierres_caja')
const sinUid: string[] = []
for (const t of TABLAS_SYNC) {
  const f = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${t} WHERE uid IS NULL`)
  if (f[0].n) sinUid.push(`${t}:${f[0].n}`)
}
const sql = await db.select<{ sql: string }[]>(`SELECT sql FROM sqlite_master WHERE name IN ('cierres_caja', 'aperturas_caja', 'ux_cierres_caja_fecha')`)
console.log({ cierresAntes: antes[0].n, cierresDespues: despues[0].n, sinUid, migraciones: (await db.select<any[]>('SELECT id FROM _migraciones')).map(m => m.id).slice(-2) })
console.log(sql.map(s => s.sql.split('\n')[0] + ' … ' + (s.sql.includes('UNIQUE') ? 'con UNIQUE' : 'sin UNIQUE')).join('\n'))
