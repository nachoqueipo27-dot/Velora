// Rubros y módulos (59), sin red:
//  - los 12 rubros dan sus prendidos; dos rubros se suman y cada módulo dice de dónde vino;
//  - las dependencias en cadena al sumar y al sacar; qué cambia al cambiar de rubro (nada se apaga solo);
//  - un comercio de antes toma el rubro más parecido sin apagar nada, y se guarda una sola vez;
//  - el menú lateral de Panadería, Restaurante y Peluquería es el de MenuRubros.dc.html;
//  - lo que todavía no tiene pantallas no aparece en ningún menú, y la Ayuda sigue lo prendido.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import {
  EQUIVALENCIAS, GRUPOS_MODULOS, MODULOS, NECESITA, RUBROS, cambiarRubro, convertirFunciones, dependenDe, esDisponible, faltaEn, faltanPara, listaPrendidos, modulosDeFunciones,
  motivoRubro, prendido, prendidosDe, queCambia, quitarSecundario, rubroParecido, rubroPorId, sacar, seVe, sugeridosDe, sumar, textoArrastra, textoSacaste, textoSumaste,
  type ModuloId, type RubroId, type RubrosDelNegocio,
} from '../../src/lib/rubros'
import { guardarRubros, moduloPrendido, modulosVisiblesDe, pantallaPrendida, rubrosDelNegocio } from '../../src/lib/modulos'
import { datosDe } from '../../src/lib/modulosDatos'
import { gruposMenu, menuSimple } from '../../src/store/navigationStore'
import { useNegocioStore, datosDesdeOnboarding } from '../../src/store/negocioStore'
import { AJUSTES, ajusteSeVe } from '../../src/lib/configuracion/ajustes'
import { parsearGuia, type Guia } from '../../src/lib/ayuda/contenido'
import { guiaSeVe, rutaSeVe } from '../../src/lib/ayuda/visibles'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const iguales = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join()
const negocio = (rubro: RubroId, rubroSecundario: RubroId | null = null): RubrosDelNegocio => ({ rubro, rubroSecundario, modulos: prendidosDe(rubro, rubroSecundario) })

// ── Los 12 rubros ───────────────────────────────────────────────────────────
ok(RUBROS.length === 12 && MODULOS.length === 19 && GRUPOS_MODULOS.length === 5, '12 rubros, 19 módulos en 5 grupos')
for (const r of RUBROS) ok(iguales(listaPrendidos(negocio(r.id)), r.prendidos) && r.prendidos.every(id => prendidosDe(r.id)[id]?.origen === 'principal'), `${r.nombre}: ${r.prendidos.join(', ')}`)
ok(RUBROS.every(r => r.prendidos.every(id => (NECESITA[id] ?? []).every(x => r.prendidos.includes(x)))), 'a ningún rubro le falta algo que sus módulos necesitan')
ok(RUBROS.every(r => !r.sugeridos.some(id => r.prendidos.includes(id)) && !r.combos.includes(r.id)), 'lo sugerido no está ya prendido, y ningún rubro se combina consigo mismo')

// ── Dos rubros ──────────────────────────────────────────────────────────────
const dos = negocio('panaderia', 'bar')
ok(iguales(listaPrendidos(dos), [...new Set([...rubroPorId('panaderia').prendidos, ...rubroPorId('bar').prendidos])]), 'Panadería con Bar: la suma de los dos, sin repetir')
ok(dos.modulos.stock?.origen === 'principal' && dos.modulos.peso?.origen === 'principal' && dos.modulos.comandas?.origen === 'secundario' && dos.modulos.fide?.origen === 'secundario',
  'lo que traen los dos es del principal; lo que solo trae Bar, del secundario')
const conOt = sumar(dos, 'ot').negocio
ok(conOt.modulos.ot?.origen === 'vos' && sumar(dos, 'salon').negocio.modulos.salon?.origen === 'vos', 'lo que no trae ninguno: "La sumaste vos"')
const sinBar = quitarSecundario(dos)
ok(iguales(listaPrendidos(sinBar).filter(esDisponible), listaPrendidos(dos).filter(esDisponible)) && sinBar.modulos.comandas?.origen === 'vos', 'quitar el segundo rubro no apaga nada: queda como sumado por el dueño')

