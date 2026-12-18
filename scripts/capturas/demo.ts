// Base de demostración para las capturas de la Ayuda (44). Solo desarrollo.
//   node --no-warnings scripts/sync/correr.mjs scripts/capturas/demo.ts <carpeta>
// Arma velora.db y velora_master.db en <carpeta> (nunca en la de la app) con la misma inicialización
// y las mismas migraciones de la app (prepararBase / prepararMaster) y carga los datos con las mismas
// funciones que usan las pantallas (POS, Caja, Agenda, Fidelidad, ARCA…). Todo es inventado: nombres,
// CUIT (de prueba), teléfonos 11 5555-xxxx y mails @example.com.
//
// "Almacén y Peluquería La Esquina": monotributo, 2 locales (esta PC es la Caja 1 del Local Centro).
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { abrirBase } from '../sync/baseNode'
import '../sync/arcaSimulada' // ARCA simulado (WSAA y WSFEv1): las facturas salen con CAE de prueba
import { prepararBase } from '../../src/db/index'
import { prepararMaster } from '../../src/db/master'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { useNegocioStore } from '../../src/store/negocioStore'
import { conOrigenes, convertirFunciones } from '../../src/lib/rubros'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { usePosStore } from '../../src/store/posStore'
import { useCajaStore } from '../../src/store/cajaStore'
import { useOTStore } from '../../src/store/otStore'
import { usePresupuestosStore } from '../../src/store/presupuestosStore'
import { useProveedoresStore } from '../../src/store/proveedoresStore'
import { useRecepcionStore } from '../../src/store/recepcionStore'
import { abrirCaja, aperturaDelDia } from '../../src/lib/caja/apertura'
import { esperadoDelDia, registrarCierre } from '../../src/lib/caja/cierre'
import { listarCuentas } from '../../src/lib/finanzas/cuentas'
import { guardarServicio } from '../../src/lib/agenda/servicios'
import { guardarProfesional } from '../../src/lib/agenda/profesionales'
import { cargarTurno, cambiarEstado, crearTurno } from '../../src/lib/agenda/turnos'
import { crearSena, pagarSena } from '../../src/lib/agenda/senas'
import { guardarPaquete, listarPaquetes } from '../../src/lib/agenda/paquetes'
import { CONFIG_FABRICA, guardarPrograma, type DatosPrograma } from '../../src/lib/fidelidad/programas'
import { recalcularMetricas } from '../../src/lib/fidelidad/metricas'
import { guardarConexion, guardarFacturacion, guardarFiscal, CONEXION_VACIA, FACTURACION_FABRICA } from '../../src/lib/arca/config'
import { tomarPuntoVenta } from '../../src/lib/arca/emitir'
import { facturarVenta, notaDeCreditoDeDevolucion } from '../../src/lib/arca/facturar'
import { dejarEnEspera } from '../../src/lib/ventasEnEspera'
import { useListasPrecio } from '../../src/lib/listasPrecio'
import { cuitValido } from '../../src/lib/arca/cuit'
import { armarCodigoInterno } from '../../src/lib/codigosInternos'
import { instalarDisparadores } from '../../src/sync/disparadores'

const carpeta = resolve(process.argv[2] ?? '')
if (!process.argv[2]) { console.error('Falta la carpeta de la base de demostración.'); process.exit(1) }
// Nunca sobre datos de verdad: la carpeta tiene que ser nueva o estar vacía.
if (existsSync(carpeta) && readdirSync(carpeta).length) { console.error(`La carpeta ${carpeta} no está vacía.`); process.exit(1) }
mkdirSync(carpeta, { recursive: true })

const db = abrirBase(join(carpeta, 'velora.db'))
const master = abrirBase(join(carpeta, 'velora_master.db'))
;(globalThis as any).__baseVelora = db
;(globalThis as any).__baseMaster = master
;(globalThis as any).window = { confirm: () => true, dispatchEvent: () => true }
await prepararBase(db as any)
await prepararMaster(master as any)

// ── Reloj de la demostración: cada dato nace en su día y hora ───────────────
const DateReal = Date
// La hora de la demostración (la pasa scripts/capturas/correr.mjs; suelta, ahora).
const HOY = new DateReal(process.env.VELORA_DEMO_AHORA ? DateReal.parse(process.env.VELORA_DEMO_AHORA) : DateReal.now())
// El día de hoy en Argentina (UTC −3): la base de los días de la demostración.
const HOY_AR = new DateReal(HOY.getTime() - 3 * 3600000)
let fijo: number | null = null
class DateDemo extends DateReal {
  constructor(...a: unknown[]) {
    if (a.length === 0 && fijo !== null) { super(fijo); fijo += 20 } else super(...(a as [string]))
  }
  static now() { return fijo ?? DateReal.now() }
}
;(globalThis as any).Date = DateDemo
/** Pone el reloj en un día (días desde hoy, negativos = antes) y una hora de Argentina (UTC −3). */
function reloj(dias: number, hora: number, min = 0) {
  const d = new DateReal(Date.UTC(HOY_AR.getUTCFullYear(), HOY_AR.getUTCMonth(), HOY_AR.getUTCDate() + dias, hora + 3, min))
  fijo = d.getTime()
}
const relojReal = () => { fijo = HOY.getTime() }
const diaIso = (dias: number) => new DateReal(Date.UTC(HOY_AR.getUTCFullYear(), HOY_AR.getUTCMonth(), HOY_AR.getUTCDate() + dias)).toISOString().slice(0, 10)
const diaSemana = (dias: number) => new DateReal(Date.UTC(HOY_AR.getUTCFullYear(), HOY_AR.getUTCMonth(), HOY_AR.getUTCDate() + dias)).getUTCDay()

// Azar con semilla: la demostración sale siempre igual.
let semilla = 44
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648 }
const entre = (a: number, b: number) => a + Math.floor(azar() * (b - a + 1))
const uno = <T,>(xs: T[]) => xs[Math.floor(azar() * xs.length)]

