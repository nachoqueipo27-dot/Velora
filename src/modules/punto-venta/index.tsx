import { numeroVenta } from '../../lib/ticket/contenido'
import { useCallback, useEffect, useState } from 'react'
import { usePosStore } from '../../store/posStore'
import { BuscadorProducto } from './BuscadorProducto'
import { Carrito } from './Carrito'
import { ResumenVenta } from './ResumenVenta'
import { ModalConfirmacion } from './ModalConfirmacion'
import type { VentaPOS } from '../../types/pos'
import { toast } from '../../store/toastStore'
import { useEscaneoEnModulo } from '../../lib/escaneo'
import { usePermiso } from '../../lib/permisos'
import { useEscaneoStore } from '../../store/escaneoStore'
import { crearBorrador } from '../../lib/altaDesdeEscaneo'
import { registrarActividad } from '../../lib/registrarActividad'
import { permiteDecimales, type Producto } from '../../types/inventario'
import { AltaRapida } from '../../components/escaneo/AltaRapida'
import { BarraCodigoDesconocido, type OpcionDesconocido } from './escaneo/BarraCodigoDesconocido'
import { DialogoCantidad, DialogoProductoX } from './escaneo/Dialogos'
import { useSessionStore } from '../../store/sessionStore'
import { useAtajosStore } from '../../store/atajosStore'
import { proximoNumeroVenta } from '../../lib/pos'
import { AvisoCambioPendiente } from './CambiosPendientes'
import { BotonEnEspera, ListaEnEspera } from './VentasEnEspera'
import { CobroListo } from './CobroListo'
import { asegurarCajaAbierta } from '../../lib/caja/apertura'
import { usePromosStore } from '../../lib/promociones'
import { useMPStore } from '../../lib/mercadopago'
import { mostrarGracias } from '../../lib/pantalla/cliente'
import { BarraEtiquetaBalanza } from '../../components/escaneo/EtiquetaBalanza'
import { BotonCamara } from '../../components/escaneo/BotonCamara'
import type { EtiquetaPendiente } from '../../lib/balanza'
import type { ResultadoCodigo } from '../../lib/codigos'
import { useRecarga } from '../../lib/refrescar'
import { useInventarioStore } from '../../store/inventarioStore'

const horaActual = () => new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })

