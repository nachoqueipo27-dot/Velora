// El editor de la carta (61), sin red, con una carta armada en la versión de antes:
//  - Migración: pasa una vez y no pierde nada (platos, categorías, opciones, sugeridos, agotados, orden).
//  - Lo que se publica: el mismo paquete que mandaba la versión anterior (cartaDeAntes.json).
//  - El borrador no sale solo; el contador cuenta bien y vuelve a 0 al publicar; Agotado y Sugerido no suman.
//  - Orden, grupos reusados, controlar stock (porciones en 0 → agotado) y borrar un plato con ventas.
//  - Pedidos de la carta: «Ya está en la mesa» sirve toda la ronda (el menú «Más» y su confirmación).
import { readFileSync } from 'node:fs'
import { abrirBase, type BaseNode } from './baseNode'
import { espiar, resumir, sembrar } from './cartaDeAntes'
import antes from './cartaDeAntes.json'
import { prepararBase } from '../../src/db/index'
import { aplicarMigraciones } from '../../src/db/migraciones'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { usePosStore } from '../../src/store/posStore'
import { simularLicencia } from '../../src/lib/licencia'
import { publicarCatalogoAhora } from '../../src/lib/catalogo/publicar'
import { estadoBorrador, publicarCarta, publicarCartaAhora } from '../../src/lib/gastronomia/cartaPublicar'
import { cambiarGuardadoCarta, horarioDeCategoria } from '../../src/lib/gastronomia/cartaOnline'
import { marcarPlatoAgotado, marcarSugerido } from '../../src/lib/gastronomia/carta'
import {
  borrarPlato, cargarEjemplo, crearCategoria, crearPlato, descartarSiVacio, guardarCategoria, guardarPlato, leerEditor, margenDe, ordenarCategorias, ordenarPlatos,
  ponerGruposPlato, textoUsos, type Editor,
} from '../../src/lib/gastronomia/editorCarta'
import { conRegla, esObligatorio, esVarios, guardarGrupo, listarGrupos } from '../../src/lib/gastronomia/opciones'
import { cuidandoPorciones, ponerControlStock, ponerPorciones } from '../../src/lib/gastronomia/porciones'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
;(globalThis as any).window = { confirm: () => true, addEventListener: () => {}, removeEventListener: () => {} }
console.error = ((e => (...a: unknown[]) => { if (!String(a[0]).includes('historial')) e(...a) })(console.error))

const COLUMNAS: [string, string][] = [['categorias', 'orden_carta'], ['categorias', 'nombre_en'], ['productos', 'orden_carta'], ['productos', 'controla_stock'], ['locales_compartir', 'valor']]
const TABLAS = ['productos', 'categorias', 'opciones_grupos', 'opciones', 'producto_opciones_grupos', 'fotos_online', 'configuracion']

/** Una base de la versión anterior con la carta de ejemplo, ya actualizada a esta. */
async function baseActualizada(catalogo: boolean): Promise<{ db: BaseNode; igualQueAntes: boolean }> {
  const db = abrirBase(':memory:')
  ;(globalThis as any).__baseVelora = db
  await prepararBase(db as any)
  for (const [t, c] of COLUMNAS) await db.execute(`ALTER TABLE ${t} DROP COLUMN ${c}`)
  await db.execute("DELETE FROM _migraciones WHERE id = '2026_12_editor_carta'")
  await sembrar(db, catalogo)
  const copia = async () => JSON.stringify(await Promise.all(TABLAS.map(async t => {
    const cols = (await db.select<{ name: string }[]>(`PRAGMA table_info(${t})`)).map(c => c.name).filter(c => !COLUMNAS.some(([x, y]) => x === t && y === c))
    return db.select(`SELECT ${cols.join(', ')} FROM ${t}`)
  })))
  const a = await copia()
  await aplicarMigraciones(db as any, false)
  return { db, igualQueAntes: a === await copia() }
}

usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Sofi', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })

