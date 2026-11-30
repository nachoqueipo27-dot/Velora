// Listas de precios (42e): Mayorista −15 % y un precio fijo; la lista del cliente cambia los precios
// de la venta y un precio cambiado a mano no se pisa; la venta guarda su lista (filtro de Reportes);
// y las listas, los precios fijos y la lista del cliente llegan a otra PC.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { usePermisosStore } from '../../src/lib/permisos'
import { useSessionStore } from '../../src/store/sessionStore'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { usePosStore } from '../../src/store/posStore'
import { precioEnLista, useListasPrecio } from '../../src/lib/listasPrecio'
import { useReporteVentasStore } from '../../src/store/reporteVentasStore'
import { ESQUEMA } from '../../src/sync/esquema'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const $ = (c: number) => '$ ' + (c / 100).toLocaleString('es-AR')
type Base = ReturnType<typeof abrirBase>
const usar = (b: Base) => { ;(globalThis as any).__baseVelora = b }

// ── El cálculo ───────────────────────────────────────────────────────────────
const fijos = new Map([['7:2', 777700]])
ok(precioEnLista(1000000, 1, null, fijos) === 1000000, 'Minorista: el precio de siempre')
ok(precioEnLista(1000000, 1, { id: 7, ajustePct: -15 }, fijos) === 850000, 'Mayorista −15 %: $ 10.000 → $ 8.500')
ok(precioEnLista(1000000, 2, { id: 7, ajustePct: -15 }, fijos) === 777700, 'con precio fijo en la lista, ese precio (no el %)')
ok(precioEnLista(999, 1, { id: 7, ajustePct: -15 }, fijos) === 849, 'redondea a centavos enteros')
ok(ESQUEMA.listas_precio?.alcance === 'licencia' && ESQUEMA.precios_lista?.alcance === 'licencia', 'listas y precios fijos van en el mapa de sync')

// ── Dos PC del mismo comercio ───────────────────────────────────────────────
const locales = '[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"}]'
const cajas = '[{"equipo":"caja-c","nro_caja":1,"local_id":"centro"},{"equipo":"caja-n","nro_caja":2,"local_id":"norte"}]'
const C = abrirBase(':memory:'), N = abrirBase(':memory:')
const pcs: [Base, string, string, number][] = [[C, 'caja-c', 'centro', 1], [N, 'caja-n', 'norte', 2]]
for (const [b, e, l, n] of pcs) {
  usar(b)
  await prepararBase(b as any)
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
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })
const ya = new Date().toISOString()

usar(C)
const id = async (sql: string, p: unknown[] = []) => Number((await C.execute(sql, p)).lastInsertId)
const yerba = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES ('Yerba 1 kg', 'simple', 480000, 300000, 50, 5, ?, ?)`, [ya, ya])
const queso = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, unidad_medida) VALUES ('Queso cremoso', 'simple', 1250000, 800000, 20, 2, ?, ?, 'kilogramo')`, [ya, ya])
const almacen = await id(`INSERT INTO clientes (nombre, creado_en, actualizado_en) VALUES ('Almacén Don Pepe', ?, ?)`, [ya, ya])
const L = useListasPrecio.getState()
await L.guardarLista({ nombre: 'Mayorista', ajustePct: -15, activa: true })
const mayorista = useListasPrecio.getState().listas[0].id
await useListasPrecio.getState().guardarPrecioFijo(mayorista, queso, 1000000)
await C.execute('UPDATE clientes SET lista_precio_id = ? WHERE id = ?', [mayorista, almacen])
ok(useListasPrecio.getState().activas().map(l => l.nombre).join() === 'Minorista,Mayorista', 'Minorista siempre está primero; Mayorista activa')
let error = ''
try { await L.guardarLista({ nombre: 'minorista', ajustePct: 0, activa: true }) } catch (e) { error = String(e) }
ok(/ya existe/.test(error), 'no se puede crear otra "Minorista"')

// ── La venta ─────────────────────────────────────────────────────────────────
await useInventarioStore.getState().cargarProductos()
const prods = useInventarioStore.getState().productos
const pos = usePosStore.getState()
await pos.agregarProducto(yerba, 'simple')
pos.sumarProducto(prods.find(p => p.id === queso)!, 0.5)
await Promise.resolve()
const item = (pid: number) => usePosStore.getState().carrito.find(i => i.productoId === pid)!
ok(item(yerba).precioUnitario === 480000 && item(queso).precioUnitario === 1250000, 'sin cliente: Minorista')
await usePosStore.getState().setCliente({ id: almacen, nombre: 'Almacén Don Pepe' })
ok(usePosStore.getState().listaId === mayorista, 'al elegir el cliente se aplica su lista (Mayorista)')
ok(item(yerba).precioUnitario === 408000 && item(queso).precioUnitario === 1000000, `los precios cambian: yerba ${$(item(yerba).precioUnitario)} (−15 %), queso ${$(item(queso).precioUnitario)} (precio fijo)`)
ok(item(queso).subtotal === 500000, 'el queso por kg: 0,5 kg × $ 10.000 = $ 5.000')
usePosStore.getState().cambiarPrecioItem(yerba, 450000)
usePosStore.getState().setLista(null)
ok(item(yerba).precioUnitario === 450000 && item(queso).precioUnitario === 1250000, 'volver a Minorista no pisa el precio cambiado a mano (yerba $ 4.500) y el resto vuelve')
usePosStore.getState().setLista(mayorista)
ok(item(yerba).precioUnitario === 450000 && item(queso).precioUnitario === 1000000, '…y en Mayorista tampoco')
const venta = await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: usePosStore.getState().calcularACobrar() }] })
const [guardada] = await C.select<{ lista_precio_id: number | null }[]>('SELECT lista_precio_id FROM ventas_pos WHERE id = ?', [venta!.id])
ok(guardada.lista_precio_id === mayorista, 'la venta guarda con qué lista se vendió')
ok(usePosStore.getState().listaId === null, 'después de cobrar, la venta siguiente arranca en Minorista')
await usePosStore.getState().agregarProducto(yerba, 'simple')
await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: usePosStore.getState().calcularACobrar() }] })
const hoy = ya.slice(0, 10)
await useReporteVentasStore.getState().cargarReporte(hoy, hoy, 0, 'todos', mayorista)
ok(useReporteVentasStore.getState().cantidadVentas === 1, 'Reportes → Ventas filtra por lista: Mayorista, 1 venta')
await useReporteVentasStore.getState().cargarReporte(hoy, hoy, 0, 'todos', 'minorista')
ok(useReporteVentasStore.getState().cantidadVentas === 1, '…y Minorista, la otra')

// ── Otra PC ─────────────────────────────────────────────────────────────────
await viajar(C, [N])
usar(N)
await useListasPrecio.getState().cargar()
const enN = useListasPrecio.getState()
const mayN = enN.listas.find(l => l.nombre === 'Mayorista')
const quesoN = (await N.select<{ id: number }[]>("SELECT id FROM productos WHERE nombre = 'Queso cremoso'"))[0].id
const [cliN] = await N.select<{ lista_precio_id: number | null }[]>("SELECT lista_precio_id FROM clientes WHERE nombre = 'Almacén Don Pepe'")
ok(!!mayN && mayN.ajustePct === -15 && mayN.activa, 'la lista Mayorista (−15 %) llega a la otra PC')
ok(enN.precio(1250000, quesoN, mayN!.id) === 1000000, 'el precio fijo del queso también')
ok(cliN.lista_precio_id === mayN!.id, 'y la lista del cliente (con el id de esa PC)')
console.log('\nListas de precios: todo OK')
