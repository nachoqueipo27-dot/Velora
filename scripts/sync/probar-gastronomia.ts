// Gastronomía, la base (53): con datos de ejemplo.
//  - Plano: números de mesa repetidos (en el mismo salón no; en otro salón sí), el número siguiente,
//    lo que va a Supabase (carta-pc `plano`) con el formato pedido y los avisos de sus errores.
//  - Guardar el plano en la base: crear, mover, sacar (queda inactiva) y borrar un salón.
//  - Opciones de los platos: un grupo obligatorio exige al menos una opción; máximo ≥ mínimo y ≥ 1;
//    precios no negativos; "sacar" sin precio; los grupos de un plato con su orden.
//  - La función viene apagada y los mozos se marcan en los empleados.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import {
  armarPlano, guardarPlano, guardarPlanoLocal, leerEstadoPlano, leerPlano, mensajePlano, numerosRepetidos, resumenPlano, siguienteNumero, validarPlano,
  type MesaPlano, type Plano,
} from '../../src/lib/gastronomia/plano'
import { guardarConfigGastronomia, leerConfigGastronomia, listarMozos, marcarMozo } from '../../src/lib/gastronomia/config'
import {
  guardarDatosPlato, guardarGrupo, leerDatosPlato, limpiarGrupo, listarGrupos, platosDelGrupo, validarGrupo, type GrupoOpciones,
} from '../../src/lib/gastronomia/opciones'
import { TODOS_LOS_IDS, activarTodas, funcionPrendida } from '../../src/modules/onboarding/types'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

// ── La función ──────────────────────────────────────────────────────────────
ok(!TODOS_LOS_IDS.includes('gastronomia') && !funcionPrendida(null, 'gastronomia') && funcionPrendida(null, 'agenda'), 'Gastronomía viene apagada (también con "todas las funciones")')
ok(funcionPrendida(['agenda', 'gastronomia'], 'gastronomia') && activarTodas(['gastronomia']).includes('gastronomia') && !activarTodas(['agenda']).includes('gastronomia'),
  '"Activar todas" no la prende, pero tampoco la apaga si estaba prendida')

// ── Plano: puro ─────────────────────────────────────────────────────────────
const mesa = (uid: string, salonUid: string, numero: string, extra: Partial<MesaPlano> = {}): MesaPlano =>
  ({ uid, salonUid, numero, personas: 4, forma: 'cuadrada', x: 2, y: 2, w: 8, h: 8, rot: 0, nombre: null, qr: null, qrUrl: null, ...extra })
const ejemplo: Plano = {
  salones: [
    { uid: 's-salon', nombre: 'Salón', orden: 0, ancho: 82, alto: 48, lugares: [{ id: 'l1', tipo: 'barra', x: 70, y: 2, w: 8, h: 22, rot: 0, texto: null }] },
    { uid: 's-patio', nombre: 'Patio', orden: 1, ancho: 82, alto: 48, lugares: [] },
  ],
  mesas: [
    mesa('m1', 's-salon', '1'), mesa('m2', 's-salon', '2', { forma: 'rectangular', w: 16, personas: 6 }), mesa('m7', 's-salon', '7'),
    mesa('p7', 's-patio', '7', { forma: 'redonda' }), mesa('p20', 's-patio', '20', { personas: 2 }),
  ],
}
ok(numerosRepetidos(ejemplo.mesas).size === 0 && validarPlano(ejemplo) === null, 'la mesa 7 del salón y la 7 del patio no chocan (son de salones distintos)')
const repetido: Plano = { ...ejemplo, mesas: [...ejemplo.mesas, mesa('m7b', 's-salon', ' 7 ')] }
const rep = numerosRepetidos(repetido.mesas)
ok(rep.size === 2 && rep.has('m7') && rep.has('m7b') && !rep.has('p7'), 'dos mesas 7 en el mismo salón: se marcan las dos (y no la del patio)')
ok(validarPlano(repetido) === 'Ya hay otra mesa 7 en Salón. Usá otro número.', 'y no deja guardar: "Ya hay otra mesa 7 en Salón. Usá otro número."')
ok(validarPlano({ ...ejemplo, mesas: [...ejemplo.mesas, mesa('mx', 's-salon', '  ')] }) !== null, 'una mesa sin número no deja guardar')
ok(siguienteNumero(ejemplo.mesas) === '21', 'el número siguiente libre es el mayor de todos los salones + 1 (21)')
ok(resumenPlano(ejemplo) === '2 salones · 5 mesas · 20 personas', `resumen: "${resumenPlano(ejemplo)}"`)

