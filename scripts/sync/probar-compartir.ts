// Qué comparte cada local (46): con 3 PCs (Caja 1 y Caja 2 del Local Centro, y el Local Norte nuevo).
//  1. Local nuevo con productos compartidos y stock separado: vende en los dos y el stock de cada uno es suyo.
//  2. Local independiente: no ve los clientes del otro; el dueño, con "Todos", sí.
//  3. Caja nueva de un local: comparte todo y tiene su propio cierre.
//  4. De compartido a separado y vuelta: no se duplica ni se pierde nada.
//  5. Quinto dispositivo: no deja vincular.
//  6. El rubro y los módulos viajan solos a las otras cajas del mismo local, y a ninguna de otro (61).
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ejecutar, instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { empezarStockPorMovimientos, rehacerStock, sqlMovimientoStock } from '../../src/sync/stock'
import { useAlcanceStore, stockEnAlcance } from '../../src/lib/alcance'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import {
  PRESETS, aplicarPreset, comparte, filtroModulo, guardarCompartir, resumenDelCambio, textoComparte, useCompartirStore, valoresDe,
} from '../../src/lib/compartir'
import { cupo, mensajeLimite, motivoParaNoVincular } from '../../src/lib/vincular'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
type Base = ReturnType<typeof abrirBase>
const ahora = () => new Date().toISOString()

const locales = '[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"}]'
const cajas = '[{"equipo":"caja-1","nro_caja":1,"local_id":"centro"},{"equipo":"caja-2","nro_caja":2,"local_id":"centro"},{"equipo":"caja-n","nro_caja":3,"local_id":"norte"}]'
const C1 = abrirBase(':memory:'), C2 = abrirBase(':memory:'), N = abrirBase(':memory:')
const pcs: [Base, string, string][] = [[C1, 'caja-1', 'centro'], [C2, 'caja-2', 'centro'], [N, 'caja-n', 'norte']]

const DUENO = { esAdminGeneral: true, nombre: 'Ignacio', dni: '1' }
const CAJERO = { esAdminGeneral: false, nombre: 'Lucía', dni: '2', rol: 'Cajero' }
/** Esta PC pasa a ser la que se usa (base, lo que sabe de las cajas y quién está). */
async function usar(b: Base, quien: object = CAJERO) {
  ;(globalThis as any).__baseVelora = b
  useAuthGlobalStore.setState({ usuario: quien as any })
  useAlcanceStore.setState({ info: null, elegido: {} })
  await useAlcanceStore.getState().cargar()
  await useCompartirStore.getState().cargar()
}

for (const [b, e, l] of pcs) {
  ;(globalThis as any).__baseVelora = b
  await prepararBase(b as any)
  await b.execute('UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, inicializado = 1, cajas = ?, locales = ? WHERE id = 1', [e, l, cajas, locales])
  await instalarDisparadores(b)
  await empezarStockPorMovimientos(b)
}

/** Lo que subió una PC llega a las otras (como la sincronización: aplicando = 1, sin eco). */
async function viajar(origen: Base, destinos: Base[] = pcs.map(p => p[0]).filter(b => b !== origen)) {
  const [, equipo, local] = pcs.find(p => p[0] === origen)!
  const salida = await origen.select<{ tabla: string; id_local: number }[]>('SELECT DISTINCT tabla, id_local FROM _sync_salida ORDER BY id')
  const filas = []
  for (const s of salida) { const f = await serializar(origen, s.tabla, s.id_local); if (f) filas.push({ ...f, equipo, local_id: local }) }
  await origen.execute('DELETE FROM _sync_salida')
  for (const d of destinos) {
    const r = await aplicarLote(d, null, filas, null)
    if (r.errores.length) { console.error(r.errores); process.exit(1) }
    // Lo que hace el motor: si cambió lo que se comparte o llegaron movimientos, se rehace el stock.
    ;(globalThis as any).__baseVelora = d
    await useCompartirStore.getState().cargar()
    await rehacerStock(d, { todos: true })
  }
}
const todas = () => Promise.all(pcs.map(([b]) => viajar(b)))
const stock = async (b: Base, nombre: string) => (await b.select<{ s: number }[]>('SELECT stock AS s FROM productos WHERE nombre = ?', [nombre]))[0].s
const mover = (b: Base, nombre: string, tipo: 'entrada' | 'salida', cant: number) =>
  b.select<{ id: number }[]>('SELECT id FROM productos WHERE nombre = ?', [nombre]).then(([p]) =>
    ejecutar(b, ['BEGIN;', ...sqlMovimientoStock({ productoId: p.id, tipo, cantidad: cant, motivo: tipo === 'salida' ? 'Venta POS' : 'Ingreso', ahora: ahora() }, tipo === 'salida' ? { resta: cant } : { suma: cant }), 'COMMIT;']))
