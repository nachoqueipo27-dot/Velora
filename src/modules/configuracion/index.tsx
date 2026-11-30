import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useConfigStore } from '../../store/configStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { DatosNegocio } from './DatosNegocio'
import { UsuariosRoles } from './UsuariosRoles'
import { Funciones } from './Funciones'
import { Categorias } from './Categorias'
import { CategoriasGastos } from './CategoriasGastos'
import { EtiquetasOT } from './EtiquetasOT'
import { PlantillasOT } from './PlantillasOT'
import { MotivosCancelacion } from './MotivosCancelacion'
import { Multimoneda } from './Multimoneda'
import { AlertasGlobales } from './AlertasGlobales'
import { IrADiseno } from './IrADiseno'
import { HistorialActividad } from './HistorialActividad'
import { Backup } from './Backup'
import { ConfigGeneral } from './ConfigGeneral'
import { ConfigApariencia } from './ConfigApariencia'
import { ConfigPuntoVenta } from './ConfigPuntoVenta'
import { ConfigInventario } from './ConfigInventario'
import { ConfigFinanzas } from './ConfigFinanzas'
import { Licencia } from './Licencia'
import { ConfigEmpleados } from './ConfigEmpleados'
import { ConfigTicket } from './ConfigTicket'
import { ConfigConectores } from './ConfigConectores'
import { ConfigPantallaExterna } from './ConfigPantallaExterna'
import { Dispositivos } from './Dispositivos'
import { ConfigAvisos } from './ConfigAvisos'
import { ConfigAgenda } from './ConfigAgenda'
import { ConfigFidelidad } from './fidelidad/ConfigFidelidad'
import { ConfigFacturacion } from './facturacion/ConfigFacturacion'
import { ActualizarSistema } from './ActualizarSistema'
import { AccesoRestringido } from '../../components/ui/AccesoRestringido'
import { useNavigationStore } from '../../store/navigationStore'

type Seccion =
  | 'negocio' | 'usuarios' | 'funciones' | 'categorias' | 'cat-gastos' | 'etiquetas'
  | 'plantillas' | 'motivos' | 'general' | 'punto-venta' | 'multimoneda' | 'alertas'
  | 'pdf' | 'historial' | 'backup' | 'licencia' | 'inventario' | 'finanzas' | 'empleados' | 'ticket' | 'conectores' | 'pantalla' | 'dispositivos' | 'apariencia' | 'avisos' | 'agenda' | 'fidelidad' | 'facturacion' | 'actualizar'

interface Opcion { id: Seccion | null; titulo: string; ayuda: string; proximamente?: boolean }

