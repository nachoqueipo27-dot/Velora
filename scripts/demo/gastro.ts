// Huella Austral como restaurante de prueba (60). Se corre con `npm run demo:gastro` (gastro.mjs).
// Usa las mismas funciones que las pantallas: no escribe nada a mano en la base ni en Supabase.
//  - No borra datos: saca módulos (59: solo se ocultan), suma lo que falta por nombre y saca de la carta
//    las categorías de otros rubros (los productos siguen en el inventario).
//  - Antes de tocar nada hace un backup (lib/backup.ts) y anota cuál fue en backups/demo-gastro.json.
//    --deshacer vuelve al primero que hizo: los de las corridas siguientes ya tienen la demo puesta.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { abrirBase } from '../sync/baseNode'
import { carpetaDatos } from './tauri.cjs'
import { getDb } from '../../src/db/index'
import { getMasterDb } from '../../src/db/master'
import { origenDesdeRuta, realizarBackup, restaurarBackup } from '../../src/lib/backup'
import { useCatalogoOnline } from '../../src/lib/catalogo/catalogoOnline'
import { formatearPesos } from '../../src/lib/dinero'
import { guardarCambiosCarta, listarCarta, type CambiosCarta } from '../../src/lib/gastronomia/carta'
import { leerGuardadoCarta, useCartaOnline } from '../../src/lib/gastronomia/cartaOnline'
import { guardarEstaciones, publicarCarta } from '../../src/lib/gastronomia/cartaPublicar'
import { conSalon, guardarConfigGastronomia, leerConfigGastronomia } from '../../src/lib/gastronomia/config'
import { configCartaLocal, leerCategoriasEstacion, leerEstacionesPC } from '../../src/lib/gastronomia/estaciones'
import { guardarDatosPlato, guardarGrupo, leerDatosPlato, listarGrupos } from '../../src/lib/gastronomia/opciones'
import { guardarPlano, leerPlano, type MesaPlano } from '../../src/lib/gastronomia/plano'
import { guardarRubros, rubrosDelNegocio } from '../../src/lib/modulos'
import { usePermisosStore } from '../../src/lib/permisos'
import { cambiarRubro, enLista, esDisponible, listaPrendidos, moduloPorId, quitarSecundario, rubroPorId, sacar } from '../../src/lib/rubros'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { useNegocioStore } from '../../src/store/negocioStore'
import { nuevoUid } from '../../src/sync/uid'

const args = process.argv.slice(2)
const NEGOCIO = 'Huella Austral'
const RUBRO = 'resto' as const

// ── La carta de prueba (precios en centavos, de ejemplo) ─────────────────────
interface PlatoDemo { nombre: string; precio: number; descripcion: string; conPunto?: boolean }
const CARTA: { categoria: string; estacion: 'cocina' | 'barra'; platos: PlatoDemo[] }[] = [
  { categoria: 'Platos', estacion: 'cocina', platos: [
    { nombre: 'Milanesa con papas', precio: 18_000_00, descripcion: 'De ternera, con papas fritas.' },
    { nombre: 'Bife de chorizo', precio: 28_000_00, descripcion: 'A la parrilla, al punto que elijas.', conPunto: true },
    { nombre: 'Ravioles con salsa', precio: 16_000_00, descripcion: 'De verdura y ricota, con salsa fileto.' },
  ] },
  { categoria: 'Bebidas', estacion: 'barra', platos: [
    { nombre: 'Gaseosa', precio: 4_500_00, descripcion: '' },
    { nombre: 'Agua', precio: 3_500_00, descripcion: '' },
    { nombre: 'Cerveza tirada', precio: 7_000_00, descripcion: 'Pinta de medio litro.' },
  ] },
  { categoria: 'Postres', estacion: 'cocina', platos: [
    { nombre: 'Flan con dulce de leche', precio: 7_500_00, descripcion: 'Casero.' },
  ] },
]
const PUNTOS = ['Jugoso', 'A punto', 'Cocido']
const TIEMPOS: Record<string, { amarillo: number; rojo: number }> = { cocina: { amarillo: 20, rojo: 30 }, barra: { amarillo: 5, rojo: 10 } }
/** Para poder venderlos sin que el stock quede en negativo. */
const STOCK = 100

