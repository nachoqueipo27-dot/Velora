// Ayuda (42b): el contenido se lee bien, el buscador encuentra sin acentos y con errores chicos,
// los tours apuntan a elementos que existen, Primeros pasos se tilda solo con datos y el diagnóstico
// de soporte no lleva datos de clientes, CUIT ni tokens.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { abrirBase } from './baseNode'
const RAIZ = process.cwd()
import { prepararBase } from '../../src/db/index'
import { prepararMaster } from '../../src/db/master'
import { parsearGlosario, parsearGuia, parsearNovedades, parsearPantalla, type Guia } from '../../src/lib/ayuda/contenido'
import { buscarEnAyuda } from '../../src/lib/ayuda/buscar'
import { PROBLEMAS } from '../../src/modules/ayuda/contenido/problemas'
import { ATAJOS } from '../../src/modules/ayuda/contenido/atajos'
import { MODULES } from '../../src/store/navigationStore'
import { PASOS_INICIALES, pasosHechos, rolDeUsuario } from '../../src/lib/ayuda/primerosPasos'
import { armarDiagnostico, licenciaEnmascarada } from '../../src/lib/ayuda/diagnostico'
import { ESQUEMA } from '../../src/sync/esquema'
import { archivosVencidos } from '../../src/lib/ayuda/soporteArchivos'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

// ── Contenido ────────────────────────────────────────────────────────────────
const CONT = join(RAIZ, 'src', 'modules', 'ayuda', 'contenido')
const leer = (...p: string[]) => readFileSync(join(CONT, ...p), 'utf8')
const guias = readdirSync(join(CONT, 'guias')).filter(f => f.endsWith('.md')).map(f => parsearGuia(leer('guias', f)))
ok(guias.every(Boolean), `las ${guias.length} guías se leen`)
const G = guias as Guia[]
const ids = new Set(G.map(g => g.id))
ok(ids.size === G.length, 'no hay ids repetidos')
const modulos = new Set<string>(MODULES.map(m => m.id))
ok(G.every(g => g.pasos.length >= 2 && g.resumen && g.roles.length), 'cada guía tiene resumen, roles y al menos 2 pasos')
ok(G.every(g => g.relacionadas.every(r => ids.has(r))), 'las relacionadas existen')
ok(G.every(g => (!g.pantalla || modulos.has(g.pantalla)) && (!g.ruta || modulos.has(g.ruta.split('/')[0]))), 'pantalla y ruta son módulos de verdad')
const temasDiseno = ['caja', 'cobros', 'arca', 'turnos', 'stock', 'locales', 'documentos']
ok(temasDiseno.every(t => G.some(g => g.tema === t)), 'hay guías de todos los temas del diseño')
const pedidas = ['hacer-venta', 'abrir-cerrar-caja', 'venta-en-espera', 'cargar-gasto', 'devolver-venta', 'cobrar-qr', 'cobrar-transferencia', 'conectar-mercado-pago',
  'conectar-arca', 'nota-credito', 'nota-debito', 'facturar-empresa', 'turno-con-sena', 'vender-paquete', 'ver-comisiones', 'recibir-mercaderia', 'imprimir-etiquetas',
  'importar-excel', 'pasar-mercaderia', 'sumar-pc', 'reenviar-whatsapp', 'mes-contador']
ok(pedidas.every(i => ids.has(i)), 'están las 22 guías pedidas en el prompt')

// Tours: los mínimos, y cada elemento marcado existe en el código.
const codigo = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? codigo(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [readFileSync(join(dir, e.name), 'utf8')] : [])
const fuente = codigo(join(RAIZ, 'src')).join('\n')
for (const t of ['nota-credito', 'cobrar-qr', 'abrir-cerrar-caja', 'turno-con-sena']) ok(G.find(g => g.id === t)!.tour.length >= 2, `tour de ${t}`)
for (const g of G) for (const p of g.tour) {
  ok(modulos.has(p.pantalla), `${g.id}: el paso «${p.titulo}» va a una pantalla que existe`)
  if (p.selector) ok(fuente.includes(`data-ayuda="${p.selector}"`), `${g.id}: data-ayuda="${p.selector}" está en la pantalla`)
}
ok(fuente.includes('data-ayuda="hacer-nota-credito"') && /data-ayuda="hacer-nota-credito"><BotonesNota/.test(fuente), 'el tour de nota de crédito llega al botón real (BotonesNota)')

