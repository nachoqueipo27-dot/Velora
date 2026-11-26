import { useEffect } from 'react'
import { Navbar } from './Navbar'
import { StatusBar } from './StatusBar'
import { AvisoActualizacion } from './AvisoActualizacion'
import { AvisoLicencia } from './AvisoLicencia'
import { AvisoEscaneo } from './AvisoEscaneo'
import { AvisoReimprimir } from './AvisoReimprimir'
import { useEtiquetasStore } from '../../store/etiquetasStore'
import { useLectorCodigos } from '../../hooks/useLectorCodigos'
import { useEscaneoStore } from '../../store/escaneoStore'
import { PantallaErrorBase } from './PantallaErrorBase'
import { useNavigationStore } from '../../store/navigationStore'
import { useNegocioStore } from '../../store/negocioStore'
import { useInitDb } from '../../hooks/useInitDb'
import { usePermisosStore } from '../../lib/permisos'
import { ToastContainer } from '../ui/ToastContainer'
import { AccesoRestringido } from '../ui/AccesoRestringido'
import { VeloraLogo } from '../ui/VeloraLogo'
import { cn } from '../../lib/utils'
import { TODOS_LOS_IDS } from '../../modules/onboarding/types'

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
import Finanzas from '../../modules/finanzas'
import PDFs from '../../modules/pdfs'
import Configuracion from '../../modules/configuracion'
import Uso from '../../modules/uso'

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
  'finanzas':        Finanzas,
  'pdfs':            PDFs,
  'configuracion':   Configuracion,
  'uso':             Uso,
}

export const Layout = () => {
  const { activeModule, actualizarModulosVisibles, isDropdownOpen, closeDropdown } = useNavigationStore()
  const funcionesHabilitadas = useNegocioStore(s => s.datos.funcionesHabilitadas)
  const { cargado: negocioCargado, cargar: cargarNegocio } = useNegocioStore()
  const ActiveComponent = MODULE_COMPONENTS[activeModule]
  const { ready, error } = useInitDb()
  const { niveles, listo: permisosListos } = usePermisosStore()

  // Datos del negocio (nombre, logo, funciones) desde la base, apenas abre.
  useEffect(() => { if (ready) cargarNegocio().catch(e => console.error('cargarNegocio', e)) }, [ready, cargarNegocio])

  // Lector de códigos de barras: uno solo para toda la app, con sus opciones (sonido, etc.).
  useLectorCodigos()
  const cargarEscaneo = useEscaneoStore(s => s.cargar)
  useEffect(() => { if (ready) cargarEscaneo().catch(e => console.error('cargarEscaneo', e)) }, [ready, cargarEscaneo])
  // Preferencias de etiquetas (para el aviso de reimprimir después de un aumento).
  const cargarEtiquetas = useEtiquetasStore(s => s.cargar)
  useEffect(() => { if (ready) cargarEtiquetas().catch(e => console.error('cargarEtiquetas', e)) }, [ready, cargarEtiquetas])

  // Filtrar módulos visibles según funciones habilitadas en el onboarding/config y permisos del rol.
  useEffect(() => {
    // Sin configurar (p. ej. se borraron los datos locales): todas, igual que en Funciones.
    if (permisosListos && negocioCargado) actualizarModulosVisibles(funcionesHabilitadas ?? TODOS_LOS_IDS)
  }, [funcionesHabilitadas, niveles, permisosListos, negocioCargado, actualizarModulosVisibles])

  // Primero el error: si la base no abrió, `ready` nunca llega a true.
  if (error) return <PantallaErrorBase error={error} />

  if (!ready || !permisosListos || !negocioCargado) return (
    <div className="flex h-screen flex-col items-center justify-center gap-6 bg-[#0A0A0A] light:bg-[#FAFAFA]">
      <div className="animate-pulse">
        <VeloraLogo size={64} variant="auto" />
      </div>
      <span className="text-[11px] text-[#606060] tracking-widest uppercase">Iniciando...</span>
    </div>
  )

  return (
    <div className={cn(
      'flex flex-col h-screen overflow-hidden',
      'bg-[#0A0A0A] text-white',
      'light:bg-[#FAFAFA] light:text-[#0A0A0A]',
    )}>
      <AvisoLicencia />
      <AvisoActualizacion />
      <Navbar />
      <main className="flex-1 overflow-hidden">
        {niveles[activeModule] === 'sin_acceso' ? <AccesoRestringido /> : <ActiveComponent />}
      </main>
      <StatusBar />

      {/* Overlay difuminado del menú de módulos.
          Vive acá (no en Navbar) para quedar como hermano de <main> y del <header>:
          con z-40 tapa y difumina todo el contenido del módulo activo, mientras el
          Navbar (z-50) queda por encima, sin difuminar y con sus botones usables.
          Siempre montado y animado sólo con opacidad, así el fade se ve tanto al
          abrir como al cerrar; `pointer-events-none` lo vuelve inerte con el menú
          cerrado para no bloquear ninguna interacción. */}
      <div
        onClick={closeDropdown}
        aria-hidden="true"
        className={cn(
          'fixed inset-0 z-40 backdrop-blur-sm transition-opacity duration-200',
          'bg-black/40 light:bg-black/20',
          isDropdownOpen ? 'opacity-100' : 'opacity-0 pointer-events-none',
        )}
      />

      <AvisoReimprimir />
      <AvisoEscaneo />
      <ToastContainer />
    </div>
  )
}
