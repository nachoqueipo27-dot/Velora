// Comandas en vivo y estaciones (58), sin red:
//  - el desfase con la hora del servidor (y que una hora rota no lo cambia);
//  - los niveles del reloj justo en los bordes (amarillo y rojo, incluidos);
//  - los promedios de hoy por estación y "Del pedido a la mesa" (sin lo de ayer ni lo rechazado);
//  - el reloj de una mesa: su ronda más atrasada (esperando confirmar, en una estación o lista);
//  - la primera vez, cada categoría va a la estación de la mayoría de sus productos (sector);
//  - la comanda en papel con 3 estaciones y un sector que ya no existe (sale por Cocina), y las
//    impresoras de esta PC con el formato de antes pasadas a Cocina y Barra;
//  - la migración local (2026_12_carta_comandas): el cursor del salón vuelve a 0 sin perder nada.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { aplicarMigraciones } from '../../src/db/migraciones'
import {
  desfaseDe, inicioDelDia, masAtrasado, mmss, nivelDe, ordenarTarjetas, promediosDeHoy, relojComanda, relojDeMesa, servidasRecien,
  type ComandaCarta,
} from '../../src/lib/gastronomia/cronometro'
import {
  armarCategoriasEstacion, estacionDeCategoria, estacionesDeCategorias, estacionesPCDe, leerCategoriasEstacion, moverCategoria,
} from '../../src/lib/gastronomia/estaciones'
import { comandasEnPapel, estacionDePlato, type DatosComanda } from '../../src/lib/gastronomia/comandas'
import { normalizarEstaciones, type EstacionCarta } from '../../src/lib/gastronomia/cartaOnline'
import { leerConfigGastronomia } from '../../src/lib/gastronomia/config'
import type { ItemRonda, RondaCarta } from '../../src/lib/gastronomia/salon'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

// ── Desfase ─────────────────────────────────────────────────────────────────
const antes = Date.parse('2026-12-14T21:30:00.000Z')
ok(desfaseDe('2026-12-14T21:30:05.000Z', antes, antes + 400) === 4800, 'desfase: el servidor va 5 s adelante y la llamada tardó 400 ms → 4,8 s (contra la mitad de la llamada)')
ok(desfaseDe('2026-12-14T21:29:00.000Z', antes, antes) === -60_000, 'desfase: con la PC adelantada 1 min, da negativo')
ok(desfaseDe('no es una hora', antes, antes) === null && desfaseDe(null, antes, antes) === null, 'una hora que no se entiende no da desfase (se queda el de antes)')

// ── Niveles en los bordes ───────────────────────────────────────────────────
const lim = { amarillo: 20, rojo: 30 }
ok(nivelDe(20 * 60 - 1, lim) === 0, '19:59 con amarillo 20: verde')
ok(nivelDe(20 * 60, lim) === 1, '20:00 justo: amarillo (el borde cuenta)')
ok(nivelDe(30 * 60 - 1, lim) === 1, '29:59: sigue amarillo')
ok(nivelDe(30 * 60, lim) === 2, '30:00 justo: rojo')
ok(nivelDe(0, lim) === 0 && nivelDe(10 * 3600, lim) === 2, 'recién llegada verde; horas después, rojo')
ok(mmss(65) === '01:05' && mmss(75 * 60 + 10) === '75:10' && mmss(-3) === '00:00', 'el reloj: 01:05, pasada la hora sigue en minutos (75:10), nunca negativo')