const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)
const ahora = () => new Date().toISOString()

// ── Locales, cajas y sesión ─────────────────────────────────────────────────
const LOCALES = [
  { id: 'loc-centro', nombre: 'Local Centro', direccion: 'Av. San Martín 1450' },
  { id: 'loc-norte', nombre: 'Local Norte', direccion: 'Belgrano 820' },
]
const CAJAS = [
  { equipo: 'caja-centro-1', nro_caja: 1, local_id: 'loc-centro', nombre: 'Caja 1' },
  { equipo: 'caja-norte-1', nro_caja: 2, local_id: 'loc-norte', nombre: 'Caja 2' },
]
async function estaPC(caja: typeof CAJAS[number]) {
  await db.execute(`UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, nro_caja = ?, cajas = ?, locales = ?, inicializado = 1 WHERE id = 1`,
    [caja.equipo, caja.local_id, caja.nro_caja, JSON.stringify(CAJAS), JSON.stringify(LOCALES)])
}
await estaPC(CAJAS[0])
// Multi-local: los disparadores de la sincronización sellan cada fila con su caja y su local (como en la app).
await instalarDisparadores(db as any)

usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
const DUENA = { nombre: 'Lucía Ferraro', dni: '20111222' }
const quien = (u: { id: number; nombre: string }) => useSessionStore.setState({ usuario: { ...u, rol: 'Admin', avatar: null } as any })
useAuthGlobalStore.setState({ usuario: { nombre: DUENA.nombre, dni: DUENA.dni, rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
quien({ id: 1, nombre: DUENA.nombre })

reloj(-75, 9)
// ── El negocio ──────────────────────────────────────────────────────────────
await useNegocioStore.getState().guardar({
  nombreNegocio: 'Almacén y Peluquería La Esquina', // 59: almacén con peluquería, y además OT y Presupuestos (todo menos lo de salón).
  ...conOrigenes({ ...convertirFunciones(null), rubroSecundario: 'belleza' }), avisoRubroVisto: true, direccion: 'Av. San Martín 1450, Rosario',
  telefono: '11 5555-0100', email: 'hola@laesquina.example.com', horario: { dias: [1, 2, 3, 4, 5, 6], desde: '09:00', hasta: '20:00' },
})

// ── Usuarios: Lucía (dueña) y Tomás (cajero). Sin contraseña: la base de demostración no deja
//    entrar con PIN (el modo capturas entra con el DNI, como después de confirmar el PIN). ──
const SIN_CLAVE = '!' // no es un hash: ninguna contraseña coincide
await master.execute(`INSERT INTO usuarios_master (nombre, password, rol, creado_en, dni, es_local) VALUES (?, ?, 'admin_master', ?, ?, 0)`, [DUENA.nombre, SIN_CLAVE, ahora(), DUENA.dni])
const rol = async (n: string) => (await db.select<{ id: number }[]>('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id
const empleado = (nombre: string, dni: string | null, r: number) =>
  id(`INSERT INTO empleados (nombre, dni, rol_id, password, activo, tipo_horario, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 1, 'fijo', ?, ?)`, [nombre, dni, r, SIN_CLAVE, ahora(), ahora()])
const CAJERO = { nombre: 'Tomás Benítez', dni: '35111222' }
const tomas = await empleado(CAJERO.nombre, CAJERO.dni, await rol('Cajero'))
await master.execute(`INSERT INTO usuarios_master (nombre, password, rol, creado_en, dni, es_local) VALUES (?, ?, 'cajero', ?, ?, 1)`, [CAJERO.nombre, SIN_CLAVE, ahora(), CAJERO.dni])
const carla = await empleado('Carla Medina', null, await rol('Encargado'))
const sofia = await empleado('Sofía Ibarra', null, await rol('Técnico'))
const valen = await empleado('Valentina Paz', null, await rol('Técnico'))
for (const e of [tomas, carla, sofia, valen]) for (let d = 1; d <= 6; d++)
  await db.execute(`INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable) VALUES (?, ?, ?, ?, 1)`, [e, d, e === valen ? '13:00' : '09:00', e === valen ? '20:00' : '17:00'])

// ── Productos: 5 categorías de mercadería (50) y una de servicios (10) ─────
const inv = useInventarioStore.getState()
const cat: Record<string, number> = {}
for (const c of ['Almacén', 'Bebidas', 'Fiambrería', 'Limpieza', 'Productos de peluquería', 'Servicios de peluquería']) {
  await inv.crearCategoria(c)
  cat[c] = (await db.select<{ id: number }[]>('SELECT id FROM categorias WHERE nombre = ?', [c]))[0].id
}
/** Código interno de Velora (prefijo 29, como «Generar código»: no es de ninguna marca). */
let corrida = 100
const ean = () => armarCodigoInterno(++corrida)
type Fila = [nombre: string, precio: number, costo: number, stock: number, minimo: number, kg?: boolean]
const MERCADERIA: Record<string, Fila[]> = {
  'Almacén': [
    ['Yerba mate 1 kg', 520000, 360000, 34, 10], ['Azúcar 1 kg', 135000, 92000, 40, 12], ['Arroz largo fino 1 kg', 168000, 115000, 28, 10],
    ['Fideos tirabuzón 500 g', 112000, 74000, 46, 12], ['Aceite de girasol 1,5 L', 365000, 268000, 6, 8], ['Harina 0000 1 kg', 98000, 64000, 30, 10],
    ['Dulce de leche 400 g', 245000, 168000, 18, 6], ['Galletitas de agua 300 g', 128000, 85000, 3, 8], ['Tomate triturado 520 g', 115000, 76000, 26, 8],
    ['Café molido 250 g', 610000, 430000, 12, 4],
  ],
  'Bebidas': [
    ['Agua mineral 2 L', 140000, 88000, 60, 12], ['Gaseosa cola 2,25 L', 390000, 270000, 36, 12], ['Gaseosa lima 1,5 L', 290000, 196000, 22, 8],
    ['Jugo de naranja 1 L', 230000, 150000, 16, 6], ['Cerveza rubia lata 473 ml', 210000, 140000, 72, 24], ['Vino tinto malbec 750 ml', 680000, 455000, 15, 6],
    ['Soda en sifón 2 L', 125000, 78000, 4, 10], ['Agua saborizada 1,5 L', 175000, 112000, 20, 8], ['Fernet 750 ml', 1350000, 990000, 9, 4],
    ['Leche entera 1 L', 145000, 101000, 30, 12],
  ],
  'Fiambrería': [
    ['Queso cremoso', 1190000, 820000, 8.4, 3, true], ['Jamón cocido', 1480000, 1020000, 5.2, 2, true], ['Salame milán', 1650000, 1150000, 1.1, 2, true],
    ['Mortadela', 790000, 540000, 4.6, 2, true], ['Queso de máquina', 1290000, 900000, 3.8, 2, true], ['Paleta cocida', 1090000, 760000, 6.1, 2, true],
    ['Queso rallado', 1890000, 1320000, 2.3, 1, true], ['Aceitunas verdes', 950000, 610000, 3.5, 1, true], ['Bondiola', 2290000, 1600000, 0.8, 1, true],
    ['Queso azul', 1750000, 1210000, 1.9, 1, true],
  ],
  'Limpieza': [
    ['Lavandina 1 L', 95000, 61000, 32, 10], ['Detergente 750 ml', 210000, 142000, 24, 8], ['Jabón en polvo 800 g', 395000, 275000, 14, 6],
    ['Suavizante 900 ml', 260000, 176000, 11, 6], ['Esponja doble uso', 65000, 38000, 50, 12], ['Papel higiénico x4', 310000, 214000, 2, 8],
    ['Rollo de cocina x3', 285000, 190000, 18, 6], ['Limpiador de pisos 900 ml', 180000, 119000, 20, 6], ['Bolsas de residuos x10', 120000, 74000, 26, 8],
    ['Desodorante de ambiente', 225000, 151000, 9, 4],
  ],
  'Productos de peluquería': [
    ['Shampoo nutritivo 400 ml', 690000, 450000, 14, 4], ['Acondicionador 400 ml', 690000, 450000, 12, 4], ['Máscara capilar 250 g', 980000, 640000, 7, 3],
    ['Tintura 7.1 rubio ceniza', 450000, 290000, 25, 8], ['Oxidante 20 vol. 900 ml', 520000, 330000, 6, 3], ['Serum reparador 60 ml', 1150000, 760000, 5, 2],
    ['Protector térmico 200 ml', 870000, 560000, 2, 3], ['Cepillo térmico', 1450000, 920000, 8, 2], ['Gel fijador 250 g', 380000, 240000, 16, 4],
    ['Ampolla de keratina', 320000, 205000, 30, 10],
  ],
}
const prod: Record<string, number> = {}
for (const [categoria, filas] of Object.entries(MERCADERIA)) for (const [nombre, precio, costo, stock, minimo, kg] of filas) {
  prod[nombre] = await inv.crearProducto({
    nombre, tipo: 'simple', descripcion: '', categoriaId: cat[categoria], precio, precioCosto: costo, monedaCosto: 'ARS', codigoSku: '',
    stock, stockMinimo: minimo, imagen: null, trazabilidad: 'ninguna', unidadMedida: kg ? 'kilogramo' : 'unidad', activo: true,
    codigos: kg ? [] : [{ codigo: ean(), tipo: 'unidad', unidadesPorPack: 1 } as any],
  }, [])
}

// Servicios (Agenda) y profesionales.
const base = { categoriaId: cat['Servicios de peluquería'], activo: true, color: 'azul', recursoId: null, recursoDesdeMin: null, recursoMin: null, senaTipo: 'no' as const, senaValor: 0, partes: [], insumos: [], profesionales: [] }
const serv: Record<string, number> = {}
for (const [nombre, precio, min, color, sena] of [
  ['Corte', 1400000, 30, 'azul', 0], ['Corte y brushing', 2100000, 60, 'azul', 0], ['Brushing', 1100000, 40, 'verde', 0],
  ['Color', 3600000, 90, 'terracota', 30], ['Mechas', 4800000, 120, 'terracota', 30], ['Alisado con keratina', 6500000, 150, 'violeta', 40],
  ['Manicura', 1200000, 45, 'rosa', 0], ['Esmaltado semipermanente', 1600000, 60, 'rosa', 0], ['Peinado para eventos', 2800000, 60, 'verde', 20],
  ['Tratamiento de hidratación', 1900000, 45, 'violeta', 0],
] as [string, number, number, string, number][]) {
  serv[nombre] = await guardarServicio({ ...base, nombre, precio, duracionMin: min, preparacionMin: 0, color, senaTipo: sena ? 'pct' : 'no', senaValor: sena,
    insumos: nombre === 'Color' ? [{ productoId: prod['Tintura 7.1 rubio ceniza'], cantidad: 1 }] : [] })
}
const s = serv
const descansos = [1, 2, 3, 4, 5, 6].map(d => ({ diaSemana: d, desde: '13:00', hasta: '13:30' }))
const todosLos = (ids: number[]) => ids.map(servicioId => ({ servicioId, comisionTipo: 'general' as const, comisionValor: 0 }))
await guardarProfesional(carla, 'Carla', { atiende: true, color: 'terracota', orden: 1, comisionPct: 40, locales: null, descansos,
  servicios: todosLos([s['Corte'], s['Corte y brushing'], s['Brushing'], s['Color'], s['Mechas'], s['Alisado con keratina'], s['Peinado para eventos'], s['Tratamiento de hidratación']]) })
await guardarProfesional(sofia, 'Sofía', { atiende: true, color: 'azul', orden: 2, comisionPct: 35, locales: null, descansos,
  servicios: todosLos([s['Corte'], s['Corte y brushing'], s['Brushing'], s['Color'], s['Tratamiento de hidratación']]) })
await guardarProfesional(valen, 'Valentina', { atiende: true, color: 'verde', orden: 3, comisionPct: 35, locales: null, descansos: [],
  servicios: todosLos([s['Manicura'], s['Esmaltado semipermanente'], s['Peinado para eventos']]) })

// Un paquete de sesiones.
await guardarPaquete({ nombre: 'Plan hidratación x4', lineas: [{ servicioId: s['Tratamiento de hidratación'], cantidad: 4 }], modoPrecio: 'pct', descuentoPct: 15, precioFijo: 0,
  formaPago: 'todo', venceMeses: 4, frecuenciaSemanas: 2, reglaFalta: 'descontar', compartible: false, alVencer: 'perder', locales: null, activo: true } as any)
const paquete = (await listarPaquetes())[0]

// Lista de precios mayorista.
await useListasPrecio.getState().guardarLista({ id: null, nombre: 'Mayorista', ajustePct: -12, activa: true } as any).catch(e => console.log('  (lista de precios:', e.message, ')'))

// ── 40 clientas y clientes ─────────────────────────────────────────────────
const NOMBRES = [
  'Ana Belén Ríos', 'Marina Costa', 'Julieta Ferrer', 'Paula Andrade', 'Florencia Vidal', 'Camila Soria', 'Rocío Molina', 'Agustina Peralta',
  'Daniela Ojeda', 'Victoria Luján', 'Natalia Quiroga', 'Micaela Bravo', 'Lorena Aguirre', 'Silvina Funes', 'Carolina Prieto', 'Gabriela Toledo',
  'Mariela Acosta', 'Celeste Navarro', 'Brenda Ledesma', 'Jimena Rosales', 'Laura Godoy', 'Malena Ibáñez', 'Romina Salas', 'Antonella Vera',
  'Bianca Cabrera', 'Josefina Paz', 'Eugenia Ponce', 'Delfina Sosa', 'Martina Arce', 'Sabrina Luna',
  'Diego Correa', 'Martín Lagos', 'Esteban Villalba', 'Nicolás Barrios', 'Pablo Gauna', 'Federico Mansilla', 'Hernán Cejas', 'Joaquín Robledo',
  'Ricardo Olmos', 'Almacén Don Pedro SRL',
]
const cliente: number[] = []
for (const [i, nombre] of NOMBRES.entries()) {
  reloj(-75 + Math.floor(i / 2), 10)
  const empresa = nombre.endsWith('SRL')
  const cuit = empresa ? conDigito('3012345678') : null
  const [d, m] = [entre(1, 28), entre(1, 12)]
  cliente.push(await id(`INSERT INTO clientes (nombre, telefono, email, direccion, categoria, notas, creado_en, actualizado_en, documento, tipo_doc, condicion_iva, fecha_nacimiento, acepta_avisos)
    VALUES (?, ?, ?, ?, 'General', '', ?, ?, ?, ?, ?, ?, 1)`, [
    nombre, `1155550${String(i + 101).slice(-3)}`, empresa ? 'compras@donpedro.example.com' : `${nombre.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}${i}@example.com`,
    empresa ? 'Mitre 455, Rosario' : '', ahora(), ahora(), cuit, empresa ? 80 : null, empresa ? 1 : 5,
    empresa ? null : `${entre(1970, 2004)}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`]))
}
const clientas = cliente.slice(0, 30)
/** CUIT de prueba: 11 dígitos con el verificador correcto. */
function conDigito(base: string): string {
  for (const pre of ['', '2', '3']) {
    const b = (pre + base).slice(0, 10)
    for (let v = 0; v <= 9; v++) if (cuitValido(b + v)) return b + v
  }
  return base
}

// ── Premios de fidelidad (desde el principio, así las clientas juntan sellos) ──
const comun = { premioProductoId: null, estado: 'activo' as const, locales: null, venceMeses: null, contarHistorial: false, mostrarTicket: true, avisar: true }
await guardarPrograma(null, { ...comun, nombre: 'Corte 7.º gratis', tipo: 'sellos', servicioId: s['Corte'], config: { ...CONFIG_FABRICA.sellos, sellos: 6 },
  comisionModo: 'mitad', comisionValor: 0, acumulable: false } as DatosPrograma, DUENA.nombre)
await guardarPrograma(null, { ...comun, nombre: 'Cumpleaños: 20 % de regalo', tipo: 'cumple', servicioId: null, config: { ...CONFIG_FABRICA.cumple },
  comisionModo: 'completa', comisionValor: 0, acumulable: false } as DatosPrograma, DUENA.nombre)

// ── Proveedores ─────────────────────────────────────────────────────────────
const prov = useProveedoresStore.getState()
for (const [nombre, rubro, tel] of [['Distribuidora del Sur', 'Almacén y bebidas', '1155550201'], ['Lácteos y Fiambres Santa Rosa', 'Fiambrería', '1155550202'],
  ['Cosmética Capilar Norte', 'Peluquería', '1155550203']] as const)
  await prov.crearProveedor({ nombre, rubro, contacto: 'Ventas', telefono: tel, email: `ventas@${nombre.split(' ')[0].toLowerCase()}.example.com`, direccion: '', notas: '', activo: true, plazoPagoDias: 30 } as any)
const proveedores = await db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM proveedores ORDER BY id')

// ── Ventas de los últimos 2 meses, en los dos locales, con su caja de cada día ──
await useInventarioStore.getState().cargarProductos()
const P = (i: number) => useInventarioStore.getState().productos.find(p => p.id === i)!
const pos = () => usePosStore.getState()
const almacen = Object.entries(MERCADERIA).filter(([c]) => c !== 'Productos de peluquería').flatMap(([, f]) => f)
const cuentaCaja = async () => (await listarCuentas()).find(c => c.tipo === 'efectivo')?.id ?? null
const sellos = new Map<number, number>() // cortes por clienta (para dejar tarjetas a medio completar)
// Una clienta con la tarjeta de sellos completa (le toca el corte gratis) y otras a 1 de completarla.
const OBJETIVOS = [{ c: 3, n: 6 }, { c: 7, n: 5 }, { c: 12, n: 5 }, { c: 18, n: 5 }]
async function corte(c: number) {
  sellos.set(c, (sellos.get(c) ?? 0) + 1)
  pos().setEmpleadoPOS({ id: carla, nombre: 'Carla' })
  await pos().setCliente({ id: c, nombre: NOMBRES[cliente.indexOf(c)] })
  await pos().agregarProducto(s['Corte'], 'servicio')
  pos().setFormaPago('efectivo')
  await pos().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: pos().calcularACobrar() }] })
  pos().setEmpleadoPOS(null)
}

async function ventaAlmacen(conCliente = false) {
  const n = entre(1, 4)
  for (let i = 0; i < n; i++) {
    const [nombre, , , , , kg] = uno(almacen)
    const p = P(prod[nombre])
    if (kg) pos().sumarProducto(p, Number((0.2 + azar() * 0.6).toFixed(3)))
    else await pos().agregarProducto(p.id, 'simple')
  }
  await new Promise(r => setTimeout(r, 0))
  if (conCliente) await pos().setCliente({ id: uno(cliente.slice(0, -1)), nombre: '' })
  const forma = uno(['efectivo', 'efectivo', 'efectivo', 'tarjeta', 'qr', 'transferencia'] as const)
  pos().setFormaPago(forma)
  await pos().confirmarVenta({ pagos: [{ forma, monto: pos().calcularACobrar() }] })
}
async function ventaPeluqueria() {
  const clienta = uno(clientas.filter((_, i) => !OBJETIVOS.some(o => o.c === i)))
  const servicio = uno(['Corte', 'Corte', 'Corte', 'Corte y brushing', 'Brushing', 'Color', 'Manicura', 'Esmaltado semipermanente', 'Mechas'])
  if (servicio === 'Corte' && (sellos.get(clienta) ?? 0) >= 5) return // solo las elegidas completan la tarjeta
  if (servicio === 'Corte') sellos.set(clienta, (sellos.get(clienta) ?? 0) + 1)
  const prof = servicio.includes('anicura') || servicio.includes('smaltado') ? { id: valen, nombre: 'Valentina' } : uno([{ id: carla, nombre: 'Carla' }, { id: sofia, nombre: 'Sofía' }])
  pos().setEmpleadoPOS(prof)
  // Como en la peluquería: el turno de la agenda (media hora antes) y se cobra desde el punto de venta.
  let turno: Awaited<ReturnType<typeof cargarTurno>> = null
  try {
    const inicio = new DateReal((fijo ?? DateReal.now()) - 3 * 3600000 - 30 * 60000).toISOString().slice(0, 16) + ':00'
    turno = await cargarTurno(await crearTurno({ clienteId: clienta, servicioIds: [s[servicio]], empleadoId: prof.id, inicio }))
  } catch { turno = null }
  if (turno) await pos().cargarTurno(turno)
  else {
    await pos().setCliente({ id: clienta, nombre: NOMBRES[cliente.indexOf(clienta)] })
    await pos().agregarProducto(s[servicio], 'servicio')
  }
  if (azar() < 0.25) await pos().agregarProducto(prod[uno(MERCADERIA['Productos de peluquería'])[0]], 'simple')
  await new Promise(r => setTimeout(r, 0))
  const forma = uno(['efectivo', 'tarjeta', 'qr', 'transferencia'] as const)
  pos().setFormaPago(forma)
  await pos().confirmarVenta({ pagos: [{ forma, monto: pos().calcularACobrar() }] })
  pos().setEmpleadoPOS(null)
}
async function dia(d: number, caja: typeof CAJAS[number], cerrar: boolean) {
  await estaPC(caja)
  reloj(d, 9, entre(0, 20))
  quien(caja.nro_caja === 1 ? { id: tomas, nombre: CAJERO.nombre } : { id: 1, nombre: DUENA.nombre })
  await abrirCaja(caja.nro_caja === 1 ? 2000000 : 1500000)
  const ventas = caja.nro_caja === 1 ? entre(6, 11) : entre(3, 6)
  for (let v = 0; v < ventas; v++) {
    reloj(d, 9 + Math.floor((v * 10) / ventas), entre(5, 55))
    const falta = caja.nro_caja === 1 && d >= -50 ? OBJETIVOS.find(o => (sellos.get(clientas[o.c]) ?? 0) < o.n) : undefined
    if (falta && v === 1) await corte(clientas[falta.c])
    else if (caja.nro_caja === 1 && azar() < 0.45) await ventaPeluqueria()
    else await ventaAlmacen(azar() < 0.2)
  }
  if (azar() < 0.35) {
    reloj(d, 15, 10)
    await useCajaStore.getState().agregarGasto({ monto: uno([450000, 820000, 1250000, 300000]), categoria: uno(['Insumos', 'Transporte', 'Mantenimiento', 'Servicios']), descripcion: uno(['Bolsas y rollos', 'Flete', 'Arreglo de la heladera', 'Internet']), comprobante: '', cuentaId: null } as any)
  }
  if (!cerrar) return
  reloj(d, 20, 15)
  await useCajaStore.getState().cargarCajaHoy()
  const resumen = useCajaStore.getState().resumenHoy!
  const esperado = esperadoDelDia(resumen, await aperturaDelDia(), await cuentaCaja())
  const falta = azar() < 0.15 ? -entre(1, 5) * 10000 : 0
  const conteo = { efectivo: esperado.efectivo + falta, transferencia: esperado.transferencia, tarjeta: esperado.tarjeta, mercadopago: esperado.mercadopago, billetes: null }
  await registrarCierre({ resumen, esperado, conteo, motivo: falta ? 'Faltó cambio' : null, notas: null, fondoManana: Math.min(conteo.efectivo, 2000000), retiroDestino: 'dueno' })
}
/** Lo que llega de los proveedores cada lunes: repone hasta el triple del mínimo. */
async function reponer(d: number) {
  reloj(d, 8, 30)
  await useInventarioStore.getState().cargarProductos()
  for (const p of useInventarioStore.getState().productos.filter(x => x.tipo === 'simple')) {
    const meta = Math.max(p.stockMinimo * 3, p.unidadMedida === 'kilogramo' ? 6 : 24)
    if (p.stock < meta) await useInventarioStore.getState().ajustarStock(p.id, Number((meta - p.stock).toFixed(3)), 'entrada', 'Mercadería del proveedor')
  }
}
for (let d = -60; d < 0; d++) {
  if (diaSemana(d) === 0) continue // domingo cerrado
  if (diaSemana(d) === 1 || d === -60) await reponer(d)
  await dia(d, CAJAS[1], true)
  await dia(d, CAJAS[0], true)
}
await estaPC(CAJAS[0])

// Hoy: la caja del Local Centro abierta, con cobros y gastos (sin cerrar).
// Hoy: desde las 9 (o la medianoche UTC, que es el cambio de día de la Caja) hasta hace 5 minutos.
const desdeHoy = Math.max(Date.UTC(HOY.getUTCFullYear(), HOY.getUTCMonth(), HOY.getUTCDate()) + 60000, Date.UTC(HOY_AR.getUTCFullYear(), HOY_AR.getUTCMonth(), HOY_AR.getUTCDate(), 12))
const minutosHoy = Math.max(12, Math.floor((HOY.getTime() - desdeHoy) / 60000) - 5)
const horaHoy = (frac: number) => { const m = Math.floor(minutosHoy * frac); fijo = HOY.getTime() - (minutosHoy - m) * 60000 - 5 * 60000 }
horaHoy(0)
quien({ id: tomas, nombre: CAJERO.nombre })
await abrirCaja(2000000)
for (let v = 0; v < 9; v++) { horaHoy((v + 1) / 11); if (v % 3 === 1) await ventaPeluqueria(); else await ventaAlmacen(v === 4) }
horaHoy(0.5)
await useCajaStore.getState().agregarGasto({ monto: 380000, categoria: 'Insumos', descripcion: 'Bolsas de papel y rollos de ticket', comprobante: '', cuentaId: null } as any)
await useCajaStore.getState().agregarCobro({ monto: 1500000, formaPago: 'efectivo', concepto: 'Seña de pedido de fiambres' } as any)
horaHoy(0.8)
await useCajaStore.getState().agregarGasto({ monto: 1250000, categoria: 'Transporte', descripcion: 'Flete de Distribuidora del Sur', comprobante: '', cuentaId: null } as any)

pos().setEmpleadoPOS(null)

// El paquete, vendido a una clienta hace 3 semanas.
reloj(-21, 11)
quien({ id: tomas, nombre: CAJERO.nombre })
if (!(await aperturaDelDia())) await abrirCaja(2000000)
await pos().setCliente({ id: clientas[5], nombre: NOMBRES[5] })
await pos().agregarProducto(paquete.productoId, 'paquete')
pos().setFormaPago('tarjeta')
await pos().confirmarVenta({ pagos: [{ forma: 'tarjeta', monto: pos().calcularACobrar() }] })

// ── Turnos de la semana (lunes a sábado), con señas ────────────────────────
quien({ id: 1, nombre: DUENA.nombre })
const lunes = -((diaSemana(0) + 6) % 7)
const agenda: [number, number, string, number, string][] = [ // [día de la semana 0=lunes, profesional, servicio, clienta, hora]
  [0, carla, 'Color', 1, '09:30'], [0, sofia, 'Corte', 2, '10:00'], [0, valen, 'Manicura', 3, '14:00'], [0, carla, 'Corte y brushing', 4, '15:00'],
  [1, carla, 'Mechas', 6, '09:00'], [1, sofia, 'Brushing', 8, '11:00'], [1, valen, 'Esmaltado semipermanente', 9, '16:00'],
  [2, carla, 'Alisado con keratina', 10, '10:00'], [2, sofia, 'Corte', 11, '12:00'], [2, valen, 'Peinado para eventos', 13, '18:00'],
  [3, sofia, 'Color', 14, '09:30'], [3, carla, 'Corte', 15, '14:30'], [3, valen, 'Manicura', 16, '15:00'],
  [4, carla, 'Corte y brushing', 17, '10:00'], [4, sofia, 'Tratamiento de hidratación', 5, '11:00'], [4, valen, 'Esmaltado semipermanente', 19, '17:00'],
  [5, carla, 'Color', 20, '09:00'], [5, sofia, 'Corte', 21, '10:30'], [5, carla, 'Peinado para eventos', 22, '12:00'],
]
for (const [dd, prof, servicio, c, hora] of agenda) {
  const d = lunes + dd
  reloj(Math.min(d, 0) - 2, 12)
  const t = await crearTurno({ clienteId: clientas[c], servicioIds: [s[servicio]], empleadoId: prof, inicio: `${diaIso(d)}T${hora}:00` })
  const turno = (await cargarTurno(t))!
  if (['Color', 'Mechas', 'Alisado con keratina', 'Peinado para eventos'].includes(servicio)) {
    const monto = Math.round(turno.precio * 0.3 / 100) * 100
    const sena = await crearSena(turno, monto, c % 2 ? 'transferencia' : 'link')
    if (c % 3 !== 0) await pagarSena(sena, turno, { forma: c % 2 ? 'transferencia' : 'link', mp: c % 2 ? null : { paymentId: `demo-${t}`, verificado: true } })
  }
  if (d < 0) await cambiarEstado((await cargarTurno(t))!, 'cobrado').catch(e => console.log('  (turno:', e.message, ')'))
}

// ── OT y presupuestos en distintos estados ─────────────────────────────────
const ot = useOTStore.getState()
const pres = usePresupuestosStore.getState()
const otDe = async (dias: number, c: number, producto: string, descripcion: string, precio: number) => {
  reloj(dias, 11)
  return ot.crearOT({ clienteId: cliente[c], empleadoId: carla, productoId: prod[producto], tipoItem: 'simple', productoNombre: producto, descripcion, precio,
    descuento: 0, tipoDescuento: 'porcentaje', garantiaDias: 0, esRecurrente: false, frecuencia: null, proximaFecha: null, etiquetaIds: [], fechaEntrega: diaIso(dias + 3) })
}
const ots = [
  await otDe(-12, 39, 'Queso cremoso', 'Picada para 30 personas: cortar y armar en bandejas', 9800000),
  await otDe(-6, 31, 'Jamón cocido', 'Sándwiches de miga x 48 (jamón y queso)', 5200000),
  await otDe(-3, 25, 'Cepillo térmico', 'Cambio de cepillo en garantía: avisar cuando llegue', 0),
  await otDe(-1, 34, 'Vino tinto malbec 750 ml', 'Caja navideña: 6 vinos con moño', 4100000),
  await otDe(0, 12, 'Queso de máquina', 'Fetas finas, 2 kg para el sábado', 2580000),
]
reloj(-1, 18)
await ot.cambiarEstado(ots[0], 'en_proceso'); await ot.cambiarEstado(ots[0], 'finalizado'); await ot.cambiarEstado(ots[0], 'entregado')
await ot.cambiarEstado(ots[1], 'en_proceso'); await ot.cambiarEstado(ots[1], 'finalizado')
await ot.cambiarEstado(ots[3], 'en_proceso')
const item = (n: string, cant: number) => ({ productoId: prod[n], tipoItem: 'simple' as const, nombre: n, cantidad: cant, precioUnitario: P(prod[n]).precio, descuentoItem: 0 })
const presupuesto = async (dias: number, c: number, descripcion: string, items: ReturnType<typeof item>[]) => {
  reloj(dias, 12)
  return pres.crearPresupuesto({ clienteId: cliente[c], descripcion, vigenciaDias: 7, descuento: 5, tipoDescuento: 'porcentaje', items })
}
const p1 = await presupuesto(-9, 39, 'Reposición mensual del almacén', [item('Yerba mate 1 kg', 12), item('Azúcar 1 kg', 20), item('Aceite de girasol 1,5 L', 12)])
const p2 = await presupuesto(-4, 33, 'Bebidas para el cumpleaños', [item('Gaseosa cola 2,25 L', 10), item('Cerveza rubia lata 473 ml', 24), item('Agua mineral 2 L', 6)])
const p3 = await presupuesto(-2, 29, 'Productos de limpieza para la oficina', [item('Lavandina 1 L', 6), item('Detergente 750 ml', 4), item('Papel higiénico x4', 6)])
await presupuesto(0, 36, 'Fiambres para evento', [item('Jamón cocido', 2), item('Queso de máquina', 2), item('Salame milán', 1)])
reloj(-1, 17)
await pres.cambiarEstado(p1, 'enviado'); await pres.cambiarEstado(p1, 'aprobado')
await pres.cambiarEstado(p2, 'enviado')
await pres.cambiarEstado(p3, 'enviado'); await pres.cambiarEstado(p3, 'rechazado', 'Precio muy alto')

// ── Una orden de compra enviada y su recepción pendiente (a medio escanear) ──
reloj(-2, 10)
const distri = proveedores[0].id
await prov.crearOrden(distri, [
  { productoId: prod['Aceite de girasol 1,5 L'], cantidad: 24, precioCosto: 268000 }, { productoId: prod['Galletitas de agua 300 g'], cantidad: 36, precioCosto: 85000 },
  { productoId: prod['Soda en sifón 2 L'], cantidad: 24, precioCosto: 78000 }, { productoId: prod['Papel higiénico x4'], cantidad: 20, precioCosto: 214000 },
  { productoId: prod['Yerba mate 1 kg'], cantidad: 20, precioCosto: 360000 },
] as any, 'Entrega martes a la mañana')
const orden = (await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM ordenes_compra'))[0].id
await useProveedoresStore.getState().actualizarEstadoOrden(orden, 'enviada')
reloj(0, 10, 5)
quien({ id: tomas, nombre: CAJERO.nombre })
await useRecepcionStore.getState().abrir({ ordenId: orden })
await useInventarioStore.getState().cargarProductos()
await useRecepcionStore.getState().sumar(P(prod['Aceite de girasol 1,5 L']), 24)
await useRecepcionStore.getState().sumar(P(prod['Galletitas de agua 300 g']), 30)
await useRecepcionStore.getState().sumar(P(prod['Yerba mate 1 kg']), 20)
quien({ id: 1, nombre: DUENA.nombre })

// ── Almacén Don Pedro (empresa con CUIT): dos compras, una con factura y otra (ayer) con ticket ──
const donPedro = cliente[cliente.length - 1]
const comprasDonPedro: number[] = []
for (const d of [-6, -1]) {
  reloj(d, 11, 40)
  quien({ id: tomas, nombre: CAJERO.nombre })
  await pos().setCliente({ id: donPedro, nombre: 'Almacén Don Pedro SRL' })
  for (const [n, c] of [['Yerba mate 1 kg', 6], ['Azúcar 1 kg', 10], ['Aceite de girasol 1,5 L', 6], ['Lavandina 1 L', 12]] as [string, number][]) {
    await pos().agregarProducto(prod[n], 'simple'); pos().actualizarCantidad(prod[n], c)
  }
  pos().setFormaPago('transferencia')
  const v = await pos().confirmarVenta({ pagos: [{ forma: 'transferencia', monto: pos().calcularACobrar() }] })
  comprasDonPedro.push(v!.id)
}
quien({ id: 1, nombre: DUENA.nombre })

// ── ARCA conectado (contra el simulador): facturas C y una nota de crédito ──
reloj(-20, 9)
await guardarFiscal({ cuit: '20123456786', razonSocial: 'Ferraro Lucía', fantasia: 'Almacén y Peluquería La Esquina', condicion: 'mono', iibb: '20123456786', inicioActividades: '2019-03-01', domicilio: 'Av. San Martín 1450, Rosario' })
await guardarConexion({ ...CONEXION_VACIA, entorno: 'homologacion', ptoVta: 3, conectado: true, certVence: Math.floor(Date.UTC(HOY.getUTCFullYear() + 2, 2, 1) / 1000) })
await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'arca', cuando: 'preguntar' })
await tomarPuntoVenta(3, 'la Caja 1')
const paraFacturar = await db.select<{ id: number; fecha: string }[]>(
  `SELECT id, fecha FROM ventas_pos WHERE dispositivo_uid = 'caja-centro-1' AND fecha >= ? AND COALESCE(cliente_id, 0) <> ? ORDER BY fecha DESC LIMIT 12`, [`${diaIso(-10)}T00:00:00`, donPedro])
