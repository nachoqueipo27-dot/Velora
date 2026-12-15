import { create } from 'zustand'
import { puedeSalir } from '../lib/salida'
import { puede } from '../lib/permisos'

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

/** Ítem del menú: un módulo, 'recepcion' (abre Proveedores en sus recepciones) o 'pedidos-online' (52: abre
 *  el Punto de venta en sus pedidos online; lo ve quien puede vender, con el catálogo prendido). 55: 'salon' y
 *  'pedidos-carta' abren Gastronomía en El salón y en Pedidos de la carta (con el modo "Salón con mesas");
 *  58: 'comandas-vivo', en Comandas en vivo, al lado de El salón. */
export type ItemMenu = ModuleId | 'recepcion' | 'pedidos-online' | 'salon' | 'comandas-vivo' | 'pedidos-carta'

export interface GrupoMenu { id: string; label: string | null; modulos: ItemMenu[] }

/**
 * Grupos del menú lateral (42d, MenuRol.dc.html), por lo que hace cada uno en el día. Inicio va solo
 * arriba; Ayuda y Configuración, aparte y abajo. Siempre en este orden: Vender, Mercadería, Atender
 * (con Agenda primero) y Mi negocio. "Mi negocio" se llama "Control" para quien no
 * ve Finanzas. Lista de precios ya no está: es la pestaña Precios de Productos y precios.
 */
export function gruposMenu({ veFinanzas }: { veFinanzas: boolean }): GrupoMenu[] {
  return [
    { id: 'inicio', label: null, modulos: ['dashboard'] },
    { id: 'vender', label: 'Vender', modulos: ['punto-venta', 'salon', 'comandas-vivo', 'pedidos-carta', 'gastronomia', 'pedidos-online', 'caja-diaria', 'devoluciones'] },
    { id: 'mercaderia', label: 'Mercadería', modulos: ['inventario', 'recepcion', 'proveedores'] },
    { id: 'atender', label: 'Atender', modulos: ['agenda', 'clientes', 'ordenes-trabajo', 'presupuestos'] },
    { id: 'negocio', label: veFinanzas ? 'Mi negocio' : 'Control', modulos: ['reportes', 'finanzas', 'empleados', 'documentos'] },
  ]
}

/** Menú simple (42d): sin títulos de grupo, para el mostrador. "Mi caja" es la Caja de esta PC. */
export const MENU_SIMPLE: ItemMenu[] = ['agenda', 'punto-venta', 'pedidos-online', 'clientes', 'ordenes-trabajo', 'caja-diaria']

/** Pedido a un módulo desde afuera (menú, buscador): abrir una sección o un registro. */
export interface PedidoModulo { modulo: ModuleId; seccion: string; id?: number; /** 39c: un dato más (ej. el nombre del cliente). */ nombre?: string }

// Módulos siempre visibles, independientes de funcionesHabilitadas (no de los permisos del rol).
// Finanzas no se activa en el onboarding: la ve quien tiene el permiso (por defecto, dueño y admin).
const SIEMPRE_VISIBLES: ModuleId[] = ['dashboard', 'reportes', 'finanzas', 'configuracion', 'ayuda']

/** 42b: los ids viejos de ruta siguen andando (Uso pasó a Ayuda; PDFs, a Documentos). */
export const idModulo = (id: string): ModuleId => (id === 'uso' ? 'ayuda' : id === 'pdfs' || id === 'pdf' ? 'documentos' : id) as ModuleId

const MAX_HISTORIAL = 50

interface NavigationStore {
  activeModule: ModuleId
  isDropdownOpen: boolean
  modulosVisibles: ModuleId[]
  history: ModuleId[]            // stack de módulos visitados (para "atrás")
  setModule: (id: ModuleId) => void
  nextModule: () => void
  prevModule: () => void
  goBack: () => void
  toggleDropdown: () => void
  closeDropdown: () => void
  /** Según las funciones del comercio y los permisos de quien ingresó. */
  actualizarModulosVisibles: (funcionesHabilitadas: string[]) => void
  /** Sección interna de la pantalla activa (la informa la pantalla; el menú la usa para Recepción). */
  subseccion: string | null
  setSubseccion: (s: string | null) => void
  /** Va al módulo y le pide abrir una sección o un registro; el módulo lo toma con tomarPedido. */
  pedido: PedidoModulo | null
  pedir: (p: PedidoModulo) => void
  tomarPedido: (modulo: ModuleId) => PedidoModulo | null
}

export const useNavigationStore = create<NavigationStore>((set, get) => ({
  activeModule: 'dashboard',
  isDropdownOpen: false,
  modulosVisibles: MODULES.map(m => m.id),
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
    set({ pedido: destino })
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
    return id === s.activeModule
      ? { isDropdownOpen: false }
      : { activeModule: id, isDropdownOpen: false, history: [...s.history, s.activeModule].slice(-MAX_HISTORIAL) }
    })
  },
  nextModule: () => {
    const { activeModule, history } = get()
    const modulosVisibles = get().modulosVisibles.filter(m => m !== 'lista-precios') // 42d: es una pestaña
    const idx = modulosVisibles.findIndex(m => m === activeModule)
    const next = modulosVisibles[(idx + 1) % modulosVisibles.length]
    if (next === activeModule || !puedeSalir()) return
    set({ activeModule: next, history: [...history, activeModule].slice(-MAX_HISTORIAL) })
  },
  prevModule: () => {
    const { activeModule, history } = get()
    const modulosVisibles = get().modulosVisibles.filter(m => m !== 'lista-precios') // 42d: es una pestaña
    const idx = modulosVisibles.findIndex(m => m === activeModule)
    const prev = modulosVisibles[(idx - 1 + modulosVisibles.length) % modulosVisibles.length]
    if (prev === activeModule || !puedeSalir()) return
    set({ activeModule: prev, history: [...history, activeModule].slice(-MAX_HISTORIAL) })
  },
  // Vuelve al último módulo visitado (no re-apila).
  goBack: () => {
    const { history } = get()
    if (history.length === 0 || !puedeSalir()) return
    const anterior = history[history.length - 1]
    set({ activeModule: anterior, history: history.slice(0, -1), isDropdownOpen: false })
  },
  toggleDropdown: () => set(s => ({ isDropdownOpen: !s.isDropdownOpen })),
  closeDropdown: () => set({ isDropdownOpen: false }),

  actualizarModulosVisibles: (funcionesHabilitadas) => {
    const visibles = MODULES
      .map(m => m.id)
      .filter(id => (SIEMPRE_VISIBLES.includes(id) || funcionesHabilitadas.map(idModulo).includes(id)) && puede(id, 'ver'))
    set({ modulosVisibles: visibles })
    // Si el módulo activo dejó de ser visible: Resumen General o, si el rol no lo ve, el POS.
    // 42e: Productos y precios se ve también con solo el permiso de Precios (abre en esa pestaña).
    const activo = get().activeModule
    if (!visibles.includes(activo) && !(activo === 'inventario' && visibles.includes('lista-precios'))) {
      const inicio = (['dashboard', 'punto-venta'] as ModuleId[]).find(id => visibles.includes(id)) ?? visibles[0]
      if (inicio) set({ activeModule: inicio, history: [] })
    }
  },
}))
