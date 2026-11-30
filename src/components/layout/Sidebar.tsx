import { useEffect, useState } from 'react'
import {
  BarChart3, CalendarDays, CircleHelp, ClipboardList, FileStack, FileText, IdCard, Landmark, LayoutDashboard, Lock, LogOut, Package,
  PanelLeftClose, PanelLeftOpen, RotateCcw, ScanBarcode, Settings, Tags, TimerOff, Truck, Users, Wallet, WifiOff, Wrench, type LucideIcon,
} from 'lucide-react'
import { useNavigationStore, MODULES, MENU_SIMPLE, gruposMenu, type ItemMenu } from '../../store/navigationStore'
import { useMenuSimple } from '../../lib/permisos'
import { useAvisosMenu, useCargarAvisosMenu } from '../../lib/avisosMenu'
import { useNegocioStore } from '../../store/negocioStore'
import { useSessionStore } from '../../store/sessionStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'
import { useCajaStore } from '../../store/cajaStore'
import { usePosStore } from '../../store/posStore'
import { useLicenciaStore } from '../../lib/licencia'
import { useAperturaStore } from '../../lib/caja/apertura'
import { usePuedoVerDiferencias } from '../../lib/caja/usoDiferencias'
import { listarCuentas } from '../../lib/finanzas/cuentas'
import { formatearPesos } from '../../lib/dinero'
import { cn } from '../../lib/utils'
import { useEnLinea } from '../../hooks/useEnLinea'
import { Logo } from '../marca/Logo'

// Menú lateral (42d, MenuRol.dc.html): logo y nombre del negocio, Inicio, los grupos por tarea
// (Atender, Vender, Mercadería, Mi negocio o Control; con Agenda, Atender va primero), Ayuda y
// Configuración abajo, separadas, y la tarjeta de estado: caja del día (si se ve la Caja), usuario,
// licencia, conexión y cerrar sesión. Solo muestra lo que el rol puede ver y lo prendido en
// Funciones. Se contrae a solo íconos. Con "Menú simple" (por rol; de fábrica, el Cajero): sin
// títulos, ítems grandes, "Mi caja" y abajo solo Ayuda. Números rojos: recepciones y OT a entregar.

const ICONOS: Record<ItemMenu, LucideIcon> = {
  'dashboard': LayoutDashboard,
  'punto-venta': ScanBarcode,
  'caja-diaria': Wallet,
  'devoluciones': RotateCcw,
  'clientes': Users,
  'presupuestos': FileText,
  'ordenes-trabajo': Wrench,
  'agenda': CalendarDays,
  'inventario': Package,
  'recepcion': ClipboardList,
  'proveedores': Truck,
  'lista-precios': Tags,
  'finanzas': Landmark,
  'reportes': BarChart3,
  'empleados': IdCard,
  'documentos': FileStack,
  'ayuda': CircleHelp,
  'configuracion': Settings,
}

/** Secciones de Proveedores que cuentan como "Recepción" en el menú. */
const SECCIONES_RECEPCION = ['recepcion', 'directa', 'recepciones']

const CLAVE_CONTRAIDO = 'velora-menu-contraido'
const leerContraido = () => { try { return localStorage.getItem(CLAVE_CONTRAIDO) === '1' } catch { return false } }

const fechaCorta = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const AYUDA_SIN_CONEXION = 'Velora sigue funcionando. Lo que necesita internet se pausa.'

/** "Licencia activa · soporte hasta 31/12/2026" y parecidos. */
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