let primera: { id: number; venta: number } | null = null
for (const v of paraFacturar.slice(1).reverse()) {
  fijo = DateReal.parse(v.fecha) + 60000
  const f = await facturarVenta(v.id, 11)
  if (!primera && f.estado === 'autorizado') primera = { id: f.id, venta: v.id }
}
// La compra de Don Pedro de hace 6 días, con factura a su CUIT (la de ayer quedó con ticket).
fijo = DateReal.parse((await db.select<{ fecha: string }[]>('SELECT fecha FROM ventas_pos WHERE id = ?', [comprasDonPedro[0]]))[0].fecha) + 60000
await facturarVenta(comprasDonPedro[0], 11, { docTipo: 80, docNro: conDigito('3012345678'), condicionIva: 1, nombre: 'Almacén Don Pedro SRL', domicilio: 'Mitre 455, Rosario' })
// La nota de crédito: una devolución parcial de la primera factura.
if (primera) {
  const [it] = await db.select<{ producto_id: number; nombre: string; precio_unitario: number; subtotal: number; cantidad: number }[]>('SELECT producto_id, nombre, precio_unitario, subtotal, cantidad FROM items_venta_pos WHERE venta_id = ? ORDER BY id LIMIT 1', [primera.venta])
  reloj(-2, 16)
  const dev = await id(`INSERT INTO devoluciones (numero, tipo, venta_pos_id, motivo, observacion, total_devuelto, procesado_por, fecha, creado_en, dispositivo_uid, local_id)
    VALUES (1, 'venta', ?, 'Producto fallado', '', ?, ?, ?, ?, 'caja-centro-1', 'loc-centro')`, [primera.venta, it.precio_unitario, DUENA.nombre, ahora(), ahora()])
  await db.execute(`INSERT INTO items_devolucion (devolucion_id, producto_id, nombre, cantidad_original, cantidad_devuelta, precio_unitario, subtotal_devuelto, dispositivo_uid, local_id)
    VALUES (?, ?, ?, ?, 1, ?, ?, 'caja-centro-1', 'loc-centro')`, [dev, it.producto_id, it.nombre, it.cantidad, it.precio_unitario, it.precio_unitario])
  await notaDeCreditoDeDevolucion(primera.venta, dev, it.precio_unitario)
}