const igual = (a: string, b: string) => a.trim().localeCompare(b.trim(), 'es', { sensitivity: 'base' }) === 0
const salir = (mensaje: string): never => { console.error(`✗ ${mensaje}`); process.exit(1) }
const listo = (mensaje: string) => console.log(`✓ ${mensaje}`)
const avisos: string[] = []

// ── La base de esta PC ───────────────────────────────────────────────────────
const carpeta = carpetaDatos()
const BASE = join(carpeta, 'velora.db')
const ANOTADO = join(carpeta, 'backups', 'demo-gastro.json')
interface Anotado { backups: { ruta: string; fecha: string }[] }
const leerAnotado = (): Anotado => (existsSync(ANOTADO) ? JSON.parse(readFileSync(ANOTADO, 'utf8')) : { backups: [] })

if (!existsSync(BASE)) salir(`No hay una base de Velora en ${carpeta}. Abrila primero con «npm run tauri dev».`)

;(globalThis as any).__abrirBase = async (ruta: string) => {
  const b = abrirBase(ruta)
  // Con Velora abierta, espera a que termine de escribir.
  await b.execute('PRAGMA busy_timeout = 15000')
  return { ...b, close: async () => { b.cerrar(); return true } }
}
;(globalThis as any).window = { confirm: () => true, dispatchEvent: () => true }
if (process.env.SIN_INTERNET === '1') globalThis.fetch = async () => { throw new Error('sin internet') }