/** Efectivo del día: cobros en efectivo menos los gastos pagados con la Caja (de lo que ya carga la Caja). */
function useCajaDelDia(visible: boolean) {
  const { resumenHoy, gastosHoy, diaYaCerrado, cargarCajaHoy } = useCajaStore()
  const procesando = usePosStore(s => s.procesando)
  const [cajaId, setCajaId] = useState<number | null>(null)

  useEffect(() => {
    if (!visible) return
    listarCuentas().then(c => setCajaId(c.find(x => x.tipo === 'efectivo')?.id ?? null)).catch(() => {})
  }, [visible])
  // Al terminar un cobro del POS (y cada minuto) se vuelve a leer.
  useEffect(() => {
    if (!visible || procesando) return
    cargarCajaHoy().catch(e => console.error('caja del día', e))
    const t = setInterval(() => { cargarCajaHoy().catch(() => {}) }, 60000)
    return () => clearInterval(t)
  }, [visible, procesando, cargarCajaHoy])

  const { apertura, cargar: cargarApertura } = useAperturaStore()
  // Cierre ciego: el efectivo que debería haber no se muestra a quien no ve las diferencias.
  const ve = usePuedoVerDiferencias()
  useEffect(() => { if (visible) cargarApertura().catch(() => {}) }, [visible, cargarApertura, diaYaCerrado])
  const gastosEnEfectivo = gastosHoy.filter(g => g.cuentaId === null || g.cuentaId === cajaId).reduce((s, g) => s + g.monto, 0)
  return {
    efectivo: (apertura?.fondoInicial ?? 0) + (resumenHoy?.totalEfectivo ?? 0) - gastosEnEfectivo, cerrada: diaYaCerrado, listo: resumenHoy !== null && ve === true,
    abierta: apertura ? `desde ${new Date(apertura.abiertaEn).toLocaleTimeString('es-AR', { hour: 'numeric', minute: '2-digit' })} · ${apertura.empleadoNombre}` : null,
  }
}

const Tecla = ({ children }: { children: string }) => (
  <kbd className="rounded-[5px] border border-borde-fuerte bg-fondo px-1.5 py-px font-mono text-[11px] text-texto-2">{children}</kbd>
)

