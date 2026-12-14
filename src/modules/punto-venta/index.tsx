import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePosStore } from '../../store/posStore'
import { GrillaProductos } from './GrillaProductos'
import { PanelVenta, type ListaVenta } from './PanelVenta'
import { ModalConfirmacion } from './ModalConfirmacion'
import { DialogoPeso } from './DialogoPeso'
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
import { useAtajosStore } from '../../store/atajosStore'
import { proximoNumeroVenta } from '../../lib/pos'
import { AvisoCambioPendiente } from './CambiosPendientes'
import { CobroListo } from './CobroListo'
import { asegurarCajaAbierta } from '../../lib/caja/apertura'
import { usePromosStore } from '../../lib/promociones'
import { useMPStore } from '../../lib/mercadopago'
import { mostrarGracias } from '../../lib/pantalla/cliente'
import { BarraEtiquetaBalanza } from '../../components/escaneo/EtiquetaBalanza'
import type { EtiquetaPendiente } from '../../lib/balanza'
import type { ResultadoCodigo } from '../../lib/codigos'
import { useRecarga } from '../../lib/refrescar'
import { useInventarioStore } from '../../store/inventarioStore'
import type { ValorComprobante } from './comprobante'
import { MINORISTA, useListasPrecio } from '../../lib/listasPrecio'
import { useNavigationStore } from '../../store/navigationStore'
import { PedidosOnline } from './pedidos/PedidosOnline'

// Punto de venta (42e, PosNuevo.dc.html): a la izquierda el buscador y el escaneo, las categorías y
// la grilla de productos; a la derecha la venta. El cobro (ModalConfirmacion) es el de siempre.
// Escaneo: código desconocido (Alta rápida, Borrador, Producto X, avisar), etiquetas de balanza
// (también con el PLU sin asignar), packs y códigos internos, como antes. Un producto por kg sin
// etiqueta abre "Cuánto pesa". F2 o doble Enter (dos Enter en menos de 400 ms sin texto) cobran.

const horaActual = () => new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
const DOBLE_ENTER_MS = 400
const hayDialogo = () => !!document.querySelector('[role="dialog"][aria-modal="true"]')

/** El aviso "Agregado: X · cantidad" con Deshacer, durante 4 segundos. */
const AvisoAgregado = () => {
  const ultimo = usePosStore(s => s.ultimoAgregado)
  useEffect(() => {
    if (!ultimo) return
    const t = setTimeout(() => usePosStore.getState().cerrarAgregado(), 4000)
    return () => clearTimeout(t)
  }, [ultimo])
  if (!ultimo) return null
  const [nombre, ...resto] = ultimo.texto.split(' · ')
  return (
    <div role="status" className="absolute right-[calc(clamp(360px,32vw,430px)+36px)] top-[18px] z-30 flex items-center gap-3 rounded-[14px] bg-texto py-3 pl-4 pr-3.5 text-[13.5px] text-superficie shadow-xl animate-fade-slide-down">
      <span className="text-ok-suave" aria-hidden="true">✓</span>
      <span>Agregado: <strong className="font-semibold">{nombre}</strong>{resto.length ? ` · ${resto.join(' · ')}` : ''}</span>
      <button type="button" onClick={() => usePosStore.getState().deshacerAgregado()}
        className="h-7 rounded-pastilla border border-texto-2 px-2.5 text-[12.5px] text-superficie hover:bg-texto-2/40">Deshacer</button>
    </div>
  )
}

