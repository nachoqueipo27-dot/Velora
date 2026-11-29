// Prueba de los disparadores: insertar, cambiar solo el stock (no sube), cambiar el precio, borrar.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ejecutar, hayDisparadores, instalarDisparadores, quitarDisparadores, sqlSellar } from '../../src/sync/disparadores'
import { aplicarLote } from '../../src/sync/filas'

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
// 3.8.0: cada fila de alcance 'dispositivo' sabe de qué caja y de qué local es.
const cobro = async (concepto: string) => {
  await db.execute(`INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, creado_en) VALUES ('x', 100, 'efectivo', ?, 'x')`, [concepto])
  return (await db.select<any[]>('SELECT dispositivo_uid AS d, local_id AS l FROM cobros_caja WHERE concepto = ?', [concepto]))[0]
}
await quitarDisparadores(db)
const c1 = await cobro('con 1 PC')
ok(c1.d === 'local' && c1.l === 'local', "con 1 PC la fila queda 'local'")
await instalarDisparadores(db)
await ejecutar(db, ['BEGIN;', ...sqlSellar('equipo-a', 'local-centro'), 'COMMIT;'])
const c1b = (await db.select<any[]>(`SELECT dispositivo_uid AS d, local_id AS l FROM cobros_caja WHERE concepto = 'con 1 PC'`))[0]
ok(c1b.d === 'equipo-a' && c1b.l === 'local-centro', 'al conocer la caja, las filas viejas pasan a esta PC')
const c2 = await cobro('multi-local')
ok(c2.d === 'equipo-a' && c2.l === 'local-centro', 'la fila nueva queda con la caja y el local de esta PC')
await aplicarLote(db, null, [{ tabla: 'cobros_caja', uid: '11111111-2222-4333-8444-555555555555', borrado: false, equipo: 'equipo-b', local_id: 'local-norte',
  datos: { fecha: 'x', monto: 50, forma_pago: 'efectivo', concepto: 'de otra caja', creado_en: 'x' } }], null)
const c3 = (await db.select<any[]>(`SELECT dispositivo_uid AS d, local_id AS l FROM cobros_caja WHERE concepto = 'de otra caja'`))[0]
ok(c3.d === 'equipo-b' && c3.l === 'local-norte', 'la que llega de otra caja queda con la suya')
await ejecutar(db, ['BEGIN;', ...sqlSellar('equipo-a', 'local-sur'), 'COMMIT;'])
const c4 = (await db.select<any[]>(`SELECT local_id AS l FROM cobros_caja WHERE concepto = 'multi-local'`))[0]
ok(c4.l === 'local-centro', 'si la PC cambia de local, lo viejo queda en el local donde se hizo')
await quitarDisparadores(db)
ok(await hayDisparadores(db) === 0, 'disparadores quitados')