// ── Mercado Pago "conectado" (simulado: el modo capturas responde por Mercado Pago) ──
await db.execute(`INSERT INTO configuracion (clave, valor) VALUES ('mp_cuenta', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [JSON.stringify({
  conectada: true, nickname: 'LAESQUINA.DEMO', email: 'cobros@laesquina.example.com', alias: 'la.esquina.demo', conectadoEn: `${diaIso(-70)}T12:00:00.000Z`, sucursal: true, titular: 'Lucía Ferraro',
})])
await db.execute(`INSERT INTO configuracion (clave, valor) VALUES ('mp_direccion', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
  [JSON.stringify({ calle: 'Av. San Martín', numero: '1450', localidad: 'Rosario', provincia: 'Santa Fe' })])

// ── El stock de hoy: el recuento de la mañana (con algunos productos por debajo del mínimo) ──
reloj(0, 8, 0)
await useInventarioStore.getState().cargarProductos()
for (const filas of Object.values(MERCADERIA)) for (const [nombre, , , stock] of filas)
  await useInventarioStore.getState().ajustarStock(prod[nombre], stock, 'ajuste', 'Recuento')

// ── Ventas en espera (hoy) ─────────────────────────────────────────────────
horaHoy(0.9)
quien({ id: tomas, nombre: CAJERO.nombre })
for (const [nombre, productos] of [['Señora de saco rojo', ['Yerba mate 1 kg', 'Dulce de leche 400 g', 'Leche entera 1 L']], [null, ['Gaseosa cola 2,25 L', 'Fernet 750 ml']]] as [string | null, string[]][]) {
  for (const n of productos) await pos().agregarProducto(prod[n], 'simple')
  await dejarEnEspera(CAJERO.nombre, nombre)
}

// ── Fidelidad: estados de cada clienta ─────────────────────────────────────
relojReal()
await recalcularMetricas(null)
// Como recién sincronizada: nada pendiente de subir.
await db.execute('DELETE FROM _sync_salida')
const n = async (t: string) => (await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${t}`))[0].n
console.log(`Base de demostración lista en ${carpeta}`)
console.log(`  productos ${await n('productos')} · clientes ${await n('clientes')} · ventas ${await n('ventas_pos')} · turnos ${await n('citas')} · cierres ${await n('cierres_caja')} · comprobantes ARCA ${await n('comprobantes_arca')}`)
db.cerrar(); master.cerrar()