// 44: capturas. Cada entrada de capturas.ts va a un paso con [captura: …] (y al revés), lo que recorta
// o marca existe en la pantalla, a lo sumo 3 por guía, y todas juntas pesan menos de 4 MB.
{
  const lista = [...readFileSync(join(RAIZ, 'src', 'modules', 'ayuda', 'contenido', 'capturas.ts'), 'utf8').matchAll(/guia: '([\w-]+)', paso: (\d+)[^\n]*/g)]
    .map(m => ({ guia: m[1], paso: Number(m[2]), linea: m[0] }))
  const conCaptura = G.flatMap(g => g.pasos.map((p, i) => ({ guia: g.id, paso: i + 1, alt: p.captura })).filter(p => p.alt))
  ok(lista.every(c => conCaptura.some(p => p.guia === c.guia && p.paso === c.paso)), `las ${lista.length} entradas de capturas.ts van a un paso con [captura: …]`)
  ok(conCaptura.every(p => lista.some(c => c.guia === p.guia && c.paso === p.paso)), `cada [captura: …] de las guías tiene su entrada (${conCaptura.length})`)
  ok(new Set(lista.map(c => `${c.guia}-${c.paso}`)).size === lista.length, 'una captura por paso')
  ok(G.every(g => lista.filter(c => c.guia === g.id).length <= 3), 'a lo sumo 3 capturas por guía')
  const marcas = [...readFileSync(join(RAIZ, 'src', 'modules', 'ayuda', 'contenido', 'capturas.ts'), 'utf8').matchAll(/(?:recorte|resaltar): '([\w-]+)'/g)].map(m => m[1]).filter(m => m !== 'pantalla')
  ok(marcas.every(m => fuente.includes(`data-ayuda="${m}"`)), `lo que se recorta o se marca tiene su data-ayuda en la pantalla (${new Set(marcas).size})`)
  const carpeta = join(RAIZ, 'src', 'modules', 'ayuda', 'capturas')
  const imagenes = readdirSync(carpeta).filter(f => /\.(webp|png)$/.test(f))
  const peso = imagenes.reduce((t, f) => t + statSync(join(carpeta, f)).size, 0)
  ok(peso < 4 * 1024 * 1024, `las ${imagenes.length} capturas pesan ${(peso / 1024 / 1024).toFixed(2)} MB (menos de 4 MB)`)
  ok(imagenes.every(f => lista.some(c => `${c.guia}-${c.paso}` === f.replace(/\.(webp|png)$/, ''))), 'no sobran imágenes sin entrada')
}

// Glosario, pantallas, novedades, atajos.
const glosario = parsearGlosario(leer('glosario.md'))
const del_diseno = ['CAE', 'Punto de venta', 'Nota de crédito', 'Condición frente al IVA', 'Arqueo', 'Cierre ciego', 'Seña', 'Comisión', 'Sincronizar', 'Transferencia entre locales']
ok(del_diseno.every(p => glosario.some(g => g.palabra === p)), `el glosario tiene las 10 palabras del diseño (${glosario.length} en total)`)
ok(glosario.every(g => g.texto && g.donde), 'cada palabra tiene texto y dónde se ve')
const pantallas = readdirSync(join(CONT, 'pantallas')).map(f => parsearPantalla(leer('pantallas', f)))
ok(pantallas.every(p => p && modulos.has(p.modulo) && (!p.tour || ids.has(p.tour)) && (!p.palabra || glosario.some(g => g.palabra === p.palabra))), `las ${pantallas.length} pantallas del ? apuntan a módulos, tours y palabras que existen`)
ok(modulos.size === pantallas.length, 'todas las pantallas del menú tienen su texto del ?')
const nov = parsearNovedades(leer('novedades.md'))
const version = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')).version
ok(nov.some(n => n.version === version) && nov.every(n => n.items.every(i => !i.guia || ids.has(i.guia))), `hay novedades de la ${version} y sus guías existen`)
const teclas = ATAJOS.flatMap(g => g.atajos.map(a => a.teclas))
ok(['Ctrl K', 'F1', 'F2', 'F4', 'F5', 'F8', 'F12', 'Ctrl L', 'Esc'].every(t => teclas.includes(t)), 'los atajos reales están')
ok(!teclas.some(t => ['F3', 'F9', 'N', 'H', 'D S M', '← →'].includes(t)), 'no hay atajos inventados (F3, F9 ni los de la Agenda)')

