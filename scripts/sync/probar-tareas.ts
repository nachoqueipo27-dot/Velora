// Tareas de hoy (45): se crean en una PC y aparecen en las otras del mismo local (no en otro local),
// el Cajero ve las suyas y las sin responsable, tildar viaja y las atrasadas aparecen arriba.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { useAlcanceStore } from '../../src/lib/alcance'
import { crearTarea, cuandoAtrasada, hoyTareas, listarTareas, marcarTarea, veTodasLasTareas } from '../../src/lib/tareas'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
type Base = ReturnType<typeof abrirBase>
const usar = (b: Base) => { ;(globalThis as any).__baseVelora = b; useAlcanceStore.setState({ info: null, elegido: {} }) }

const locales = '[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"}]'
const cajas = '[{"equipo":"caja-1","nro_caja":1,"local_id":"centro"},{"equipo":"caja-2","nro_caja":2,"local_id":"centro"},{"equipo":"caja-n","nro_caja":3,"local_id":"norte"}]'
const C1 = abrirBase(':memory:'), C2 = abrirBase(':memory:'), N = abrirBase(':memory:')
const pcs: [Base, string, string, number][] = [[C1, 'caja-1', 'centro', 1], [C2, 'caja-2', 'centro', 2], [N, 'caja-n', 'norte', 3]]
for (const [b, e, l, n] of pcs) {
  usar(b)
  await prepararBase(b as any)
  await b.execute('UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, nro_caja = ?, inicializado = 1, cajas = ?, locales = ? WHERE id = 1', [e, l, n, cajas, locales])
  await instalarDisparadores(b)
}
// Los roles de fábrica son los mismos en las 3 PCs (como después de la primera sincronización).
for (const r of await C1.select<{ uid: string; nombre: string }[]>('SELECT uid, nombre FROM roles')) {
  for (const b of [C2, N]) await b.execute('UPDATE roles SET uid = ? WHERE nombre = ?', [r.uid, r.nombre])
}
async function viajar(origen: Base, destinos: Base[]) {
  const [, equipo, local] = pcs.find(p => p[0] === origen)!
  const salida = await origen.select<{ tabla: string; id_local: number }[]>('SELECT DISTINCT tabla, id_local FROM _sync_salida ORDER BY id')
  const filas = []
  for (const s of salida) { const f = await serializar(origen, s.tabla, s.id_local); if (f) filas.push({ ...f, equipo, local_id: local }) }
  await origen.execute('DELETE FROM _sync_salida')
  for (const d of destinos) { const r = await aplicarLote(d, null, filas, null); if (r.errores.length) { console.error(r.errores); process.exit(1) } }
}

const ya = new Date().toISOString()
usar(C1)
const rol = (await C1.select<{ id: number }[]>(`SELECT id FROM roles WHERE nombre = 'Cajero'`))[0].id
const lucia = Number((await C1.execute(`INSERT INTO empleados (nombre, dni, rol_id, password, activo, creado_en, actualizado_en) VALUES ('Lucía Fernández', '30111222', ?, 'x', 1, ?, ?)`, [rol, ya, ya])).lastInsertId)
const tomas = Number((await C1.execute(`INSERT INTO empleados (nombre, dni, rol_id, password, activo, creado_en, actualizado_en) VALUES ('Tomás Ríos', '30333444', ?, 'x', 1, ?, ?)`, [rol, ya, ya])).lastInsertId)
const dueno = { esAdminGeneral: true, nombre: 'Ignacio' }
ok(veTodasLasTareas(dueno) && veTodasLasTareas({ rol: 'Encargado' }) && !veTodasLasTareas({ rol: 'Cajero', empleadoId: lucia }), 'dueño y encargado ven todas; el Cajero no')