// ── Datos de ejemplo ────────────────────────────────────────────────────────
const estaciones: EstacionCarta[] = [
  { uid: 'cocina', nombre: 'Cocina', amarillo: 20, rojo: 30 },
  { uid: 'barra', nombre: 'Barra', amarillo: 5, rojo: 10 },
  { uid: 'e-postre', nombre: 'Postres', amarillo: 8, rojo: 12 },
]
const cfg = { estaciones, tiempos: { confirmar: { amarillo: 3, rojo: 5 }, llevar: { amarillo: 3, rojo: 5 } } }
const ahora = Date.parse('2026-12-14T23:00:00.000Z')
const hace = (min: number) => new Date(ahora - min * 60_000).toISOString()
let nItem = 0
const item = (nombre: string, cantidad: number, sector: string | null): ItemRonda => ({
  id: ++nItem, comensal_id: null, producto_uid: null, nombre, opciones: [], observacion: null, sector, cantidad, pedida: null, precio: 100000, total: 100000 * cantidad,
})
const ronda = (id: string, sesion: string, estado: RondaCarta['estado'], items: ItemRonda[], x: Partial<RondaCarta> = {}): RondaCarta => ({
  id, sesion_id: sesion, numero: 1, estado, observaciones: null, mensaje: null, motivo: null, enviada_en: null, confirmada_en: null, servida_en: null, mesa_items: items, ...x,
})
const comanda = (id: string, sesion: string, rondaId: string, estacion: string, estado: ComandaCarta['estado'], x: Partial<ComandaCarta> = {}): ComandaCarta => ({
  id, sesion_id: sesion, ronda_id: rondaId, estacion, estado, pedida_en: null, en_estacion_desde: null, listo_en: null, servido_en: null, ...x,
})

// ── El reloj de cada comanda ────────────────────────────────────────────────
const enBarra = relojComanda(comanda('c1', 's1', 'r1', 'barra', 'en_estacion', { en_estacion_desde: hace(6) }), cfg, ahora)!
ok(enBarra.etapa === 'estacion' && enBarra.nivel === 1 && enBarra.seg === 360, 'en la barra hace 6 min (amarillo 5): amarillo, 06:00')
const lista = relojComanda(comanda('c2', 's1', 'r1', 'cocina', 'listo', { en_estacion_desde: hace(20), listo_en: hace(5) }), cfg, ahora)!
ok(lista.etapa === 'listo' && lista.nivel === 2 && lista.seg === 300, 'lista hace 5 min sin llevar (llevar rojo 5): rojo, cuenta desde que estuvo lista')
const perdida = relojComanda(comanda('c3', 's1', 'r1', 'parrilla-vieja', 'en_estacion', { en_estacion_desde: hace(25) }), cfg, ahora)!
ok(perdida.estacion === 'cocina' && perdida.nivel === 1, 'una estación que ya no existe cuenta con los tiempos de Cocina')
ok(relojComanda(comanda('c4', 's1', 'r1', 'cocina', 'servido'), cfg, ahora) === null && relojComanda(comanda('c5', 's1', 'r1', 'cocina', 'rechazada'), cfg, ahora) === null, 'servida o rechazada: sin reloj')
const orden = ordenarTarjetas([{ id: 'a', reloj: enBarra }, { id: 'b', reloj: perdida }, { id: 'c', reloj: lista }])
ok(orden.map(x => x.id).join() === 'c,b,a', 'tarjetas: primero las listas para llevar; después la más atrasada (mismo nivel: la que lleva más)')

// ── El reloj de una mesa: su ronda más atrasada ─────────────────────────────
const rondas = [
  ronda('r1', 's1', 'en_cocina', [item('Bife', 1, 'cocina'), item('Cerveza', 2, 'barra')], { enviada_en: hace(14), confirmada_en: hace(12) }),
  ronda('r2', 's1', 'enviada', [item('Flan', 1, 'e-postre')], { enviada_en: hace(2) }),
  ronda('r3', 's2', 'enviada', [item('Agua', 1, 'barra')], { enviada_en: hace(6) }),
  ronda('r4', 's3', 'en_cocina', [item('Milanesa', 1, 'cocina')], { enviada_en: hace(35), confirmada_en: hace(31) }),
]
const comandas = [
  comanda('c-r1-cocina', 's1', 'r1', 'cocina', 'en_estacion', { pedida_en: hace(14), en_estacion_desde: hace(12) }),
  comanda('c-r1-barra', 's1', 'r1', 'barra', 'en_estacion', { pedida_en: hace(14), en_estacion_desde: hace(7) }),
]
const m1 = relojDeMesa('s1', rondas, comandas, cfg, ahora)!
ok(m1.etapa === 'estacion' && m1.estacion === 'barra' && m1.nivel === 1, 'mesa 1: la cocina va 12 min (verde), la barra 7 (amarillo), la ronda 2 espera 2 min (verde) → el reloj es la barra')
const m2 = relojDeMesa('s2', rondas, comandas, cfg, ahora)!
ok(m2.etapa === 'confirmar' && m2.nivel === 2 && m2.seg === 360, 'mesa 2: la ronda espera confirmar hace 6 min (rojo 5) → rojo')
const m3 = relojDeMesa('s3', rondas, comandas, cfg, ahora)!
ok(m3.etapa === 'estacion' && m3.estacion === 'cocina' && m3.nivel === 2 && m3.seg === 31 * 60, 'mesa 3: confirmada sin comandas todavía → cuenta como Cocina desde que se confirmó (31 min, rojo)')
ok(relojDeMesa('s9', rondas, comandas, cfg, ahora) === null, 'una mesa sin rondas en curso no tiene reloj')
ok(masAtrasado([]) === null, 'sin relojes, ninguno')

