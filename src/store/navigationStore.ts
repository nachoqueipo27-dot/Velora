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
  | 'finanzas'
  | 'pdfs'
  | 'configuracion'
  | 'uso'

export const MODULES: { id: ModuleId; label: string }[] = [
  { id: 'dashboard',       label: 'Resumen General' },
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
  { id: 'finanzas',        label: 'Finanzas' },
  { id: 'pdfs',            label: 'PDFs' },
  { id: 'configuracion',   label: 'Configuración' },
  { id: 'uso',             label: 'Uso' },
]

// Sub-secciones desplegables del menú de módulos del Navbar, en orden de aparición.
// `abiertoPorDefecto`: estado con el que arranca cada vez que se abre el menú.
export const GRUPOS_MENU: { id: string; label: string; modulos: ModuleId[]; abiertoPorDefecto?: boolean }[] = [
  { id: 'general',       label: 'General',                modulos: ['punto-venta', 'inventario', 'caja-diaria'], abiertoPorDefecto: true },
  { id: 'proveedores',   label: 'Proveedores y clientes', modulos: ['proveedores', 'clientes', 'agenda', 'presupuestos', 'ordenes-trabajo', 'lista-precios'] },
  { id: 'configurables', label: 'Configurables',          modulos: ['pdfs', 'uso', 'empleados', 'configuracion'] },
  { id: 'administracion', label: 'Gestión',               modulos: ['finanzas', 'dashboard', 'reportes'] },
]

// Módulos siempre visibles, independientes de funcionesHabilitadas (no de los permisos del rol).
// Finanzas no se activa en el onboarding: la ve quien tiene el permiso (por defecto, dueño y admin).
const SIEMPRE_VISIBLES: ModuleId[] = ['dashboard', 'reportes', 'finanzas', 'configuracion', 'uso']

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
}

export const useNavigationStore = create<NavigationStore>((set, get) => ({
  activeModule: 'dashboard',
  isDropdownOpen: false,
  modulosVisibles: MODULES.map(m => m.id),
  history: [],

  // Navega a un módulo apilando el actual en el historial (si cambia).
  setModule: (id) => set(s =>
    id === s.activeModule
      ? { isDropdownOpen: false }
      : { activeModule: id, isDropdownOpen: false, history: [...s.history, s.activeModule].slice(-MAX_HISTORIAL) }
  ),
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
      .filter(id => (SIEMPRE_VISIBLES.includes(id) || funcionesHabilitadas.includes(id)) && puede(id, 'ver'))
    set({ modulosVisibles: visibles })
    // Si el módulo activo dejó de ser visible: Resumen General o, si el rol no lo ve, el POS.
    if (!visibles.includes(get().activeModule)) {
      const inicio = (['dashboard', 'punto-venta'] as ModuleId[]).find(id => visibles.includes(id)) ?? visibles[0]
      if (inicio) set({ activeModule: inicio, history: [] })
    }
  },
}))