const clientesQueVe = async (b: Base, quien: object, alcance?: 'todos') => {
  await usar(b, quien)
  if (alcance) useAlcanceStore.getState().elegir('clientes', { tipo: 'todos' })
  return (await b.select<{ nombre: string }[]>(`SELECT nombre FROM clientes WHERE ${await filtroModulo('clientes', 'clientes', 'clientes')} ORDER BY nombre`)).map(c => c.nombre)
}
const contar = async (b: Base, t: string) => (await b.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${t}`))[0].n

// ── Por defecto: como funcionaba antes ────────────────────────────────────────
await usar(C1)
ok(comparte('centro', 'productos') && comparte('centro', 'clientes') && !comparte('centro', 'stock') && !comparte('centro', 'turnos') && !comparte('centro', 'tareas'),
  'sin elegir nada, cada módulo queda como antes (clientes, OT y presupuestos compartidos; stock, turnos y tareas de cada local)')
ok(textoComparte(aplicarPreset(PRESETS.find(p => p.id === 'productos')!.valores)).startsWith('Productos y precios, proveedores y empleados.'), 'texto: «Solo productos y precios» (proveedores y empleados siempre van)')

// ── 1. Local nuevo: productos compartidos, stock separado ─────────────────────
await usar(C1, DUENO)
await C1.execute(`INSERT INTO productos (nombre, tipo, precio, stock, creado_en, actualizado_en) VALUES ('Alimento 3 kg', 'simple', 1500000, 0, 'x', 'x')`)
await mover(C1, 'Alimento 3 kg', 'entrada', 10)
await todas()
// El Local Norte se vincula con «Solo productos y precios».
await usar(N, DUENO)
await guardarCompartir('norte', aplicarPreset(PRESETS.find(p => p.id === 'productos')!.valores))
await todas()
await usar(C1)
ok(!comparte('norte', 'clientes') && !comparte('norte', 'stock') && comparte('norte', 'productos'), 'lo que eligió el Norte llegó a la Caja 1')
ok(await contar(N, "productos WHERE nombre = 'Alimento 3 kg'") === 1, '1. el Norte ve el mismo producto (catálogo compartido)')
await mover(N, 'Alimento 3 kg', 'entrada', 4)
await mover(N, 'Alimento 3 kg', 'salida', 1)
await mover(C1, 'Alimento 3 kg', 'salida', 2)
await todas()
ok(await stock(C1, 'Alimento 3 kg') === 8 && await stock(C2, 'Alimento 3 kg') === 8, '1. vende en el Centro: su stock es 8 (Caja 1 y Caja 2)')
ok(await stock(N, 'Alimento 3 kg') === 3, '1. vende en el Norte: su stock es 3 (el suyo)')
await usar(C1, DUENO)
useAlcanceStore.getState().elegir('reportes', { tipo: 'todos' })
const total = (await C1.select<{ s: number }[]>(`SELECT ${await stockEnAlcance('reportes', 'p')} AS s FROM productos p WHERE nombre = 'Alimento 3 kg'`))[0].s
ok(total === 11, '1. el dueño, con «Todos los locales», ve 11')

// ── 2. Local independiente: clientes ──────────────────────────────────────────
await usar(C1)
await C1.execute(`INSERT INTO clientes (nombre, documento, creado_en, actualizado_en) VALUES ('Ana Paz', '30111222', 'x', 'x'), ('Beto Ruiz', NULL, 'x', 'x')`)
const ana = (await C1.select<{ id: number }[]>(`SELECT id FROM clientes WHERE nombre = 'Ana Paz'`))[0].id
await C1.execute(`INSERT INTO ventas_pos (numero, cliente_id, subtotal, total_final, forma_pago, fecha, creado_en) VALUES (1, ?, 100, 100, 'efectivo', ?, ?)`, [ana, ahora(), ahora()])
await todas()
await usar(N, DUENO)
await guardarCompartir('norte', aplicarPreset(PRESETS.find(p => p.id === 'independiente')!.valores))
await todas()
ok((await clientesQueVe(N, CAJERO)).length === 0, '2. el Norte (independiente) no ve los clientes del Centro')
await usar(N)
await N.execute(`INSERT INTO clientes (nombre, creado_en, actualizado_en) VALUES ('Carla Gómez', 'x', 'x')`)
ok((await N.select<{ l: string }[]>(`SELECT local_origen AS l FROM clientes WHERE nombre = 'Carla Gómez'`))[0].l === 'norte', '2. un cliente nuevo del Norte queda del Norte')
await todas()
ok((await clientesQueVe(N, CAJERO)).join('|') === 'Carla Gómez', '2. el Norte ve solo los suyos')
ok((await clientesQueVe(C1, CAJERO)).join('|') === 'Ana Paz|Beto Ruiz', '2. el Centro no ve a la clienta del Norte')
ok((await clientesQueVe(C1, DUENO, 'todos')).length === 3 && (await clientesQueVe(N, DUENO, 'todos')).length === 3, '2. el dueño, con «Todos los locales», ve los 3 (desde cualquier PC)')

// ── 3. Caja nueva de un local: comparte todo, su propio cierre ────────────────
await usar(C2)
ok(JSON.stringify(valoresDe('centro')) === JSON.stringify((await usar(C1), valoresDe('centro'))), '3. la Caja 2 usa lo mismo que la Caja 1 (lo que se elige es del local)')
ok((await clientesQueVe(C2, CAJERO)).join('|') === 'Ana Paz|Beto Ruiz', '3. la Caja 2 ve los mismos clientes que la Caja 1')
await usar(C2)
await C2.execute(`INSERT INTO cierres_caja (fecha, total_efectivo, cerrado_por, creado_en) VALUES (?, 0, 'Lucía', ?)`, [ahora().slice(0, 10), ahora()])
await todas()
const cierre = (await C1.select<{ d: string; l: string }[]>('SELECT dispositivo_uid AS d, local_id AS l FROM cierres_caja'))
ok(cierre.length === 1 && cierre[0].d === 'caja-2' && cierre[0].l === 'centro', '3. el cierre de la Caja 2 es de la Caja 2 (no de la Caja 1)')

// ── 4. De compartido a separado y vuelta ──────────────────────────────────────
// El Norte carga un presupuesto y una OT; el Centro, un presupuesto.
await usar(N)
const carla = (await N.select<{ id: number }[]>(`SELECT id FROM clientes WHERE nombre = 'Carla Gómez'`))[0].id
await N.execute(`INSERT INTO presupuestos (numero, cliente_id, estado, creado_por, creado_en, actualizado_en, local_origen) VALUES (1, ?, 'enviado', 'x', 'x', 'x', 'norte')`, [carla])
await usar(C1)
await C1.execute(`INSERT INTO presupuestos (numero, cliente_id, estado, creado_por, creado_en, actualizado_en, local_origen) VALUES (2, ?, 'enviado', 'x', 'x', 'x', 'centro')`, [ana])
await todas()
const foto = async (b: Base) => {
  const r: Record<string, number> = {}
  for (const t of ['clientes', 'presupuestos', 'productos', 'movimientos_stock', 'ventas_pos', 'cierres_caja']) r[t] = await contar(b, t)
  r.uidsRepetidos = (await b.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM (SELECT uid FROM clientes GROUP BY uid HAVING COUNT(*) > 1)'))[0].n
  return JSON.stringify(r)
}
const antes = await Promise.all(pcs.map(([b]) => foto(b)))
const presupuestosQueVe = async (b: Base) => { await usar(b); return (await b.select<{ n: number }[]>(`SELECT numero AS n FROM presupuestos pr WHERE ${await filtroModulo('presupuestos', 'pr')} ORDER BY numero`)).map(x => x.n).join(',') }
ok(await presupuestosQueVe(C1) === '2' && await presupuestosQueVe(N) === '1', '4. con el Norte separado, cada uno ve sus presupuestos')

// El Norte vuelve a compartir todo (resumen previo), y después se separa de nuevo.
await usar(N, DUENO)
const resumen = await resumenDelCambio('norte', aplicarPreset(PRESETS.find(p => p.id === 'todo')!.valores))
ok(resumen.some(l => l.startsWith('Clientes: Local Norte vuelve a ver')) && resumen.some(l => l.startsWith('Presupuestos:')) && resumen.some(l => l.startsWith('Stock:')), '4. antes de aplicar hay un resumen por módulo')
ok(await contar(N, 'locales_compartir') === 6, '4. el resumen no cambia nada')
await guardarCompartir('norte', aplicarPreset(PRESETS.find(p => p.id === 'todo')!.valores))
await usar(C1, DUENO)
await guardarCompartir('centro', aplicarPreset(PRESETS.find(p => p.id === 'todo')!.valores))
await todas()
ok((await clientesQueVe(C1, CAJERO)).join('|') === 'Ana Paz|Beto Ruiz|Carla Gómez' && (await clientesQueVe(N, CAJERO)).length === 3, '4. compartiendo: los dos ven los 3 clientes, sin duplicar')
ok(await presupuestosQueVe(C1) === '1,2' && await presupuestosQueVe(N) === '1,2', '4. compartiendo: los dos ven los 2 presupuestos')
ok(await stock(C1, 'Alimento 3 kg') === 11 && await stock(N, 'Alimento 3 kg') === 11 && await stock(C2, 'Alimento 3 kg') === 11, '4. stock compartido: un solo stock de 11 en las 3 PCs')
await mover(N, 'Alimento 3 kg', 'salida', 1)
await todas()
ok(await stock(C1, 'Alimento 3 kg') === 10 && await stock(N, 'Alimento 3 kg') === 10, '4. una venta en el Norte baja el stock común')

// El Centro separa los clientes: sigue viendo a Ana (la atendió) y deja de ver a Carla y Beto.
await usar(C1, DUENO)
const sep = await resumenDelCambio('centro', { ...valoresDe('centro'), clientes: false })
ok(sep.some(l => /sigue viendo 1 .*deja de ver 2/.test(l)), '4. resumen: «sigue viendo 1 … deja de ver 2»')
await guardarCompartir('centro', { ...valoresDe('centro'), clientes: false })
await todas()
ok((await clientesQueVe(C1, CAJERO)).join('|') === 'Ana Paz', '4. separado: el Centro ve a la clienta que ya atendió, con su historia')
// Y todo vuelve como estaba: separado el Norte (independiente), compartido el Centro.
await usar(C1, DUENO)
await guardarCompartir('centro', aplicarPreset(m => m === 'productos' || m === 'clientes' || m === 'presupuestos' || m === 'ot'))
await usar(N, DUENO)
await guardarCompartir('norte', aplicarPreset(PRESETS.find(p => p.id === 'independiente')!.valores))
await todas()
const despues = await Promise.all(pcs.map(([b]) => foto(b)))
const sinMov = (s: string) => s.replace(/"movimientos_stock":\d+,/, '')
if (!despues.every((d, i) => sinMov(d) === sinMov(antes[i]))) console.error(antes, despues)
ok(despues.every((d, i) => sinMov(d) === sinMov(antes[i])), '4. ida y vuelta: las mismas filas en las 3 PCs (no se duplicó ni se perdió nada)')
ok(await stock(C1, 'Alimento 3 kg') === 8 && await stock(N, 'Alimento 3 kg') === 2, '4. stock separado otra vez: el Centro 8 y el Norte 2 (la venta que hizo el Norte con el stock común quedó en el Norte)')
ok((await clientesQueVe(N, CAJERO)).join('|') === 'Carla Gómez' && (await clientesQueVe(C1, CAJERO)).join('|') === 'Ana Paz|Beto Ruiz', '4. ida y vuelta: cada local ve lo mismo que antes')

// ── 5. Quinto dispositivo ─────────────────────────────────────────────────────
const cuatro = [{ es_esta: true }, {}, {}, {}]
ok(cupo(cuatro, 4).lleno && cupo(cuatro.slice(1), 4).libres === 1, '5. con 4 de 4 no hay lugar; con 3, queda 1')
ok(mensajeLimite(4) === 'Tu licencia ya usa los 4 dispositivos. Desvinculá uno desde Configuración › Dispositivos en otra PC.', '5. el aviso del quinto dispositivo')
const { traducirError } = await import('../../src/lib/licencia')
ok(traducirError('limite_equipos', { multilocal: true, max_equipos: 4 }) === mensajeLimite(4), '5. el servidor dice «limite_equipos» → la activación muestra ese aviso')
ok(motivoParaNoVincular([{ ultima_sync: null, alias: 'Caja 1', nombre_equipo: null }])!.includes('Caja 1') && motivoParaNoVincular([{ ultima_sync: ahora(), alias: null, nombre_equipo: null }]) === null,
  'si la otra PC todavía no subió sus datos, no se vincula (la PC vacía no puede ser la primera)')

// ── 6. El rubro viaja solo (61) ───────────────────────────────────────────────
{
  const { useNegocioStore } = await import('../../src/store/negocioStore')
  const { compartirRubro, tomarRubroDelLocal } = await import('../../src/lib/rubroCompartido')
  const { prendidosDe } = await import('../../src/lib/rubros')
  const negocio = async (b: Base) => { await usar(b, DUENO); await useNegocioStore.getState().cargar(); return useNegocioStore.getState().datos }
  const elegir = async (b: Base, rubro: string, en?: string) => {
    await negocio(b)
    const n = { rubro, rubroSecundario: null, modulos: prendidosDe(rubro as any) } as any
    await useNegocioStore.getState().guardar({ ...n, avisoRubroVisto: true })
    if (en) await compartirRubro(n, en)
  }
  for (const [i, [b]] of pcs.entries()) await b.execute('UPDATE _sync_estado SET nro_caja = ? WHERE id = 1', [i + 1])
  await elegir(C1, 'resto'); await elegir(C2, 'almacen'); await elegir(N, 'almacen')
  await negocio(C2)
  ok(!(await tomarRubroDelLocal()) && (await negocio(C2)).rubro === 'almacen', '6. si en el local nadie lo dejó, la Caja 2 no deja el suyo ni cambia')
  await negocio(C1); await tomarRubroDelLocal(); await todas()
  await negocio(C2)
  const tomo = await tomarRubroDelLocal()
  const d2 = await negocio(C2), d1 = await negocio(C1)
  ok(tomo && d2.rubro === 'resto' && JSON.stringify(d2.modulos) === JSON.stringify(d1.modulos), '6. el rubro y los módulos de la Caja 1 llegan solos a la Caja 2')
  await negocio(N)
  ok(!(await tomarRubroDelLocal()) && (await negocio(N)).rubro === 'almacen', '6. el otro local no cambia de rubro')
  await elegir(C2, 'belleza', new Date(Date.now() + 1000).toISOString()); await todas()
  await negocio(C1)
  ok(await tomarRubroDelLocal() && (await negocio(C1)).rubro === 'belleza' && !(await tomarRubroDelLocal()), '6. si lo cambia la Caja 2, la Caja 1 lo toma una sola vez')
}

console.log('\nCompartir entre locales: todo OK')
