import { useState } from 'react'
import {
  BarChart3, CalendarDays, FileStack, FileText, Gauge, IdCard, Landmark, LayoutDashboard, LogOut, Package,
  PanelLeftClose, PanelLeftOpen, ScanBarcode, Settings, Tags, Truck, Users, Wallet, Wrench, type LucideIcon,
} from 'lucide-react'
import { useNavigationStore, MODULES, GRUPOS_MENU, type ModuleId } from '../../store/navigationStore'
import { useNegocioStore } from '../../store/negocioStore'
import { useSessionStore } from '../../store/sessionStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useLicenciaStore } from '../../lib/licencia'
import { cn } from '../../lib/utils'
import { VeloraLogo } from '../ui/VeloraLogo'

// Menú lateral (Sidebar.dc.html): logo y nombre del negocio, grupos OPERACIÓN / STOCK / GESTIÓN,
// Configuración abajo y la tarjeta de estado (usuario, licencia y cerrar sesión).
// Solo muestra los módulos visibles (funciones del comercio + permisos del rol).
// Se puede contraer a solo íconos; se recuerda en esta PC.

const ICONOS: Record<ModuleId, LucideIcon> = {
  'dashboard': LayoutDashboard,
  'punto-venta': ScanBarcode,
  'caja-diaria': Wallet,
  'clientes': Users,
  'presupuestos': FileText,
  'ordenes-trabajo': Wrench,
  'agenda': CalendarDays,
  'inventario': Package,
  'proveedores': Truck,
  'lista-precios': Tags,
  'finanzas': Landmark,
  'reportes': BarChart3,
  'empleados': IdCard,
  'pdfs': FileStack,
  'uso': Gauge,
  'configuracion': Settings,
}

const CLAVE_CONTRAIDO = 'velora-menu-contraido'
const leerContraido = () => { try { return localStorage.getItem(CLAVE_CONTRAIDO) === '1' } catch { return false } }

const fechaCorta = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

/** "LICENCIA ACTIVA · SOPORTE HASTA 31/12/2026" y parecidos. */
function lineaLicencia(estado: ReturnType<typeof useLicenciaStore.getState>['estado']): string {
  if (!estado) return 'Licencia'
  switch (estado.tipo) {
    case 'activa': {
      const hasta = estado.datos.soporte_hasta
      const hoy = new Date().toISOString().slice(0, 10)
      if (!hasta) return 'Licencia activa · sin soporte'
      return hasta >= hoy ? `Licencia activa · soporte hasta ${fechaCorta(hasta)}` : 'Licencia activa · soporte vencido'
    }
    case 'gracia': return `Sin activar · ${estado.diasRestantes === 1 ? 'queda 1 día' : `quedan ${estado.diasRestantes} días`}`
    case 'activar': return 'Licencia sin activar'
    case 'bloqueada': return 'Licencia bloqueada'
  }
}

