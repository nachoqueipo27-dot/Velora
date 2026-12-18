import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Armchair, AlarmClock, BarChart3, CalendarDays, CircleHelp, ClipboardList, FileStack, FileText, IdCard, Landmark, LayoutDashboard, LogOut, Package,
  PanelLeftClose, PanelLeftOpen, RotateCcw, ScanBarcode, Settings, ShoppingBag, Tags, TimerOff, Truck, Users, UtensilsCrossed, Wallet, WifiOff, Wrench, type LucideIcon,
} from 'lucide-react'
import { useNavigationStore, MODULES, gruposMenu, menuSimple, type ItemMenu } from '../../store/navigationStore'
import { useMenuSimple } from '../../lib/permisos'
import { modulosVisiblesDe, useRubros } from '../../lib/modulos'
import { rubroPorId } from '../../lib/rubros'
import { useAvisosMenu, useCargarAvisosMenu } from '../../lib/avisosMenu'
import { usePedidosOnline } from '../../lib/catalogo/pedidos'
import { conSalon, useGastronomia } from '../../lib/gastronomia/config'
import { useSalon } from '../../lib/gastronomia/salon'
import { hayNovedadSinVer, useActualizacion } from '../../lib/actualizador'
import { useNegocioStore } from '../../store/negocioStore'
import { useSessionStore } from '../../store/sessionStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'
import { useCajaStore } from '../../store/cajaStore'
import { usePosStore } from '../../store/posStore'
import { useAperturaStore } from '../../lib/caja/apertura'
import { usePuedoVerDiferencias } from '../../lib/caja/usoDiferencias'
import { listarCuentas } from '../../lib/finanzas/cuentas'
import { formatearPesos } from '../../lib/dinero'
import { cn } from '../../lib/utils'
import { useEnLinea } from '../../hooks/useEnLinea'
import { Logo } from '../marca/Logo'

// Menú lateral (42d; por módulos, 59; MenuRol.dc.html): logo y nombre del negocio, Inicio, los grupos por
// tarea (Salón y pedidos, Vender, Atender, Mercadería y Mi negocio o Control; el orden sale del rubro
// principal), Ayuda y Configuración abajo, separadas, y la tarjeta de estado: el efectivo de la caja del
// día (si se ve la Caja), usuario, aviso sin conexión y cerrar sesión. Solo muestra lo prendido
// (Configuración → Más funciones) que el rol puede ver. Se contrae a solo íconos. Con "Menú simple" (por rol; de fábrica, el Cajero): sin
// títulos, ítems grandes, "Mi caja" y abajo solo Ayuda. Números rojos: recepciones y OT a entregar.
// Al elegir una función el menú se contrae solo; contraído, tocar un ícono primero lo despliega
// (no navega) y recién en el menú completo se elige adónde ir.

