// Lista las tablas y columnas de una base nueva (para armar src/sync/esquema.ts).
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'

const ruta = process.argv[2] ?? ':memory:'
const db = abrirBase(ruta)
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
const tablas = await db.select<{ name: string }[]>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
for (const t of tablas) {
  const cols = await db.select<{ name: string; type: string; pk: number }[]>(`PRAGMA table_info(${t.name})`)
  const fks = await db.select<{ from: string; table: string }[]>(`PRAGMA foreign_key_list(${t.name})`)
  const idx = await db.select<{ name: string; unique: number }[]>(`PRAGMA index_list(${t.name})`)
  const unicos = []
  for (const i of idx.filter(x => x.unique)) {
    const c = await db.select<{ name: string }[]>(`PRAGMA index_info(${i.name})`)
    unicos.push(c.map(x => x.name).join('+'))
  }
  console.log(`${t.name}: ${cols.map(c => c.name + (c.pk ? '*' : '')).join(', ')}`)
  if (fks.length) console.log(`   fk: ${fks.map(f => `${f.from}→${f.table}`).join(', ')}`)
  if (unicos.length) console.log(`   únicos: ${unicos.join(' | ')}`)
}
