// Carta online (54), con datos de ejemplo:
//  - armarProductosOnline(): qué productos van y con qué marcas (en_catalogo / en_carta) en las
//    4 combinaciones de catálogo y carta prendidos; lo de la carta va sin stock, con sus grupos,
//    su nombre en inglés y "destacado" = sugerido de hoy.
//  - Los horarios: la unión de los turnos (también uno que cruza la medianoche) y el de cada categoría.
//  - Lo agotado sale DESPUÉS de los productos (publicar los deja sin agotar), con la red simulada.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { simularLicencia } from '../../src/lib/licencia'
import { armarCategorias, armarProductosOnline, publicarCatalogoAhora } from '../../src/lib/catalogo/publicar'
import { cambiarGuardadoCatalogo } from '../../src/lib/catalogo/catalogoOnline'
import {
  armarAgotados, cambiarGuardadoCarta, diaCarta, horarioDeCategoria, limpiarSugerencias, unirHorarios, type Turno,
} from '../../src/lib/gastronomia/cartaOnline'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Sofi', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })

// ── Horarios (puro) ──────────────────────────────────────────────────────────
const turnos: Turno[] = [
  { nombre: 'Mediodía', dias: [1, 2, 3, 4, 5], desde: '12:00', hasta: '16:00' },
  { nombre: 'Noche', dias: [5, 6], desde: '20:00', hasta: '01:00' },
  { nombre: 'Noche domingo', dias: [7], desde: '20:00', hasta: '01:00' },
  { nombre: 'Roto', dias: [3], desde: '10:00', hasta: '10:00' },
]
const union = unirHorarios(turnos)
ok(union.length === 2, `la unión junta las franjas iguales y descarta las vacías (${union.length} franjas)`)
const noche = union.find(h => h.desde === '20:00')
ok(!!noche && noche.hasta === '01:00' && noche.dias.join() === '5,6,7', 'la noche cruza la medianoche: queda 20:00 a 01:00, Vi, Sá y Do')
ok(union.find(h => h.desde === '12:00')?.dias.join() === '1,2,3,4,5', 'el mediodía va de lunes a viernes')
ok(horarioDeCategoria([], turnos) === null, 'una categoría sin turnos se ve siempre (horario null)')
ok(horarioDeCategoria(['Noche'], turnos, false) === null, 'con «Carta por horario» apagado, todas se ven siempre')
const soloNoche = horarioDeCategoria(['Noche', 'Noche domingo'], turnos)
ok(soloNoche?.length === 1 && soloNoche[0].dias.join() === '5,6,7', 'una categoría de la noche lleva la unión de sus turnos')
ok(horarioDeCategoria(['Turno borrado'], turnos) === null, 'un turno que ya no existe no la esconde')
ok(diaCarta(new Date(2026, 11, 14, 4, 59)) === '2026-12-13' && diaCarta(new Date(2026, 11, 14, 5, 0)) === '2026-12-14', 'el día de la carta cambia a las 05:00')

