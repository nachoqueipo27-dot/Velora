// Prueba del stock por local (multi-local, 37): 1 PC igual que antes; con multi-local el stock inicial,
// la venta que deja el stock negativo, lo que baja de otra caja del mismo local, otro local y un traspaso.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ejecutar, instalarDisparadores, sqlSellar } from '../../src/sync/disparadores'
import { asegurarStockInicial, empezarStockPorMovimientos, rehacerStock, sqlInsertarMovimiento, sqlMovimientoStock } from '../../src/sync/stock'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const ahora = () => new Date().toISOString()
const correr = (s: string[]) => ejecutar(db, ['BEGIN;', ...s, 'COMMIT;'])

const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
await db.execute(`INSERT INTO productos (nombre, tipo, precio, stock, creado_en, actualizado_en) VALUES ('Yerba', 'simple', 100, 2, 'x', 'x')`)
const pid = (await db.select<any[]>(`SELECT id FROM productos WHERE nombre = 'Yerba'`))[0].id as number
const stock = async () => (await db.select<any[]>('SELECT stock FROM productos WHERE id = ?', [pid]))[0].stock as number

// ── 1 PC: como siempre ──
await correr(sqlMovimientoStock({ productoId: pid, tipo: 'salida', cantidad: 5, motivo: 'Venta POS #001', ahora: ahora() }, { resta: 5 }))
ok(await stock() === 0, '1 PC: vender de más no baja de 0 (como antes)')
const d1 = (await db.select<any[]>('SELECT delta, local_id FROM movimientos_stock ORDER BY id DESC LIMIT 1'))[0]
ok(d1.delta === -2 && d1.local_id === 'local', '1 PC: el movimiento guarda lo que cambió de verdad (−2) y queda "local"')
await correr(sqlMovimientoStock({ productoId: pid, tipo: 'entrada', cantidad: 10, motivo: 'Ingreso #0001', ahora: ahora() }, { suma: 10 }))
ok(await stock() === 10, '1 PC: ingreso suma')
await correr(sqlMovimientoStock({ productoId: pid, tipo: 'ajuste', cantidad: 7, motivo: 'Ajuste', ahora: ahora() }, { fija: 7 }))
ok(await stock() === 7, '1 PC: ajuste fija el valor')
ok(await asegurarStockInicial(db) === 0, '1 PC: el stock inicial no hace nada (local sin conocer)')
ok((await db.select<any[]>('SELECT COUNT(*) AS n FROM stock_locales'))[0].n === 0, '1 PC: stock_locales vacía')

// ── Multi-local: PC A en Local Centro ──
await correr(sqlSellar('A', 'centro'))
await instalarDisparadores(db)
ok(await asegurarStockInicial(db) === 1, 'multi: un movimiento "Stock inicial" por la diferencia')
ok(await stock() === 7, 'multi: el stock queda igual después del stock inicial')
const sl = async (local: string) => (await db.select<any[]>('SELECT cantidad FROM stock_locales WHERE producto_id = ? AND local_id = ?', [pid, local]))[0]?.cantidad ?? 0
ok(await sl('centro') === 7, 'multi: stock_locales del Centro = 7')
ok(await asegurarStockInicial(db) === 0, 'multi: el stock inicial va una sola vez')
await correr(sqlMovimientoStock({ productoId: pid, tipo: 'salida', cantidad: 3, motivo: 'Venta POS #002', ahora: ahora() }, { resta: 3, comoAntes: 4 }))
ok(await stock() === 4 && await sl('centro') === 4, 'multi: A vende 3 → 4')

// Otra caja (B) del mismo local vende 5: baja con aplicando = 1, después se rehace.
const mov = (disp: string, local: string, delta: number, motivo: string) =>
  `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, fecha, creado_en, delta, dispositivo_uid, local_id, uid)
   VALUES (${pid}, '${delta < 0 ? 'salida' : 'entrada'}', ${Math.abs(delta)}, '${motivo}', '${ahora()}', '${ahora()}', ${delta}, '${disp}', '${local}', lower(hex(randomblob(16))));`
