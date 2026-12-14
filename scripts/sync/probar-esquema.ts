// Test del mapa de sincronización (npm run test:sync): falla si una tabla de schema.ts no está en
// src/sync/esquema.ts, si una referencia apunta a una tabla que no viaja o si una columna *_id de
// una tabla que viaja no está en el mapa.
import { readFileSync } from 'node:fs'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ESQUEMA, ORDEN_SYNC, TABLAS_SYNC, destinos } from '../../src/sync/esquema'
import { COLUMNAS_SYNC } from '../../src/sync/disparadores'

const errores: string[] = []
const error = (m: string) => errores.push(m)

// 1. Todas las tablas de schema.ts están en el mapa (y al revés).
const schema = readFileSync(new URL('../../../src/db/schema.ts', import.meta.url), 'utf8') // desde scripts/sync/.salida
const deSchema = [...schema.matchAll(/sqliteTable\('([a-z_]+)'/g)].map(m => m[1])
for (const t of deSchema) if (!ESQUEMA[t]) error(`La tabla ${t} (schema.ts) no está en src/sync/esquema.ts: decidí su alcance.`)
for (const t of Object.keys(ESQUEMA)) if (!deSchema.includes(t)) error(`${t} está en esquema.ts pero no en schema.ts.`)

// 2. Contra una base nueva: columnas que existen, referencias completas.
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
// Columnas *_id que no son referencias a otra fila que viaje.
// (ids de Mercado Pago: son de Mercado Pago, no de otra fila de Velora; la serie de turnos repetidos
// es un texto propio de la serie, 39b; la reserva online es el id de Supabase, 48; el pedido online, 52; el pago de la mesa, 56)
const NO_SON_FK = new Set(['cobros_caja.mp_payment_id', 'cobros_caja.mp_order_id', 'senas_turno.mp_preferencia_id', 'citas.serie_id', 'citas.reserva_online_id', 'ventas_pos.pedido_online_id', 'ventas_pos.carta_sesion_id', 'venta_partes.pago_id'])
for (const t of TABLAS_SYNC) {
  const def = ESQUEMA[t]
  const cols = (await db.select<{ name: string; type: string; pk: number }[]>(`PRAGMA table_info(${t})`))
  if (!cols.length) { error(`La tabla ${t} no existe en la base.`); continue }
  const nombres = cols.map(c => c.name)
  if (!nombres.includes('uid')) error(`${t} no tiene la columna uid.`)
  for (const c of [...Object.keys(def.fks ?? {}), ...(def.excluir ?? []), ...(def.natural ?? [])]) {
    if (!nombres.includes(c)) error(`${t}.${c} está en el mapa pero no existe en la tabla.`)
  }
  for (const d of destinos(t)) {
    if (!ESQUEMA[d]) error(`${t} apunta a ${d}, que no está en el mapa.`)
    else if (ESQUEMA[d].alcance === 'local_solo') error(`${t} apunta a ${d}, que no viaja (local_solo).`)
  }
  for (const c of cols) {
    // Las excluidas no viajan: no hace falta traducirlas (39b: cita_id de cobros y ventas).
    if (c.pk || !/_id$/.test(c.name) || NO_SON_FK.has(`${t}.${c.name}`) || COLUMNAS_SYNC.includes(c.name) || def.excluir?.includes(c.name)) continue
    if (!def.fks?.[c.name]) error(`${t}.${c.name} parece una referencia y no está en fks (o agregala a NO_SON_FK).`)
  }
  if (def.alcance === 'dispositivo' && !(nombres.includes('dispositivo_uid') && nombres.includes('local_id'))) error(`${t} no tiene dispositivo_uid y local_id.`)
}
if (ORDEN_SYNC.length !== TABLAS_SYNC.length) error('El orden de sincronización no incluye todas las tablas.')
db.cerrar()

if (errores.length) {
  console.error(`✗ Mapa de sincronización: ${errores.length} problema(s)`)
  for (const e of errores) console.error('  - ' + e)
  process.exit(1)
}
console.log(`✓ Mapa de sincronización: ${deSchema.length} tablas en schema.ts, ${TABLAS_SYNC.length} viajan, ${deSchema.length - TABLAS_SYNC.length} quedan en la PC.`)
