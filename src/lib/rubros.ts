// Rubros y módulos (59): el dueño elige qué negocio tiene y Velora prende las funciones de ese rubro.
// Todo el modelo está acá, como datos, y este archivo es PURO (lo usan las pruebas): los 19 módulos,
// los 12 rubros en 5 familias, qué necesita cada módulo y las cuentas (sumar, sacar, cambiar de rubro).
// Para preguntar si algo está prendido en este negocio: moduloPrendido (lib/modulos.ts).
// Textos e íconos: RubroElegir, ConfigTuNegocio y ConfigMasFunciones (docs/diseno).

export type ModuloId =
  | 'stock' | 'prov' | 'cod' | 'peso' | 'listas' | 'var' | 'pres' | 'ot' | 'agenda' | 'reservas'
  | 'salon' | 'carta' | 'comandas' | 'pdvg' | 'delivery' | 'tienda' | 'mayor' | 'fide' | 'doble'
export type RubroId =
  | 'almacen' | 'frescos' | 'panaderia' | 'resto' | 'bar' | 'roti' | 'ropa' | 'muchos' | 'distri' | 'belleza' | 'consult' | 'taller'
/** ali = alimentos, gas = gastronomía, com = comercio, ser = servicios con turnos, tal = talleres. */
export type FamiliaId = 'ali' | 'gas' | 'com' | 'ser' | 'tal'
export type GrupoModulo = 'vender' | 'stock' | 'gastronomia' | 'turnos' | 'online'
/** De dónde vino un módulo prendido: el rubro principal, el secundario, o lo sumó el dueño. */
export type OrigenModulo = 'principal' | 'secundario' | 'vos'

export interface EstadoModulo { prendido: boolean; origen: OrigenModulo }
export type Modulos = Partial<Record<ModuloId, EstadoModulo>>

/** Lo que se guarda del negocio: sus rubros y sus módulos. */
export interface RubrosDelNegocio { rubro: RubroId; rubroSecundario: RubroId | null; modulos: Modulos }

// ── Los módulos ──────────────────────────────────────────────────────────────

/** Siempre prendido, en todos los rubros y sin opción de sacarlo. */
export const BASE = [
  'vender y caja', 'cobros con Mercado Pago y transferencias', 'facturación ARCA', 'clientes',
  'devoluciones y notas de crédito', 'equipo', 'reportes',
] as const

export interface Modulo {
  id: ModuloId
  nombre: string
  /** Para las listas largas y los avisos ("Comandas"). */
  corto: string
  ayuda: string
  grupo: GrupoModulo
  /** El dibujo (path de 24×24). */
  icono: string
  /** false: todavía no tiene pantallas ("Próximamente"). */
  disponible: boolean
  /** Para el buscador de Más funciones. */
  palabras: string
}

const m = (id: ModuloId, nombre: string, grupo: GrupoModulo, ayuda: string, icono: string, palabras: string, extra: Partial<Modulo> = {}): Modulo =>
  ({ id, nombre, corto: nombre, ayuda, grupo, icono, disponible: true, palabras, ...extra })

