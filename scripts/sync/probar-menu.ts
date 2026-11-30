// Menú por rol (42d): grupos según el negocio y el rol, menú simple por rol (de fábrica, el Cajero),
// Lista de precios como pestaña de Productos y precios, y los números rojos (también en otra PC).
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { MENU_SIMPLE, MODULES, gruposMenu, useNavigationStore } from '../../src/store/navigationStore'
import { guardarMenuSimpleRol, menuSimpleRol, nivelesDeRol, usePermisosStore } from '../../src/lib/permisos'
import { contarAvisosMenu } from '../../src/lib/avisosMenu'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
type Base = ReturnType<typeof abrirBase>
const usar = (b: Base) => { ;(globalThis as any).__baseVelora = b }

// ── Grupos según el negocio y el rol (MenuRol.dc.html) ──────────────────────
const plano = (g: ReturnType<typeof gruposMenu>) => g.map(x => `${x.label ?? '-'}: ${x.modulos.join(', ')}`).join(' | ')
const conAgenda = gruposMenu({ agenda: true, veFinanzas: true })
ok(conAgenda.map(g => g.id).join() === 'inicio,atender,vender,mercaderia,negocio', 'con Agenda: Inicio, Atender, Vender, Mercadería y Mi negocio')
ok(conAgenda[1].modulos[0] === 'agenda', 'con Agenda: Agenda es lo primero de Atender')
const sinAgenda = gruposMenu({ agenda: false, veFinanzas: true })
ok(sinAgenda.map(g => g.id).join() === 'inicio,vender,atender,mercaderia,negocio', 'sin Agenda: Vender va primero')
// El menú filtra lo que no se ve: sin Agenda, Atender queda con Clientes, OT y Presupuestos.
const visibles = (ids: string[]) => (g: ReturnType<typeof gruposMenu>) => g.map(x => ({ ...x, modulos: x.modulos.filter(m => ids.includes(m === 'recepcion' ? 'proveedores' : m)) })).filter(x => x.modulos.length)
const encargado = ['dashboard', 'punto-venta', 'caja-diaria', 'devoluciones', 'clientes', 'presupuestos', 'ordenes-trabajo', 'agenda', 'inventario', 'proveedores', 'reportes', 'empleados', 'documentos']
ok(plano(visibles(encargado)(gruposMenu({ agenda: true, veFinanzas: false }))) ===
  '-: dashboard | Atender: agenda, clientes, ordenes-trabajo, presupuestos | Vender: punto-venta, caja-diaria, devoluciones | Mercadería: inventario, recepcion, proveedores | Control: reportes, empleados, documentos',
  'encargado con turnos: igual que el diseño, con "Control" y sin Finanzas')
ok(gruposMenu({ agenda: true, veFinanzas: true })[4].label === 'Mi negocio', 'dueño: "Mi negocio" con Finanzas')
const comercio = visibles([...encargado.filter(m => m !== 'agenda'), 'finanzas'])(gruposMenu({ agenda: false, veFinanzas: true }))
ok(plano(comercio).includes('Vender: punto-venta, caja-diaria, devoluciones | Atender: clientes, ordenes-trabajo, presupuestos'), 'comercio sin turnos: Vender primero y Atender sin Agenda')
ok(!gruposMenu({ agenda: true, veFinanzas: true }).some(g => g.modulos.includes('lista-precios' as never)), 'Lista de precios sale del menú')
ok(MENU_SIMPLE.join() === 'agenda,punto-venta,clientes,ordenes-trabajo,caja-diaria', 'menú simple: Agenda, Punto de venta, Clientes, OT y Mi caja')
const cajeroTurnos = MENU_SIMPLE.filter(m => ['agenda', 'punto-venta', 'clientes', 'caja-diaria'].includes(m))
ok(cajeroTurnos.join() === 'agenda,punto-venta,clientes,caja-diaria', 'cajero con turnos y sin OT: como el diseño')
ok(MODULES.find(m => m.id === 'inventario')!.label === 'Productos y precios' && MODULES.find(m => m.id === 'empleados')!.label === 'Equipo', 'nombres nuevos: Productos y precios y Equipo')

// ── Lista de precios redirige a la pestaña Precios ──────────────────────────
useNavigationStore.setState({ activeModule: 'dashboard', pedido: null })
useNavigationStore.getState().setModule('lista-precios')
let nav = useNavigationStore.getState()
ok(nav.activeModule === 'inventario' && nav.pedido?.modulo === 'inventario' && nav.pedido.seccion === 'precios', 'la ruta vieja lista-precios abre Productos y precios → Precios')
useNavigationStore.setState({ activeModule: 'dashboard', pedido: null })
useNavigationStore.getState().pedir({ modulo: 'lista-precios', seccion: 'masiva' })
nav = useNavigationStore.getState()
ok(nav.activeModule === 'inventario' && nav.pedido?.seccion === 'precios', 'un pedido viejo a lista-precios también')

// 42e: con permiso de Precios pero no de Productos y precios, la pantalla no se cierra (abre en Precios).
const niveles = Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'sin_acceso'])) as any
usePermisosStore.setState({ niveles: { ...niveles, dashboard: 'editar', 'lista-precios': 'editar' }, listo: true })
useNavigationStore.setState({ activeModule: 'dashboard', pedido: null })
useNavigationStore.getState().pedir({ modulo: 'inventario', seccion: 'precios' })
useNavigationStore.getState().actualizarModulosVisibles(['inventario', 'lista-precios'])
nav = useNavigationStore.getState()
ok(!nav.modulosVisibles.includes('inventario') && nav.modulosVisibles.includes('lista-precios') && nav.activeModule === 'inventario',
  'solo Precios: Productos y precios no se cierra (la pantalla muestra solo la pestaña Precios)')

