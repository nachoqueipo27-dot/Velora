// Prueba del alcance (multi-local, 38): Finanzas por local, por caja y "Todos", con un gasto general
// que no se reparte, y el filtro forzado para quien no es el dueño.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ejecutar } from '../../src/sync/disparadores'
import { columnasQueViajan } from '../../src/sync/disparadores'
import { resumenFinanzas } from '../../src/lib/finanzas/resumen'
import { alcanceEfectivo, alcanceParaEncabezado, filtroAlcance, useAlcanceStore } from '../../src/lib/alcance'
import { cierresDeTodas, efectivoPorCaja, paraMirar } from '../../src/lib/finanzas/locales'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)

for (const t of ['gastos_operativos', 'por_pagar', 'pagos_proveedor']) {
  ok((await columnasQueViajan(db, t)).some(c => c.name === 'local_gasto'), `${t}.local_gasto viaja`)
}

const hoy = new Date().toISOString().slice(0, 10)
const f = `${hoy}T12:00:00.000Z`
// Cajas: A y B en Centro, C en Norte; esta PC es D, en el local Casa.
await ejecutar(db, ['BEGIN;',
  `UPDATE _sync_estado SET dispositivo_uid = 'caja-d', local_id = 'casa', nro_caja = 4,
     cajas = '[{"equipo":"caja-a","nro_caja":1,"local_id":"centro"},{"equipo":"caja-b","nro_caja":2,"local_id":"centro"},{"equipo":"caja-c","nro_caja":3,"local_id":"norte"},{"equipo":"caja-d","nro_caja":4,"local_id":"casa"}]',
     locales = '[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"},{"id":"casa","nombre":"Casa"}]' WHERE id = 1;`,
  // Ventas: A 10.000 (comisión 300), B 5.000, C 8.000 (comisión 200).
  ...[['caja-a', 'centro', 1000000, 30000], ['caja-b', 'centro', 500000, 0], ['caja-c', 'norte', 800000, 20000]].map(([d, l, m, c]) =>
    `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, categoria, creado_en, dispositivo_uid, local_id) VALUES ('${f}', (SELECT id FROM cuentas WHERE tipo = 'efectivo' LIMIT 1), 'ingreso', ${m}, ${c}, 'cobro', 'Ventas', '${f}', '${d}', '${l}');`),
  // Gastos: A 2.000 (Centro), C 1.500 (Norte), y uno general de 3.000 cargado en D.
  `INSERT INTO gastos_operativos (id, fecha, monto, categoria, creado_en, dispositivo_uid, local_id) VALUES (1, '${f}', 200000, 'Luz', '${f}', 'caja-a', 'centro');`,
  `INSERT INTO gastos_operativos (id, fecha, monto, categoria, creado_en, dispositivo_uid, local_id) VALUES (2, '${f}', 150000, 'Luz', '${f}', 'caja-c', 'norte');`,
  `INSERT INTO gastos_operativos (id, fecha, monto, categoria, creado_en, dispositivo_uid, local_id, local_gasto) VALUES (3, '${f}', 300000, 'Contador', '${f}', 'caja-d', 'casa', 'general');`,
  ...[[1, 'caja-a', 'centro', 200000], [2, 'caja-c', 'norte', 150000], [3, 'caja-d', 'casa', 300000]].map(([id, d, l, m]) =>
    `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, creado_en, dispositivo_uid, local_id) VALUES ('${f}', (SELECT id FROM cuentas WHERE tipo = 'efectivo' LIMIT 1), 'egreso', ${m}, 0, 'gasto', ${id}, 'Gastos', '${f}', '${d}', '${l}');`),
  'COMMIT;'])

const todos = await resumenFinanzas(hoy, hoy)
ok(todos.ventas === 2300000 && todos.comisiones === 50000 && todos.gastos === 650000 && todos.resultado === 1600000,
  `Todos: ventas 23.000, comisiones 500, gastos 6.500 (con el general), resultado 16.000 → ${todos.resultado / 100}`)
const centro = await resumenFinanzas(hoy, hoy, undefined, { tipo: 'local', localId: 'centro' })
ok(centro.ventas === 1500000 && centro.comisiones === 30000 && centro.gastos === 200000 && centro.resultado === 1270000,
  `Local Centro = A + B: ventas 15.000, gastos 2.000, resultado 12.700 → ${centro.resultado / 100}`)