export const Sidebar = () => {
  const { activeModule, modulosVisibles, setModule } = useNavigationStore()
  const negocio = useNegocioStore(s => s.datos)
  const usuario = useSessionStore(s => s.usuario)
  const logout = useAuthGlobalStore(s => s.logout)
  const licencia = useLicenciaStore(s => s.estado)
  const [contraido, setContraido] = useState(leerContraido)

  const alternar = () => {
    const nuevo = !contraido
    setContraido(nuevo)
    try { localStorage.setItem(CLAVE_CONTRAIDO, nuevo ? '1' : '0') } catch { /* sin almacenamiento: no se recuerda */ }
  }

  const grupos = GRUPOS_MENU
    .map(g => ({ ...g, modulos: g.modulos.filter(id => modulosVisibles.includes(id)) }))
    .filter(g => g.modulos.length > 0)
  const verConfig = modulosVisibles.includes('configuracion')
  const etiqueta = (id: ModuleId) => MODULES.find(m => m.id === id)?.label ?? id
  const nombre = negocio.nombreNegocio.trim() || 'Velora'
  const iniciales = (usuario?.nombre ?? 'Velora').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase()

  const item = (id: ModuleId) => {
    const activo = activeModule === id
    const Icono = ICONOS[id]
    return (
      <button key={id} type="button" onClick={() => setModule(id)} aria-current={activo ? 'page' : undefined}
        title={contraido ? etiqueta(id) : undefined}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-control border py-2 text-left text-seccion transition-colors duration-150',
          contraido ? 'justify-center px-0' : 'px-2.5',
          activo ? 'border-borde bg-superficie font-medium text-texto' : 'border-transparent text-texto-2 hover:bg-superficie/60 hover:text-texto',
        )}>
        <Icono size={16} strokeWidth={1.8} aria-hidden="true" className={cn('shrink-0', activo ? 'text-acento' : 'text-texto-3')} />
        {!contraido && <span className="min-w-0 flex-1 truncate">{etiqueta(id)}</span>}
        {!contraido && activo && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-acento" />}
      </button>
    )
  }

  return (
    <nav aria-label="Menú principal"
      className={cn('flex h-full shrink-0 select-none flex-col gap-5 overflow-y-auto overflow-x-hidden bg-fondo py-5 text-texto transition-[width] duration-200',
        contraido ? 'w-[68px] px-2.5' : 'w-[240px] px-3.5')}>
      <div className={cn('flex items-center gap-2', contraido ? 'flex-col px-0' : 'px-2.5 py-1')}>
        {negocio.logo
          ? <img src={negocio.logo} alt="" className="h-6 w-6 shrink-0 rounded-[6px] object-contain" />
          : <VeloraLogo size={20} className="shrink-0 text-acento-hover dark:text-acento-hover light:text-acento-hover" />}
        {!contraido && <span className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.01em]" title={nombre}>{nombre}</span>}
        <button type="button" onClick={alternar} aria-label={contraido ? 'Mostrar el menú completo' : 'Contraer el menú'}
          title={contraido ? 'Mostrar el menú completo' : 'Contraer el menú'}
          className="rounded-control p-1.5 text-texto-3 hover:bg-superficie hover:text-texto">
          {contraido ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      {grupos.map(g => (
        <div key={g.id} className="flex flex-col gap-0.5">
          {contraido
            ? <div aria-hidden="true" className="mx-auto mb-1 h-px w-6 bg-borde" />
            : <div className="px-2.5 pb-1.5 font-mono text-etiqueta uppercase text-texto-3">{g.label}</div>}
          {g.modulos.map(item)}
        </div>
      ))}

      <div className="flex-grow" />
      {verConfig && item('configuracion')}

      {/* Tarjeta de estado: quién está, la licencia y cerrar sesión. */}
      {contraido ? (
        <div className="flex flex-col items-center gap-2 rounded-tarjeta border border-borde bg-superficie py-2.5" title={`${usuario?.nombre ?? ''} · ${usuario?.rol ?? ''}`}>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-superficie-suave text-[11px] font-semibold text-texto-2">{iniciales}</span>
          <button type="button" onClick={() => logout()} aria-label="Cerrar sesión" title="Cerrar sesión"
            className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-error"><LogOut size={15} /></button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-tarjeta border border-borde bg-superficie p-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[11px] font-semibold text-texto-2">{iniciales}</span>
            <div className="min-w-0">
              <div className="truncate text-seccion font-medium">{usuario?.nombre ?? 'Sin sesión'}</div>
              {usuario?.rol && <div className="truncate text-[12px] text-texto-2">{usuario.rol}</div>}
            </div>
          </div>
          <div className="border-t border-borde pt-2.5 font-mono text-etiqueta uppercase text-texto-3">{lineaLicencia(licencia)}</div>
          <button type="button" onClick={() => logout()}
            className="flex h-8 items-center justify-center gap-1.5 rounded-pastilla border border-borde-fuerte text-[13px] text-texto-2 hover:bg-superficie-suave hover:text-texto">
            <LogOut size={13} /> Cerrar sesión
          </button>
        </div>
      )}
    </nav>
  )
}