export const MODULOS: Modulo[] = [
  m('listas', 'Listas de precios y promos', 'vender', 'Precios para público y mayoristas, aumentos por porcentaje y promos.', 'M20 12l-8 8-9-9V3h8zM7.5 7.5h.01',
    'precio aumento porcentaje promocion 2x1 descuento', { corto: 'Listas de precios' }),
  m('pres', 'Presupuestos', 'vender', 'Presupuestos y pedidos por encargo que pasan a venta, remito o recibo.', 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM9 13h6M9 17h4',
    'presupuesto cotizacion encargo remito recibo'),
  m('fide', 'Fidelización', 'vender', 'Sellos y puntos para que vuelvan, y avisos por WhatsApp a los que no vienen.', 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z',
    'fidelidad premios sellos puntos niveles cumpleaños'),
  m('doble', 'Doble pantalla', 'vender', 'Un segundo monitor para que el cliente vea lo que compra, o para tus promos.', 'M2 5h9v7H2zM13 5h9v7h-9zM6 16h4M16 16h4',
    'segundo monitor pantalla del cliente videos qr'),

  m('stock', 'Stock', 'stock', 'Sabés cuánto te queda de cada producto y te avisa antes de que se termine.', 'M20 7l-8-4-8 4 8 4zM4 7v10l8 4 8-4V7M12 11v10',
    'inventario productos minimo lotes vencimientos conjuntos'),
  m('prov', 'Proveedores y compras', 'stock', 'Le pedís a tus proveedores y controlás lo que llega contra lo que pediste.', 'M3 21h18M5 21V8l7-5 7 5v13M10 21v-6h4v6',
    'orden de compra recepcion mercaderia pedido'),
  m('cod', 'Códigos de barras y etiquetas', 'stock', 'Vendés y cargás con el lector, e imprimís etiquetas con precio.', 'M4 5v14M8 5v14M11 5v14M15 5v14M18 5v14M21 5v14',
    'lector escaner ean etiqueta', { corto: 'Códigos de barras' }),
  m('peso', 'Venta por peso', 'stock', 'Vendés por kilo y leés las etiquetas que imprime la balanza.', 'M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0zM8 21h8',
    'balanza kilo kg gramos plu'),
  // 59: Velora todavía no tiene variantes de producto (no hay talle ni color en la base).
  m('var', 'Variantes', 'stock', 'Un producto en varios talles, colores o sabores, cada uno con su stock.', 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
    'talle color sabor curva', { disponible: false }),

  m('salon', 'Salón y mesas', 'gastronomia', 'El plano de tu salón con las mesas, los mozos y la cuenta dividida.', 'M3 10h18M6 10v9M18 10v9M8 6h8',
    'mesas plano mozo restaurante patio'),
  m('carta', 'Carta QR', 'gastronomia', 'Tu carta en el celular: piden desde la mesa escaneando el QR.', 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3z',
    'menu online platos qr mesa'),
  m('comandas', 'Comandas y estaciones', 'gastronomia', 'Cada pedido sale por cocina o barra, con su cronómetro.', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
    'cocina barra impresora cronometro', { corto: 'Comandas' }),
  m('pdvg', 'Punto de venta gastronómico', 'gastronomia', 'Pantalla táctil para pedidos de mesa, de mostrador o por teléfono.', 'M3 4h18v12H3zM8 20h8M12 16v4',
    'tactil mostrador telefono', { disponible: false }),

  m('agenda', 'Agenda y turnos', 'turnos', 'Turnos por profesional, servicios, señas, paquetes y comisiones.', 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4',
    'turno profesional servicio seña paquete sesiones'),
  m('ot', 'Órdenes de trabajo', 'turnos', 'Seguís cada trabajo desde que entra hasta que lo entregás, con su garantía.', 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.8-.4-.4-2.8z',
    'reparacion taller garantia tecnico'),

  m('reservas', 'Reservas online', 'online', 'Tus clientes reservan solos desde tu página, a cualquier hora.', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
    'pagina turnos internet'),
  m('tienda', 'Tienda online', 'online', 'Tu catálogo en internet con el stock real: te compran y pagan online.', 'M5 8h14l-1 13H6zM9 8a3 3 0 0 1 6 0',
    'catalogo web pedidos carrito whatsapp'),
  m('delivery', 'Delivery online', 'online', 'Te piden por la web con envío o retiro, y seguís cada pedido.', 'M3 7h11v8H3zM14 10h4l3 3v2h-7M5 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    'envio reparto retiro', { disponible: false }),
  m('mayor', 'Mayorista', 'online', 'Catálogo con clave para mayoristas, con mínimo de compra e IVA.', 'M3 7h13v10H3zM16 10h4l1 3v4h-5M5 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    'catalogo mayorista cuit clave'),
]

export const GRUPOS_MODULOS: { id: GrupoModulo; titulo: string }[] = [
  { id: 'vender', titulo: 'Vender' },
  { id: 'stock', titulo: 'Stock' },
  { id: 'gastronomia', titulo: 'Gastronomía' },
  { id: 'turnos', titulo: 'Turnos y trabajos' },
  { id: 'online', titulo: 'Online' },
]

const POR_ID = new Map(MODULOS.map(x => [x.id, x]))
export const moduloPorId = (id: ModuloId): Modulo => POR_ID.get(id)!
export const esModulo = (id: string): id is ModuloId => POR_ID.has(id as ModuloId)
export const esDisponible = (id: ModuloId) => moduloPorId(id).disponible

/** Qué necesita cada módulo para andar: se suman y se sacan juntos, en cadena. */
export const NECESITA: Partial<Record<ModuloId, ModuloId[]>> = {
  carta: ['salon', 'comandas'], delivery: ['comandas'], tienda: ['stock'], mayor: ['tienda'], reservas: ['agenda'],
}

// ── Los rubros ───────────────────────────────────────────────────────────────

export interface Rubro {
  id: RubroId
  nombre: string
  /** Los negocios de ejemplo de la tarjeta. */
  nichos: string
  familia: FamiliaId
  icono: string
  prendidos: ModuloId[]
  sugeridos: ModuloId[]
  /** "¿También tenés…?": los segundos rubros típicos. */
  combos: RubroId[]
}

export const RUBROS: Rubro[] = [
  { id: 'almacen', nombre: 'Almacén y autoservicio', nichos: 'Almacén, kiosco, minimercado, dietética, vinoteca…', familia: 'ali', icono: 'M4 9h16l-1.5 10h-13zM8 9l4-5 4 5M9 13v3M15 13v3',
    prendidos: ['stock', 'prov', 'cod', 'listas', 'tienda', 'doble'], sugeridos: ['peso', 'delivery', 'fide'], combos: ['frescos', 'roti', 'panaderia'] },
  { id: 'frescos', nombre: 'Frescos por peso', nichos: 'Carnicería, verdulería, fiambrería, pollería…', familia: 'ali', icono: 'M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0zM8 21h8',
    prendidos: ['stock', 'prov', 'peso', 'cod', 'listas', 'tienda'], sugeridos: ['delivery', 'doble'], combos: ['almacen', 'roti'] },
  { id: 'panaderia', nombre: 'Panadería y heladería', nichos: 'Panadería, confitería, pastelería, heladería, pastas…', familia: 'ali', icono: 'M4 15a8 6 0 0 1 16 0v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM9 10l1 5M15 10l-1 5M12 9v6',
    prendidos: ['stock', 'prov', 'peso', 'listas', 'pres', 'tienda'], sugeridos: ['pdvg', 'delivery', 'fide'], combos: ['bar', 'almacen', 'roti'] },

  { id: 'resto', nombre: 'Restaurante con mesas', nichos: 'Restaurante, parrilla, bodegón, cantina…', familia: 'gas', icono: 'M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 2-3 5-3 8h3v10',
    prendidos: ['salon', 'carta', 'comandas', 'pdvg', 'stock', 'prov'], sugeridos: ['delivery', 'reservas', 'doble'], combos: ['bar', 'roti'] },
  { id: 'bar', nombre: 'Bar y cafetería', nichos: 'Bar, cervecería, cafetería, café de especialidad, food truck…', familia: 'gas', icono: 'M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 4h-2M8 3v2M12 3v2',
    prendidos: ['pdvg', 'comandas', 'stock', 'prov', 'fide'], sugeridos: ['salon', 'carta', 'delivery'], combos: ['panaderia', 'resto', 'roti'] },
  { id: 'roti', nombre: 'Rotisería y delivery', nichos: 'Rotisería, pizzería, empanadas, hamburguesería, sushi…', familia: 'gas', icono: 'M3 7h11v8H3zM14 10h4l3 3v2h-7M5 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    prendidos: ['pdvg', 'delivery', 'comandas', 'stock', 'prov'], sugeridos: ['carta', 'fide'], combos: ['resto', 'bar', 'almacen'] },

  { id: 'ropa', nombre: 'Ropa y accesorios', nichos: 'Indumentaria, calzado, lencería, deportes, joyería…', familia: 'com', icono: 'M8 3L3 6l2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 0 1-8 0z',
    prendidos: ['stock', 'var', 'cod', 'listas', 'fide', 'tienda'], sugeridos: ['mayor', 'prov'], combos: ['belleza', 'muchos'] },
  { id: 'muchos', nombre: 'Comercio de muchos artículos', nichos: 'Ferretería, librería, bazar, pet shop, repuestos…', familia: 'com', icono: 'M20 7l-8-4-8 4 8 4zM4 7v10l8 4 8-4V7M12 11v10',
    prendidos: ['stock', 'prov', 'cod', 'listas', 'pres', 'tienda'], sugeridos: ['mayor', 'var', 'ot'], combos: ['taller', 'distri', 'almacen'] },
  { id: 'distri', nombre: 'Distribuidora y mayorista', nichos: 'Bebidas, alimentos, limpieza, mayorista con venta al público…', familia: 'com', icono: 'M3 7h13v10H3zM16 10h4l1 3v4h-5M5 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    prendidos: ['stock', 'prov', 'cod', 'listas', 'tienda', 'mayor', 'pres'], sugeridos: ['delivery'], combos: ['almacen', 'muchos'] },

  { id: 'belleza', nombre: 'Belleza y bienestar', nichos: 'Peluquería, barbería, estética, uñas, spa, tatuajes…', familia: 'ser', icono: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 7.9L20 20M8.1 16.1L20 4',
    prendidos: ['agenda', 'reservas', 'fide', 'stock'], sugeridos: ['tienda', 'doble'], combos: ['ropa', 'consult'] },
  { id: 'consult', nombre: 'Consultorios y clases', nichos: 'Kinesiología, nutrición, veterinaria, gimnasio, yoga…', familia: 'ser', icono: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4M9 15h6',
    prendidos: ['agenda', 'reservas', 'fide'], sugeridos: ['pres'], combos: ['belleza'] },

  { id: 'taller', nombre: 'Servicio técnico y taller', nichos: 'Celulares y PC, electrodomésticos, taller mecánico, bicicletería…', familia: 'tal', icono: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.8-.4-.4-2.8z',
    prendidos: ['ot', 'pres', 'stock', 'prov', 'cod'], sugeridos: ['agenda', 'tienda'], combos: ['muchos'] },
]

export const FAMILIAS: { id: FamiliaId; titulo: string }[] = [
  { id: 'ali', titulo: 'Alimentos' },
  { id: 'gas', titulo: 'Gastronomía' },
  { id: 'com', titulo: 'Comercio' },
  { id: 'ser', titulo: 'Servicios con turnos' },
  { id: 'tal', titulo: 'Talleres' },
]

const RUBRO_POR_ID = new Map(RUBROS.map(r => [r.id, r]))
export const esRubro = (id: unknown): id is RubroId => typeof id === 'string' && RUBRO_POR_ID.has(id as RubroId)
export const rubroPorId = (id: RubroId): Rubro => RUBRO_POR_ID.get(id)!
export const rubrosDeFamilia = (f: FamiliaId) => RUBROS.filter(r => r.familia === f)
export const trae = (rubro: RubroId | null | undefined, id: ModuloId) => !!rubro && rubroPorId(rubro).prendidos.includes(id)

// ── Cuentas ──────────────────────────────────────────────────────────────────

/** "Stock, Proveedores y Comandas". */
export const enLista = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)
export const nombresDe = (ids: ModuloId[]) => enLista(ids.map(id => moduloPorId(id).corto))

/** De dónde viene un módulo con estos rubros. */
export const origenDe = (id: ModuloId, principal: RubroId, secundario: RubroId | null): OrigenModulo =>
  trae(principal, id) ? 'principal' : trae(secundario, id) ? 'secundario' : 'vos'

/** Los módulos que trae un rubro, o la suma de dos, cada uno con su origen. */
export function prendidosDe(principal: RubroId, secundario: RubroId | null = null): Modulos {
  const res: Modulos = {}
  for (const id of rubroPorId(principal).prendidos) res[id] = { prendido: true, origen: 'principal' }
  if (secundario) for (const id of rubroPorId(secundario).prendidos) res[id] ??= { prendido: true, origen: 'secundario' }
  return res
}

/** Los ids prendidos, en el orden de los rubros (primero el principal) y después lo que sumó el dueño. */
export function listaPrendidos({ rubro, rubroSecundario, modulos }: RubrosDelNegocio): ModuloId[] {
  const orden = [...rubroPorId(rubro).prendidos, ...(rubroSecundario ? rubroPorId(rubroSecundario).prendidos : []), ...MODULOS.map(x => x.id)]
  return [...new Set(orden)].filter(id => modulos[id]?.prendido)
}
export const prendido = (modulos: Modulos, id: ModuloId) => !!modulos[id]?.prendido

/** Lo que hay que sumar para que ande (en cadena: Mayorista → Tienda online → Stock). */
export function faltanPara(id: ModuloId, modulos: Modulos): ModuloId[] {
  const res: ModuloId[] = []
  const ir = (x: ModuloId) => { for (const n of NECESITA[x] ?? []) if (!prendido(modulos, n) && !res.includes(n)) { res.push(n); ir(n) } }
  ir(id)
  return res
}

/** Lo prendido que deja de andar si se saca (también en cadena). */
export function dependenDe(id: ModuloId, modulos: Modulos): ModuloId[] {
  const res: ModuloId[] = []
  const ir = (x: ModuloId) => {
    for (const { id: k } of MODULOS) if (NECESITA[k]?.includes(x) && prendido(modulos, k) && !res.includes(k)) { res.push(k); ir(k) }
  }
  ir(id)
  return res
}

/** Suma un módulo y lo que necesita. `tambien`: lo que hubo que sumar además. */
export function sumar(n: RubrosDelNegocio, id: ModuloId): { negocio: RubrosDelNegocio; tambien: ModuloId[] } {
  const tambien = faltanPara(id, n.modulos)
  const modulos: Modulos = { ...n.modulos }
  for (const x of [id, ...tambien]) modulos[x] = { prendido: true, origen: origenDe(x, n.rubro, n.rubroSecundario) }
  return { negocio: { ...n, modulos }, tambien }
}

/** Saca módulos y todo lo que depende de ellos. Nunca borra datos: solo se ocultan. */
export function sacar(n: RubrosDelNegocio, ids: ModuloId | ModuloId[]): { negocio: RubrosDelNegocio; tambien: ModuloId[] } {
  const pedidos = Array.isArray(ids) ? ids : [ids]
  const tambien = [...new Set(pedidos.flatMap(id => dependenDe(id, n.modulos)))].filter(id => !pedidos.includes(id))
  const modulos: Modulos = { ...n.modulos }
  for (const x of [...pedidos, ...tambien]) modulos[x] = { prendido: false, origen: origenDe(x, n.rubro, n.rubroSecundario) }
  return { negocio: { ...n, modulos }, tambien }
}

/** "Sumaste Mayorista, y también Tienda online y Stock, que necesita. Ya está en el menú." */
export const textoSumaste = (id: ModuloId, tambien: ModuloId[]) =>
  `Sumaste ${moduloPorId(id).nombre}${tambien.length ? `, y también ${nombresDe(tambien)}, ${tambien.length > 1 ? 'que necesita' : 'que la necesita'}` : ''}. Ya está en el menú.`
export const textoSacaste = (ids: ModuloId[]) =>
  `Sacaste ${nombresDe(ids)}. Si ${ids.length > 1 ? 'las' : 'la'} volvés a sumar, está todo como lo dejaste.`
/** "También se sacan Carta QR y Delivery online, porque necesitan Comandas." ('' si no arrastra nada). */
export const textoArrastra = (id: ModuloId, tambien: ModuloId[]) => (!tambien.length ? ''
  : tambien.length > 1 ? `También se sacan ${nombresDe(tambien)}, porque necesitan ${moduloPorId(id).corto}.`
    : `También se saca ${nombresDe(tambien)}, porque necesita ${moduloPorId(id).corto}.`)

/** Sugeridos para estos rubros que todavía no están prendidos (los que tienen pantallas). */
export function sugeridosDe({ rubro, rubroSecundario, modulos }: RubrosDelNegocio): ModuloId[] {
  const rs = [rubro, ...(rubroSecundario ? [rubroSecundario] : [])].map(rubroPorId)
  // Los sugeridos del rubro y, después, lo que el rubro trae y este negocio no tiene prendido.
  return [...new Set([...rs.flatMap(r => r.sugeridos), ...rs.flatMap(r => r.prendidos)])].filter(id => !prendido(modulos, id) && esDisponible(id))
}

// ── Cambiar de rubro ─────────────────────────────────────────────────────────

export interface Cambio {
  /** Lo que trae el rubro nuevo y no está prendido. */
  suman: ModuloId[]
  /** Lo que está prendido: todo sigue igual. */
  siguen: ModuloId[]
  /** Lo prendido que traía el rubro viejo y no usa el nuevo (ni el otro rubro): se pregunta si sacarlo. */
  noUsa: ModuloId[]
}

/**
 * Qué cambia al pasar de un rubro a otro. Sin `modulos` se toma un negocio con lo del rubro viejo tal
 * cual; `otro` es el rubro que no se cambia (el secundario si se cambia el principal, y al revés).
 */
export function queCambia(viejo: RubroId | null, nuevo: RubroId, { modulos, otro = null }: { modulos?: Modulos; otro?: RubroId | null } = {}): Cambio {
  const hoy: Modulos = modulos ?? (viejo ? prendidosDe(viejo, otro) : otro ? prendidosDe(otro) : {})
  const r = rubroPorId(nuevo)
  const orden = [...new Set([...(viejo ? rubroPorId(viejo).prendidos : []), ...MODULOS.map(x => x.id)])]
  return {
    suman: r.prendidos.filter(id => !prendido(hoy, id)),
    siguen: orden.filter(id => prendido(hoy, id)),
    // Lo que todavía no tiene pantallas no se pregunta: se va solo con su rubro.
    noUsa: viejo ? rubroPorId(viejo).prendidos.filter(id => prendido(hoy, id) && esDisponible(id) && !r.prendidos.includes(id) && !trae(otro, id)) : [],
  }
}

/** Vuelve a decir de dónde vino cada módulo con estos rubros (también al leerlo de la base). */
export function conOrigenes(n: RubrosDelNegocio): RubrosDelNegocio {
  const modulos: Modulos = {}
  for (const { id } of MODULOS) {
    const e = n.modulos[id]
    if (!e) continue
    const origen = origenDe(id, n.rubro, n.rubroSecundario)
    // Un módulo sin pantallas solo queda prendido si lo trae un rubro de este negocio.
    modulos[id] = { prendido: e.prendido && (esDisponible(id) || origen !== 'vos'), origen }
  }
  return { ...n, modulos }
}

/** Prende lo que trae el rubro. Nunca apaga nada. */
function conLoDe(n: RubrosDelNegocio, rubro: RubroId): RubrosDelNegocio {
  const modulos: Modulos = { ...n.modulos }
  for (const id of rubroPorId(rubro).prendidos) modulos[id] = { prendido: true, origen: 'vos' }
  return { ...n, modulos }
}

/**
 * Cambia el rubro principal o el secundario: suma lo del nuevo y no apaga nada. Si el elegido es el
 * otro rubro del negocio, se dan vuelta (el que era principal queda de secundario).
 */
export function cambiarRubro(n: RubrosDelNegocio, cual: 'principal' | 'secundario', nuevo: RubroId): RubrosDelNegocio {
  if (cual === 'principal' ? nuevo === n.rubroSecundario : nuevo === n.rubro) {
    return n.rubroSecundario ? conOrigenes({ ...n, rubro: n.rubroSecundario, rubroSecundario: n.rubro }) : n
  }
  return conOrigenes(conLoDe(cual === 'principal' ? { ...n, rubro: nuevo } : { ...n, rubroSecundario: nuevo }, nuevo))
}

/** Saca el secundario: sus funciones quedan prendidas hasta que el dueño las saque. */
export const quitarSecundario = (n: RubrosDelNegocio): RubrosDelNegocio => conOrigenes({ ...n, rubroSecundario: null })

// ── Los comercios que ya usaban Velora ───────────────────────────────────────

/** Las funciones de antes (hasta 58) → los módulos. Las que no están acá pasaron a ser base. */
export const EQUIVALENCIAS: Record<string, ModuloId[]> = {
  inventario: ['stock'], proveedores: ['prov'], 'codigos-barras': ['cod'], 'lista-precios': ['listas'],
  presupuestos: ['pres'], 'ordenes-trabajo': ['ot'], agenda: ['agenda'], gastronomia: ['salon', 'carta', 'comandas'],
}
/** Los que antes no tenían interruptor (estaban siempre): siguen prendidos. Reservas, con la Agenda. */
const SIN_INTERRUPTOR: ModuloId[] = ['peso', 'fide', 'doble', 'tienda', 'mayor', 'reservas']

/**
 * Los módulos prendidos de un comercio de antes. `funciones` null = nunca eligió (estaba todo menos
 * Gastronomía). `enUso`: lo que tiene funcionando aunque su función estuviera apagada (por ejemplo, el
 * catálogo publicado sin Inventario): se prende con lo que necesita, para no apagar nada.
 */
export function modulosDeFunciones(funciones: string[] | null, enUso: ModuloId[] = []): ModuloId[] {
  const elegidas = funciones ?? Object.keys(EQUIVALENCIAS).filter(f => f !== 'gastronomia')
  let modulos: Modulos = {}
  const prender = (id: ModuloId) => { modulos = { ...modulos, [id]: { prendido: true, origen: 'vos' } } }
  elegidas.flatMap(f => EQUIVALENCIAS[f] ?? []).forEach(prender)
  for (const id of enUso) { faltanPara(id, modulos).forEach(prender); prender(id) }
  // Con lo que necesitan prendido (Tienda online, con Stock; Reservas, con Agenda).
  for (const id of SIN_INTERRUPTOR) if (!faltanPara(id, modulos).length) prender(id)
  return MODULOS.map(x => x.id).filter(id => prendido(modulos, id))
}

/** Los que el comercio prendía o apagaba: con esos se busca el rubro. Los que más dicen del negocio pesan más. */
const PESO: Partial<Record<ModuloId, number>> = { stock: 1, prov: 1, cod: 1, listas: 1, pres: 1, ot: 4, agenda: 4, salon: 4, carta: 4, comandas: 4 }
const COMUNES: ModuloId[] = ['stock', 'prov', 'cod', 'listas', 'pres', 'ot', 'agenda']
const DE_SALON: ModuloId[] = ['salon', 'carta', 'comandas']

/** El rubro más parecido a lo que está prendido. Con todo prendido (nunca eligió), Almacén y autoservicio. */
export function rubroParecido(prendidos: ModuloId[]): RubroId {
  const gastro = DE_SALON.some(id => prendidos.includes(id))
  if (!gastro && COMUNES.every(id => prendidos.includes(id))) return 'almacen'
  const tiene = prendidos.filter(id => PESO[id])
  const suma = (ids: ModuloId[]) => ids.reduce((t, id) => t + PESO[id]!, 0)
  const puntos = (r: Rubro) => {
    const suyos = r.prendidos.filter(id => PESO[id])
    const union = suma([...new Set([...suyos, ...tiene])])
    return union ? suma(suyos.filter(id => tiene.includes(id))) / union : 0
  }
  let mejor = RUBROS[0], max = -1
  for (const r of RUBROS) {
    if (gastro && r.familia !== 'gas') continue
    const p = puntos(r)
    if (p > max + 1e-9) { mejor = r; max = p }
  }
  return mejor.id
}

/** El rubro y los módulos de un comercio de antes, sin apagar nada: lo que sobra, "La sumaste vos". */
export function convertirFunciones(funciones: string[] | null, enUso: ModuloId[] = []): RubrosDelNegocio {
  const ids = modulosDeFunciones(funciones, enUso)
  const rubro = rubroParecido(ids)
  const modulos: Modulos = {}
  for (const id of ids) modulos[id] = { prendido: true, origen: origenDe(id, rubro, null) }
  // Lo que todavía no tiene pantallas y trae su rubro queda prendido para cuando llegue.
  for (const id of rubroPorId(rubro).prendidos) if (!esDisponible(id)) modulos[id] = { prendido: true, origen: 'principal' }
  return { rubro, rubroSecundario: null, modulos }
}

/** "Lo elegimos porque usás Stock, Proveedores, Códigos de barras y Listas de precios." ('' si no coincide nada). */
export function motivoRubro(rubro: RubroId, modulos: Modulos): string {
  const ids = rubroPorId(rubro).prendidos.filter(id => PESO[id] && prendido(modulos, id))
  return ids.length ? `Lo elegimos porque usás ${enLista(ids.map(id => (id === 'prov' ? 'Proveedores' : moduloPorId(id).corto)))}.` : ''
}

// ── Las pantallas ────────────────────────────────────────────────────────────

/**
 * Con qué módulos se ve cada pantalla del menú (alcanza con uno). Las que no están son base. Productos y
 * precios también se ve con la Agenda sola: ahí se cargan los servicios (muestra Servicios y Paquetes).
 */
export const MODULOS_DE_PANTALLA: Record<string, ModuloId[]> = {
  inventario: ['stock', 'agenda', 'listas'], 'lista-precios': ['listas'], proveedores: ['prov'], presupuestos: ['pres'], 'ordenes-trabajo': ['ot'],
  agenda: ['agenda'], gastronomia: ['salon', 'carta', 'comandas'],
}
/** Secciones que dependen de otro módulo que su pantalla ("modulo/seccion"). */
export const MODULOS_DE_SECCION: Record<string, ModuloId[]> = {
  'inventario/productos': ['stock'], 'inventario/etiquetas': ['cod'], 'inventario/servicios': ['agenda'], 'inventario/paquetes': ['agenda'],
  'inventario/mostrador': ['cod'], 'inventario/precios': ['listas'], 'inventario/por-completar': ['stock'], 'inventario/locales': ['stock'], 'inventario/que-pedir': ['stock'], 'inventario/importar': ['stock'], 'punto-venta/pedidos': ['tienda', 'mayor', 'carta'],
  'gastronomia/salon': ['salon'], 'gastronomia/comandas': ['comandas'], 'gastronomia/pedidos': ['carta'], 'gastronomia/carta': ['carta'],
}
/** ¿Se ve esta pantalla (y sección) con estos módulos prendidos? */
export function seVe(ruta: string, esta: (id: ModuloId) => boolean): boolean {
  const [pantalla, seccion] = ruta.split('/')
  const de = MODULOS_DE_PANTALLA[pantalla], des = seccion ? MODULOS_DE_SECCION[`${pantalla}/${seccion}`] : undefined
  return (!de || de.some(esta) || !!des?.some(esta)) && (!des || des.some(esta))
}
/** De una ruta que no se ve, el módulo que hay que prender (el primero que ya tiene pantallas). */
export function faltaEn(ruta: string): ModuloId | null {
  const ids = MODULOS_DE_SECCION[ruta] ?? MODULOS_DE_PANTALLA[ruta.split('/')[0]] ?? []
  return ids.find(esDisponible) ?? null
}