// ── 1. Migración y lo que se publica ─────────────────────────────────────────
let { db, igualQueAntes } = await baseActualizada(true)
simularLicencia({} as any)
ok(igualQueAntes, 'la migración no cambia ni pierde ningún dato (platos, categorías, opciones, sugeridos, agotados, configuración)')
const stockDe = await db.select<{ c: number; o: number | null }[]>('SELECT DISTINCT controla_stock AS c, orden_carta AS o FROM productos')
ok(igual(stockDe, [{ c: 1, o: null }]), 'los productos que ya estaban siguen controlando stock y sin orden puesto')
await aplicarMigraciones(db as any, false)
ok((await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM _migraciones WHERE id = '2026_12_editor_carta'"))[0].n === 1, 'la migración corre una sola vez')

const publicarSolo = async () => { await publicarCatalogoAhora(['categorias', 'productos'], true); await publicarCartaAhora(true) }
const dif = (a: any, b: any) => { for (const k of Object.keys(a)) if (!igual(a[k], b[k])) return `${k}: ${JSON.stringify(a[k])}\n  ahora: ${JSON.stringify(b[k])}`; return '' }
let red = espiar()
await publicarSolo()
ok(dif(antes.cartaYCatalogo, resumir(red)) === '', `con carta y tienda online se publica lo mismo que antes (${resumir(red).productos.length} productos, opciones, horarios y agotados)${dif(antes.cartaYCatalogo, resumir(red))}`)

;({ db, igualQueAntes } = await baseActualizada(false))
red = espiar()
await publicarSolo()
ok(dif(antes.soloCarta, resumir(red)) === '', `con solo la carta, también (${resumir(red).productos.length} platos)${dif(antes.soloCarta, resumir(red))}`)
red.length = 0
await publicarCarta()
ok(dif(antes.soloCarta, resumir(red)) === '', `y «Publicar» sin tocar nada manda exactamente lo mismo${dif(antes.soloCarta, resumir(red))}`)

// ── 2. Todo lo de antes está en el editor ────────────────────────────────────
let e: Editor = await leerEditor()
const C = (n: string) => e.categorias.find(c => c.nombre === n)!
const P = (n: string) => e.categorias.flatMap(c => c.platos).find(p => p.nombre === n)!
const leer = async () => { e = await leerEditor(); return e }
const cambios = async () => (await estadoBorrador()).cambios
ok(igual(e.categorias.map(c => c.nombre), ['Bebidas', 'entradas', 'Platos', 'Ropa']), 'las categorías, en el orden en que salen hoy (Ropa, fuera de la carta)')
ok(!C('Ropa').enCarta && C('Bebidas').estacion === 'barra' && igual(C('entradas').turnos, ['Mediodía', 'Noche']), 'con su estación, sus horarios y si están en la carta')
ok(igual(C('Platos').platos.map(p => p.nombre), ['Milanesa', 'Bife de chorizo', 'Asado sacado']), 'los platos, en el orden en que salen hoy (también el que estaba sacado)')
ok(P('Milanesa').sugerido === 2 && P('Cerveza').sugerido === 1 && P('Empanada').sugerido === null && P('Bife de chorizo').agotado && !P('Asado sacado').enCarta, 'sugeridos de hoy, agotados y sacados')
ok(P('Milanesa').nombreEn === 'Schnitzel' && P('Bife de chorizo').descripcion === 'A la parrilla' && P('Bife de chorizo').etiquetas.sin_tacc && P('Milanesa').conFoto, 'nombre en inglés, la descripción que ve el cliente, dietas y foto')
ok(P('Bife de chorizo').grupos.length === 2 && e.grupos.length === 4, 'los grupos de opciones y en qué platos están')

// ── 3. Contador y borrador ───────────────────────────────────────────────────
ok(await cambios() === 0, 'recién actualizado no hay nada sin publicar')
const bife = P('Bife de chorizo').id, mila = P('Milanesa').id
await guardarPlato(bife, { precio: 3000000 })
ok(await cambios() === 1, 'cambiar un precio: 1 cambio')
await guardarPlato(bife, { descripcion: 'Con chimichurri', etiquetas: { ...P('Bife de chorizo').etiquetas, picante: true } })
ok(await cambios() === 1, 'otro cambio en el mismo plato: sigue siendo 1')
await guardarPlato(mila, { nombre: 'Milanesa con papas' })
await guardarCategoria(C('Bebidas').id, { nombre: 'Tragos', turnos: [] })
await guardarPlato(P('Asado sacado').id, { enCarta: true })
ok(await cambios() === 4, 'un nombre, una categoría (nombre y horario) y un plato que vuelve: 4')
await marcarPlatoAgotado(mila, true); await marcarSugerido(bife, true)
ok(await cambios() === 4, 'Agotado y Sugerido no suman al contador')
red.length = 0
await publicarSolo()
let r = resumir(red)
const R = (u: string) => r.productos.find((p: any) => p.uid === u)
ok(R('prod-Bife-de-chorizo').precio === 2800050 && R('prod-Milanesa').nombre === 'Milanesa' && !R('prod-Asado-sacado') && r.categorias.find((c: any) => c.uid === 'cat-Bebidas').nombre === 'Bebidas', 'lo que se publica solo (al abrir, cada 5 minutos) no lleva el borrador')
ok(r.agotados.productos.includes('prod-Milanesa') && R('prod-Bife-de-chorizo').destacado === 3, 'pero sí lo agotado y lo sugerido de ahora')
await marcarPlatoAgotado(mila, false)

;(globalThis as any).fetch = async () => ({ json: async () => ({ ok: false, error: 'error' }) })
const fallo = await publicarCarta().then(() => false, () => true)
ok(fallo && await cambios() === 4, 'si no se puede publicar, avisa y los cambios siguen sin publicar')
red = espiar()
ok(await publicarCarta() === 'publicada' && await cambios() === 0, '«Publicar» deja el contador en 0')
r = resumir(red)
ok(R('prod-Bife-de-chorizo').precio === 3000000 && R('prod-Bife-de-chorizo').etiquetas.includes('picante') && R('prod-Asado-sacado') && r.categorias.find((c: any) => c.uid === 'cat-Bebidas').nombre === 'Tragos', 'y manda todo lo del borrador')
await guardarPlato(bife, { precio: 1 }); await guardarPlato(bife, { precio: 3000000 })
ok(await cambios() === 0, 'volver un precio a como estaba no cuenta')
await guardarPlato(bife, { nombre: '   ' }); await leer()
ok(P('Bife de chorizo').id === bife, 'un nombre vacío no se guarda')

// ── 4. Orden ─────────────────────────────────────────────────────────────────
await leer()
const platos = C('Platos').platos.map(p => p.id)
await ordenarPlatos([platos[2], platos[0], platos[1]])
ok(await cambios() === 1, 'reordenar los platos de una categoría: 1 cambio')
await leer()
ok(igual(C('Platos').platos.map(p => p.nombre), ['Asado sacado', 'Milanesa con papas', 'Bife de chorizo']), 'y quedan en ese orden')
await ordenarCategorias([C('Platos').id, ...e.categorias.filter(c => c.nombre !== 'Platos').map(c => c.id)])
ok(await cambios() === 2, 'reordenar las categorías: otro')
red.length = 0; await publicarCarta(); r = resumir(red)
ok(igual(r.categorias.filter((c: any) => c.en_carta).sort((a: any, b: any) => a.orden - b.orden).map((c: any) => c.nombre), ['Platos', 'entradas', 'Tragos']), 'las categorías se publican en su orden nuevo')
ok(igual(['prod-Asado-sacado', 'prod-Milanesa', 'prod-Bife-de-chorizo'].map(u => R(u).orden), [0, 1, 2]), 'y los platos también')

// ── 5. Categoría y plato nuevos ──────────────────────────────────────────────
const salsas = await crearCategoria(); await leer()
ok(e.categorias[e.categorias.length - 1].id === salsas && e.categorias[e.categorias.length - 1].nombre === 'Categoría nueva' && e.categorias[e.categorias.length - 1].enCarta, 'una categoría nueva nace en la carta y al final')
ok(await cambios() === 1, 'crearla: 1 cambio')
const nuevo = await crearPlato(C('Platos').id); await leer()
const pn = e.categorias.flatMap(c => c.platos).find(p => p.id === nuevo)!
ok(pn.sinNombre && !pn.controlaStock && pn.enCarta && C('Platos').platos[3].id === nuevo, 'un plato nuevo nace al final, en la carta y sin controlar stock')
ok(await cambios() === 1, 'sin nombre todavía no cuenta ni se publica')
ok(await descartarSiVacio(nuevo), 'y si se cierra sin ponerle nada, no queda')
const entrana = await crearPlato(C('Platos').id)
await guardarPlato(entrana, { nombre: 'Entraña', precio: 2150000, costo: 1000000 })
ok(await cambios() === 2 && !(await descartarSiVacio(entrana)), 'con nombre ya cuenta')
const [fila] = await db.select<any[]>('SELECT * FROM productos WHERE id = ?', [entrana])
ok(fila.tipo === 'simple' && fila.borrador === 0 && fila.activo === 1 && fila.precio === 2150000 && fila.en_catalogo === 0, 'es un producto del inventario, y no se suma a la Tienda online')
ok(igual(margenDe(2150000, 1000000), { queda: 1150000, pct: 53 }) && margenDe(2150000, 0) === null, 'con el costo se ve cuánto queda')
const repetida = await guardarCategoria(salsas, { nombre: 'platos' }).then(() => '', x => (x as Error).message)
ok(repetida.includes('«platos»'), 'no deja dos categorías con el mismo nombre')
ok(igual(horarioDeCategoria(['Cena 20 a 0'], [], false), [{ dias: [1, 2, 3, 4, 5, 6, 7], desde: '20:00', hasta: '00:00' }]), 'los horarios del editor valen siempre, aunque «Carta por horario» esté apagado')

// ── 6. Grupos ────────────────────────────────────────────────────────────────
await leer()
const extras = e.grupos.find(g => g.nombre === 'Agregados')!.id
const usos = async () => (await listarGrupos()).find(g => g.id === extras)!.platos
await ponerGruposPlato(entrana, [extras])
ok(await usos() === 3 && textoUsos(await usos()) === 'Se usa en 3 platos', 'un grupo en 3 platos dice «Se usa en 3 platos»')
await ponerGruposPlato(entrana, [])
await leer()
ok(await usos() === 2 && P('Bife de chorizo').grupos.includes(extras) && P('Milanesa con papas').grupos.includes(extras), 'quitarlo de un plato no lo saca de los otros')
await publicarCarta()
const g = (await listarGrupos()).find(x => x.id === extras)!
await guardarGrupo({ ...g, opciones: g.opciones.map((o, i) => (i === 0 ? { ...o, precio: 95000 } : o)) })
ok(await cambios() === 1, 'cambiar un grupo que usan 2 platos: 1 cambio')
const uno = conRegla({ ...g }, { varios: false, obligatorio: true })
ok(!esVarios(uno) && esObligatorio(uno) && uno.maximo === 1 && uno.tipo === 'elegir' && esVarios(conRegla(uno, { varios: true })), '«Elegir 1 / Varios» y «Obligatorio» cambian la regla del grupo')
ok(conRegla(g, { obligatorio: false }).maximo === g.maximo, 'lo que no se toca queda (el tope de «hasta 2»)')
await publicarCarta()

// ── 7. Controlar stock ───────────────────────────────────────────────────────
await useInventarioStore.getState().cargarProductos()
const vender = async (id: number, n: number) => {
  for (let i = 0; i < n; i++) await usePosStore.getState().agregarProducto(id, 'simple')
  const t = usePosStore.getState().calcularACobrar()
  await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: t }] })
}
const F = async (id: number) => (await db.select<{ stock: number; agotado_carta: number }[]>('SELECT stock, agotado_carta FROM productos WHERE id = ?', [id]))[0]
await vender(entrana, 2)
ok((await F(entrana)).stock === 0 && (await F(entrana)).agotado_carta === 0, 'sin controlar stock se vende igual: no descuenta ni se agota')
ok((await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM movimientos_stock WHERE producto_id = ? AND tipo = 'salida' AND cantidad = 2 AND delta = 0", [entrana]))[0].n === 1, 'y la venta queda en sus movimientos')
await ponerControlStock(entrana, true)
ok((await F(entrana)).agotado_carta === 0, 'prenderlo no lo agota hasta cargar las porciones')
await ponerPorciones(entrana, 3); await useInventarioStore.getState().cargarProductos()
await vender(entrana, 2)
ok((await F(entrana)).stock === 1 && (await F(entrana)).agotado_carta === 0, 'con 3 porciones, vender 2 deja 1')
await vender(entrana, 1)
ok((await F(entrana)).stock === 0 && (await F(entrana)).agotado_carta === 1, 'al llegar a 0 se marca agotado solo')
await leer(); ok(await cambios() === 0, 'y no suma al contador')
await ponerPorciones(entrana, 2)
ok((await F(entrana)).agotado_carta === 0, 'cargar porciones lo vuelve a la carta')
await db.execute("INSERT INTO carta_sesiones (id, mesa_uid, estado, datos, abierta_en) VALUES ('s1', 'm1', 'abierta', '{}', '2026-12-18')")
const [{ uid }] = await db.select<{ uid: string }[]>('SELECT uid FROM productos WHERE id = ?', [entrana])
await cuidandoPorciones(() => db.execute("INSERT INTO carta_rondas (id, sesion_id, estado, datos) VALUES ('r1', 's1', 'en_cocina', ?)", [JSON.stringify({ mesa_items: [{ producto_uid: uid, cantidad: 2 }] })]))
ok((await F(entrana)).stock === 2 && (await F(entrana)).agotado_carta === 1, 'lo que pide una mesa también gasta porciones, antes de cobrar')
await db.execute("UPDATE carta_sesiones SET estado = 'cerrada' WHERE id = 's1'")

// ── 8. Borrar ────────────────────────────────────────────────────────────────
ok(await borrarPlato(entrana) === 'sacado' && (await db.select<{ en_carta: number }[]>('SELECT en_carta FROM productos WHERE id = ?', [entrana]))[0].en_carta === 0, 'un plato con ventas no se borra: sale de la carta')
const flan = await crearPlato(C('Platos').id, { nombre: 'Flan' })
await ponerGruposPlato(flan, [extras])
ok(await borrarPlato(flan) === 'borrado' && (await db.select<unknown[]>('SELECT id FROM productos WHERE id = ?', [flan])).length === 0 && await usos() === 2, 'uno sin ventas se borra del todo')

// ── 9. Empezar con un ejemplo ────────────────────────────────────────────────
db = abrirBase(':memory:'); (globalThis as any).__baseVelora = db
await prepararBase(db as any)
await cargarEjemplo(); await leer()
ok(igual(e.categorias.map(c => [c.nombre, c.estacion, c.platos.length]), [['Platos', 'cocina', 3], ['Bebidas', 'barra', 3], ['Postres', 'cocina', 2]]), 'el ejemplo: Platos, Bebidas (por Barra) y Postres, con sus platos')
const st = await estadoBorrador()
ok(st.en === null && st.cambios === 0, 'sin publicar nunca: «Todavía no publicaste tu carta»')
const apagada = await publicarCarta().then(() => '', x => (x as Error).message)
ok(apagada.includes('Carta QR'), 'con la carta apagada, Publicar dice dónde prenderla')
await cambiarGuardadoCarta(k => ({ ...k, activa: true }))
espiar()
ok(await publicarCarta() === 'publicada' && (await estadoBorrador()).en !== null && await cambios() === 0, 'prendida, se publica')

// ── 10. Pedidos de la carta: «Ya está en la mesa» ────────────────────────────
const { confirmarServida } = await import('../../src/lib/gastronomia/salon')
ok(confirmarServida(2) === '¿La ronda 2 ya está en la mesa? Se marcan como servidas todas sus estaciones.', 'la confirmación dice qué ronda y qué pasa')
const pantalla = readFileSync('src/modules/gastronomia/PedidosCarta.tsx', 'utf8')
ok(/MenuMas/.test(pantalla) && (pantalla.match(/Ya está en la mesa/g) ?? []).length === 1 && pantalla.includes('confirmarServida('), 'está una sola vez, en el menú «Más» de la ronda, y siempre confirma')

console.log('\nEditor de la carta: todo OK')
process.exit(0)
