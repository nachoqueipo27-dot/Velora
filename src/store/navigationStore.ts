import { create } from 'zustand'
import { puedeSalir } from '../lib/salida'
import { puede } from '../lib/permisos'
import { MODULOS_DE_PANTALLA, faltaEn, seVe, type FamiliaId, type ModuloId } from '../lib/rubros'

export type ModuleId =
  | 'dashboard'
  | 'reportes'
  | 'clientes'
  | 'empleados'
  | 'inventario'
  | 'proveedores'
  | 'lista-precios'
  | 'presupuestos'
  | 'ordenes-trabajo'
  | 'agenda'
  | 'punto-venta'
  | 'caja-diaria'
  | 'devoluciones'
  | 'finanzas'
  | 'documentos'
  | 'gastronomia'
  | 'configuracion'
  | 'ayuda'

export const MODULES: { id: ModuleId; label: string }[] = [
  { id: 'dashboard',       label: 'Inicio' },
  { id: 'reportes',        label: 'Reportes' },
  { id: 'clientes',        label: 'Clientes' },
  { id: 'empleados',       label: 'Equipo' }, // 42d: antes "Empleados" (el id no cambia)
  { id: 'inventario',      label: 'Productos y precios' }, // 42d: antes "Inventario"
  { id: 'proveedores',     label: 'Proveedores y Compras' },
  { id: 'lista-precios',   label: 'Precios' }, // 42d: pestaña de Productos y precios (sale del menú)
  { id: 'presupuestos',    label: 'Presupuestos' },
  { id: 'ordenes-trabajo', label: 'Órdenes de Trabajo' },
  { id: 'agenda',          label: 'Agenda' },
  { id: 'punto-venta',     label: 'Punto de Venta' },
  { id: 'caja-diaria',     label: 'Caja Diaria' },
  { id: 'devoluciones',    label: 'Devoluciones' },
  { id: 'finanzas',        label: 'Finanzas' },
  { id: 'documentos',      label: 'Documentos' },
  { id: 'gastronomia',     label: 'Gastronomía' }, // 54: la carta (y desde el 55, el salón)
  { id: 'configuracion',   label: 'Configuración' },
  { id: 'ayuda',           label: 'Ayuda' },
]

/** Ítem del menú: una pantalla o una sección: 'recepcion' (Proveedores, en sus recepciones), 'salon' y
 *  'comandas-vivo' (Gastronomía), 'pedidos-online' (gastronomía: lo que piden las mesas y por internet) y
 *  'tienda-online' (los pedidos de la tienda, en los demás rubros). */
export type ItemMenu = ModuleId | 'recepcion' | 'pedidos-online' | 'salon' | 'comandas-vivo' | 'tienda-online'

export interface GrupoMenu { id: string; label: string | null; modulos: ItemMenu[] }

/** Lo que arma el menú: los módulos prendidos (con pantallas) y la familia del rubro principal. */
export interface NegocioMenu { modulos: ModuloId[]; familia: FamiliaId }

const si = (c: boolean, ...items: ItemMenu[]): ItemMenu[] => (c ? items : [])
/** ¿Es gastronomía? (aunque el rubro principal sea otro). */
export const conGastronomia = (modulos: ModuloId[]) => (['salon', 'comandas', 'delivery'] as ModuloId[]).some(m => modulos.includes(m))
const itemsDeSalon = (on: (id: ModuloId) => boolean, gastro: boolean): ItemMenu[] =>
  [...si(on('salon'), 'salon'), ...si(on('comandas'), 'comandas-vivo'), ...si(gastro && (on('delivery') || on('tienda') || on('carta')), 'pedidos-online')]

/**
 * El menú lateral por módulos (59, MenuRol.dc.html): Inicio y los grupos de lo que está prendido. El
 * orden sale del rubro principal: gastronomía, Salón primero; servicios con turnos, Atender primero; el
 * resto, Vender primero. "Mi negocio" va último y se llama "Control" para quien no ve Finanzas. Lo que
 * el rol no puede ver lo saca el menú (Sidebar). Los módulos sin pantallas no llegan acá.
 */