const enviado = armarPlano(ejemplo)
const claves = (o: object) => Object.keys(o).sort().join(',')
ok(claves(enviado) === 'mesas,salones', 'a Supabase van { salones, mesas }')
ok(enviado.salones.every(s => claves(s) === 'alto,ancho,lugares,nombre,orden,uid'), 'cada salón: { uid, nombre, orden, ancho, alto, lugares }')
ok(claves(enviado.salones[0].lugares[0]) === 'h,id,rot,texto,tipo,w,x,y', 'cada lugar: { id, tipo, x, y, w, h, rot, texto }')
ok(enviado.mesas.length === 5 && enviado.mesas.every(m => claves(m) === 'forma,h,numero,personas,rot,salon_uid,uid,w,x,y'), 'cada mesa: { uid, salon_uid, numero, personas, forma, x, y, w, h, rot }')
ok(enviado.mesas.find(m => m.uid === 'p7')?.salon_uid === 's-patio' && enviado.salones[1].orden === 1, 'la mesa dice de qué salón es y los salones van en orden')

const numeros = new Map([['m7', '7'], ['m2', '2']])
ok(mensajePlano({ ok: false, error: 'mesa_abierta', mesas: ['m7'] }, numeros).texto === 'La mesa 7 está abierta: cerrala antes de sacarla del plano.'
  && mensajePlano({ ok: false, error: 'mesa_abierta', mesas: ['m7'] }, numeros).bloquea, 'error mesa_abierta: "La mesa 7 está abierta: cerrala antes de sacarla del plano." y no se guarda')
ok(mensajePlano({ ok: false, error: 'datos_invalidos', campo: 'numero_repetido', numero: '7' }, numeros).texto === 'Ya hay otra mesa 7. Usá otro número.', 'error numero_repetido: el aviso de número repetido')
ok(!mensajePlano({ ok: false, error: 'sin_conexion' }, numeros).bloquea, 'sin internet: se guarda igual (y se publica después)')

// ── Base de prueba ──────────────────────────────────────────────────────────
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Sofi', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })

const primera = await leerPlano()
ok(primera.salones.length === 1 && primera.salones[0].nombre === 'Salón' && primera.mesas.length === 0, 'la primera vez: el salón "Salón", vacío (sin mesas de ejemplo)')
await guardarPlanoLocal(ejemplo, new Map([['m1', { qr: 'ABC123', url: 'https://carta.velorasistema.com.ar/la-esquina/m/ABC123' }]]))
let leido = await leerPlano()
ok(leido.salones.map(s => s.nombre).join() === 'Salón,Patio' && leido.mesas.length === 5 && leido.salones[0].lugares[0]?.tipo === 'barra', 'guardado: 2 salones, 5 mesas y la barra')
ok(leido.mesas.find(m => m.uid === 'm1')?.qr === 'ABC123' && leido.mesas.find(m => m.uid === 'm1')?.qrUrl?.endsWith('/m/ABC123') === true, 'la mesa guarda su QR y su link')
// Mover la 1, cambiarle el número y sacar la 2: el QR de la 1 sigue igual.
await guardarPlanoLocal({ ...leido, mesas: leido.mesas.filter(m => m.uid !== 'm2').map(m => (m.uid === 'm1' ? { ...m, x: 30, numero: '10' } : m)) })
leido = await leerPlano()
const [inactiva] = await db.select<any[]>("SELECT activa FROM mesas WHERE uid = 'm2'")
ok(leido.mesas.find(m => m.uid === 'm1')?.x === 30 && leido.mesas.find(m => m.uid === 'm1')?.qr === 'ABC123', 'movida y con otro número, la mesa conserva su QR')
ok(!leido.mesas.some(m => m.uid === 'm2') && inactiva.activa === 0, 'la mesa que se saca queda inactiva (no se borra) y no aparece en el plano')
// Borrar el patio: sus mesas quedan inactivas.
await guardarPlanoLocal({ salones: leido.salones.filter(s => s.uid !== 's-patio'), mesas: leido.mesas.filter(m => m.salonUid !== 's-patio') })
leido = await leerPlano()
const [patio] = await db.select<any[]>("SELECT COUNT(*) AS n FROM mesas WHERE salon_id NOT IN (SELECT id FROM salones) AND activa = 1")
ok(leido.salones.length === 1 && leido.mesas.length === 2 && patio.n === 0, 'al borrar un salón, sus mesas quedan inactivas')
// Guardar con un número repetido: no guarda nada.
let error = ''
try { await guardarPlano({ ...leido, mesas: [...leido.mesas, mesa('m-dup', 's-salon', '10')] }) } catch (e) { error = (e as Error).message }
ok(error === 'Ya hay otra mesa 10 en Salón. Usá otro número.' && (await leerPlano()).mesas.length === 2, 'guardarPlano con un número repetido: avisa y no guarda')
// Sin "Salón con mesas" no publica: queda guardado y pendiente.
await guardarConfigGastronomia({ modos: ['mostrador'] })
const r = await guardarPlano({ ...leido, mesas: [...leido.mesas, mesa('m-nueva', 's-salon', '11')] })
ok(r.aviso === null && r.plano.mesas.length === 3 && (await leerEstadoPlano()).pendiente, 'sin "Salón con mesas": se guarda en la PC y queda para publicar')
ok((await leerConfigGastronomia()).modos.join() === 'mostrador', 'los modos quedan en la configuración (clave gastronomia)')
// Con "Salón con mesas" y sin licencia (como sin internet): se guarda, avisa y queda pendiente.
await guardarConfigGastronomia({ modos: ['salon', 'llevar'] })
const r2 = await guardarPlano({ ...r.plano, mesas: r.plano.mesas.map(m => (m.uid === 'm-nueva' ? { ...m, personas: 2 } : m)) })
ok(!!r2.aviso && r2.aviso.startsWith('El plano quedó guardado') && r2.plano.mesas.find(m => m.uid === 'm-nueva')?.personas === 2 && (await leerEstadoPlano()).pendiente,
  `sin poder publicar: se guarda en la PC, avisa ("${r2.aviso}") y queda para publicar`)

// ── Mozos ───────────────────────────────────────────────────────────────────
const [rol] = await db.select<{ id: number }[]>('SELECT id FROM roles ORDER BY id LIMIT 1')
await db.execute(`INSERT INTO empleados (nombre, rol_id, password, creado_en, actualizado_en) VALUES ('Mati', ?, 'x', '2026-12-14', '2026-12-14')`, [rol.id])
let mozos = await listarMozos()
const mati = mozos.find(m => m.nombre === 'Mati')!
ok(!mati.mozo, 'un empleado nuevo no atiende mesas')
await marcarMozo(mati.id, true)
mozos = await listarMozos()
ok(mozos.find(m => m.nombre === 'Mati')!.mozo, '"Atiende mesas" lo marca como mozo')