const PuntoVenta = () => {
  const { sumarProducto, sumarEtiqueta, agregarLibre, agregarProducto } = usePosStore()
  const puedeCobrar = usePermiso('punto-venta') === 'editar'

  // Número que va a tener la venta (próximo correlativo) y la hora; se recalcula al cambiar el
  // carrito y después de cada cobro, por si otro cobro lo usó antes.
  const carritoLargo = usePosStore(s => s.carrito.length)
  const [numero, setNumero] = useState<number | null>(null)
  const [hora, setHora] = useState(horaActual())
  const procesando = usePosStore(s => s.procesando)
  useEffect(() => {
    if (procesando) return
    proximoNumeroVenta().then(setNumero).catch(e => console.error('próximo número de venta', e))
  }, [carritoLargo, procesando])
  useEffect(() => { const t = setInterval(() => setHora(horaActual()), 30000); return () => clearInterval(t) }, [])

  // Mercado Pago: si la cuenta está conectada aparece "QR Mercado Pago" (lo guardado, y se refresca).
  useEffect(() => { void useMPStore.getState().cargar().then(() => useMPStore.getState().actualizar().catch(() => {})) }, [])
  // Promociones automáticas: se cargan al entrar y se aplican al carrito.
  useEffect(() => { usePromosStore.getState().cargar().then(() => usePosStore.getState().recalcularPromos()).catch(e => console.error('promociones', e)) }, [])
  // F5 / ↻ (41): vuelve a leer productos, precios y promociones; el carrito queda como está.
  useRecarga('punto-venta', async () => {
    await useInventarioStore.getState().cargarProductos()
    await usePromosStore.getState().cargar()
    await useListasPrecio.getState().cargar().catch(() => {})
    usePosStore.getState().recalcularPromos()
    proximoNumeroVenta().then(setNumero).catch(() => {})
  })

  // ─── Cobrar (o guardar el presupuesto) ─────────────────────────────────
  const [confirmar, setConfirmar] = useState(false)
  const [comprobanteCobro, setComprobanteCobro] = useState<number | 'ticket' | null>(null)
  const ultimoComprobante = useRef<ValorComprobante>('ticket')
  const guardarPresupuesto = async () => {
    const s = usePosStore.getState()
    const conLibre = s.carrito.some(i => i.tipoItem === 'libre')
    try {
      await s.guardarComoPresupuesto()
      if (conLibre) toast.info('El Producto X no se pasó al presupuesto.')
      toast.success('Presupuesto guardado: está en Presupuestos. No se cobró nada.')
    } catch (e) {
      console.error('presupuesto desde el POS', e)
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar el presupuesto')
    }
  }
  const cobrar = async (comprobante: ValorComprobante = ultimoComprobante.current) => {
    if (usePosStore.getState().carrito.length === 0 || !puedeCobrar) return
    if (comprobante === 'presupuesto') { await guardarPresupuesto(); return }
    // La primera venta del día abre la caja (fondo inicial).
    if (await asegurarCajaAbierta()) { setComprobanteCobro(comprobante); setConfirmar(true) }
  }
  // F2 (atajo global) con carrito: abre el cobro.
  const pedidoCobro = useAtajosStore(s => s.pedidoCobro)
  useEffect(() => { if (pedidoCobro > 0) void cobrar() }, [pedidoCobro]) // eslint-disable-line react-hooks/exhaustive-deps

  // Doble Enter: dos Enter seguidos en menos de 400 ms, sin texto en el buscador ni un diálogo abierto.
  useEffect(() => {
    let ultimo = 0
    const f = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') { ultimo = 0; return }
      const el = document.activeElement
      const conTexto = (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.value.trim() !== '') || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
      if (conTexto || hayDialogo()) { ultimo = 0; return }
      const ahora = performance.now()
      if (ultimo && ahora - ultimo < DOBLE_ENTER_MS) { ultimo = 0; e.preventDefault(); void cobrar() }
      else ultimo = ahora
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }) // usa el cobrar de este render

  // ─── Agregar y escanear ────────────────────────────────────────────────
  const puedeDarAlta = usePermiso('inventario') === 'editar'
  const accionEnter = useEscaneoStore(s => s.config.accionDesconocido)
  const [desconocido, setDesconocido] = useState<string | null>(null) // barra de opciones
  const [alta, setAlta] = useState<string | null>(null)               // panel de alta rápida
  const [productoX, setProductoX] = useState<string | null>(null)     // diálogo "Producto X"
  const [pedirCantidad, setPedirCantidad] = useState<Producto | null>(null) // metros, litros
  const [pesar, setPesar] = useState<Producto | null>(null)           // kg sin etiqueta
  const [etiqueta, setEtiqueta] = useState<EtiquetaPendiente | null>(null) // balanza: PLU sin cargar

  const vendible = (p: Producto) => {
    if (!p.activo) { toast.error(`«${p.nombre}» está desactivado`); return false }
    if (p.borrador || p.precio <= 0) { toast.info(`«${p.nombre}» es un borrador sin precio: completalo en Productos y precios`); return false }
    return true
  }
  /** Un toque en la grilla: por kg pide el peso; lo demás se agrega (como antes). */
  const tocar = useCallback((p: Producto) => {
    if (p.unidadMedida === 'kilogramo') { setPesar(p); return }
    void agregarProducto(p.id, p.tipo)
  }, [agregarProducto])
  /** Un producto escaneado: por kg pide el peso, por metro o litro la cantidad; un pack suma sus unidades. */
  const sumarEscaneado = useCallback((p: Producto, unidades: number) => {
    if (!vendible(p)) return
    if (p.unidadMedida === 'kilogramo') setPesar(p)
    else if (permiteDecimales(p.unidadMedida)) setPedirCantidad(p)
    else sumarProducto(p, unidades)
  }, [sumarProducto])
  /** Etiqueta de balanza: directo a la venta con su peso (y, si trae precio, su importe). */
  const sumarDeBalanza = useCallback((r: ResultadoCodigo) => {
    if (!vendible(r.producto)) return
    sumarEtiqueta(r.producto, r.unidades, r.balanza?.trae === 'precio' ? r.balanza.importe : null)
  }, [sumarEtiqueta])

  useEscaneoEnModulo('punto-venta', ({ codigo, resultado, etiqueta: pendiente }) => {
    setDesconocido(null) // un escaneo nuevo cierra la barra
    setEtiqueta(null)
    setPesar(null)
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
          toast.success('Guardado como borrador. Completalo en Productos y precios → Productos por completar.')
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
    usePosStore.getState().setComprobante(null)
    setLista({ venta: v, vuelto })
  }
  const cerrarLista = useCallback(() => setLista(null), [])

  // Listas de precios (42e): el desplegable aparece con más de una activa; la grilla y el peso
  // muestran el precio de la lista elegida.
  const listasGuardadas = useListasPrecio(s => s.listas)
  const fijos = useListasPrecio(s => s.fijos)
  const listaId = usePosStore(s => s.listaId)
  useEffect(() => { void useListasPrecio.getState().cargar().catch(e => console.error('listas de precios', e)) }, [])
  const listas: ListaVenta[] = useMemo(() => [{ id: null, nombre: MINORISTA }, ...listasGuardadas.filter(l => l.activa).map(l => ({ id: l.id, nombre: l.nombre }))], [listasGuardadas])
  const precioDe = useCallback((p: Producto) => useListasPrecio.getState().precio(p.precio, p.id, listaId), [listaId, fijos, listasGuardadas]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative flex h-full gap-3.5 overflow-hidden bg-fondo p-4 pl-1 text-cuerpo text-texto">
      <section className="flex min-w-0 flex-1 flex-col">
        <GrillaProductos onAgregar={tocar} precioDe={precioDe} aviso={<>
          <AvisoCambioPendiente />
          {etiqueta ? (
            <div className="shrink-0 [&>div]:mb-0">
              <BarraEtiquetaBalanza pendiente={etiqueta} puedeAsignar={puedeDarAlta} onCerrar={() => setEtiqueta(null)}
                onAsignado={r => { setEtiqueta(null); sumarDeBalanza(r) }} />
            </div>
          ) : desconocido && (
            <div className="shrink-0 [&>div]:mb-0">
              <BarraCodigoDesconocido codigo={desconocido} puedeDarAlta={puedeDarAlta} accionEnter={accionEnter}
                onElegir={op => void elegir(op)} onCerrar={cerrarBarra} />
            </div>
          )}
        </>} />
      </section>

      <PanelVenta numero={numero} hora={hora} puedeCobrar={puedeCobrar}
        onCobrar={c => { ultimoComprobante.current = c; void cobrar(c) }}
        listas={listas} listaId={listaId} onLista={id => usePosStore.getState().setLista(id)} />

      <AvisoAgregado />
      <ModalConfirmacion open={confirmar} comprobante={comprobanteCobro} onClose={() => setConfirmar(false)} onVenta={onVenta} />
      <CobroListo venta={lista?.venta ?? null} vuelto={lista?.vuelto ?? 0} onCerrar={cerrarLista} />

      {alta && (
        <AltaRapida codigo={alta} contexto="pos" onCerrar={() => setAlta(null)}
          onCreado={(p, borrador) => {
            setAlta(null)
            if (borrador) toast.success('Guardado como borrador. Completalo en Productos y precios → Productos por completar.')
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
      {pesar && (
        <DialogoPeso producto={pesar} precio={precioDe(pesar)} onCerrar={() => setPesar(null)}
          onConfirmar={kg => { sumarProducto(pesar, kg); setPesar(null) }} />
      )}
    </div>
  )
}

/**
 * 52: Ventas → Pedidos online es una sección del Punto de venta (el menú la abre con pedir
 * { seccion: 'pedidos' }). Con los pedidos a la vista, la venta no escucha el lector ni F2: sigue
 * guardada en el posStore y vuelve al tocar Punto de Venta o Pasar a venta.
 */
const Ventas = () => {
  const [vista, setVista] = useState<'venta' | 'pedidos'>('venta')
  const [abrir, setAbrir] = useState<string | null>(null)
  const pedido = useNavigationStore(s => s.pedido)
  const setSubseccion = useNavigationStore(s => s.setSubseccion)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('punto-venta')
    if (!p) return
    if (p.seccion === 'pedidos') { setVista('pedidos'); setAbrir(p.nombre ?? null) }
    else if (p.seccion === 'venta') setVista('venta')
  }, [pedido])
  useEffect(() => { setSubseccion(vista === 'pedidos' ? 'pedidos' : null) }, [vista, setSubseccion])
  useEffect(() => () => setSubseccion(null), [setSubseccion])
  return vista === 'pedidos' ? <PedidosOnline abrir={abrir} onVenta={() => setVista('venta')} /> : <PuntoVenta />
}

export default Ventas
