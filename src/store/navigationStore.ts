import { create } from 'zustand'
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
  | 'configuracion'
  | 'ayuda'

export const MODULES: { id: ModuleId; label: string }[] = [
  { id: 'dashboard',       label: 'Inicio' },
  { id: 'reportes',        label: 'Reportes' },
  { id: 'clientes',        label: 'Clientes' },
  { id: 'empleados',       label: 'Empleados' },
  { id: 'inventario',      label: 'Inventario' },
  { id: 'proveedores',     label: 'Proveedores y Compras' },
  { id: 'lista-precios',   label: 'Lista de Precios' },
  { id: 'presupuestos',    label: 'Presupuestos' },
  { id: 'ordenes-trabajo', label: 'Órdenes de Trabajo' },
  { id: 'agenda',          label: 'Agenda' },
  { id: 'punto-venta',     label: 'Punto de Venta' },
  { id: 'caja-diaria',     label: 'Caja Diaria' },
  { id: 'devoluciones',    label: 'Devoluciones' },
  { id: 'finanzas',        label: 'Finanzas' },
  { id: 'documentos',      label: 'Documentos' },
  { id: 'configuracion',   label: 'Configuración' },
  { id: 'ayuda',           label: 'Ayuda' },
]

/** Ítem del menú: un módulo, o 'recepcion' (abre Proveedores en sus recepciones). */
export type ItemMenu = ModuleId | 'recepcion'

// Grupos del menú lateral (Sidebar.dc.html), en orden. Ayuda y Configuración van aparte, abajo (42b).
export const GRUPOS_MENU: { id: string; label: string; modulos: ItemMenu[] }[] = [
  { id: 'operacion', label: 'Operación', modulos: ['dashboard', 'punto-venta', 'caja-diaria', 'devoluciones', 'clientes', 'presupuestos', 'ordenes-trabajo', 'agenda'] },
  { id: 'stock',     label: 'Stock',     modulos: ['inventario', 'recepcion', 'proveedores', 'lista-precios'] },
  { id: 'gestion',   label: 'Gestión',   modulos: ['finanzas', 'reportes', 'empleados', 'documentos'] },
]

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
  pedir: (p) => { const modulo = idModulo(p.modulo); get().setModule(modulo); set({ pedido: { ...p, modulo } }) },
  tomarPedido: (modulo) => {
    const p = get().pedido
    if (!p || p.modulo !== modulo) return null
    set({ pedido: null })
    return p
  },

  // Navega a un módulo apilando el actual en el historial (si cambia).
  setModule: (idPedido) => set(s => {
    const id = idModulo(idPedido)
    return id === s.activeModule
      ? { isDropdownOpen: false }
      : { activeModule: id, isDropdownOpen: false, history: [...s.history, s.activeModule].slice(-MAX_HISTORIAL) }
  }),
  nextModule: () => {
    const { activeModule, modulosVisibles, history } = get()
    const idx = modulosVisibles.findIndex(m => m === activeModule)
    const next = modulosVisibles[(idx + 1) % modulosVisibles.length]
    if (next === activeModule) return
    set({ activeModule: next, history: [...history, activeModule].slice(-MAX_HISTORIAL) })
  },
  prevModule: () => {
    const { activeModule, modulosVisibles, history } = get()
    const idx = modulosVisibles.findIndex(m => m === activeModule)
    const prev = modulosVisibles[(idx - 1 + modulosVisibles.length) % modulosVisibles.length]
    if (prev === activeModule) return
    set({ activeModule: prev, history: [...history, activeModule].slice(-MAX_HISTORIAL) })
  },
  // Vuelve al último módulo visitado (no re-apila).
  goBack: () => {
    const { history } = get()
    if (history.length === 0) return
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
    if (!visibles.includes(get().activeModule)) {
      const inicio = (['dashboard', 'punto-venta'] as ModuleId[]).find(id => visibles.includes(id)) ?? visibles[0]
      if (inicio) set({ activeModule: inicio, history: [] })
    }
  },
}))
