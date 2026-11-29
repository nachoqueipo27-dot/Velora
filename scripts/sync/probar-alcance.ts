// Prueba del alcance (multi-local, 38): Finanzas por local, por caja y "Todos", con un gasto general
// que no se reparte, y el filtro forzado para quien no es el dueño.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ejecutar } from '../../src/sync/disparadores'
import { columnasQueViajan } from '../../src/sync/disparadores'
import { resumenFinanzas } from '../../src/lib/finanzas/resumen'
import { alcanceEfectivo, filtroAlcance, useAlcanceStore } from '../../src/lib/alcance'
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
db.cerrar()
console.log('✓ Alcance: todo bien')