/** ¿Está abierta la app? (sobre una copia no importa). */
function veloraAbierta(): boolean {
  if (process.env.VELORA_DATOS_DIR) return false
  try { return /velora\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq velora.exe', '/NH'], { encoding: 'utf8' })) } catch { return false }
}

/** El nombre del negocio, sin abrir la base para escribir. */
function nombreDelNegocio(): string {
  const d = new DatabaseSync(BASE, { readOnly: true })
  try {
    const f = d.prepare("SELECT valor FROM configuracion WHERE clave = 'datos_negocio'").get() as { valor: string } | undefined
    return f ? String(JSON.parse(f.valor).nombreNegocio ?? '').trim() : ''
  } finally { d.close() }
}

/** Las funciones de guardar miran el rol: esto corre en la PC del dueño, como el dueño. */
async function entrarComoDueno() {
  const master = await getMasterDb()
  const [u] = await master.select<{ nombre: string; dni: string }[]>(
    "SELECT nombre, dni FROM usuarios_master WHERE rol = 'admin_master' AND dni IS NOT NULL ORDER BY id LIMIT 1")
  if (!u) salir('Esta base todavía no tiene dueño. Terminá el primer uso de Velora y volvé a correrlo.')
  useAuthGlobalStore.setState({ usuario: { nombre: u.nombre, dni: u.dni, rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
  usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
}

const preguntar = (texto: string) => new Promise<string>(r => {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  let contestada = false
  rl.on('close', () => { if (!contestada) r('') })
  rl.question(texto, x => { contestada = true; rl.close(); r(x.trim().toLowerCase()) })
})

// ── Volver atrás ─────────────────────────────────────────────────────────────
async function deshacer() {
  const primero = leerAnotado().backups[0]
  if (!primero) salir('No hay nada que deshacer: no encontré un backup hecho por «npm run demo:gastro».')
  if (!existsSync(join(primero.ruta, 'velora.db'))) salir(`El backup ya no está en ${primero.ruta}. No se cambió nada.`)
  // Restaurar cambia los archivos de la base: con la app abierta se puede romper.
  if (veloraAbierta()) salir('Velora está abierta. Cerrala (y el «tauri dev») y volvé a correrlo. No se cambió nada.')
  console.log(`Se va a volver al backup del ${new Date(primero.fecha).toLocaleString('es-AR', { hour12: false })}:\n  ${primero.ruta}`)
  console.log('Lo que se cargó en Velora después de esa hora (ventas, clientes, cambios) deja de estar en la base.')
  console.log('Antes se guarda otro backup de cómo está ahora.\n')
  const r = await preguntar('¿Continuar? (s/N): ')
  if (!['s', 'si', 'sí'].includes(r)) { console.log('\nCancelado. No se cambió nada.'); process.exit(0) }
  await entrarComoDueno()
  await restaurarBackup(await origenDesdeRuta(primero.ruta))
  rmSync(ANOTADO)
  listo('Listo: la base quedó como estaba antes de la demo.')
  console.log('Al abrir Velora se vuelve a publicar la carta de antes. Si la demo había creado las mesas, guardá el plano una vez para que sus QR dejen de andar.')
}

// ── Los pasos ────────────────────────────────────────────────────────────────

async function hacerBackup(): Promise<string> {
  // pre_operacion: queda en backups/ y no se borra solo (los automáticos, sí).
  if (!(await realizarBackup('pre_operacion'))) salir('No se pudo hacer el backup. No se cambió nada.')
  const db = await getDb()
  const [b] = await db.select<{ ruta: string }[]>("SELECT ruta FROM backups WHERE tipo = 'pre_operacion' ORDER BY id DESC LIMIT 1")
  if (!b || !existsSync(join(b.ruta, 'velora.db')) || !existsSync(join(b.ruta, 'velora_master.db'))) salir('El backup no quedó completo. No se cambió nada.')
  const a = leerAnotado()
  a.backups.push({ ruta: b.ruta, fecha: new Date().toISOString() })
  writeFileSync(ANOTADO, JSON.stringify(a, null, 2))
  listo(`Backup: ${b.ruta}`)
  return b.ruta
}

async function ponerRubro() {
  await useNegocioStore.getState().cargar()
  const antes = rubrosDelNegocio()
  const n = cambiarRubro(quitarSecundario(antes), 'principal', RUBRO)
  const suyos = rubroPorId(RUBRO).prendidos
  const sobran = listaPrendidos(n).filter(id => !suyos.includes(id))
  const nuevo = sobran.length ? sacar(n, sobran).negocio : n
  if (JSON.stringify(nuevo) !== JSON.stringify(antes) || !useNegocioStore.getState().datos.avisoRubroVisto) {
    await guardarRubros(nuevo, `Cambió su rubro: ${rubroPorId(RUBRO).nombre}`, 'Demo gastronómica')
  }
  listo(sobran.length ? `Rubro puesto. Se sacaron ${enLista(sobran.map(id => moduloPorId(id).corto))} (sus datos quedan guardados)` : 'El rubro ya estaba')
}

async function ponerCarta() {
  const inv = useInventarioStore.getState()
  await inv.cargarCategorias()
  await inv.cargarProductos()
  const ids: Record<string, number> = {}
  const nuevos: string[] = []
  for (const c of CARTA) {
    const ya = useInventarioStore.getState().categorias.find(x => igual(x.nombre, c.categoria))
    const id = ya?.id ?? await inv.crearCategoria(c.categoria)
    if (!id) salir(`No se pudo crear la categoría ${c.categoria}.`)
    if (!ya) nuevos.push(c.categoria)
    ids[c.categoria] = id!
    for (const p of c.platos) {
      let plato = useInventarioStore.getState().productos.find(x => igual(x.nombre, p.nombre))?.id
      if (!plato) {
        // Solo en la carta: no va al catálogo de la tienda online.
        plato = await inv.crearProducto({
          nombre: p.nombre, tipo: 'simple', descripcion: p.descripcion, categoriaId: id!, precio: p.precio, precioCosto: 0, monedaCosto: 'ARS', codigoSku: '',
          stock: STOCK, stockMinimo: 0, imagen: null, trazabilidad: 'ninguna', unidadMedida: 'unidad', activo: true, enCatalogo: false,
        }, [])
        nuevos.push(p.nombre)
      }
      if (p.conPunto) await ponerPunto(plato)
    }
  }
  listo(nuevos.length ? `Carta: se sumó ${enLista(nuevos)}` : 'La carta de prueba ya estaba completa')

  // En la carta quedan solo las categorías de la demo; las de otros rubros salen (nada se borra).
  const carta = await listarCarta()
  const suyas = Object.values(ids)
  const deLaDemo = CARTA.flatMap(c => c.platos.map(p => p.nombre))
  const cambios: CambiosCarta = {
    categorias: carta.filter(c => c.enCarta !== suyas.includes(c.id)).map(c => ({ id: c.id, enCarta: suyas.includes(c.id), turnos: c.turnos })),
    platos: carta.filter(c => suyas.includes(c.id)).flatMap(c => c.platos).filter(p => !p.enCarta && deLaDemo.some(n => igual(n, p.nombre)))
      .map(p => ({ id: p.id, enCarta: true, nombreEn: p.nombreEn, descripcionEn: p.descripcionEn })),
  }
  const salen = carta.filter(c => c.enCarta && !suyas.includes(c.id)).map(c => {
    const p = c.platos.filter(x => x.enCarta).map(x => x.nombre)
    return p.length ? `${c.nombre} (${p.join(', ')})` : c.nombre
  })
  await guardarCambiosCarta(cambios)
  if (salen.length) listo(`Salieron de la carta, y siguen en el inventario: ${salen.join('; ')}`)
  return ids
}

/** El punto del bife: un grupo obligatorio (si el plato todavía no tiene uno). */
async function ponerPunto(plato: number) {
  const datos = await leerDatosPlato(plato)
  const grupos = await listarGrupos()
  if (grupos.some(g => datos.grupos.includes(g.id) && g.minimo >= 1)) return
  const ya = grupos.find(g => igual(g.nombre, 'Punto') && g.tipo === 'elegir' && g.minimo >= 1 && PUNTOS.every(p => g.opciones.some(o => igual(o.nombre, p))))
  const id = ya?.id ?? await guardarGrupo({
    id: null, nombre: 'Punto', nombreEn: null, tipo: 'elegir', minimo: 1, maximo: 1,
    opciones: PUNTOS.map(nombre => ({ id: null, nombre, nombreEn: null, precio: 0, agotado: false })),
  })
  await guardarDatosPlato(plato, { ...datos, grupos: [...datos.grupos, id] })
}

async function ponerEstaciones(ids: Record<string, number>) {
  const cfg = await configCartaLocal()
  const categorias = { ...await leerCategoriasEstacion(), ...Object.fromEntries(CARTA.map(c => [String(ids[c.categoria]), c.estacion])) }
  try {
    await guardarEstaciones({
      estaciones: cfg.estaciones.map(e => ({ ...e, ...TIEMPOS[e.uid] })), tiempos: cfg.tiempos, cliente: cfg.cliente,
      categorias, pc: await leerEstacionesPC(),
    })
    listo('Estaciones: Cocina 20/30 y Barra 5/10')
  } catch (e) {
    avisos.push(`Las categorías quedaron en su estación, pero los tiempos no se guardaron: ${(e as Error).message}`)
  }
}

async function ponerSalon() {
  const config = await leerConfigGastronomia()
  if (!conSalon(config)) await guardarConfigGastronomia({ modos: ['salon', ...config.modos] })
  const plano = await leerPlano()
  const habia = plano.mesas.length
  if (!habia) {
    const salonUid = plano.salones[0].uid
    plano.mesas = Array.from({ length: 6 }, (_, i): MesaPlano => ({
      uid: nuevoUid(), salonUid, numero: String(i + 1), personas: 4, forma: 'cuadrada', x: 13 + (i % 3) * 24, y: i < 3 ? 10 : 28, w: 8, h: 8, rot: 0, nombre: null, qr: null, qrUrl: null,
    }))
  }
  const { aviso } = await guardarPlano(plano)
  if (aviso) avisos.push(aviso)
  listo(`${habia ? `El salón ya tenía ${habia} mesas: quedaron como estaban` : 'Salón con 6 mesas'}${aviso ? '' : ' · plano publicado'}`)
}

/** Lo que hace la app al guardar la carta, esperando a que termine. */
async function publicar() {
  if (!(await leerGuardadoCarta()).activa) {
    avisos.push('La carta está apagada: prendela en Configuración → Gastronomía → Carta QR para publicarla.')
    return
  }
  // 61: lo de la demo es un borrador hasta publicarlo, como con el botón «Publicar» del editor.
  const que = await publicarCarta().catch(e => e as Error)
  const error = que instanceof Error ? que.message : useCatalogoOnline.getState().error ?? useCartaOnline.getState().error
  if (que === 'otra_caja') { avisos.push('La carta la publica la otra caja del local: le llega con la sincronización.'); return }
  if (error) avisos.push(`La carta no se publicó (${error.replace(/\.$/, '')}). Tocá «Publicar» en Pedidos online → Carta cuando haya internet.`)
  else listo('Carta publicada')
}

async function resumen(backup: string) {
  const n = rubrosDelNegocio()
  const carta = (await listarCarta()).filter(c => c.enCarta)
  const estaciones = (await configCartaLocal()).estaciones
  const categorias = (await leerConfigGastronomia()).categorias ?? {}
  const obligatorios = new Map((await listarGrupos()).filter(g => g.minimo >= 1).map(g => [g.id, g]))
  const sinObligatorias = new Map<string, string>()
  console.log(`\n── ${NEGOCIO_ACTUAL} ──────────────────────────────`)
  console.log(`Rubro: ${rubroPorId(n.rubro).nombre}${n.rubroSecundario ? ` y ${rubroPorId(n.rubroSecundario).nombre}` : ', sin secundario'}`)
  console.log(`Módulos: ${listaPrendidos(n).map(id => moduloPorId(id).nombre + (esDisponible(id) ? '' : ' (próximamente)')).join(', ')}`)
  console.log('\nCarta')
  for (const c of carta) {
    const e = estaciones.find(x => x.uid === (categorias[String(c.id)] ?? 'cocina')) ?? estaciones[0]
    console.log(`  ${c.nombre} · ${e.nombre} ${e.amarillo}/${e.rojo}`)
    for (const p of c.platos.filter(x => x.enCarta)) {
      const g = (await leerDatosPlato(p.id)).grupos.map(id => obligatorios.get(id)).filter(x => !!x)
      if (!g.length && !p.agotado && !sinObligatorias.has(e.uid)) sinObligatorias.set(e.uid, p.nombre)
      console.log(`    ${p.nombre} · ${formatearPesos(p.precio)}${g.map(x => ` · ${x.nombre} (obligatorio): ${x.opciones.map(o => o.nombre).join(', ')}`).join('')}${p.agotado ? ' · agotado' : ''}`)
    }
  }
  if (sinObligatorias.size >= 2) console.log(`  Para el script de prueba, sin opciones obligatorias: ${[...sinObligatorias].map(([u, p]) => `${p} (${estaciones.find(e => e.uid === u)?.nombre})`).join(' y ')}`)
  else avisos.push('Faltan platos sin opciones obligatorias en dos estaciones distintas: el script de prueba los necesita.')
  const plano = await leerPlano()
  console.log('\nMesas')
  for (const m of plano.mesas) {
    console.log(`  Mesa ${m.numero} · ${m.personas} ${m.personas === 1 ? 'persona' : 'personas'} · QR ${m.qr ?? '(se crea al publicar)'}${m.qrUrl ? ` · ${m.qrUrl}` : ''}`)
  }
  console.log(`\nBackup: ${backup}`)
  console.log('Para volver atrás: npm run demo:gastro -- --deshacer')
  if (avisos.length) console.log(`\n⚠ ${avisos.join('\n⚠ ')}`)
  if (veloraAbierta()) console.log('\n⚠ Velora está abierta con los datos de antes: apretá Ctrl+R en la app antes de tocar nada.')
}

// ── A correr ─────────────────────────────────────────────────────────────────
const desconocido = args.find(a => a !== '--forzar' && a !== '--deshacer')
if (desconocido) salir(`No conozco «${desconocido}». Se puede usar --forzar o --deshacer.`)
const NEGOCIO_ACTUAL = nombreDelNegocio()

if (args.includes('--deshacer')) await deshacer()
else {
  if (!igual(NEGOCIO_ACTUAL, NEGOCIO) && !args.includes('--forzar')) {
    salir(`Esta base es de «${NEGOCIO_ACTUAL || 'un negocio sin nombre'}», no de ${NEGOCIO}. Si igual querés, corré: npm run demo:gastro -- --forzar`)
  }
  console.log(`Base: ${carpeta}`)
  const backup = await hacerBackup()
  await entrarComoDueno()
  await ponerRubro()
  const ids = await ponerCarta()
  await ponerEstaciones(ids)
  await ponerSalon()
  await publicar()
  await resumen(backup)
}
process.exit(0)