// ── Opciones de los platos ──────────────────────────────────────────────────
const g = (x: Partial<GrupoOpciones>): GrupoOpciones => ({ id: null, nombre: 'Punto', nombreEn: null, tipo: 'elegir', minimo: 1, maximo: 1, opciones: [], ...x })
const op = (nombre: string, precio = 0) => ({ id: null, nombre, nombreEn: null, precio, agotado: false })
ok(validarGrupo(g({})) === 'Un grupo obligatorio necesita al menos una opción.', 'un grupo "elegir" obligatorio sin opciones: no se guarda')
ok(validarGrupo(g({ opciones: [op('Jugoso'), op('A punto'), op('Cocido')] })) === null, '…con sus opciones, sí')
ok(validarGrupo(g({ minimo: 0, opciones: [] })) === null, 'uno opcional puede no tener opciones todavía')
ok(validarGrupo(g({ minimo: 2, maximo: 1, opciones: [op('A'), op('B')] }))?.startsWith('«Hasta» no puede ser menos') === true, 'el máximo no puede ser menor que el mínimo')
ok(validarGrupo(g({ minimo: 0, maximo: 0, opciones: [op('A')] })) !== null, 'el máximo es al menos 1')
ok(validarGrupo(g({ tipo: 'agregar', minimo: 0, maximo: 3, opciones: [op('Queso', -100)] })) === 'El precio de una opción no puede ser negativo.', 'precio negativo: no')
ok(limpiarGrupo(g({ tipo: 'sacar', minimo: 0, maximo: 3, opciones: [op('Sin cebolla', 50000)] })).opciones[0].precio === 0, 'en "sacar" el precio siempre es 0')

const ya = new Date().toISOString()
const prod = async (nombre: string) => Number((await db.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES (?, 'simple', 1500000, 0, 0, 0, ?, ?)`, [nombre, ya, ya])).lastInsertId)
const bife = await prod('Bife de chorizo'), vacio = await prod('Vacío'), cafe = await prod('Café')
let error2 = ''
try { await guardarGrupo(g({})) } catch (e) { error2 = (e as Error).message }
ok(error2 === 'Un grupo obligatorio necesita al menos una opción.', 'guardarGrupo también lo frena')
const punto = await guardarGrupo(g({ opciones: [op('Jugoso'), op('A punto'), op('Cocido')] }), [bife, vacio])
const agregados = await guardarGrupo(g({ nombre: 'Agregados', tipo: 'agregar', minimo: 0, maximo: 3, opciones: [op('Huevo', 120000), op('Queso', 150000)] }), [bife])
let lista = await listarGrupos()
ok(lista.find(x => x.id === punto)?.platos === 2 && lista.find(x => x.id === agregados)?.opciones[1].precio === 150000, 'un grupo se usa en varios platos ("Punto" en 2) y los precios quedan en centavos')
// Editar: las opciones que ya estaban conservan su id (y su uid).
const p0 = lista.find(x => x.id === punto)!
await guardarGrupo({ ...p0, opciones: [...p0.opciones.slice(0, 2), op('Vuelta y vuelta')] }, [bife])
lista = await listarGrupos()
const p1 = lista.find(x => x.id === punto)!
ok(p1.opciones[0].id === p0.opciones[0].id && p1.opciones.map(o => o.nombre).join() === 'Jugoso,A punto,Vuelta y vuelta' && p1.platos === 1, 'editar: las opciones siguen siendo las mismas filas; "Cocido" sale y "Vuelta y vuelta" entra')
ok((await platosDelGrupo(punto)).map(p => p.nombre).join() === 'Bife de chorizo', 'en qué platos se usa: se puede quitar uno')
await guardarDatosPlato(bife, { etiquetas: { sin_tacc: true, veggie: false, sin_lactosa: false }, grupos: [agregados, punto] })
const datos = await leerDatosPlato(bife)
ok(datos.grupos.join() === `${agregados},${punto}` && datos.etiquetas.sin_tacc && !datos.etiquetas.veggie, 'la ficha guarda los grupos del plato en su orden y las etiquetas de dieta')
// 58: la ficha ya no elige el sector (sale por la estación de su categoría) y no lo pisa.
await db.execute(`UPDATE productos SET sector = 'barra' WHERE id = ?`, [cafe])
await guardarDatosPlato(cafe, { etiquetas: { sin_tacc: false, veggie: false, sin_lactosa: false }, grupos: [] })
const [c] = await db.select<any[]>('SELECT sector, etiquetas_online FROM productos WHERE id = ?', [cafe])
ok(c.sector === 'barra' && c.etiquetas_online === null && !('sector' in (await leerDatosPlato(vacio))), 'la ficha no toca el sector viejo (sirve para armar las estaciones) y ya no lo devuelve')

console.log('\nGastronomía: todo bien.')
process.exit(0)