// ── Promedios de hoy ────────────────────────────────────────────────────────
const desde = Date.parse(hace(120))
const rondasHoy = [
  ronda('h1', 's5', 'servida', [item('Bife', 2, 'cocina'), item('Gaseosa', 2, 'barra')], { enviada_en: hace(60), servida_en: hace(30) }),
  ronda('h2', 's6', 'servida', [item('Pasta', 1, 'cocina')], { enviada_en: hace(50), servida_en: hace(30) }),
  ronda('h3', 's7', 'servida', [item('Bife', 1, 'cocina')], { enviada_en: hace(26 * 60), servida_en: hace(25 * 60) }),
]
const comandasHoy = [
  // Cocina: 20 min (listo) y 10 min (sin Listo: hasta servida) → 15 min, 3 platos.
  comanda('k1', 's5', 'h1', 'cocina', 'servido', { pedida_en: hace(60), en_estacion_desde: hace(55), listo_en: hace(35), servido_en: hace(30) }),
  comanda('k2', 's6', 'h2', 'cocina', 'servido', { pedida_en: hace(50), en_estacion_desde: hace(40), servido_en: hace(30) }),
  // Barra: 4 min, 2 platos.
  comanda('k3', 's5', 'h1', 'barra', 'servido', { pedida_en: hace(60), en_estacion_desde: hace(55), listo_en: hace(51), servido_en: hace(45) }),
  // De ayer y una rechazada: no cuentan.
  comanda('k4', 's7', 'h3', 'cocina', 'servido', { pedida_en: hace(26 * 60), en_estacion_desde: hace(26 * 60), listo_en: hace(25 * 60) }),
  comanda('k5', 's5', 'h1', 'e-postre', 'rechazada', { en_estacion_desde: hace(50), listo_en: hace(10) }),
]
const p = promediosDeHoy(comandasHoy, rondasHoy, estaciones, desde)
const de = (uid: string) => p.estaciones.find(e => e.uid === uid)!
ok(de('cocina').seg === 15 * 60 && de('cocina').n === 3, `Cocina: promedio 15 min con 3 platos (lo de ayer no cuenta) (${de('cocina').seg} s, ${de('cocina').n})`)
ok(de('barra').seg === 4 * 60 && de('barra').n === 2, 'Barra: 4 min, 2 platos')
ok(de('e-postre').seg === null && de('e-postre').n === 0, 'Postres: sin datos todavía (la rechazada no cuenta)')
ok(p.mesa.seg === 25 * 60 && p.mesa.n === 2, `Del pedido a la mesa: (30 + 20) / 2 = 25 min, 2 rondas (${p.mesa.seg} s)`)
ok(inicioDelDia(new Date(2026, 11, 15, 4, 59).getTime()) === new Date(2026, 11, 14, 5).getTime() && inicioDelDia(new Date(2026, 11, 15, 5).getTime()) === new Date(2026, 11, 15, 5).getTime(), 'el día cambia a las 5 de la mañana')
const serv = servidasRecien(rondasHoy, comandasHoy, estaciones, desde)
ok(serv.length === 2 && serv[0].min === 30 && serv[0].estaciones === 'Cocina y Barra' && serv[0].nivel === 2 && serv[1].min === 20 && serv[1].nivel === 1,
  'Servidas recién: «Llegó en 30 min» en rojo con la estación más lenta (Cocina, rojo 30); la de 20 min en amarillo')