// Configuracion.dc.html: grupos de tarjetas; cada una dice qué se configura ahí.
const GRUPOS: { titulo: string; items: Opcion[] }[] = [
  { titulo: 'Negocio', items: [
    { id: 'negocio', titulo: 'Datos del negocio', ayuda: 'Nombre, dirección, logo y horario del local. Salen en tickets y PDFs.' },
    { id: 'funciones', titulo: 'Funciones', ayuda: 'Qué módulos aparecen en el menú.' },
    { id: 'general', titulo: 'General', ayuda: 'Opciones que valen para todas las pantallas, como el sonido del lector.' },
    { id: 'apariencia', titulo: 'Apariencia', ayuda: 'Las animaciones de esta computadora: siempre, según Windows o reducidas.' },
    { id: 'avisos', titulo: 'Avisos por WhatsApp', ayuda: 'Los textos que se preparan para clientes y proveedores (OT lista, turnos, saldos…) y cuáles se avisan.' },
    { id: 'agenda', titulo: 'Agenda', ayuda: 'La vista y la franja de la agenda de turnos, los sobreturnos, las señas y los recursos (camilla, sillón de lavado).' },
    { id: 'fidelidad', titulo: 'Fidelidad', ayuda: 'Premios para las clientas que vuelven (sellos, puntos, niveles, cumpleaños), cómo se calcula su estado e importar el historial desde Excel.' },
  ]},
  { titulo: 'Punto de venta', items: [
    { id: 'punto-venta', titulo: 'Punto de venta', ayuda: 'Qué hacer con un código desconocido y el plazo para cambios y devoluciones.' },
    { id: 'facturacion', titulo: 'Facturación', ayuda: 'Ticket de Velora o factura electrónica de ARCA: la conexión, cuándo facturar y los comprobantes en cola.' },
    { id: 'motivos', titulo: 'Motivos de cancelación', ayuda: 'Las razones que se eligen al cancelar una venta u orden.' },
    { id: 'pantalla', titulo: 'Pantalla externa', ayuda: 'Monitores extra para mostrarle la venta al cliente (con el QR y el vuelto) o pasar videos e imágenes.' },
    { id: 'conectores', titulo: 'Conectores', ayuda: 'Mercado Pago (QR y transferencias verificadas), Tiendanube y Mercado Libre (stock y ventas online) y Excel.' },
  ]},
  { titulo: 'Inventario', items: [
    { id: 'inventario', titulo: 'Inventario', ayuda: 'Con cuántos días de anticipación avisar los lotes por vencer.' },
    { id: 'categorias', titulo: 'Categorías de productos', ayuda: 'Para ordenar el inventario, filtrar y aumentar precios por categoría.' },
    { id: 'alertas', titulo: 'Alertas', ayuda: 'Stock mínimo por defecto y los umbrales que disparan avisos.' },
  ]},
  { titulo: 'Finanzas', items: [
    { id: 'finanzas', titulo: 'Finanzas', ayuda: 'Dólar preferido y cómo se redondea el precio sugerido.' },
    { id: 'multimoneda', titulo: 'Monedas y cotización', ayuda: 'El dólar para los costos en USD y el recálculo de precios.' },
    { id: 'cat-gastos', titulo: 'Categorías de gastos', ayuda: 'Las que se eligen al cargar un gasto en la Caja.' },
  ]},
  { titulo: 'Usuarios y permisos', items: [
    { id: 'usuarios', titulo: 'Usuarios y permisos', ayuda: 'Quién entra a Velora y qué puede ver o cambiar cada rol.' },
    { id: 'empleados', titulo: 'Empleados', ayuda: 'Si cada empleado ficha su entrada al entrar con el PIN.' },
    { id: 'historial', titulo: 'Historial de actividad', ayuda: 'Quién hizo qué y cuándo: cambios de precio, cierres, devoluciones.' },
  ]},
  { titulo: 'Ticket y PDFs', items: [
    { id: 'ticket', titulo: 'Ticket de venta', ayuda: 'Impresora de tickets, ancho del papel, cajón, qué sale en el ticket y la vista previa.' },
    { id: 'pdf', titulo: 'Diseño de los documentos', ayuda: 'Logo, color, textos y partes de presupuestos, remitos, recibos y facturas. Ahora está en Documentos → Diseño.' },
    { id: 'etiquetas', titulo: 'Etiquetas de OT', ayuda: 'Etiquetas de color para agrupar las órdenes de trabajo.' },
    { id: 'plantillas', titulo: 'Plantillas de OT', ayuda: 'Trabajos que se repiten, para crear la orden más rápido.' },
  ]},
  { titulo: 'Backup y licencia', items: [
    { id: 'backup', titulo: 'Copias de seguridad', ayuda: 'Backup automático de tus datos, el espacio que ocupa y cómo recuperarlo.' },
    { id: 'licencia', titulo: 'Licencia y soporte', ayuda: 'Tu licencia, la PC vinculada y el contacto de soporte.' },
    { id: 'actualizar', titulo: 'Actualizar sistema', ayuda: 'Velora se actualiza sola en un momento tranquilo: qué trae cada versión, cuándo se instala y reiniciar la app.' },
    { id: 'dispositivos', titulo: 'Dispositivos', ayuda: 'Las computadoras de tu licencia multi-local: quién usa cada una ahora, en qué local está, y desvincular las que ya no uses.' },
  ]},
]

const TITULO = Object.fromEntries(GRUPOS.flatMap(g => g.items).filter(i => i.id).map(i => [i.id, i.titulo])) as Record<Seccion, string>

