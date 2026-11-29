// Prueba de los disparadores: insertar, cambiar solo el stock (no sube), cambiar el precio, borrar.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { hayDisparadores, instalarDisparadores, quitarDisparadores } from '../../src/sync/disparadores'

const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
const salida = async () => (await db.select<any[]>('SELECT tabla, op, uid FROM _sync_salida ORDER BY id')).map(f => `${f.tabla}:${f.op}`)
const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
ok(await hayDisparadores(db) === 0, 'sin disparadores al arrancar (1 PC)')
await db.execute(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en) VALUES ('Antes', 'simple', 100, 'x', 'x')`)
await instalarDisparadores(db)
ok(await hayDisparadores(db) > 100, `disparadores instalados (${await hayDisparadores(db)})`)
ok((await db.select<any[]>(`SELECT uid FROM productos WHERE nombre = 'Antes'`))[0].uid !== null, 'uid completado en filas viejas')
await db.execute(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en) VALUES ('Yerba', 'simple', 100, 'x', 'x')`)
const p = (await db.select<any[]>(`SELECT id, uid FROM productos WHERE nombre = 'Yerba'`))[0]
ok(!!p.uid, 'uid nuevo al insertar')
ok((await salida()).join() === 'productos:guardar', 'insert anotado')
await db.execute(`UPDATE productos SET stock = 5, actualizado_en = 'y' WHERE id = ?`, [p.id])
ok((await salida()).length === 1, 'cambiar solo el stock no se anota')
await db.execute(`UPDATE productos SET precio = 200 WHERE id = ?`, [p.id])
ok((await salida()).length === 2, 'cambiar el precio se anota')
await db.execute(`UPDATE _sync_estado SET aplicando = 1`)
await db.execute(`UPDATE productos SET precio = 300 WHERE id = ?`, [p.id])
await db.execute(`UPDATE _sync_estado SET aplicando = 0`)
ok((await salida()).length === 2, 'con aplicando = 1 no hay eco')
await db.execute(`DELETE FROM productos WHERE id = ?`, [p.id])
const s = await db.select<any[]>(`SELECT op, uid FROM _sync_salida ORDER BY id DESC LIMIT 1`)
ok(s[0].op === 'borrar' && s[0].uid === p.uid, 'borrar sube la lápida con el uid')
const libre = await db.select<any[]>(`SELECT COUNT(*) AS n FROM _sync_salida WHERE tabla = 'productos' AND id_local = 0`)
ok(libre[0].n === 0, 'el Producto X centinela no se anota')
await quitarDisparadores(db)
ok(await hayDisparadores(db) === 0, 'disparadores quitados')