export function gruposMenu({ veFinanzas, modulos, familia }: NegocioMenu & { veFinanzas: boolean }): GrupoMenu[] {
  const on = (id: ModuloId) => modulos.includes(id)
  const gastro = conGastronomia(modulos)
  const grupos: Record<'salon' | 'vender' | 'atender' | 'mercaderia', GrupoMenu> = {
    salon: { id: 'salon', label: 'Salón y pedidos', modulos: itemsDeSalon(on, gastro) },
    vender: { id: 'vender', label: 'Vender', modulos: ['punto-venta', 'caja-diaria', 'devoluciones', ...si(!gastro && on('tienda'), 'tienda-online')] },
    atender: { id: 'atender', label: 'Atender', modulos: [...si(on('agenda'), 'agenda'), 'clientes', ...si(on('ot'), 'ordenes-trabajo'), ...si(on('pres'), 'presupuestos')] },
    // Sin Stock, con la Agenda o las Listas de precios, queda el ítem con lo suyo (servicios o precios).
    mercaderia: { id: 'mercaderia', label: 'Mercadería', modulos: [...si(on('stock') || on('agenda') || on('listas'), 'inventario'), ...si(on('prov'), 'recepcion', 'proveedores')] },
  }
  const orden = familia === 'gas' ? ['salon', 'vender', 'atender', 'mercaderia'] as const
    : familia === 'ser' ? ['atender', 'vender', 'mercaderia', 'salon'] as const
      : ['vender', 'salon', 'atender', 'mercaderia'] as const
  return [
    { id: 'inicio', label: null, modulos: ['dashboard'] },
    ...orden.map(k => grupos[k]).filter(g => g.modulos.length),
    { id: 'negocio', label: veFinanzas ? 'Mi negocio' : 'Control', modulos: ['reportes', 'finanzas', 'empleados', 'documentos'] },
  ]
}

/**
 * Menú simple (42d): sin títulos de grupo, para el mostrador. "Mi caja" es la Caja de esta PC. Con un
 * rubro de turnos, la Agenda va primero; en gastronomía, el salón. Los pedidos online, las OT y la Agenda
 * siguen a mano si están prendidos y el rol los ve.
 */
export function menuSimple({ modulos, familia }: NegocioMenu): ItemMenu[] {
  const on = (id: ModuloId) => modulos.includes(id)
  const gastro = conGastronomia(modulos)
  const salon = itemsDeSalon(on, gastro)
  return [
    ...si(familia === 'ser' && on('agenda'), 'agenda'), ...salon.slice(0, 1), 'punto-venta',
    ...si(salon.slice(1).includes('pedidos-online'), 'pedidos-online'), ...si(!gastro && on('tienda'), 'tienda-online'),
    'clientes', ...si(familia !== 'ser' && on('agenda'), 'agenda'), ...si(on('ot'), 'ordenes-trabajo'), 'caja-diaria',
  ]
}

/** Pedido a un módulo desde afuera (menú, buscador): abrir una sección o un registro. */
export interface PedidoModulo { modulo: ModuleId; seccion: string; id?: number; /** 39c: un dato más (ej. el nombre del cliente). */ nombre?: string }

/** 42b: los ids viejos de ruta siguen andando (Uso pasó a Ayuda; PDFs, a Documentos). */
export const idModulo = (id: string): ModuleId => (id === 'uso' ? 'ayuda' : id === 'pdfs' || id === 'pdf' ? 'documentos' : id) as ModuleId

const MAX_HISTORIAL = 50

interface NavigationStore {
  activeModule: ModuleId
  isDropdownOpen: boolean
  modulosVisibles: ModuleId[]
  /** Los módulos prendidos del negocio (null: todavía no se leyeron). */
  prendidos: ModuloId[] | null
  /** Se llegó (por un link) a una pantalla de este módulo, que está apagado: "Esta función no está prendida". */
  apagada: ModuloId | null
  history: ModuleId[]            // stack de módulos visitados (para "atrás")
  setModule: (id: ModuleId) => void
  nextModule: () => void
  prevModule: () => void
  goBack: () => void
  toggleDropdown: () => void
  closeDropdown: () => void
  /** Según los módulos prendidos (59) y los permisos de quien ingresó. Lo que no es de un módulo es base. */
  actualizarModulosVisibles: (prendidos: ModuloId[]) => void
  /** Sección interna de la pantalla activa (la informa la pantalla; el menú la usa para Recepción). */
  subseccion: string | null
  setSubseccion: (s: string | null) => void
  /** Va al módulo y le pide abrir una sección o un registro; el módulo lo toma con tomarPedido. */
  pedido: PedidoModulo | null
  pedir: (p: PedidoModulo) => void
  tomarPedido: (modulo: ModuleId) => PedidoModulo | null
}

/** El módulo apagado que le falta a una pantalla ("modulo" o "modulo/seccion"), o null si se puede ver. */
const faltaDe = (prendidos: ModuloId[] | null, ruta: string): ModuloId | null =>
  (!prendidos || seVe(ruta, id => prendidos.includes(id)) ? null : faltaEn(ruta))