await crearTarea('Contar el fondo de la Caja 1', lucia, dueno)
await crearTarea('Recibir pedido de Distribuidora Norte', tomas, dueno)
await crearTarea('Etiquetar la mercadería nueva', null, dueno)
let l = await listarTareas(dueno)
ok(l.length === 3 && l[0].responsable === 'Lucía Fernández' && l[2].responsable === null, 'se crean en la Caja 1: 3 tareas (una sin responsable)')
ok((await C1.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM tareas WHERE local_origen = 'centro'`))[0].n === 3, 'quedan con el local de la PC (Centro)')
const ok_ = await crearTarea('  ', null, dueno).then(() => false, () => true)
ok(ok_, 'una tarea vacía no se guarda')

// Viajan a las otras PCs.
await viajar(C1, [C2, N])
usar(C2)
l = await listarTareas(dueno)
ok(l.length === 3 && l.map(t => t.texto).join('|') === 'Contar el fondo de la Caja 1|Recibir pedido de Distribuidora Norte|Etiquetar la mercadería nueva', 'aparecen en la Caja 2 del mismo local')
const luciaC2 = (await C2.select<{ id: number }[]>(`SELECT id FROM empleados WHERE dni = '30111222'`))[0].id
const cajera = { rol: 'Cajero', empleadoId: luciaC2, nombre: 'Lucía Fernández' }
const deLucia = await listarTareas(cajera)
ok(deLucia.length === 2 && !deLucia.some(t => t.texto.includes('Distribuidora')), 'la cajera (Lucía) ve la suya y la sin responsable, no la de Tomás')
usar(N)
ok((await listarTareas(dueno)).length === 0, 'en el Local Norte no aparecen (son del Centro)')

// Tildar en la Caja 2 viaja a la Caja 1.
usar(C2)
await marcarTarea(deLucia[0].id, true, cajera)
await viajar(C2, [C1])
usar(C1)
l = await listarTareas(dueno)
const hecha = l.find(t => t.texto.startsWith('Contar'))!
ok(hecha.hecha && hecha.hechaPor === 'Lucía Fernández', 'tildada en la Caja 2: en la Caja 1 aparece hecha, por Lucía ("1 de 3 hechas")')
ok(l.filter(t => t.hecha).length === 1, '   … 1 de 3 hechas')

// La cajera solo se carga tareas a sí misma o sin responsable.
usar(C2)
const idOtra = await crearTarea('Llamar a los clientes del presupuesto #54', (await C2.select<{ id: number }[]>(`SELECT id FROM empleados WHERE dni = '30333444'`))[0].id, cajera)
ok((await C2.select<{ e: number | null }[]>('SELECT empleado_id AS e FROM tareas WHERE id = ?', [idOtra]))[0].e === null, 'una cajera no le asigna tareas a otro (queda sin responsable)')

// Atrasadas: las de ayer sin hacer van arriba; las de ayer hechas no.
usar(C1)
const ayer = hoyTareas(new Date(Date.now() - 86400000))
const antes = hoyTareas(new Date(Date.now() - 3 * 86400000))
await C1.execute(`INSERT INTO tareas (texto, fecha, hecha, local_origen, creado_en, actualizado_en) VALUES ('Revisar precios de almacén', ?, 0, 'centro', ?, ?)`, [ayer, ya, ya])
await C1.execute(`INSERT INTO tareas (texto, fecha, hecha, local_origen, creado_en, actualizado_en) VALUES ('Pagar la luz', ?, 0, 'centro', ?, ?)`, [antes, ya, ya])
await C1.execute(`INSERT INTO tareas (texto, fecha, hecha, hecha_en, local_origen, creado_en, actualizado_en) VALUES ('Ya hecha ayer', ?, 1, ?, 'centro', ?, ?)`, [ayer, `${ayer}T10:00:00.000Z`, ya, ya])
l = await listarTareas(dueno)
ok(l[0].texto === 'Pagar la luz' && l[1].texto === 'Revisar precios de almacén' && l[0].atrasada && l[1].atrasada, 'las atrasadas sin hacer aparecen arriba (la más vieja primero)')
ok(!l.some(t => t.texto === 'Ya hecha ayer'), 'las de días anteriores ya hechas no aparecen')
ok(cuandoAtrasada(ayer) === 'de ayer' && /^del \d+\/\d+$/.test(cuandoAtrasada(antes)), '"de ayer" o "del 3/12"')
await marcarTarea(l[1].id, true, dueno)
ok((await listarTareas(dueno)).some(t => t.texto === 'Revisar precios de almacén' && t.hecha), 'una atrasada tildada hoy sigue a la vista (tachada) hasta que termina el día')
console.log('\nTareas: todo OK')