const ICONOS: Record<ItemMenu, LucideIcon> = {
  'dashboard': LayoutDashboard,
  'punto-venta': ScanBarcode,
  'gastronomia': UtensilsCrossed,
  'salon': Armchair,
  'comandas-vivo': AlarmClock,
  'pedidos-online': ShoppingBag,
  'tienda-online': ShoppingBag,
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

const AYUDA_SIN_CONEXION = 'Velora sigue funcionando. Lo que necesita internet se pausa.'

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

export const Sidebar = () => {
  const { activeModule, modulosVisibles, setModule, subseccion, pedir } = useNavigationStore()
  const negocio = useNegocioStore(s => s.datos)
  const usuario = useSessionStore(s => s.usuario)
  const logout = useAuthGlobalStore(s => s.logout)
  // El dueño no ficha: "Terminar mi turno" es para los empleados.
  const ficha = useAuthGlobalStore(s => !!s.usuario?.empleadoId && !s.usuario.esAdminGeneral)
  const terminarTurno = () => {
    useAuthGlobalStore.getState().terminarTurno()
      .then(h => { if (h) toast.success(`Salida registrada a las ${h}`) })
      .catch(e => { console.error('terminar turno', e); toast.error('No se pudo registrar la salida') })
  }
  const enLinea = useEnLinea()
  const [contraido, setContraido] = useState(leerContraido)
  const verCaja = modulosVisibles.includes('caja-diaria')
  const caja = useCajaDelDia(verCaja)
  const simple = useMenuSimple()
  useCargarAvisosMenu(!simple)
  const avisos = useAvisosMenu()
  // 59: el menú sale de los módulos prendidos y del rubro principal.
  const rubros = useRubros()
  const modulos = modulosVisiblesDe(rubros)
  const negocioMenu = { modulos, familia: rubroPorId(rubros.rubro).familia }
  // 52: los pedidos por internet; 55: lo que piden las mesas. El salón, con el modo "Salón con mesas".
  const pedidosSinVer = usePedidosOnline(s => s.sinVer)
  const conMesas = useGastronomia(s => conSalon(s.config))
  const porConfirmar = useSalon(s => s.porConfirmar)
  // 45: punto terracota en Inicio con una versión nueva o novedades sin ver (se apaga al abrir el Inicio).
  const novedad = useActualizacion(hayNovedadSinVer)

  // Contraído, la lista es más corta y el scroll vuelve a 0: se guarda dónde estaba el menú completo
  // al contraerlo y se vuelve ahí al desplegarlo (en vez de arrancar desde arriba).
  const lista = useRef<HTMLDivElement>(null)
  const scrollDesplegado = useRef(0)
  useLayoutEffect(() => { if (!contraido && lista.current) lista.current.scrollTop = scrollDesplegado.current }, [contraido])
  const fijarContraido = (nuevo: boolean) => {
    if (nuevo && !contraido && lista.current) scrollDesplegado.current = lista.current.scrollTop
    setContraido(nuevo)
    try { localStorage.setItem(CLAVE_CONTRAIDO, nuevo ? '1' : '0') } catch { /* sin almacenamiento: no se recuerda */ }
  }
  const alternar = () => fijarContraido(!contraido)

  // Recepción se ve si se ve Proveedores (usa su permiso).
  // 42e: con permiso de Precios pero no de Productos y precios, el ítem igual aparece (abre en Precios).
  const soloPrecios = !modulosVisibles.includes('inventario') && modulosVisibles.includes('lista-precios')
  const veVentas = modulosVisibles.includes('punto-venta'), veGastro = modulosVisibles.includes('gastronomia')
  // Pedidos online (gastronomía) junta lo que piden las mesas (la carta) y lo que entra por internet.
  const veMesas = veGastro && modulos.includes('carta')
  const visible = (id: ItemMenu) => id === 'pedidos-online' ? veMesas || veVentas
    : id === 'tienda-online' ? veVentas
    : id === 'salon' ? veGastro && conMesas : id === 'comandas-vivo' ? veGastro
    : modulosVisibles.includes(id === 'recepcion' ? 'proveedores' : id) || (id === 'inventario' && soloPrecios)
  const grupos = (simple
    ? [{ id: 'simple', label: null, modulos: menuSimple(negocioMenu) }]
    : gruposMenu({ veFinanzas: visible('finanzas'), ...negocioMenu }))
    .map(g => ({ ...g, modulos: g.modulos.filter(visible) }))
    .filter(g => g.modulos.length > 0)
  const enRecepcion = activeModule === 'proveedores' && SECCIONES_RECEPCION.includes(subseccion ?? '')
  const enPedidos = activeModule === 'punto-venta' && subseccion === 'pedidos'
  // Gastronomía tiene su sección: Salón, Comandas en vivo, o Pedidos online (los de las mesas y la Carta).
  const seccionGastro = activeModule === 'gastronomia' ? (subseccion === 'salon' || subseccion === 'comandas' ? subseccion : 'pedidos') : null
  // Sin Stock, en Productos y precios solo quedan los servicios (o los precios).
  const soloServicios = !modulos.includes('stock') && modulos.includes('agenda')
  const etiqueta = (id: ItemMenu) => (id === 'recepcion' ? 'Recepción' : id === 'pedidos-online' ? 'Pedidos online' : id === 'tienda-online' ? 'Tienda online' : id === 'salon' ? 'Salón' : id === 'comandas-vivo' ? 'Comandas en vivo'
    : id === 'inventario' && soloServicios ? 'Servicios' : simple && id === 'caja-diaria' ? 'Mi caja' : MODULES.find(m => m.id === id)?.label ?? id)
  // Números rojos (no en el menú simple, salvo los pedidos: el mostrador los atiende).
  const badge = (id: ItemMenu) => (id === 'pedidos-online' ? (veVentas ? pedidosSinVer : 0) + (veMesas ? porConfirmar : 0) : id === 'tienda-online' ? pedidosSinVer
    : simple ? 0 : id === 'recepcion' ? avisos.recepcion : id === 'ordenes-trabajo' ? avisos.ot : 0)
  const nombre = negocio.nombreNegocio.trim()
  const iniciales = (usuario?.nombre ?? 'Velora').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase()

  const ir = (id: ItemMenu) => {
    // Contraído: el ícono despliega el menú; no va a la función.
    if (contraido) { fijarContraido(false); return }
    if (id === 'recepcion') pedir({ modulo: 'proveedores', seccion: 'recepciones' })
    else if (id === 'tienda-online') pedir({ modulo: 'punto-venta', seccion: 'pedidos' })
    // Con la carta, los de las mesas; si lo que hay sin abrir entró por internet, esos.
    else if (id === 'pedidos-online') pedir(veMesas && !(veVentas && pedidosSinVer > 0 && porConfirmar === 0) ? { modulo: 'gastronomia', seccion: 'pedidos' } : { modulo: 'punto-venta', seccion: 'pedidos' })
    else if (id === 'salon') pedir({ modulo: 'gastronomia', seccion: 'salon' })
    else if (id === 'comandas-vivo') pedir({ modulo: 'gastronomia', seccion: 'comandas' })
    else if (id === 'punto-venta' && enPedidos) pedir({ modulo: 'punto-venta', seccion: 'venta' })
    else if (id === 'inventario' && soloPrecios) pedir({ modulo: 'inventario', seccion: 'precios' })
    else setModule(id)
    fijarContraido(true)
  }

  const item = (id: ItemMenu, grande = false) => {
    const activo = id === 'recepcion' ? enRecepcion : id === 'pedidos-online' ? enPedidos || seccionGastro === 'pedidos' : id === 'tienda-online' ? enPedidos
      : id === 'salon' ? seccionGastro === 'salon' : id === 'comandas-vivo' ? seccionGastro === 'comandas'
      : activeModule === id && !(id === 'proveedores' && enRecepcion) && !(id === 'punto-venta' && enPedidos)
    const Icono = ICONOS[id]
    const n = badge(id)
    const punto = id === 'dashboard' && novedad && activeModule !== 'dashboard'
    const texto = n ? `${etiqueta(id)} (${n} ${id === 'recepcion' ? 'por controlar' : id === 'pedidos-online' || id === 'tienda-online' ? 'sin abrir' : 'para entregar'})` : punto ? `${etiqueta(id)} (novedades de Velora)` : etiqueta(id)
    return (
      <button key={id} type="button" onClick={() => ir(id)} aria-current={activo ? 'page' : undefined}
        title={contraido ? `${texto} · tocá para desplegar el menú` : undefined} aria-label={n || punto ? texto : undefined}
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
        {punto && (contraido
          ? <span aria-hidden="true" className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-acento" />
          : <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-acento" />)}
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
      <div ref={lista} className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-1">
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
          {ficha && <button type="button" onClick={terminarTurno} aria-label="Terminar mi turno" title="Terminar mi turno: registra tu salida y bloquea"
            className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto"><TimerOff size={15} /></button>}
          <button type="button" onClick={() => logout()} aria-label="Cerrar sesión" title="Cerrar sesión"
            className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-error"><LogOut size={15} /></button>
        </div>
      ) : (
        <div className="flex shrink-0 flex-col gap-2.5 rounded-tarjeta border border-borde bg-superficie p-3.5">
          {/* Caja del día (solo quien ve la Caja). */}
          {verCaja && (
            <button type="button" onClick={() => { setModule('caja-diaria'); fijarContraido(true) }} className="flex flex-col gap-1.5 text-left"
              title={caja.abierta && !caja.cerrada ? `Efectivo en caja · ${caja.abierta}. Ir a la Caja` : 'Ir a la Caja'}>
              <span className="flex items-center gap-2 text-seccion font-medium">
                <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', caja.cerrada ? 'bg-texto-3' : caja.abierta ? 'bg-ok' : 'bg-alerta')} />
                {simple ? (caja.cerrada ? 'Tu caja está cerrada' : caja.abierta ? 'Tu caja está abierta' : 'Tu caja está sin abrir')
                  : caja.cerrada ? 'Caja cerrada' : caja.abierta ? 'Caja abierta' : 'Caja sin abrir'}
              </span>
              <span className="font-mono text-[20px] font-semibold tracking-[-0.01em] tabular-nums">{caja.listo ? formatearPesos(caja.efectivo) : '—'}</span>
            </button>
          )}
          <div className={cn('flex items-center gap-2.5', verCaja && 'border-t border-borde pt-2.5')}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[11px] font-semibold text-texto-2">{iniciales}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-seccion font-medium">{usuario?.nombre ?? 'Sin sesión'}</div>
              {usuario?.rol && <div className="truncate text-[12px] text-texto-2">{usuario.rol}</div>}
            </div>
            <button type="button" onClick={() => logout()} aria-label="Cerrar sesión" title="Cerrar sesión"
              className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-error"><LogOut size={15} /></button>
          </div>
          {ficha && (
            <button type="button" onClick={terminarTurno} title="Registra tu salida y bloquea Velora"
              className="flex h-8 items-center justify-center gap-1.5 rounded-pastilla border border-borde-fuerte text-[12px] text-texto hover:bg-superficie-suave">
              <TimerOff size={13} aria-hidden="true" />Terminar mi turno
            </button>
          )}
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