await correr(['UPDATE _sync_estado SET aplicando = 1;', mov('B', 'centro', -5, 'Venta POS #001'), 'UPDATE _sync_estado SET aplicando = 0;'])
const uidProd = (await db.select<any[]>('SELECT uid FROM productos WHERE id = ?', [pid]))[0].uid
await rehacerStock(db, { uids: [uidProd] })
ok(await stock() === -1, 'multi: B vendió 5 en el mismo local → A ve −1 (negativo permitido)')
// C en Local Norte: su movimiento no toca el stock del Centro.
await correr(['UPDATE _sync_estado SET aplicando = 1;', mov('C', 'norte', 6, 'Traspaso desde Local Centro'), 'UPDATE _sync_estado SET aplicando = 0;'])
await rehacerStock(db, { todos: true })
ok(await stock() === -1 && await sl('norte') === 6, 'multi: lo del Norte suma en su local, no en el Centro')
const salidaAntes = (await db.select<any[]>(`SELECT COUNT(*) AS n FROM _sync_salida WHERE tabla = 'movimientos_stock'`))[0].n
ok(salidaAntes >= 2, 'multi: los movimientos propios (stock inicial y venta) quedan para subir')
const sube = (await db.select<any[]>(`SELECT COUNT(*) AS n FROM _sync_salida WHERE tabla = 'productos'`))[0].n
ok(sube === 0, 'multi: rehacer la caché de stock no sube el producto')

// Traspaso: salida en el Centro, entrada con uid fijo y faltante (delta 0) en el destino.
await db.execute(`INSERT INTO traspasos_stock (producto_id, cantidad, local_origen, local_destino, estado, creado_en) VALUES (?, 5, 'centro', 'norte', 'en_camino', ?)`, [pid, ahora()])
await correr(sqlMovimientoStock({ productoId: pid, tipo: 'salida', cantidad: 5, motivo: 'Traspaso a Local Norte', referenciaId: '(SELECT MAX(id) FROM traspasos_stock)', ahora: ahora() }, { resta: 5 }))
ok(await stock() === -6 && await sl('centro') === -6, 'traspaso: el Centro baja 5')
// La PC del Norte confirma 4 (se simula cambiando el local de esta PC).
await correr(['UPDATE _sync_estado SET local_id = \'norte\', dispositivo_uid = \'C\';'])
await rehacerStock(db, { todos: true })
const tu = (await db.select<any[]>('SELECT uid FROM traspasos_stock'))[0].uid as string
ok(!!tu, 'traspaso: tiene uid (viaja)')
await correr([
  ...sqlMovimientoStock({ productoId: pid, tipo: 'entrada', cantidad: 4, motivo: 'Traspaso desde Local Centro', referenciaId: '1', ahora: ahora(), uid: `${tu}-e` }, { suma: 4 }),
  sqlInsertarMovimiento({ productoId: pid, tipo: 'salida', cantidad: 1, motivo: 'Faltante de traspaso desde Local Centro', referenciaId: '1', ahora: ahora(), uid: `${tu}-f` }, { suma: 0 }),
])
ok(await stock() === 10 && await sl('norte') === 10, 'traspaso: el Norte suma 4 (6 + 4)')
const f = (await db.select<any[]>(`SELECT delta, local_id FROM movimientos_stock WHERE motivo LIKE 'Faltante%'`))[0]
ok(f.delta === 0 && f.local_id === 'norte', 'traspaso: el faltante queda registrado sin mover stock')
let duplicado = false
try { await correr(sqlMovimientoStock({ productoId: pid, tipo: 'entrada', cantidad: 4, motivo: 'Traspaso desde Local Centro', ahora: ahora(), uid: `${tu}-e` }, { suma: 4 })) } catch { duplicado = true }
ok(duplicado && await stock() === 10, 'traspaso: confirmarlo dos veces no suma dos veces')

// PC que se suma: arranca de los movimientos de su local, sin respaldar nada.
await correr(['UPDATE _sync_estado SET stock_inicial = 0, local_id = \'centro\', dispositivo_uid = \'B\';', `UPDATE productos SET stock = 99 WHERE id = ${pid};`])
ok(await asegurarStockInicial(db) === 0, 'otra caja del local ya respaldó: no se duplica el stock inicial')
ok(await stock() === -6, 'la que se suma ve el stock del local (−6)')
await empezarStockPorMovimientos(db)
ok(await stock() === -6, 'empezar desde los movimientos: igual')
db.cerrar()
console.log('✓ Stock por local: todo bien')