const Configuracion = () => {
  const cargarTodo = useConfigStore(s => s.cargarTodo)
  const [seccion, setSeccion] = useState<Seccion | null>(null)
  // Licencia y soporte: solo el dueño.
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)

  useEffect(() => { void cargarTodo() }, [cargarTodo])

  // Otra pantalla pide abrir una sección (ej. Ticket → Datos del negocio para el link de reseñas).
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('configuracion')
    if (p && p.seccion in TITULO) setSeccion(p.seccion as Seccion)
  }, [pedido])

  // Solo el dueño: Licencia y soporte, y Dispositivos (tampoco se abren pidiéndolas desde otra pantalla).
  const soloDueno = (s: Seccion) => s === 'licencia' || s === 'dispositivos'

  const render = (s: Seccion) => {
    if (soloDueno(s) && !soyDueno) return <AccesoRestringido />
    switch (s) {
      case 'negocio': return <DatosNegocio />
      case 'usuarios': return <UsuariosRoles />
      case 'funciones': return <Funciones />
      case 'categorias': return <Categorias />
      case 'cat-gastos': return <CategoriasGastos />
      case 'etiquetas': return <EtiquetasOT />
      case 'plantillas': return <PlantillasOT />
      case 'motivos': return <MotivosCancelacion />
      case 'general': return <ConfigGeneral />
      case 'apariencia': return <ConfigApariencia />
      case 'punto-venta': return <ConfigPuntoVenta />
      case 'inventario': return <ConfigInventario />
      case 'finanzas': return <ConfigFinanzas />
      case 'multimoneda': return <Multimoneda />
      case 'alertas': return <AlertasGlobales />
      case 'pdf': return <IrADiseno />
      case 'historial': return <HistorialActividad />
      case 'backup': return <Backup />
      case 'licencia': return <Licencia />
      case 'empleados': return <ConfigEmpleados />
      case 'ticket': return <ConfigTicket />
      case 'conectores': return <ConfigConectores />
      case 'pantalla': return <ConfigPantallaExterna />
      case 'dispositivos': return <Dispositivos />
      case 'avisos': return <ConfigAvisos />
      case 'agenda': return <ConfigAgenda />
      case 'fidelidad': return <ConfigFidelidad />
      case 'facturacion': return <ConfigFacturacion />
      case 'actualizar': return <ActualizarSistema />
    }
  }

  if (seccion) {
    return (
      <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
        <button type="button" onClick={() => setSeccion(null)} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto">
          <ArrowLeft size={14} />Configuración<span className="text-texto-3">· {TITULO[seccion]}</span>
        </button>
        <div className="rounded-panel border border-borde bg-superficie p-6">{render(seccion)}</div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      <p className="px-1 text-seccion text-texto-2">Cada opción explica debajo qué hace antes de activarla.</p>
      {GRUPOS.map(g => {
        const items = g.items.filter(i => !i.id || !soloDueno(i.id) || soyDueno)
        if (items.length === 0) return null
        return (
          <section key={g.titulo} className="flex flex-col gap-2.5">
            <div className="px-1 font-mono text-etiqueta uppercase text-texto-3">{g.titulo}</div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {items.map(i => (
                <button key={i.titulo} type="button" disabled={i.proximamente || !i.id} onClick={() => i.id && setSeccion(i.id)}
                  className={cn('flex min-h-[92px] flex-col gap-1.5 rounded-tarjeta border border-borde bg-superficie p-4 text-left transition-colors',
                    i.proximamente ? 'cursor-not-allowed opacity-60' : 'hover:border-borde-fuerte')}>
                  <span className="flex items-center justify-between gap-2 text-[15px] font-semibold">
                    {i.titulo}
                    {i.proximamente
                      ? <span className="rounded-pastilla border border-borde px-2 py-0.5 text-[11px] font-normal text-texto-3">Próximamente</span>
                      : <ArrowRight size={15} className="text-texto-3" aria-hidden="true" />}
                  </span>
                  <span className="text-[13px] leading-snug text-texto-2">{i.ayuda}</span>
                </button>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export default Configuracion