const PuntoVenta = () => {
  const { carrito, limpiarCarrito, sumarProducto, sumarEtiqueta, agregarLibre, empleadoPOS } = usePosStore()
  const usuario = useSessionStore(s => s.usuario)
  const cajero = empleadoPOS?.nombre ?? usuario?.nombre ?? null
  const lectorVisto = useEscaneoStore(s => s.lectorVisto)
  const puedeCobrar = usePermiso('punto-venta') === 'editar'

  // Número que va a tener la venta (próximo correlativo) y la hora; se recalcula al cambiar el
  // carrito y después de cada cobro, por si otro cobro lo usó antes.
  const [numero, setNumero] = useState<number | null>(null)
  const [hora, setHora] = useState(horaActual())
  const procesando = usePosStore(s => s.procesando)
  useEffect(() => {
    if (procesando) return
    proximoNumeroVenta().then(setNumero).catch(e => console.error('próximo número de venta', e))
  }, [carrito.length, procesando])
  useEffect(() => { const t = setInterval(() => setHora(horaActual()), 30000); return () => clearInterval(t) }, [])

  // F2 (atajo global) con carrito: abre el cobro.
  const pedidoCobro = useAtajosStore(s => s.pedidoCobro)
  useEffect(() => {
    if (pedidoCobro > 0 && usePosStore.getState().carrito.length > 0 && puedeCobrar) void cobrar()
  }, [pedidoCobro]) // eslint-disable-line react-hooks/exhaustive-deps
  const [confirmar, setConfirmar] = useState(false)
  // Promociones automáticas: se cargan al entrar y se aplican al carrito.
  // Mercado Pago: si la cuenta está conectada aparece "QR Mercado Pago" (lo guardado, y se refresca).
  useEffect(() => { void useMPStore.getState().cargar().then(() => useMPStore.getState().actualizar().catch(() => {})) }, [])
  useEffect(() => { usePromosStore.getState().cargar().then(() => usePosStore.getState().recalcularPromos()).catch(e => console.error('promociones', e)) }, [])
  // F5 / ↻ (41): vuelve a leer productos, precios y promociones; el carrito queda como está.
  useRecarga('punto-venta', async () => {
    await useInventarioStore.getState().cargarProductos()
    await usePromosStore.getState().cargar()
    usePosStore.getState().recalcularPromos()
    proximoNumeroVenta().then(setNumero).catch(() => {})
  })
  // La primera venta del día abre la caja (fondo inicial).
  const cobrar = async () => { if (await asegurarCajaAbierta()) setConfirmar(true) }

  // ─── Lector de códigos ───────────────────────────────────────────────
  const puedeDarAlta = usePermiso('inventario') === 'editar'
  const accionEnter = useEscaneoStore(s => s.config.accionDesconocido)
  const [desconocido, setDesconocido] = useState<string | null>(null) // barra de opciones
  const [alta, setAlta] = useState<string | null>(null)               // panel de alta rápida
  const [productoX, setProductoX] = useState<string | null>(null)     // diálogo "Producto X"
  const [pedirCantidad, setPedirCantidad] = useState<Producto | null>(null) // kg / metros
  const [etiqueta, setEtiqueta] = useState<EtiquetaPendiente | null>(null) // balanza: PLU sin cargar

  /** Suma un producto escaneado: por peso o metro pide la cantidad; un pack suma sus unidades. */
  const sumarEscaneado = useCallback((p: Producto, unidades: number) => {
    if (!p.activo) { toast.error(`«${p.nombre}» está desactivado`); return }
    if (p.borrador || p.precio <= 0) { toast.info(`«${p.nombre}» es un borrador sin precio: completalo en Inventario`); return }
    if (permiteDecimales(p.unidadMedida)) setPedirCantidad(p)
    else sumarProducto(p, unidades)
  }, [sumarProducto])

  /** Etiqueta de balanza: directo al carrito (sin preguntar la cantidad); con precio, el subtotal es el de la etiqueta. */
  const sumarDeBalanza = useCallback((r: ResultadoCodigo) => {
    const p = r.producto
    if (!p.activo) { toast.error(`«${p.nombre}» está desactivado`); return }
    if (p.borrador || p.precio <= 0) { toast.info(`«${p.nombre}» es un borrador sin precio: completalo en Inventario`); return }
    sumarEtiqueta(p, r.unidades, r.balanza?.trae === 'precio' ? r.balanza.importe : null)
  }, [sumarEtiqueta])

  useEscaneoEnModulo('punto-venta', ({ codigo, resultado, etiqueta: pendiente }) => {
    setDesconocido(null) // un escaneo nuevo cierra la barra
    setEtiqueta(null)
    if (resultado?.balanza) { sumarDeBalanza(resultado); return }
    if (resultado) { sumarEscaneado(resultado.producto, resultado.unidades); return }
    if (pendiente) { setEtiqueta(pendiente); return }
    // Que Enter y los números vayan a la barra y no a un campo de texto.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setDesconocido(codigo)
  })

  const cerrarBarra = useCallback(() => setDesconocido(null), [])
  const elegir = useCallback(async (opcion: OpcionDesconocido) => {
    const codigo = desconocido
    if (!codigo) return
    setDesconocido(null)
    try {
      switch (opcion) {
        case 'alta': setAlta(codigo); break
        case 'producto_x': setProductoX(codigo); break
        case 'borrador':
          await crearBorrador(codigo)
          toast.success('Guardado como borrador. Completalo en Inventario → Productos por completar.')
          break
        case 'avisar':
          await registrarActividad({
            modulo: 'Punto de Venta', accion: 'Pidió dar de alta un código',
            detalle: `El código ${codigo} se escaneó en el punto de venta y no está en el inventario.`,
          })
          toast.success('Aviso enviado: queda en el Historial de actividad.')
          break
      }
    } catch (e) {
      console.error('código desconocido', e)
      toast.error(e instanceof Error ? e.message : 'No se pudo completar la acción')
    }
  }, [desconocido])

  // Cierre del cobro: la venta registrada, el ticket (según Configuración → Ticket) y WhatsApp.
  const [lista, setLista] = useState<{ venta: VentaPOS; vuelto: number } | null>(null)
  const onVenta = (v: VentaPOS, vuelto: number) => {
    // Pantalla del cliente: "¡Gracias por tu compra!" con el vuelto, el cupón y la reseña.
    mostrarGracias(v, vuelto)
    setConfirmar(false)
    setLista({ venta: v, vuelto })
  }
  const cerrarLista = useCallback(() => setLista(null), [])

  // Main.dc.html: a la izquierda el buscador, la barra de código desconocido y los productos;
  // a la derecha la venta actual (carrito, resumen y cobro), siempre entera a la vista.
  return (
    <div className="flex h-full gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
      <section className="flex min-w-0 flex-1 flex-col gap-4">
        <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-1 px-1">
          <p className="text-seccion text-texto-2">Escaneá un código o buscá por nombre. Cada escaneo suma una unidad.</p>
          <span className="flex items-center gap-3">
            <span className="font-mono text-etiqueta uppercase text-texto-3">
              {lectorVisto ? 'Lector listo' : 'Esperando lector'}{cajero ? ` · Cajero: ${cajero}` : ''}
            </span>
            <BotonCamara />
          </span>
        </header>
        <AvisoCambioPendiente />
        <div className="min-h-0 flex-1">
          <BuscadorProducto aviso={etiqueta ? (
            <div className="shrink-0 [&>div]:mb-0">
              <BarraEtiquetaBalanza pendiente={etiqueta} puedeAsignar={puedeDarAlta} onCerrar={() => setEtiqueta(null)}
                onAsignado={r => { setEtiqueta(null); sumarDeBalanza(r) }} />
            </div>
          ) : desconocido && (
            <div className="shrink-0 [&>div]:mb-0">
              <BarraCodigoDesconocido codigo={desconocido} puedeDarAlta={puedeDarAlta} accionEnter={accionEnter}
                onElegir={op => void elegir(op)} onCerrar={cerrarBarra} />
            </div>
          )} />
        </div>
      </section>

      <aside aria-label="Venta actual"
        className="flex w-[clamp(340px,32vw,440px)] shrink-0 flex-col overflow-hidden rounded-panel border border-borde bg-superficie">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-borde px-5 py-4">
          <div className="min-w-0">
            <div className="text-titulo font-semibold">
              Venta {numero !== null ? <span className="font-mono">{numeroVenta(numero)}</span> : 'actual'}
            </div>
            <div className="mt-0.5 font-mono text-etiqueta uppercase text-texto-3">
              Hoy · {hora} · {carrito.length} producto{carrito.length === 1 ? '' : 's'}
            </div>
          </div>
          <div className="flex shrink-0 gap-1.5">
          <BotonEnEspera />
          <button type="button" onClick={limpiarCarrito} disabled={carrito.length === 0}
            className="h-[34px] shrink-0 rounded-pastilla border border-borde-fuerte px-3 text-[13px] text-texto hover:bg-superficie-suave disabled:opacity-40">
            Vaciar
          </button>
          </div>
        </div>

        <ListaEnEspera />

        <Carrito />
        <ResumenVenta onConfirmar={() => void cobrar()} />
      </aside>

      <ModalConfirmacion open={confirmar} onClose={() => setConfirmar(false)} onVenta={onVenta} />
      <CobroListo venta={lista?.venta ?? null} vuelto={lista?.vuelto ?? 0} onCerrar={cerrarLista} />

      {alta && (
        <AltaRapida codigo={alta} contexto="pos" onCerrar={() => setAlta(null)}
          onCreado={(p, borrador) => {
            setAlta(null)
            if (borrador) toast.success('Guardado como borrador. Completalo en Inventario → Productos por completar.')
            else { toast.success(`«${p.nombre}» dado de alta`); sumarEscaneado(p, 1) }
          }} />
      )}
      {productoX && (
        <DialogoProductoX codigo={productoX} onCerrar={() => setProductoX(null)}
          onConfirmar={({ descripcion, precio }) => { agregarLibre({ descripcion, precio, codigo: productoX }); setProductoX(null) }} />
      )}
      {pedirCantidad && (
        <DialogoCantidad producto={pedirCantidad} onCerrar={() => setPedirCantidad(null)}
          onConfirmar={cantidad => { sumarProducto(pedirCantidad, cantidad); setPedirCantidad(null) }} />
      )}
    </div>
  )
}

export default PuntoVenta
