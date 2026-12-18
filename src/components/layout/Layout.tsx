import { useEffect, useState } from 'react'
import { PanelSync } from '../sync/PanelSync'
import { Sidebar } from './Sidebar'
import { BarraSuperior } from './BarraSuperior'
import { AvisoEscaneo } from './AvisoEscaneo'
import { BuscadorGlobal } from './BuscadorGlobal'
import { useAtajosGlobales } from '../../hooks/useAtajosGlobales'
import { useBloqueoInactividad } from '../../hooks/useBloqueoInactividad'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useAtajosStore } from '../../store/atajosStore'
import { ModalGasto } from '../../modules/caja-diaria/components/ModalGasto'
import { useEtiquetasStore } from '../../store/etiquetasStore'
import { useLectorCodigos } from '../../hooks/useLectorCodigos'
import { useEscaneoStore } from '../../store/escaneoStore'
import { PantallaErrorBase } from './PantallaErrorBase'
import { useNavigationStore } from '../../store/navigationStore'
import { useNegocioStore } from '../../store/negocioStore'
import { modulosVisiblesDe, useRubros } from '../../lib/modulos'
import { useDisenoDocs } from '../../lib/documentos/diseno'
import { useInitDb } from '../../hooks/useInitDb'
import { usePermisosStore } from '../../lib/permisos'
import { ToastContainer } from '../ui/ToastContainer'
import { DialogoAutorizacion } from '../autorizacion/DialogoAutorizacion'
import { DobleLlave } from '../autorizacion/DobleLlave'
import { DialogoCodigosPin } from '../../modules/empleados/CodigoPin'
import { DialogoVentaEscaneada } from '../ticket/DialogoVentaEscaneada'
import { AvisoPedidoOnline } from './AvisoPedidoOnline'
import { CartelMozo } from './CartelMozo'
import { DialogoApertura } from '../caja/DialogoApertura'
import { AccesoRestringido } from '../ui/AccesoRestringido'
import { Logo } from '../marca/Logo'
import { usePantallasExternas } from '../../lib/pantalla/monitores'
import { usePantallaCliente } from '../../lib/pantalla/cliente'
import { AvisoPantallaNueva } from '../pantalla/AvisoPantallaNueva'
import { FuncionApagada } from '../ui/FuncionApagada'
import { AvisoRubro } from '../../modules/dashboard/AvisoRubro'
import { ServicioActualizaciones } from '../actualizacion/ServicioActualizaciones'
import { SoloPrecios } from '../../modules/inventario/SoloPrecios'
import { limpiarSoporte } from '../../lib/ayuda/soporteArchivos'
import { ServicioFidelidad } from '../fidelidad/ServicioFidelidad'

// Importar todos los módulos
import Dashboard from '../../modules/dashboard'
import Reportes from '../../modules/reportes'
import Clientes from '../../modules/clientes'
import Empleados from '../../modules/empleados'
import Inventario from '../../modules/inventario'
import Proveedores from '../../modules/proveedores'
import ListaPrecios from '../../modules/lista-precios'
import Presupuestos from '../../modules/presupuestos'
import OrdenesTrabajo from '../../modules/ordenes-trabajo'
import Agenda from '../../modules/agenda'
import PuntoVenta from '../../modules/punto-venta'
import CajaDiaria from '../../modules/caja-diaria'
import Devoluciones from '../../modules/devoluciones'
import Finanzas from '../../modules/finanzas'
import Documentos from '../../modules/documentos'
import Gastronomia from '../../modules/gastronomia'
import Configuracion from '../../modules/configuracion'
import Ayuda from '../../modules/ayuda'
import { TourAyuda } from '../../modules/ayuda/Tour'
import { PanelAyudaPantalla } from '../../modules/ayuda/PanelPantalla'

const MODULE_COMPONENTS = {
  'dashboard':       Dashboard,
  'reportes':        Reportes,
  'clientes':        Clientes,
  'empleados':       Empleados,
  'inventario':      Inventario,
  'proveedores':     Proveedores,
  'lista-precios':   ListaPrecios,
  'presupuestos':    Presupuestos,
  'ordenes-trabajo': OrdenesTrabajo,
  'agenda':          Agenda,
  'punto-venta':     PuntoVenta,
  'caja-diaria':     CajaDiaria,
  'devoluciones':    Devoluciones,
  'finanzas':        Finanzas,
  'documentos':      Documentos,
  'gastronomia':     Gastronomia,
  'configuracion':   Configuracion,
  'ayuda':           Ayuda,
}