// ── Buscador ─────────────────────────────────────────────────────────────────
const datos = { guias: G, problemas: PROBLEMAS, glosario, pantallas: pantallas as never }
const r1 = buscarEnAyuda('nota de credito', datos)
ok(r1.guias[0]?.guia.id === 'nota-credito', 'buscar "nota de credito" (sin acento) encuentra la guía primero')
ok(r1.glosario.some(p => p.palabra.palabra === 'Nota de crédito'), '…y la palabra del glosario')
ok(buscarEnAyuda('nota de credto', datos).guias[0]?.guia.id === 'nota-credito', 'tolera errores chicos ("credto")')
ok(buscarEnAyuda('ANULAR UNA FACTURA', datos).guias.some(g => g.guia.id === 'nota-credito'), '"anular una factura" lleva a la nota de crédito')
ok(buscarEnAyuda('impresora', datos).problemas[0]?.problema.id === 'impresora', '"impresora" encuentra el problema')
ok(buscarEnAyuda('cierre', datos).guias.some(g => g.guia.id === 'abrir-cerrar-caja'), '"cierre" encuentra abrir y cerrar la caja')
ok(buscarEnAyuda('xyzzy', datos).total === 0, 'algo que no existe no trae nada')

// ── Primeros pasos: se tildan solos con datos ───────────────────────────────
const db = abrirBase(':memory:')
const master = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).__baseMaster = master
await prepararBase(db as any)
await prepararMaster(master as any)
ok(rolDeUsuario({ rol: 'admin_master', esAdminGeneral: true }) === 'dueno' && rolDeUsuario({ rol: 'Encargado', esAdminGeneral: false }) === 'encargado' && rolDeUsuario({ rol: 'Cajero', esAdminGeneral: false }) === 'cajero', 'el rol por defecto sale del usuario')
let hechos = await pasosHechos('dueno')
ok(!hechos.has('productos') && !hechos.has('venta-cierre') && !hechos.has('usuarios') && !hechos.has('arca'), 'base vacía: nada tildado')
const ahora = new Date().toISOString()
await db.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES ('Shampoo', 'simple', 100000, 50000, 3, 1, ?, ?)`, [ahora, ahora])
await db.execute(`INSERT INTO ventas_pos (numero, subtotal, descuento, total_final, forma_pago, fecha, creado_en) VALUES (1, 100000, 0, 100000, 'qr', ?, ?)`, [ahora, ahora])
await master.execute(`INSERT INTO usuarios_master (nombre, password, rol, creado_en) VALUES ('Ignacio', 'x', 'admin_master', ?), ('Lucía', 'x', 'Cajero', ?)`, [ahora, ahora])
await db.execute(`INSERT INTO configuracion (clave, valor) VALUES ('avisos_whatsapp', '{}')`)
hechos = await pasosHechos('dueno')
ok(hechos.has('productos') && hechos.has('usuarios') && hechos.has('avisos'), 'con productos, otro usuario y avisos: se tildan solos')
ok(!hechos.has('venta-cierre'), 'una venta sin cierre todavía no tilda "primera venta y cierre"')
const cajero = await pasosHechos('cajero')
ok(cajero.has('venta') && cajero.has('cobro-digital') && cajero.has('entrar') && !cajero.has('cerrar'), 'cajero: la venta con QR se tilda; el cierre no')
ok(PASOS_INICIALES.dueno.length === 7 && PASOS_INICIALES.encargado.length === 5 && PASOS_INICIALES.cajero.length === 4, 'los pasos de cada rol son los del diseño')

// ── Votos: tabla local, no se sincroniza ────────────────────────────────────
ok(ESQUEMA.ayuda_votos?.alcance === 'local_solo', 'ayuda_votos es local_solo (no se sincroniza)')
await db.execute(`INSERT INTO ayuda_votos (guia, util, creado_en) VALUES ('nota-credito', 1, ?)`, [ahora])

// ── Diagnóstico de soporte ──────────────────────────────────────────────────
ok(licenciaEnmascarada('7f2k') === 'VLRA-••••-••••-7F2K', 'la licencia va enmascarada')
const diag = armarDiagnostico({
  fecha: new Date(2026, 10, 30, 9, 15), version, windows: 'Windows 11', pc: 'Caja 1 · CAJA-LOCAL', local: 'Local Centro',
  licencia: licenciaEnmascarada('7F2K'), plan: 'multi-local',
  sync: { fase: 'ok', pendientes: 0, ultima: new Date(2026, 10, 30, 9, 14).toISOString(), error: null },
  arca: { conectado: true, entorno: 'produccion', ptoVta: 3, certVence: '12/11/2028', enCola: 1 },
  mp: { conectada: true, alias: true },
  impresora: { elegida: 'POS-80', ancho: 80, modo: 'directo a la térmica', instaladas: ['POS-80', 'Microsoft Print to PDF'] },
  errores: [
    { fecha: new Date(2026, 10, 30, 9, 10).toISOString(), texto: 'ARCA rechazó la factura de CUIT 30-71583920-9 para lucia.sosa@gmail.com' },
    { fecha: new Date(2026, 10, 30, 9, 11).toISOString(), texto: 'fetch falló con Bearer eyJhbGciOiJIUzI1NiJ9.abc.def en C:\\Users\\Lucia\\AppData' },
  ],
})
const prohibido = ['30-71583920-9', '30715839209', 'lucia.sosa', 'gmail', 'eyJ', 'Bearer', 'C:\\Users\\Lucia', 'Shampoo', 'Lucía']
ok(prohibido.every(p => !diag.includes(p)), 'el diagnóstico no lleva CUIT, mails, tokens, rutas del usuario, productos ni nombres de clientes')
ok(diag.includes('VLRA-••••-••••-7F2K') && diag.includes('Conectado: sí') && diag.includes('ÚLTIMOS ERRORES (2)'), 'el diagnóstico tiene versión, licencia enmascarada, estados y errores')
console.log('\n--- Primeras líneas del diagnóstico de ejemplo ---\n' + diag.split('\r\n').slice(0, 30).join('\n'))
// ── 42d: limpieza de Documentos\Velora\Soporte ──────────────────────────────
const hoySoporte = new Date(Date.UTC(2026, 10, 30, 12))
const nombres = ['captura-20261029-101500.png', 'diagnostico-20261030-090000.txt', 'captura-20261031-080000.png', 'diagnostico-20261130-091500.txt', 'mi-nota.txt', 'captura.png']
ok(archivosVencidos(nombres, hoySoporte).join() === 'captura-20261029-101500.png,diagnostico-20261030-090000.txt', 'al abrir se borra solo lo de soporte de más de 30 días; lo de hace 30 días o menos y los archivos de la persona quedan')
const fuenteStore = readFileSync(join(RAIZ, 'src', 'modules', 'ayuda', 'store.ts'), 'utf8')
const fuenteSoporte = readFileSync(join(RAIZ, 'src', 'modules', 'ayuda', 'Soporte.tsx'), 'utf8')
ok(fuenteStore.includes('carpetaTemporalSoporte()') && !fuenteStore.includes("carpetaVelora('Soporte')"), 'la captura al entrar a Soporte va a la carpeta temporal, no a Documentos')
ok((fuenteSoporte.match(/carpetaVelora\('Soporte'\)/g) ?? []).length === 1 && (fuenteSoporte.match(/await guardarAdjuntos\(\)/g) ?? []).length === 2,
  'en Documentos se guarda solo desde «Abrir WhatsApp» y «Copiar el mensaje»')
console.log('\nAyuda: todo OK')