// ── Dependencias en cadena ──────────────────────────────────────────────────
const nada: RubrosDelNegocio = { rubro: 'consult', rubroSecundario: null, modulos: {} }
const mayor = sumar(nada, 'mayor')
ok(iguales(mayor.tambien, ['tienda', 'stock']) && ['mayor', 'tienda', 'stock'].every(id => prendido(mayor.negocio.modulos, id as ModuloId)), 'sumar Mayorista suma Tienda online y, en cadena, Stock')
ok(textoSumaste('mayor', mayor.tambien) === 'Sumaste Mayorista, y también Tienda online y Stock, que necesita. Ya está en el menú.', `"${textoSumaste('mayor', mayor.tambien)}"`)
ok(iguales(sumar(nada, 'carta').tambien, ['salon', 'comandas']) && iguales(sumar(nada, 'reservas').tambien, ['agenda']) && sumar(nada, 'fide').tambien.length === 0, 'Carta QR suma Salón y Comandas; Reservas, la Agenda; Fidelización, nada')
ok(iguales(dependenDe('stock', mayor.negocio.modulos), ['tienda', 'mayor']), 'de Stock dependen Tienda online y, en cadena, Mayorista')
const sinStock = sacar(mayor.negocio, 'stock')
ok(iguales(sinStock.tambien, ['tienda', 'mayor']) && listaPrendidos(sinStock.negocio).length === 0, 'sacar Stock se lleva Tienda online y Mayorista')
ok(textoArrastra('stock', ['tienda', 'mayor']) === 'También se sacan Tienda online y Mayorista, porque necesitan Stock.' && textoArrastra('fide', []) === '', `"${textoArrastra('stock', ['tienda', 'mayor'])}"`)
ok(textoSacaste(['fide']) === 'Sacaste Fidelización. Si la volvés a sumar, está todo como lo dejaste.', `"${textoSacaste(['fide'])}"`)
ok(faltanPara('mayor', prendidosDe('almacen')).length === 0 && sacar(negocio('almacen'), 'doble').tambien.length === 0, 'sin nada que arrastrar, va solo')
ok(!sugeridosDe(negocio('almacen')).includes('delivery') && sugeridosDe(negocio('almacen')).includes('peso') && !sugeridosDe(sumar(negocio('almacen'), 'peso').negocio).includes('peso'), 'Sugeridas: solo lo que no está prendido y ya tiene pantallas')

// ── Qué cambia ──────────────────────────────────────────────────────────────
const cambio = queCambia('almacen', 'belleza')
ok(iguales(cambio.suman, ['agenda', 'reservas', 'fide']) && iguales(cambio.siguen, rubroPorId('almacen').prendidos) && iguales(cambio.noUsa, ['prov', 'cod', 'listas', 'tienda', 'doble']),
  'de Almacén a Belleza: suma Agenda, Reservas y Fidelización; pregunta por Proveedores, Códigos, Listas, Tienda y Doble pantalla')
ok(queCambia('almacen', 'belleza', { otro: 'frescos' }).noUsa.join() === 'doble', 'con Frescos de segundo rubro, solo pregunta por lo que tampoco usa Frescos')
ok(queCambia(null, 'bar', { modulos: prendidosDe('panaderia'), otro: 'panaderia' }).noUsa.length === 0, 'sumar un segundo rubro no pregunta por nada (no hay paso 2)')
const extra = sumar(negocio('almacen'), 'ot').negocio
ok(!queCambia('almacen', 'belleza', { modulos: extra.modulos }).noUsa.includes('ot'), 'lo que sumó el dueño no se pregunta')
const cambiado = cambiarRubro(extra, 'principal', 'belleza')
ok(cambiado.rubro === 'belleza' && listaPrendidos(extra).every(id => prendido(cambiado.modulos, id)) && cambiado.modulos.prov?.origen === 'vos' && cambiado.modulos.agenda?.origen === 'principal',
  'cambiar de rubro nunca apaga nada solo')