export const Layout = () => {
  const { activeModule, actualizarModulosVisibles, apagada } = useNavigationStore()
  const rubros = useRubros()
  const { cargado: negocioCargado, cargar: cargarNegocio } = useNegocioStore()
  const ActiveComponent = MODULE_COMPONENTS[activeModule]
  const { ready, error } = useInitDb()
  const { niveles, listo: permisosListos } = usePermisosStore()
  // F5 / ↻ en una pantalla sin recarga propia: se vuelve a montar (los stores, como el carrito, quedan).
  const [remontes, setRemontes] = useState(0)

  // Datos del negocio (nombre, logo, funciones) desde la base, apenas abre.
  useEffect(() => { if (ready) cargarNegocio().catch(e => console.error('cargarNegocio', e)) }, [ready, cargarNegocio])
  // 42d: al abrir, se borran las capturas y diagnósticos de soporte de más de 30 días.
  useEffect(() => { if (ready) void limpiarSoporte() }, [ready])
  // 42b: el diseño de los documentos (lo leen los PDF).
  useEffect(() => { if (ready && negocioCargado) void useDisenoDocs.getState().cargar().catch(e => console.error('diseño de los documentos', e)) }, [ready, negocioCargado])

  // Lector de códigos de barras: uno solo para toda la app, con sus opciones (sonido, etc.).
  useLectorCodigos()
  // Ctrl+K (buscador), F1 (ayuda de la pantalla), F2 (cobrar), F4 (gasto) y Ctrl+L (bloquear).
  useAtajosGlobales()
  // Bloqueo por inactividad (Configuración → General). Bloqueada, la app queda inerte debajo.
  useBloqueoInactividad()
  const bloqueado = useAuthGlobalStore(s => s.bloqueado)
  // Pantalla externa (Configuración → Punto de venta → Pantalla externa): ventanas en los monitores
  // extra y el estado de la venta para la pantalla del cliente.
  const pantallasListas = ready && !!negocioCargado
  usePantallasExternas(pantallasListas)
  usePantallaCliente(pantallasListas)
  const { gastoAbierto, cerrarGasto } = useAtajosStore()
  const cargarEscaneo = useEscaneoStore(s => s.cargar)
  useEffect(() => { if (ready) cargarEscaneo().catch(e => console.error('cargarEscaneo', e)) }, [ready, cargarEscaneo])
  // Preferencias de etiquetas (para el aviso de reimprimir después de un aumento).
  const cargarEtiquetas = useEtiquetasStore(s => s.cargar)
  useEffect(() => { if (ready) cargarEtiquetas().catch(e => console.error('cargarEtiquetas', e)) }, [ready, cargarEtiquetas])

  // 59: las pantallas que se ven, según los módulos prendidos (Configuración → Más funciones) y los permisos del rol.
  useEffect(() => {
    if (permisosListos && negocioCargado) actualizarModulosVisibles(modulosVisiblesDe(rubros))
  }, [rubros, niveles, permisosListos, negocioCargado, actualizarModulosVisibles])

  // Primero el error: si la base no abrió, `ready` nunca llega a true.
  if (error) return <PantallaErrorBase error={error} />

  if (!ready || !permisosListos || !negocioCargado) return (
    <div className="flex h-screen flex-col items-center justify-center gap-5 bg-fondo text-texto">
      <div className="animate-pulse">
        <Logo tamano={48} />
      </div>
      <span className="font-mono text-etiqueta uppercase text-texto-3">Iniciando…</span>
    </div>
  )

  // Marco: menú lateral | (barra superior, pantalla, barra inferior).
  // Los avisos de actualización, licencia y reimprimir van en la barra superior.
  return (
    <div className="flex h-screen overflow-hidden bg-fondo text-texto" inert={bloqueado}>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col border-l border-borde">
        <BarraSuperior onRemontar={() => setRemontes(n => n + 1)} />
        <main className="min-h-0 flex-1 overflow-hidden">
          {/* 42e: con permiso de Precios pero no de Productos y precios, solo la pestaña Precios. */}
          {activeModule === 'inventario' && niveles.inventario === 'sin_acceso' && niveles['lista-precios'] !== 'sin_acceso' && apagada !== 'listas' ? <SoloPrecios />
            : niveles[activeModule] === 'sin_acceso' ? <AccesoRestringido />
            // 59: se llegó por un link a una pantalla de un módulo apagado.
            : apagada ? <FuncionApagada modulo={apagada} />
            // Doble llave: Finanzas y Reportes vuelven a pedir la contraseña (Configuración → General).
            : activeModule === 'finanzas' || activeModule === 'reportes'
              ? <DobleLlave key={activeModule} modulo={activeModule} titulo={activeModule === 'finanzas' ? 'Finanzas' : 'Reportes'}><ActiveComponent key={remontes} /></DobleLlave>
              : <ActiveComponent key={remontes} />}
        </main>
      </div>

      <AvisoEscaneo />
      <BuscadorGlobal />
      {/* F4: formulario de gasto de Caja desde cualquier pantalla. */}
      <ModalGasto open={gastoAbierto} onClose={cerrarGasto} />
      {/* PIN del superior para una acción sensible (lib/autorizacion.ts). */}
      <DialogoAutorizacion />
      {/* Código temporal para crear el PIN: se muestra una sola vez. */}
      <DialogoCodigosPin />
      {/* Ticket escaneado desde cualquier pantalla: la venta con Devolución o cambio. */}
      <DialogoVentaEscaneada />
      <AvisoPedidoOnline />
      {/* 55: "Llaman al mozo": encima de todo, con la carta activa. */}
      <CartelMozo />
      {/* Abrir la caja con el fondo inicial (la primera venta o cobro del día). */}
      <DialogoApertura />
      <AvisoPantallaNueva />
      {/* Multi-local: primera sincronización, unirse con datos propios y PC sin local. */}
      <PanelSync />
      {/* Actualizaciones (41): búsqueda, instalación en un momento tranquilo y novedades. */}
      <ServicioActualizaciones />
      <ServicioFidelidad />
      {/* Ayuda (42b): el ? de cada pantalla (F1) y el tour "Mostrarme cómo". */}
      <PanelAyudaPantalla />
      <TourAyuda />
      {/* 59: una sola vez, al dueño de un comercio que ya usaba Velora: qué rubro le elegimos. */}
      <AvisoRubro />
      <ToastContainer />
    </div>
  )
}
