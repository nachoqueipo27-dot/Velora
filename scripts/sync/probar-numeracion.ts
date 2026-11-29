// Prueba de la numeración por caja (multi-local, 37) y de las referencias de Configuración por uid.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ejecutar, sqlSellar } from '../../src/sync/disparadores'
import { BASE_CAJA, conCaja, paramsVentaPorNumero, partesNumero, proximoNumero, SQL_VENTA_POR_NUMERO } from '../../src/lib/numeracion'
import { codigoVenta, numeroDeCodigoVenta, numeroVenta } from '../../src/lib/ticket/contenido'
import { idsDe, uidsDe } from '../../src/lib/uids'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
const venta = (n: number, disp = 'local') => db.execute(
  `INSERT INTO ventas_pos (numero, subtotal, total_final, forma_pago, fecha, creado_en, dispositivo_uid, local_id) VALUES (?, 100, 100, 'efectivo', 'x', 'x', ?, 'local')`, [n, disp])

// ── 1 PC ──
for (const n of [1, 2, 142]) await venta(n)
ok(await proximoNumero(db, 'ventas_pos') === 143, '1 PC: la próxima venta es MAX + 1 (143)')
ok(numeroVenta(142) === '#0142' && conCaja(142, 3) === '142' && conCaja(7, 4) === '0007', '1 PC: los números se ven como antes')
ok(codigoVenta(142) === 'VTA000142', '1 PC: el ticket sigue siendo VTA000142')
let dup = false
try { await venta(142) } catch { dup = true }
ok(dup, 'el mismo número no se repite en la misma caja')

// ── Multi-local: esta PC es la caja 2 ──
await ejecutar(db, ['BEGIN;', ...sqlSellar('B', 'centro'), 'UPDATE _sync_estado SET nro_caja = 2 WHERE id = 1;', 'COMMIT;'])
const n2 = await proximoNumero(db, 'ventas_pos')
ok(n2 === 2 * BASE_CAJA + 143, `caja 2: sigue después de lo que había → ${n2} (no desde 1)`)
await venta(n2, 'B')
ok(await proximoNumero(db, 'ventas_pos') === 2 * BASE_CAJA + 144, 'caja 2: la siguiente es 2000144')
ok(numeroVenta(n2) === 'Caja 2 · N.º 000143', `se ve "${numeroVenta(n2)}"`)
ok(codigoVenta(n2) === 'VTA2000143', `ticket ${codigoVenta(n2)} (VTA + caja + 6 dígitos)`)
ok(JSON.stringify(partesNumero(n2)) === '{"caja":2,"numero":143}', 'partes del número')
ok(conCaja(2 * BASE_CAJA + 15, 4) === '2-0015', 'OT/presupuesto de la caja 2: "2-0015"')
// Sin número de caja todavía (multi-local recién unida): no se mete en el rango de otra caja.
await db.execute('UPDATE _sync_estado SET nro_caja = NULL WHERE id = 1')
ok(await proximoNumero(db, 'ventas_pos') === 143, 'sin número de caja: sigue con los números viejos (no cae en el rango de la caja 2)')
await db.execute('UPDATE _sync_estado SET nro_caja = 2 WHERE id = 1')
// La caja 1 (otra PC) hace las suyas sin chocar.
await venta(BASE_CAJA + 143, 'A')
ok(await proximoNumero(db, 'ventas_pos') === 2 * BASE_CAJA + 144, 'la caja 1 no cambia la secuencia de la caja 2')

// ── El lector: ticket viejo y nuevo ──
ok(numeroDeCodigoVenta('VTA000142') === 142, 'el lector lee el ticket viejo VTA000142')
ok(numeroDeCodigoVenta('vta2000143') === 2000143, 'el lector lee el ticket nuevo VTA2000143')
ok(numeroDeCodigoVenta('VTA12') === null, 'un código que no es de ticket no se toma')
const buscar = async (n: number) => (await db.select<any[]>(`SELECT v.numero, v.dispositivo_uid FROM ventas_pos v WHERE ${SQL_VENTA_POR_NUMERO}`, paramsVentaPorNumero(n)))[0]
ok((await buscar(142)).numero === 142, 'buscar 142 encuentra la venta vieja 142')
ok((await buscar(2000143)).numero === 2000143, 'buscar por el número del ticket nuevo encuentra la de la caja 2')
ok((await buscar(143)).numero === 2000143, 'tipear "143" encuentra la 143 de esta caja (caja 2)')
ok((await buscar(144)) === undefined, 'tipear un número que no existe no encuentra nada')

// Devoluciones: secuencia propia de cada caja.
await db.execute(`INSERT INTO devoluciones (numero, tipo, motivo, total_devuelto, procesado_por, fecha, creado_en, dispositivo_uid, local_id) VALUES (5, 'pos', 'x', 0, 'x', 'x', 'x', 'A', 'centro')`)
ok(await proximoNumero(db, 'devoluciones') === 1, 'devoluciones: la caja 2 tiene su propia secuencia (1)')

// ── Prueba 7: una clave de Configuración con referencias sigue andando cuando una PC se suma ──
await db.execute(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en) VALUES ('Yerba', 'simple', 100, 'x', 'x')`)
const id = (await db.select<any[]>(`SELECT id FROM productos WHERE nombre = 'Yerba'`))[0].id as number
const guardado = await uidsDe(db, 'productos', [id])
// Al sumarse, la PC rehace los ids: la misma fila (mismo uid) llega con otro id.
await db.execute(`UPDATE productos SET id = id + 500 WHERE id = ?`, [id])
const ids = await idsDe(db, 'productos', guardado)
ok(ids.length === 1 && ids[0] === id + 500, 'la referencia guardada por uid encuentra la fila con su id nuevo')
db.cerrar()
console.log('✓ Numeración por caja: todo bien')