ok(centro.gastosGenerales === 300000, 'Local Centro: los 3.000 generales se muestran aparte y no entran en su resultado')
const caja2 = await resumenFinanzas(hoy, hoy, undefined, { tipo: 'caja', dispositivoUid: 'caja-b', localId: 'centro' })
ok(caja2.ventas === 500000 && caja2.gastos === 0 && caja2.resultado === 500000, 'Caja 2 (B): solo lo suyo, 5.000')
const norte = await resumenFinanzas(hoy, hoy, undefined, { tipo: 'local', localId: 'norte' })
ok(centro.resultado + norte.resultado - 300000 === todos.resultado, 'Centro + Norte − general = Todos (la suma cierra)')

// Permisos: el dueño elige; un Cajero ve solo su local aunque pida "Todos".
await useAlcanceStore.getState().cargar()
useAuthGlobalStore.setState({ usuario: { esAdminGeneral: true } as any })
useAlcanceStore.getState().elegir('reportes', { tipo: 'todos' })
ok(alcanceEfectivo('reportes').tipo === 'todos' && (await filtroAlcance('reportes')) === '1', 'el dueño ve "Todos"')
await ejecutar(db, ["UPDATE _sync_estado SET dispositivo_uid = 'caja-c', local_id = 'norte' WHERE id = 1;"])
await useAlcanceStore.getState().cargar()
useAuthGlobalStore.setState({ usuario: { esAdminGeneral: false } as any })
useAlcanceStore.getState().elegir('reportes', { tipo: 'local', localId: 'centro' })
ok((await filtroAlcance('reportes')) === "local_id = 'norte'", 'un Cajero de C pide el Centro y la consulta igual trae solo el Norte')
const forzado = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM movimientos_fin WHERE local_id = 'centro' AND ${await filtroAlcance('reportes')}`)
ok(forzado[0].n === 0, 'una consulta forzada al Centro no trae datos del Centro')
// ── Prueba 2: cierres de A, B y C, con diferencia en B; vistos desde D (el dueño, en Casa) ──
await ejecutar(db, ["UPDATE _sync_estado SET dispositivo_uid = 'caja-d', local_id = 'casa' WHERE id = 1;"])
await useAlcanceStore.getState().cargar()
useAuthGlobalStore.setState({ usuario: { esAdminGeneral: true } as any })
await ejecutar(db, ['BEGIN;',
  ...[['caja-a', 'centro', 1000000, 1000000], ['caja-b', 'centro', 500000, 480000], ['caja-c', 'norte', 800000, 800000]].map(([d, l, esp, cont]) =>
    `INSERT INTO cierres_caja (fecha, total_efectivo, cerrado_por, creado_en, efectivo_esperado, efectivo_contado, diferencia_efectivo, dispositivo_uid, local_id)
     VALUES ('${hoy}', ${esp}, 'Cajero ${String(d).slice(-1).toUpperCase()}', '${f}', ${esp}, ${cont}, ${Number(cont) - Number(esp)}, '${d}', '${l}');`),
  'COMMIT;'])
const mes = hoy.slice(0, 7)
const cierres = await cierresDeTodas(mes, { tipo: 'todos' })
ok(cierres.length === 3 && cierres.every(c => c.local && c.caja), `los 3 cierres aparecen en D con su local y su caja (${cierres.map(c => `${c.local} · ${c.caja}`).join(', ')})`)
const cb = cierres.find(c => c.caja === 'Caja 2')!
ok(cb.diferencia === -20000 && cb.local === 'Local Centro', 'el cierre de B tiene −200 de diferencia')
const avisos = await paraMirar({ tipo: 'todos' })
ok(avisos.some(a => a.clave === `dif-${cb.id}`), `la diferencia de B aparece en «Para mirar»: ${avisos.find(a => a.clave === `dif-${cb.id}`)?.texto}`)

// ── Prueba 3: el efectivo de cada caja y el total ──
const ef = await efectivoPorCaja({ tipo: 'todos' })
const de = (n: string) => ef.cajas.find(c => c.nombre === n)?.saldo
ok(de('Caja 1') === 770000 && de('Caja 2') === 500000 && de('Caja 3') === 630000 && de('Caja 4') === -300000,
  `efectivo por caja (neto de comisiones): Caja 1 7.700 · Caja 2 5.000 · Caja 3 6.300 · Caja 4 −3.000 (el general) → ${ef.cajas.map(c => `${c.nombre} ${c.saldo / 100}`).join(' · ')}`)
ok(ef.total === 1600000, `total en efectivo 16.000 = la suma de las cajas → ${ef.total / 100}`)
const efCentro = await efectivoPorCaja({ tipo: 'local', localId: 'centro' })
ok(efCentro.total === 1270000 && efCentro.cajas.length === 2, 'con "Local Centro": solo sus 2 cajas (12.700)')

// ── Prueba 5: mercadería "En camino" con la fecha atrasada 3 días ──
const hace3 = new Date(Date.now() - 3 * 86400000).toISOString()
await db.execute(`INSERT INTO productos (id, nombre, tipo, precio, creado_en, actualizado_en) VALUES (50, 'Yerba', 'simple', 100, 'x', 'x')`)
await db.execute(`INSERT INTO traspasos_stock (producto_id, cantidad, local_origen, local_destino, estado, creado_en) VALUES (50, 5, 'centro', 'norte', 'en_camino', ?)`, [hace3])
const conCamino = await paraMirar({ tipo: 'todos' })
ok(conCamino.some(a => a.clave === 'camino-norte'), `aparece en «Para mirar»: ${conCamino.find(a => a.clave === 'camino-norte')?.texto}`)
await db.execute(`INSERT INTO traspasos_stock (producto_id, cantidad, local_origen, local_destino, estado, creado_en) VALUES (50, 1, 'norte', 'centro', 'en_camino', ?)`, [new Date().toISOString()])
ok(!(await paraMirar({ tipo: 'todos' })).some(a => a.clave === 'camino-centro'), 'uno enviado hoy todavía no es aviso')

// ── Prueba 6: el encabezado del PDF dice el alcance, y los números son los de la pantalla ──
useAlcanceStore.getState().elegir('finanzas', { tipo: 'todos' })
ok(alcanceParaEncabezado('finanzas') === 'Todos los locales', 'PDF de Finanzas con "Todos": «Todos los locales»')
useAlcanceStore.getState().elegir('finanzas', { tipo: 'local', localId: 'norte' })
ok(alcanceParaEncabezado('finanzas') === 'Local Norte', 'PDF de Finanzas con un local: «Local Norte»')
const pdfNorte = await resumenFinanzas(hoy, hoy, undefined, alcanceEfectivo('finanzas'))
ok(pdfNorte.resultado === norte.resultado && pdfNorte.ventas === 800000, 'el PDF y la pantalla usan el mismo resumen (Norte: ventas 8.000)')
useAlcanceStore.getState().elegir('reportes', { tipo: 'caja', dispositivoUid: 'caja-b', localId: 'centro' })
ok(alcanceParaEncabezado('reportes') === 'Local Centro · Caja 2', 'reporte con una caja: «Local Centro · Caja 2»')
db.cerrar()

// ── Prueba 7: licencia de 1 PC — mismo filtro y mismos números que antes ──
const uno = abrirBase(':memory:')
;(globalThis as any).__baseVelora = uno
await prepararBase(uno as any)
await ejecutar(uno, ['BEGIN;',
  `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, categoria, creado_en) VALUES ('${f}', (SELECT id FROM cuentas WHERE tipo = 'efectivo' LIMIT 1), 'ingreso', 700000, 0, 'cobro', 'Ventas', '${f}');`,
  `INSERT INTO gastos_operativos (id, fecha, monto, categoria, creado_en) VALUES (1, '${f}', 100000, 'Luz', '${f}');`,
  `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, creado_en) VALUES ('${f}', (SELECT id FROM cuentas WHERE tipo = 'efectivo' LIMIT 1), 'egreso', 100000, 0, 'gasto', 1, 'Gastos', '${f}');`,
  'COMMIT;'])
await useAlcanceStore.getState().cargar()
ok(alcanceEfectivo('finanzas').tipo === 'todos' && (await filtroAlcance('reportes')) === '1' && alcanceParaEncabezado('finanzas') === null,
  '1 PC: alcance "todos", filtro "1" y sin línea de alcance en el PDF')
const r1 = await resumenFinanzas(hoy, hoy)
ok(r1.ventas === 700000 && r1.gastos === 100000 && r1.resultado === 600000 && r1.gastosGenerales === 0, '1 PC: los números de Finanzas, como antes')
uno.cerrar()
console.log('✓ Alcance: todo bien')