export const useNavigationStore = create<NavigationStore>((set, get) => ({
  activeModule: 'dashboard',
  isDropdownOpen: false,
  modulosVisibles: MODULES.map(m => m.id),
  prendidos: null,
  apagada: null,
  history: [],
  subseccion: null,
  setSubseccion: (s) => set({ subseccion: s }),
  pedido: null,
  pedir: (p) => {
    // 42d: Lista de precios es la pestaña Precios de Productos y precios.
    const modulo = idModulo(p.modulo)
    const destino = modulo === 'lista-precios' ? { ...p, modulo: 'inventario' as ModuleId, seccion: 'precios' } : { ...p, modulo }
    // 53: con cambios sin guardar (el plano del salón), pregunta antes de irse a otro módulo.
    if (destino.modulo !== get().activeModule && !puedeSalir()) return
    get().setModule(destino.modulo)
    // Un pedido online puntual (el aviso "Ver pedido") se abre igual: puede haber quedado uno sin atender.
    const apagada = destino.modulo === 'punto-venta' && destino.nombre ? null : faltaDe(get().prendidos, `${destino.modulo}/${destino.seccion}`)
    set(apagada ? { apagada, pedido: null } : { apagada, pedido: destino })
  },
  tomarPedido: (modulo) => {
    const p = get().pedido
    if (!p || p.modulo !== modulo) return null
    set({ pedido: null })
    return p
  },

  // Navega a un módulo apilando el actual en el historial (si cambia).
  setModule: (idPedido) => {
    if (idModulo(idPedido) === 'lista-precios') { get().pedir({ modulo: 'inventario', seccion: 'precios' }); return }
    if (idModulo(idPedido) !== get().activeModule && !puedeSalir()) return
    set(s => {
    const id = idModulo(idPedido)
    const apagada = faltaDe(s.prendidos, id)
    return id === s.activeModule
      ? { isDropdownOpen: false, apagada }
      : { activeModule: id, isDropdownOpen: false, apagada, history: [...s.history, s.activeModule].slice(-MAX_HISTORIAL) }
    })
  },
  nextModule: () => {
    const { activeModule, history } = get()
    const modulosVisibles = get().modulosVisibles.filter(m => m !== 'lista-precios') // 42d: es una pestaña
    const idx = modulosVisibles.findIndex(m => m === activeModule)
    const next = modulosVisibles[(idx + 1) % modulosVisibles.length]
    if (next === activeModule || !puedeSalir()) return
    set({ activeModule: next, apagada: null, history: [...history, activeModule].slice(-MAX_HISTORIAL) })
  },
  prevModule: () => {
    const { activeModule, history } = get()
    const modulosVisibles = get().modulosVisibles.filter(m => m !== 'lista-precios') // 42d: es una pestaña
    const idx = modulosVisibles.findIndex(m => m === activeModule)
    const prev = modulosVisibles[(idx - 1 + modulosVisibles.length) % modulosVisibles.length]
    if (prev === activeModule || !puedeSalir()) return
    set({ activeModule: prev, apagada: null, history: [...history, activeModule].slice(-MAX_HISTORIAL) })
  },
  // Vuelve al último módulo visitado (no re-apila).
  goBack: () => {
    const { history } = get()
    if (history.length === 0 || !puedeSalir()) return
    const anterior = history[history.length - 1]
    set({ activeModule: anterior, history: history.slice(0, -1), isDropdownOpen: false, apagada: faltaDe(get().prendidos, anterior) })
  },
  toggleDropdown: () => set(s => ({ isDropdownOpen: !s.isDropdownOpen })),
  closeDropdown: () => set({ isDropdownOpen: false }),

  actualizarModulosVisibles: (prendidos) => {
    const visibles = MODULES
      .map(m => m.id)
      .filter(id => (MODULOS_DE_PANTALLA[id]?.some(m => prendidos.includes(m)) ?? true) && puede(id, 'ver'))
    set(s => ({ modulosVisibles: visibles, prendidos, apagada: s.apagada && prendidos.includes(s.apagada) ? null : s.apagada }))
    // Si el módulo activo dejó de ser visible: Resumen General o, si el rol no lo ve, el POS.
    // 42e: Productos y precios se ve también con solo el permiso de Precios (abre en esa pestaña).
    const activo = get().activeModule
    if (!visibles.includes(activo) && !(activo === 'inventario' && visibles.includes('lista-precios'))) {
      const inicio = (['dashboard', 'punto-venta'] as ModuleId[]).find(id => visibles.includes(id)) ?? visibles[0]
      if (inicio) set({ activeModule: inicio, history: [] })
    }
  },
}))