// ── Menú simple por rol ─────────────────────────────────────────────────────
const C = abrirBase(':memory:')
usar(C)
await prepararBase(C as any)
const rol = async (n: string) => (await C.select<{ id: number }[]>('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id
ok(await menuSimpleRol(await rol('Cajero')), 'de fábrica, el Cajero tiene menú simple')
ok(!(await menuSimpleRol(await rol('Encargado'))) && !(await menuSimpleRol(await rol('Admin'))), 'el Encargado y el Admin no')
await guardarMenuSimpleRol(await rol('Cajero'), false)
ok(!(await menuSimpleRol(await rol('Cajero'))), 'se puede apagar por rol')
const nivelesCajero = await nivelesDeRol({ id: await rol('Cajero'), nombre: 'Cajero' })
ok(nivelesCajero['lista-precios'] === 'sin_acceso' && nivelesCajero.configuracion === 'sin_acceso', 'guardar el menú simple no convierte al rol en "configurado" (sigue con los permisos de fábrica)')

// ── Números rojos, en esta PC y en otra ─────────────────────────────────────
const locales = '[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"}]'
const cajas = '[{"equipo":"caja-1","nro_caja":1,"local_id":"centro"},{"equipo":"caja-2","nro_caja":2,"local_id":"centro"},{"equipo":"caja-n","nro_caja":3,"local_id":"norte"}]'
const C2 = abrirBase(':memory:'), N = abrirBase(':memory:')
const pcs: [Base, string, string, number][] = [[C, 'caja-1', 'centro', 1], [C2, 'caja-2', 'centro', 2], [N, 'caja-n', 'norte', 3]]
for (const [b, e, l, n] of pcs) {
  usar(b)
  if (b !== C) await prepararBase(b as any)
  await b.execute('UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, nro_caja = ?, inicializado = 1, cajas = ?, locales = ? WHERE id = 1', [e, l, n, cajas, locales])
  await instalarDisparadores(b)
}
async function viajar(origen: Base, destinos: Base[]) {
  const [, equipo, local] = pcs.find(p => p[0] === origen)!
  const salida = await origen.select<{ tabla: string; id_local: number }[]>('SELECT DISTINCT tabla, id_local FROM _sync_salida ORDER BY id')
  const filas = []
  for (const s of salida) { const f = await serializar(origen, s.tabla, s.id_local); if (f) filas.push({ ...f, equipo, local_id: local }) }
  await origen.execute('DELETE FROM _sync_salida')
  for (const d of destinos) { const r = await aplicarLote(d, null, filas, null); if (r.errores.length) { console.error(r.errores); process.exit(1) } }
}
const contar = async (b: Base) => { usar(b); return contarAvisosMenu() }
const ya = new Date().toISOString()
usar(C)
const prov = Number((await C.execute(`INSERT INTO proveedores (nombre, creado_en, actualizado_en) VALUES ('Distribuidora Sur', ?, ?)`, [ya, ya])).lastInsertId)
const cli = Number((await C.execute(`INSERT INTO clientes (nombre, creado_en, actualizado_en) VALUES ('Romina', ?, ?)`, [ya, ya])).lastInsertId)
const prod = Number((await C.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES ('Arreglo', 'simple', 100000, 0, 0, 0, ?, ?)`, [ya, ya])).lastInsertId)
ok((await contar(C)).recepcion === 0 && (await contar(C)).ot === 0, 'sin nada pendiente, no hay números')
usar(C)
const rec = Number((await C.execute(`INSERT INTO recepciones (numero, proveedor_id, estado, creado_en, dispositivo_uid, local_id) VALUES (1, ?, 'abierta', ?, 'caja-1', 'centro')`, [prov, ya])).lastInsertId)
const ot = Number((await C.execute(`INSERT INTO ordenes_trabajo (numero, cliente_id, producto_id, tipo_item, producto_nombre, estado, precio, total_final, creado_por, creado_en, actualizado_en, local_origen)
  VALUES (1, ?, ?, 'simple', 'Arreglo', 'finalizado', 100000, 100000, 'Ignacio', ?, ?, 'centro')`, [cli, prod, ya, ya])).lastInsertId)
let a = await contar(C)
ok(a.recepcion === 1 && a.ot === 1, 'una recepción abierta y una OT finalizada: 1 y 1 en esta PC')
await viajar(C, [C2, N])
a = await contar(C2)
ok(a.recepcion === 1 && a.ot === 1, 'en otra caja del mismo local también (después de sincronizar)')
a = await contar(N)
ok(a.recepcion === 0 && a.ot === 0, 'en otro local no: son del Centro')
usar(C)
await C.execute(`UPDATE recepciones SET estado = 'confirmada', confirmado_en = ? WHERE id = ?`, [ya, rec])
await C.execute(`UPDATE ordenes_trabajo SET estado = 'entregado', actualizado_en = ? WHERE id = ?`, [ya, ot])
a = await contar(C)
ok(a.recepcion === 0 && a.ot === 0, 'al resolverlas, desaparecen')
await viajar(C, [C2])
a = await contar(C2)
ok(a.recepcion === 0 && a.ot === 0, '…y en la otra PC también')
console.log('\nMenú: todo OK')