const vuelta = cambiarRubro(dos, 'principal', 'bar')
ok(vuelta.rubro === 'bar' && vuelta.rubroSecundario === 'panaderia' && vuelta.modulos.comandas?.origen === 'principal', 'elegir el otro rubro los da vuelta')

// ── Los comercios de antes ──────────────────────────────────────────────────
ok(Object.entries(EQUIVALENCIAS).every(([f, ids]) => ids.every(id => modulosDeFunciones([f]).includes(id))), 'cada función de antes prende sus módulos')
ok(iguales(EQUIVALENCIAS.gastronomia, ['salon', 'carta', 'comandas']) && EQUIVALENCIAS.inventario.join() === 'stock' && EQUIVALENCIAS['lista-precios'].join() === 'listas', 'Gastronomía es Salón, Carta QR y Comandas; Inventario, Stock')
ok(modulosDeFunciones(['clientes', 'reportes', 'caja-diaria', 'algo-raro']).every(id => ['fide', 'doble', 'peso'].includes(id)), 'lo que pasó a ser base (clientes, reportes, caja) no prende módulos')
ok(modulosDeFunciones(['clientes'], ['mayor']).includes('mayor') && modulosDeFunciones(['clientes'], ['mayor']).includes('stock'), 'lo publicado en internet sigue prendido, con lo que necesita')
const BASE = ['punto-venta', 'caja-diaria', 'clientes', 'reportes', 'finanzas', 'documentos', 'devoluciones', 'empleados']
const viejos: { que: string; funciones: string[] | null; rubro: RubroId[] }[] = [
  { que: 'con gastronomía', funciones: [...BASE, 'inventario', 'proveedores', 'gastronomia'], rubro: ['resto'] },
  { que: 'con agenda', funciones: [...BASE, 'inventario', 'agenda'], rubro: ['belleza'] },
  { que: 'con OT', funciones: [...BASE, 'inventario', 'proveedores', 'presupuestos', 'ordenes-trabajo', 'codigos-barras'], rubro: ['taller'] },
  { que: 'con todo prendido', funciones: [...BASE, 'inventario', 'proveedores', 'codigos-barras', 'lista-precios', 'presupuestos', 'ordenes-trabajo', 'agenda'], rubro: ['almacen'] },
  { que: 'sin nada guardado', funciones: null, rubro: ['almacen'] },
]
for (const v of viejos) {
  const n = convertirFunciones(v.funciones)
  const antes = (v.funciones ?? Object.keys(EQUIVALENCIAS).filter(f => f !== 'gastronomia')).flatMap(f => EQUIVALENCIAS[f] ?? [])
  const sobran = listaPrendidos(n).filter(id => !rubroPorId(n.rubro).prendidos.includes(id))
  ok(v.rubro.includes(n.rubro) && rubroParecido(listaPrendidos(n).filter(esDisponible)) === n.rubro, `${v.que}: ${rubroPorId(n.rubro).nombre}`)
  ok(antes.every(id => prendido(n.modulos, id)) && sobran.every(id => n.modulos[id]!.origen === 'vos'), `…sin apagar nada; lo que no es del rubro, "La sumaste vos" (${sobran.join(', ') || 'nada'})`)
}
ok(motivoRubro('resto', convertirFunciones(viejos[0].funciones).modulos).startsWith('Lo elegimos porque usás '), `"${motivoRubro('resto', convertirFunciones(viejos[0].funciones).modulos)}"`)