export const Sidebar = () => {
  const { activeModule, modulosVisibles, setModule, subseccion, pedir } = useNavigationStore()
  const negocio = useNegocioStore(s => s.datos)
  const usuario = useSessionStore(s => s.usuario)
  const logout = useAuthGlobalStore(s => s.logout)
  const bloquear = useAuthGlobalStore(s => s.bloquear)
  // El dueño no ficha: "Terminar mi turno" es para los empleados.
  const ficha = useAuthGlobalStore(s => !!s.usuario?.empleadoId && !s.usuario.esAdminGeneral)
  const terminarTurno = () => {
    useAuthGlobalStore.getState().terminarTurno()
      .then(h => { if (h) toast.success(`Salida registrada a las ${h}`) })
      .catch(e => { console.error('terminar turno', e); toast.error('No se pudo registrar la salida') })
  }
  const licencia = useLicenciaStore(s => s.estado)
  const enLinea = useEnLinea()
  const [contraido, setContraido] = useState(leerContraido)
  const verCaja = modulosVisibles.includes('caja-diaria')
  const caja = useCajaDelDia(verCaja)
  const simple = useMenuSimple()
  useCargarAvisosMenu(!simple)
  const avisos = useAvisosMenu()

  const alternar = () => {
    const nuevo = !contraido
    setContraido(nuevo)
    try { localStorage.setItem(CLAVE_CONTRAIDO, nuevo ? '1' : '0') } catch { /* sin almacenamiento: no se recuerda */ }
  }

  // Recepción se ve si se ve Proveedores (usa su permiso).
  // 42e: con permiso de Precios pero no de Productos y precios, el ítem igual aparece (abre en Precios).
  const soloPrecios = !modulosVisibles.includes('inventario') && modulosVisibles.includes('lista-precios')
  const visible = (id: ItemMenu) => modulosVisibles.includes(id === 'recepcion' ? 'proveedores' : id) || (id === 'inventario' && soloPrecios)
  const grupos = (simple
    ? [{ id: 'simple', label: null, modulos: MENU_SIMPLE }]
    : gruposMenu({ agenda: visible('agenda'), veFinanzas: visible('finanzas') }))
    .map(g => ({ ...g, modulos: g.modulos.filter(visible) }))
    .filter(g => g.modulos.length > 0)
  const enRecepcion = activeModule === 'proveedores' && SECCIONES_RECEPCION.includes(subseccion ?? '')
  const etiqueta = (id: ItemMenu) => (id === 'recepcion' ? 'Recepción' : simple && id === 'caja-diaria' ? 'Mi caja' : MODULES.find(m => m.id === id)?.label ?? id)
  // Números rojos (no en el menú simple).
  const badge = (id: ItemMenu) => (simple ? 0 : id === 'recepcion' ? avisos.recepcion : id === 'ordenes-trabajo' ? avisos.ot : 0)
  const nombre = negocio.nombreNegocio.trim()
  const iniciales = (usuario?.nombre ?? 'Velora').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase()

  const ir = (id: ItemMenu) => {
    if (id === 'recepcion') pedir({ modulo: 'proveedores', seccion: 'recepciones' })
    else if (id === 'inventario' && soloPrecios) pedir({ modulo: 'inventario', seccion: 'precios' })
    else setModule(id)
  }

  const item = (id: ItemMenu, grande = false) => {
    const activo = id === 'recepcion' ? enRecepcion : activeModule === id && !(id === 'proveedores' && enRecepcion)
    const Icono = ICONOS[id]
    const n = badge(id)
    const texto = n ? `${etiqueta(id)} (${n} ${id === 'recepcion' ? 'por controlar' : 'para entregar'})` : etiqueta(id)
    return (
      <button key={id} type="button" onClick={() => ir(id)} aria-current={activo ? 'page' : undefined}
        title={contraido ? texto : undefined} aria-label={n ? texto : undefined}
        className={cn(
          'relative flex w-full items-center gap-2.5 rounded-control border text-left transition-colors duration-150',
          grande ? 'py-3 text-[15.5px]' : 'py-[7px] text-seccion',
          contraido ? 'justify-center px-0' : grande ? 'px-3' : 'px-2.5',
          activo ? 'border-borde bg-superficie font-medium text-texto' : 'border-transparent text-texto-2 hover:bg-superficie/60 hover:text-texto',
        )}>
        <Icono size={grande ? 20 : 16} strokeWidth={1.8} aria-hidden="true" className={cn('shrink-0', activo ? 'text-acento' : 'text-texto-3')} />
        {!contraido && <span className="min-w-0 flex-1 truncate">{etiqueta(id)}</span>}
        {n > 0 && (contraido
          ? <span aria-hidden="true" className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-acento" />
          : <span aria-hidden="true" className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[9px] bg-acento px-[5px] text-[11px] font-semibold text-white">{n}</span>)}
        {!contraido && activo && !n && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-acento" />}
      </button>
    )
  }

  return (
    <nav aria-label="Menú principal"
      className={cn('flex h-full shrink-0 select-none flex-col gap-4 overflow-hidden bg-fondo py-4 text-texto transition-[width] duration-200',
        contraido ? 'w-[68px] px-2.5' : 'w-[240px] px-3.5')}>
      {/* Lo de arriba (marca, módulos y Configuración) scrollea; la tarjeta de la caja y el usuario
          queda siempre fija abajo. */}
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-1">
      {/* Marca (Logo.dc.html): ícono + "velora" y debajo el nombre del negocio; contraído, solo el ícono. */}
      <div className={cn('flex items-center gap-2', contraido ? 'flex-col px-0' : 'px-1.5 py-1')}>
        {contraido
          ? <Logo variante="icono" tamano={32} />
          : <span className="min-w-0 flex-1" title={nombre || undefined}><Logo tamano={32} subtitulo={nombre || undefined} className="max-w-full" /></span>}
        <button type="button" onClick={alternar} aria-label={contraido ? 'Mostrar el menú completo' : 'Contraer el menú'}
          title={contraido ? 'Mostrar el menú completo' : 'Contraer el menú'}
          className="rounded-control p-1.5 text-texto-3 hover:bg-superficie hover:text-texto">
          {contraido ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      {grupos.map(g => (
        <div key={g.id} className="flex flex-col gap-0.5">
          {g.label && (contraido
            ? <div aria-hidden="true" className="mx-auto mb-1 h-px w-6 bg-borde" />
            : <div className="px-2.5 pb-1 font-mono text-etiqueta uppercase text-texto-3">{g.label}</div>)}
          {g.modulos.map(id => item(id, simple))}
        </div>
      ))}

      <div className="flex-grow" />
      {/* Ayuda y Configuración, abajo y separadas (con menú simple, solo Ayuda). */}
      <div className="flex flex-col gap-0.5 border-t border-borde pt-2.5">
        {visible('ayuda') && item('ayuda')}
        {!simple && visible('configuracion') && item('configuracion')}
      </div>
      </div>

      {contraido ? (
        <div className="flex shrink-0 flex-col items-center gap-2 rounded-tarjeta border border-borde bg-superficie py-2.5" title={`${usuario?.nombre ?? ''} · ${usuario?.rol ?? ''}`}>
          {!enLinea && <span title={`Sin conexión. ${AYUDA_SIN_CONEXION}`}><WifiOff size={15} className="text-alerta" aria-label="Sin conexión" /></span>}
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-superficie-suave text-[11px] font-semibold text-texto-2">{iniciales}</span>
          <button type="button" onClick={bloquear} aria-label="Bloquear" title="Bloquear (Ctrl+L)"
            className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto"><Lock size={15} /></button>
          {ficha && <button type="button" onClick={terminarTurno} aria-label="Terminar mi turno" title="Terminar mi turno: registra tu salida y bloquea"
            className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto"><TimerOff size={15} /></button>}
          <button type="button" onClick={() => logout()} aria-label="Cerrar sesión" title="Cerrar sesión"
            className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-error"><LogOut size={15} /></button>
        </div>
      ) : (
        <div className="flex shrink-0 flex-col gap-2.5 rounded-tarjeta border border-borde bg-superficie p-3.5">
          {/* Caja del día (solo quien ve la Caja). */}
          {verCaja && (
            <button type="button" onClick={() => setModule('caja-diaria')} className="flex flex-col gap-1.5 text-left" title="Ir a la Caja">
              <span className="flex items-center gap-2 text-seccion font-medium">
                <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', caja.cerrada ? 'bg-texto-3' : caja.abierta ? 'bg-ok' : 'bg-alerta')} />
                {simple ? (caja.cerrada ? 'Tu caja está cerrada' : caja.abierta ? 'Tu caja está abierta' : 'Tu caja está sin abrir')
                  : caja.cerrada ? 'Caja cerrada' : caja.abierta ? 'Caja abierta' : 'Caja sin abrir'}
              </span>
              <span className="font-mono text-[20px] font-semibold tracking-[-0.01em] tabular-nums">{caja.listo ? formatearPesos(caja.efectivo) : '—'}</span>
              <span className="text-[12px] text-texto-3">{caja.abierta && !caja.cerrada ? `Efectivo en caja · ${caja.abierta}` : 'Efectivo de hoy'}</span>
            </button>
          )}
          {verCaja && (
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-texto-2">
              <Tecla>F2</Tecla>Cobrar
              <span className="ml-1.5"><Tecla>F4</Tecla></span>Gasto
            </div>
          )}
          <div className={cn('flex items-center gap-2.5', verCaja && 'border-t border-borde pt-2.5')}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[11px] font-semibold text-texto-2">{iniciales}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-seccion font-medium">{usuario?.nombre ?? 'Sin sesión'}</div>
              {usuario?.rol && <div className="truncate text-[12px] text-texto-2">{usuario.rol}</div>}
            </div>
            <button type="button" onClick={bloquear} aria-label="Bloquear" title="Bloquear (Ctrl+L)"
              className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto"><Lock size={15} /></button>
            <button type="button" onClick={() => logout()} aria-label="Cerrar sesión" title="Cerrar sesión"
              className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-error"><LogOut size={15} /></button>
          </div>
          {ficha && (
            <button type="button" onClick={terminarTurno} title="Registra tu salida y bloquea Velora"
              className="flex h-8 items-center justify-center gap-1.5 rounded-pastilla border border-borde-fuerte text-[12px] text-texto hover:bg-superficie-suave">
              <TimerOff size={13} aria-hidden="true" />Terminar mi turno
            </button>
          )}
          <div className="font-mono text-etiqueta uppercase text-texto-3">
            {lineaLicencia(licencia)}{enLinea ? ' · En línea' : ''}
          </div>
          {!enLinea && (
            <div role="status" className="flex items-start gap-2 rounded-control bg-alerta-suave px-2.5 py-2 text-[12px] text-alerta">
              <WifiOff size={14} className="mt-px shrink-0" aria-hidden="true" />
              <span><strong className="font-medium">Sin conexión.</strong> {AYUDA_SIN_CONEXION}</span>
            </div>
          )}
        </div>
      )}
    </nav>
  )
}