// ── Categoría → estación desde los sectores ─────────────────────────────────
const uids = estaciones.map(e => e.uid)
const prods = [
  { categoria_id: 1, sector: 'cocina' }, { categoria_id: 1, sector: null }, { categoria_id: 1, sector: 'barra' },
  { categoria_id: 2, sector: 'barra' }, { categoria_id: 2, sector: 'barra' }, { categoria_id: 2, sector: 'cocina' },
  { categoria_id: 3, sector: 'barra' }, { categoria_id: 3, sector: 'cocina' },
  { categoria_id: 4, sector: 'parrilla' }, { categoria_id: 4, sector: 'parrilla' }, { categoria_id: 4, sector: 'barra' },
]
const mapa = armarCategoriasEstacion([1, 2, 3, 4, 5], prods, uids)
ok(mapa['1'] === 'cocina', 'Platos (2 de cocina, contando el vacío, y 1 de barra): Cocina')
ok(mapa['2'] === 'barra', 'Bebidas (2 de barra y 1 de cocina): Barra')
ok(mapa['3'] === 'cocina', 'empate: la que va primero en la lista (Cocina)')
ok(mapa['4'] === 'cocina', 'un sector que no es una estación cuenta como Cocina (2 contra 1)')
ok(mapa['5'] === 'cocina', 'una categoría sin productos: Cocina')
ok(estacionDeCategoria(mapa, 2, uids) === 'barra' && estacionDeCategoria(mapa, null, uids) === 'cocina' && estacionDeCategoria({ 2: 'borrada' }, 2, uids) === 'cocina', 'el plato sale por la de su categoría; sin categoría o con una estación sacada, Cocina')
const mov = moverCategoria(mapa, 2, 'e-postre')
ok(mov.mapa['2'] === 'e-postre' && mov.antes === 'barra' && mapa['2'] === 'barra', 'mover Bebidas a Postres: sale de Barra (una sola estación por categoría) sin tocar el mapa de antes')

// Con la base: la primera vez lo arma desde los productos y lo guarda.
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
const ya = new Date().toISOString()
const id = async (sql: string, prm: unknown[] = []) => Number((await db.execute(sql, prm)).lastInsertId)
const cat = (nombre: string) => id('INSERT INTO categorias (nombre, creado_en) VALUES (?, ?)', [nombre, ya])
const prod = (nombre: string, categoria: number, sector: string | null) =>
  id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, categoria_id, sector) VALUES (?, 'simple', 100000, 0, 0, 0, ?, ?, ?, ?)`, [nombre, ya, ya, categoria, sector])
const cPlatos = await cat('Platos'), cBebidas = await cat('Bebidas')
await prod('Bife', cPlatos, 'cocina'); await prod('Pasta', cPlatos, null)
await prod('Cerveza', cBebidas, 'barra'); await prod('Gaseosa', cBebidas, 'barra'); await prod('Café', cBebidas, 'cocina')
ok((await leerConfigGastronomia()).categorias === null, 'antes de la primera vez, no hay mapa guardado')
const enBase = await leerCategoriasEstacion(['cocina', 'barra'])
ok(enBase[String(cPlatos)] === 'cocina' && enBase[String(cBebidas)] === 'barra', 'la base: Platos a Cocina, Bebidas a Barra')
ok((await leerConfigGastronomia()).categorias?.[String(cBebidas)] === 'barra', 'el mapa queda guardado en la configuración de gastronomía')
await db.execute(`UPDATE productos SET sector = 'cocina'`)
ok((await leerCategoriasEstacion(['cocina', 'barra']))[String(cBebidas)] === 'barra', 'ya armado, no se vuelve a calcular aunque cambien los productos')
const deCat = await estacionesDeCategorias()
ok(deCat(cBebidas) === 'barra' && deCat(null) === 'cocina', 'al publicar: el plato lleva la estación de su categoría; sin categoría, cocina')
const [tabla] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'carta_comandas'`)
ok(tabla.n === 1, 'la copia local de las comandas (carta_comandas) existe')
// La migración en una PC que ya traía el salón: el cursor vuelve a 0 (para traer las comandas) sin perder lo demás.
await db.execute(`INSERT INTO configuracion (clave, valor) VALUES ('carta_online', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [JSON.stringify({ cursor: 77, avisosDemora: false })])
await db.execute(`DELETE FROM _migraciones WHERE id = '2026_12_carta_comandas'`)
await aplicarMigraciones(db as any, false)
const [g] = await db.select<{ valor: string }[]>(`SELECT valor FROM configuracion WHERE clave = 'carta_online'`)
const gv = JSON.parse(g.valor)
ok(gv.cursor === 0 && gv.recargar === true && gv.avisosDemora === false, 'migración: cursor del salón a 0, marca «recargar» y lo demás de la carta igual')
const [mig] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM _migraciones WHERE id = '2026_12_carta_comandas'`)
ok(mig.n === 1, 'la migración queda anotada (corre una sola vez)')