// Guardado de verdad: se convierte al abrir, una vez, sin perder los datos del negocio.
;(globalThis as any).window = { confirm: () => true }
for (const v of viejos) {
  const db = abrirBase(':memory:')
  ;(globalThis as any).__baseVelora = db
  await prepararBase(db as any)
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
    ['datos_negocio', JSON.stringify({ nombreNegocio: 'Lo de Ana', rubro: 'Kiosco y algo más', direccion: 'San Martín 100', telefono: '351', email: '', logo: null, ...(v.funciones ? { funcionesHabilitadas: v.funciones } : {}) })])
  await useNegocioStore.getState().cargar()
  const guardado = async () => JSON.parse((await db.select<{ valor: string }[]>("SELECT valor FROM configuracion WHERE clave = 'datos_negocio'"))[0].valor)
  const uno = await guardado()
  ok(v.rubro.includes(uno.rubro) && uno.nombreNegocio === 'Lo de Ana' && uno.direccion === 'San Martín 100' && uno.rubroAnterior === 'Kiosco y algo más' && uno.avisoRubroVisto === false && !!uno.modulos.doble?.prendido,
    `${v.que}: queda guardado con su rubro, los datos del negocio y el aviso pendiente`)
  if (v.funciones) continue
  await guardarRubros(sacar(rubrosDelNegocio(), 'doble').negocio, 'Sacó funciones')
  ok(!moduloPrendido('doble') && moduloPrendido('stock'), 'sacar una función se aplica en el momento')
  await useNegocioStore.getState().cargar()
  ok(!moduloPrendido('doble') && (await guardado()).avisoRubroVisto === true, 'al abrir de nuevo no se vuelve a convertir (lo sacado sigue sacado) ni a avisar')
  ok(await datosDe('agenda') === '' && await datosDe('fide') === '' && (await datosDe('stock')) === '', 'sin datos cargados no hay nada que confirmar')
  const ya = new Date().toISOString()
  await db.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES ('Yerba', 'simple', 100000, 50000, 3, 1, ?, ?)`, [ya, ya])
  ok(/1 producto/.test(await datosDe('stock')), `con un producto: "${await datosDe('stock')}"`)
}
const fallas: unknown[][] = [], deVerdad = console.error
console.error = (...a) => { fallas.push(a) } // datosDe anota las consultas que fallan y sigue
for (const { id } of MODULOS) await datosDe(id)
console.error = deVerdad
ok(fallas.length === 0, `lo cargado de cada función se cuenta bien contra la base real${fallas.length ? `: ${JSON.stringify(fallas.map(String))}` : ''}`)
const nuevo = datosDesdeOnboarding({ nombreNegocio: 'X', rubro: 'panaderia', rubroSecundario: 'bar' } as never)
ok(nuevo.rubro === 'panaderia' && nuevo.rubroSecundario === 'bar' && nuevo.avisoRubroVisto && iguales(listaPrendidos(nuevo as never), listaPrendidos(dos)), 'primer uso: los dos rubros elegidos, y no ve el aviso de los comercios de antes')

// ── El menú lateral (MenuRubros.dc.html) ────────────────────────────────────
const menu = (n: RubrosDelNegocio) => gruposMenu({ veFinanzas: true, modulos: modulosVisiblesDe(n), familia: rubroPorId(n.rubro).familia }).map(g => `${g.label ?? '-'}: ${g.modulos.join(', ')}`).join(' | ')
const FIN = ' | Mi negocio: reportes, finanzas, empleados, documentos'
ok(menu(negocio('panaderia')) === '-: dashboard | Vender: punto-venta, caja-diaria, devoluciones, tienda-online | Atender: clientes, presupuestos | Mercadería: inventario, recepcion, proveedores' + FIN, 'Panadería: Vender primero, con Tienda online; sin Agenda, OT, Salón ni Comandas')
ok(menu(negocio('resto')) === '-: dashboard | Salón y pedidos: salon, comandas-vivo, pedidos-online | Vender: punto-venta, caja-diaria, devoluciones | Atender: clientes | Mercadería: inventario, recepcion, proveedores' + FIN, 'Restaurante: Salón primero; sin Agenda, OT ni Presupuestos')
ok(menu(negocio('belleza')) === '-: dashboard | Atender: agenda, clientes | Vender: punto-venta, caja-diaria, devoluciones | Mercadería: inventario' + FIN, 'Peluquería: Atender primero; sin Recepción, Proveedores, OT, Presupuestos ni Salón')
ok(menuSimple({ modulos: modulosVisiblesDe(negocio('belleza')), familia: 'ser' })[0] === 'agenda' && menuSimple({ modulos: modulosVisiblesDe(negocio('resto')), familia: 'gas' })[0] === 'salon', 'menú simple: en servicios arranca la Agenda; en gastronomía, el Salón')

// ── Lo que todavía no tiene pantallas ───────────────────────────────────────
const no = MODULOS.filter(m => !m.disponible).map(m => m.id)
ok(iguales(no, ['var', 'pdvg', 'delivery']), `sin pantallas todavía: ${no.join(', ')}`)
ok(RUBROS.every(r => !modulosVisiblesDe(negocio(r.id)).some(id => no.includes(id))) && !AJUSTES.some(a => a.modulos?.some(id => no.includes(id))), 'no aparecen en los menús, en Configuración ni en las sugeridas')
ok(!menu(negocio('roti')).includes('pedidos-online'), 'Rotisería (Delivery online sin pantallas todavía): el menú no muestra Pedidos online')

// ── Pantallas, Configuración y Ayuda siguen lo prendido ─────────────────────
const con = (...ids: ModuloId[]) => (id: ModuloId) => ids.includes(id)
ok(!seVe('agenda', con('stock')) && seVe('agenda', con('agenda')) && seVe('punto-venta', con()) && !seVe('inventario/etiquetas', con('stock')) && seVe('inventario/etiquetas', con('stock', 'cod')), 'cada pantalla (y pestaña) con su módulo')
ok(faltaEn('ordenes-trabajo') === 'ot' && faltaEn('punto-venta') === null && pantallaPrendida('caja-diaria'), 'a una pantalla apagada le falta su módulo')
ok(ajusteSeVe(AJUSTES.find(a => a.id === 'balanza')!, ['peso']) && !ajusteSeVe(AJUSTES.find(a => a.id === 'plano')!, ['peso']) && ajusteSeVe(AJUSTES.find(a => a.id === 'negocio')!, []), 'Configuración: cada ajuste con su módulo')
const dir = join(process.cwd(), 'src', 'modules', 'ayuda', 'contenido', 'guias')
const guias = readdirSync(dir).map(f => parsearGuia(readFileSync(join(dir, f), 'utf8'))).filter((g): g is Guia => !!g)
const ve = (ids: ModuloId[]) => guias.filter(g => guiaSeVe(g, con(...ids))).map(g => g.id)
const pana = ve(modulosVisiblesDe(negocio('panaderia'))), resto = ve(modulosVisiblesDe(negocio('resto')))
ok(!['carta-online', 'plano-salon', 'comandas-en-vivo', 'turno-con-sena', 'orden-trabajo', 'llaman-al-mozo', 'usar-premio'].some(id => pana.includes(id)) && ['hacer-venta', 'elegir-rubro', 'catalogo-online', 'hacer-presupuesto'].every(id => pana.includes(id)),
  `Ayuda de una panadería: ${pana.length} guías, sin las de salón, turnos ni OT`)
ok(['carta-online', 'plano-salon', 'comandas-en-vivo', 'llaman-al-mozo', 'cobrar-mesa-pagada'].every(id => resto.includes(id)) && !resto.includes('reservas-online') && !resto.includes('catalogo-online'), 'Ayuda de un restaurante: las de salón, sin turnos ni tienda')
ok(ve(MODULOS.map(m => m.id)).length === guias.length, 'con todo prendido están todas las guías')
// Con lo mínimo para que se vea la guía (un módulo suyo y lo que necesita), todos los pasos del tour se ven.
const minimos = (g: Guia): ModuloId[][] => (guiaSeVe(g, con()) ? [[]] : MODULOS.map(m => m.id).filter(id => guiaSeVe(g, con(id))).map(id => [id, ...faltanPara(id, {})]))
const perdidos = guias.flatMap(g => minimos(g).flatMap(ids => g.tour.filter(p => !rutaSeVe(p.seccion ? `${p.pantalla}/${p.seccion}` : p.pantalla, con(...ids))).map(p => `${g.id}: ${p.titulo}`)))
ok(perdidos.length === 0, `ningún tour lleva a una pantalla apagada${perdidos.length ? `: ${perdidos.join(', ')}` : ''}`)
console.log('\nRubros: todo OK')