// ── Datos de ejemplo ─────────────────────────────────────────────────────────
const ya = new Date().toISOString()
const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)
const cat = async (nombre: string, enCatalogo: number, enCarta: number, turnosCarta: string[] = []) => {
  const i = await id('INSERT INTO categorias (nombre, en_catalogo, en_carta, turnos_carta, creado_en) VALUES (?, ?, ?, ?, ?)', [nombre, enCatalogo, enCarta, JSON.stringify(turnosCarta), ya])
  await db.execute('UPDATE categorias SET uid = ? WHERE id = ?', [`c-${nombre}`, i])
  return i
}
const prod = async (nombre: string, categoria: number | null, extra: Record<string, unknown> = {}) => {
  const i = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, unidad_medida, categoria_id)
    VALUES (?, 'simple', 100000, 0, 10, 1, ?, ?, 'unidad', ?)`, [nombre, ya, ya, categoria])
  await db.execute('UPDATE productos SET uid = ? WHERE id = ?', [`p-${nombre}`, i])
  for (const [k, v] of Object.entries(extra)) await db.execute(`UPDATE productos SET ${k} = ? WHERE id = ?`, [v, i])
  return i
}
const bebidas = await cat('Bebidas', 1, 1, ['Noche'])
const ropa = await cat('Ropa', 1, 0)
const platos = await cat('Platos', 0, 1)
await prod('Cerveza', bebidas)
await prod('Remera', ropa)
await prod('Agua', null)
const mila = await prod('Milanesa', platos, { nombre_en: 'Schnitzel', sugerido_hoy: 1, sugerido_fecha: diaCarta(), agotado_carta: 1, sector: 'cocina' })
await prod('Flan', platos, { en_carta: 0 })
await prod('Vieja sugerencia', platos, { sugerido_hoy: 2, sugerido_fecha: '2020-01-01' })
const grupo = await id(`INSERT INTO opciones_grupos (nombre, tipo, minimo, maximo, orden, creado_en, actualizado_en) VALUES ('Guarnición', 'elegir', 1, 1, 0, ?, ?)`, [ya, ya])
await db.execute('UPDATE opciones_grupos SET uid = ? WHERE id = ?', ['g-guarni', grupo])
const papas = await id(`INSERT INTO opciones (grupo_id, nombre, precio, orden, agotado) VALUES (?, 'Papas', 0, 0, 1)`, [grupo])
await db.execute('UPDATE opciones SET uid = ? WHERE id = ?', ['o-papas', papas])
await db.execute('INSERT INTO producto_opciones_grupos (producto_id, grupo_id, orden) VALUES (?, ?, 0)', [mila, grupo])

// ── Las 4 combinaciones ──────────────────────────────────────────────────────
const nombres = (l: { nombre: string }[]) => l.map(p => p.nombre).sort().join(',')
const ninguno = await armarProductosOnline({ catalogo: false, carta: false })
ok(ninguno.length === 0, 'sin catálogo ni carta no va nada')

const soloCat = await armarProductosOnline({ catalogo: true, carta: false })
ok(nombres(soloCat) === 'Agua,Cerveza,Remera', `solo el catálogo: ${nombres(soloCat)}`)
ok(soloCat.every(p => p.en_catalogo && !p.en_carta && p.grupos === undefined), 'todos con en_catalogo y sin en_carta (ni datos de la carta)')

const soloCarta = await armarProductosOnline({ catalogo: false, carta: true })
ok(nombres(soloCarta) === 'Cerveza,Milanesa,Vieja sugerencia', `solo la carta: ${nombres(soloCarta)} (no van los de categorías fuera de la carta ni el plato apagado)`)
ok(soloCarta.every(p => p.en_carta && !p.en_catalogo && p.stock === null), 'todos con en_carta, sin en_catalogo y sin stock')
const m = soloCarta.find(p => p.nombre === 'Milanesa')!
ok(m.nombre_en === 'Schnitzel' && m.sector === 'cocina' && m.grupos?.join() === 'g-guarni' && m.destacado === 1, 'el plato lleva nombre en inglés, sector, sus grupos y el sugerido de hoy como destacado')
ok(soloCarta.find(p => p.nombre === 'Vieja sugerencia')!.destacado === null, 'una sugerencia de otro día no se publica')

const ambos = await armarProductosOnline({ catalogo: true, carta: true })
ok(nombres(ambos) === 'Agua,Cerveza,Milanesa,Remera,Vieja sugerencia', `los dos: ${nombres(ambos)}`)
const cerveza = ambos.find(p => p.nombre === 'Cerveza')!
ok(cerveza.en_catalogo && cerveza.en_carta && cerveza.stock === 10, 'lo que está en los dos lleva las dos marcas y el stock del catálogo')
ok(ambos.find(p => p.nombre === 'Remera')!.en_carta === false && ambos.find(p => p.nombre === 'Milanesa')!.en_catalogo === false, 'cada uno con su marca')

await cambiarGuardadoCarta(k => ({ ...k, porHorario: true, turnos }))
const cats = await armarCategorias({ catalogo: true, carta: true })
const cb = cats.find(c => c.nombre === 'Bebidas')!, cp = cats.find(c => c.nombre === 'Platos')!, cr = cats.find(c => c.nombre === 'Ropa')!
ok(cb.en_carta && cb.horario?.[0].desde === '20:00' && cb.horario[0].hasta === '01:00', 'la categoría lleva en_carta y el horario de sus turnos')
ok(cp.en_carta && cp.horario === null && !cr.en_carta && cr.horario === null, 'sin turnos se ve siempre; fuera de la carta, sin horario')
ok((await armarCategorias({ catalogo: true, carta: false })).every(c => !c.en_carta), 'con la carta apagada ninguna categoría dice en_carta')

const ag = await armarAgotados()
ok(ag.productos.join() === 'p-Milanesa' && ag.opciones.join() === 'o-papas', 'lo agotado: el plato y la opción, por uid')

// ── Lo agotado va después de los productos (red simulada) ────────────────────
simularLicencia({} as any)
const llamadas: string[] = []
;(globalThis as any).fetch = async (url: string, init?: { body?: string }) => {
  const cuerpo = JSON.parse(init?.body ?? '{}')
  const funcion = String(url).split('/').pop()
  llamadas.push(`${funcion}:${cuerpo.accion}${cuerpo.productos ? `(${cuerpo.productos.length})` : ''}`)
  return { json: async () => ({ ok: true }) }
}
await cambiarGuardadoCatalogo(k => ({ ...k, activo: false }))
await cambiarGuardadoCarta(k => ({ ...k, activa: true }))
await publicarCatalogoAhora(['categorias', 'productos', 'promos', 'cupones'], true)
ok(llamadas.length === 2 && llamadas[0] === 'catalogo-pc:publicar(3)', `con solo la carta van las categorías y sus 3 productos (${llamadas[0]})`)
ok(llamadas[1] === 'carta-pc:agotados(1)', `y enseguida, lo agotado (${llamadas[1]})`)

llamadas.length = 0
await cambiarGuardadoCarta(k => ({ ...k, activa: false }))
await cambiarGuardadoCatalogo(k => ({ ...k, activo: true }))
await publicarCatalogoAhora(['categorias', 'productos'], true)
ok(llamadas.join() === 'catalogo-pc:publicar(3)', 'con la carta apagada no se manda lo agotado')

// ── 05:00: las sugerencias de ayer se borran ─────────────────────────────────
const manana = new Date(Date.now() + 2 * 86_400_000)
const borradas = await limpiarSugerencias(manana)
const quedan = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM productos WHERE sugerido_hoy IS NOT NULL')
ok(borradas === 2 && quedan[0].n === 0, `al otro día se borran las sugerencias (${borradas})`)
const agotado = await db.select<{ agotado_carta: number }[]>('SELECT agotado_carta FROM productos WHERE id = ?', [mila])
ok(agotado[0].agotado_carta === 1, 'lo agotado no se borra solo')

console.log('\nCarta online: todo OK')