// ── La comanda en papel ─────────────────────────────────────────────────────
const d: DatosComanda = {
  mesa: '12', salon: 'Patio', ronda: 2, hora: '21:40', mozo: 'Juan', observacionMesa: null,
  platos: [
    { cantidad: 1, nombre: 'Bife', opciones: [], observacion: null, sector: 'cocina' },
    { cantidad: 2, nombre: 'Cerveza', opciones: [], observacion: null, sector: 'barra' },
    { cantidad: 1, nombre: 'Flan', opciones: [], observacion: null, sector: 'e-postre' },
    { cantidad: 1, nombre: 'Provoleta', opciones: [], observacion: null, sector: 'parrilla' },
    { cantidad: 0, nombre: 'Helado', opciones: [], observacion: null, sector: 'e-postre' },
  ],
}
const papel = comandasEnPapel(d, estaciones, { cocina: 'EPSON cocina', barra: null, 'e-postre': 'Postres 58mm' })
ok(papel.map(x => x.estacion.uid).join() === 'cocina,barra,e-postre', 'una comanda por estación con platos, en el orden de la lista')
const cocinaP = papel[0]
ok(cocinaP.lineas[0] === 'COCINA' && cocinaP.lineas.includes('1× Bife') && cocinaP.lineas.includes('1× Provoleta'), 'la Provoleta (sector «parrilla», que ya no existe) sale por Cocina; arriba el nombre en mayúsculas')
ok(papel[2].lineas[0] === 'POSTRES' && papel[2].lineas.includes('1× Flan') && !papel[2].lineas.some(l => l.includes('Helado')), 'Postres: el flan; el helado en 0 no sale')
ok(papel[1].impresora === null && papel[0].impresora === 'EPSON cocina' && papel[2].impresora === 'Postres 58mm', 'Barra sin impresora en esta PC: no se imprime (se ve en Comandas en vivo)')
ok(estacionDePlato('parrilla', estaciones) === 'cocina' && estacionDePlato(null, estaciones) === 'cocina', 'un sector vacío o desconocido es Cocina')
ok(normalizarEstaciones([{ uid: 'e-postre', nombre: 'Postres', amarillo: 8, rojo: 12 }]).map(e => e.uid).join().includes('cocina,barra'), 'Cocina y Barra siempre están, aunque la lista no las traiga')

// Las impresoras de esta PC: el formato de antes ({ cocina, barra }) pasa a Cocina y Barra.
const vieja = estacionesPCDe({ cocina: 'EPSON', barra: '' })
ok(vieja.vieja && vieja.pc.impresoras.cocina === 'EPSON' && vieja.pc.impresoras.barra === null, 'las impresoras de General (55) pasan a Cocina y Barra; la vacía queda sin impresora')
const nueva = estacionesPCDe({ impresoras: { cocina: 'A', 'e-postre': 'B' }, colores: { 'e-postre': '#123456', barra: 'rojo' } })
ok(!nueva.vieja && nueva.pc.impresoras['e-postre'] === 'B' && nueva.pc.colores['e-postre'] === '#123456' && !('barra' in nueva.pc.colores), 'el formato nuevo se lee igual (un color inválido se descarta)')

console.log('\nprobar-comandas: todo bien')
