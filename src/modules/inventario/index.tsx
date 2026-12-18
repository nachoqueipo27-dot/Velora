import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useInventarioStore } from '../../store/inventarioStore'
import { useNavigationStore } from '../../store/navigationStore'
import type { Producto } from '../../types/inventario'
import { ListadoProductos, type FiltroLista } from './ListadoProductos'
import { ModalProducto } from './ModalProducto'
import { Boton, Segmentado } from '../../components/ui/kit'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { FichaProducto } from './FichaProducto'
import { ReporteRotacion } from './ReporteRotacion'
import { InformeRentabilidad } from './InformeRentabilidad'
import { QuePedir } from './QuePedir'
import { AccesoRestringido } from '../../components/ui/AccesoRestringido'
import { usePermiso } from '../../lib/permisos'
import { useEscaneoEnModulo } from '../../lib/escaneo'
import { toast } from '../../store/toastStore'
import { useEscaneoStore } from '../../store/escaneoStore'
import { AltaRapida } from '../../components/escaneo/AltaRapida'
import { BarraEtiquetaBalanza } from '../../components/escaneo/EtiquetaBalanza'
import type { EtiquetaPendiente } from '../../lib/balanza'
import { useIngresoStore, numeroIngreso, type ResumenIngresoAbierto } from '../../store/ingresoStore'
import { SesionIngreso } from './ingreso/SesionIngreso'
import { HistorialIngresos } from './ingreso/HistorialIngresos'
import { ImprimirEtiquetas } from './etiquetas/ImprimirEtiquetas'
import { HojaMostrador } from './etiquetas/HojaMostrador'
import { useEtiquetasStore, type DestinoEtiquetas, type PedidoItem } from '../../store/etiquetasStore'
import { Plus, PackagePlus, Tags, ClipboardList, FileDown, FileUp } from 'lucide-react'
import { TodosLosLocales } from './TodosLosLocales'
import { Servicios } from './Servicios'
import { Paquetes } from './paquetes/Paquetes'
import { leerInfoCajas } from '../../lib/miCaja'
import { useRecarga } from '../../lib/refrescar'
import ListaPrecios from '../lista-precios'
import { useModulo } from '../../lib/modulos'

// Excel (desde 3.4.0): se carga recién al usarlo (SheetJS pesa).
const AsistenteImportar = lazy(() => import('../importar/AsistenteImportar'))

// Inventario (Inventario.dc.html): cabecera con el resumen y las acciones (Agregar stock,
// Imprimir etiquetas, Hoja de mostrador, Nuevo producto) y las pestañas de la sección.

type Seccion = 'productos' | 'precios' | 'conjuntos' | 'servicios' | 'paquetes' | 'que-pedir' | 'ingresos' | 'etiquetas' | 'mostrador' | 'rotacion' | 'rentabilidad' | 'locales'

// 42d: Productos y precios. "Precios" es la Lista de precios de antes (su permiso es el de lista-precios).
const PESTANAS: { id: Seccion; label: string }[] = [
  { id: 'productos',    label: 'Productos' },
  { id: 'precios',      label: 'Precios' },
  { id: 'conjuntos',    label: 'Conjuntos' },
  { id: 'servicios',    label: 'Servicios' },
  { id: 'paquetes',     label: 'Paquetes' },
  { id: 'que-pedir',    label: 'Qué pedir' },
  { id: 'ingresos',     label: 'Ingresos' },
  { id: 'etiquetas',    label: 'Etiquetas' },
  { id: 'mostrador',    label: 'Hoja de mostrador' },
  { id: 'rotacion',     label: 'Rotación' },
  { id: 'rentabilidad', label: 'Rentabilidad' },
]

const Inventario = () => {
  const { cargarProductos, cargarCategorias, productoSeleccionado, seleccionarProducto, productos } = useInventarioStore()
  const [pedida, setSeccion] = useState<Seccion>('productos')
  // Multi-local con el stock saliendo de los movimientos y más de un local: "Todos los locales".
  const [variosLocales, setVariosLocales] = useState(false)
  useEffect(() => {
    leerInfoCajas().then(i => setVariosLocales(i.stockPorLocal && i.locales.length > 1)).catch(() => setVariosLocales(false))
  }, [])
  const ed = useEdicion('inventario')
  const [nuevo, setNuevo] = useState(false)
  // Servicios (39b): "Nuevo servicio" abre el editor de la pestaña.
  const [nuevoServicio, setNuevoServicio] = useState(false)
  // Paquetes (39c): "Nuevo paquete" abre su modal.
  const [nuevoPaquete, setNuevoPaquete] = useState(false)
  const [importar, setImportar] = useState(false)
  // Pedido del onboarding («¿Ya tenés tus productos en un Excel?»): se abre cuando los permisos están listos.
  const [pedidoImportar, setPedidoImportar] = useState(false)
  // Inicio pide abrir "Productos por completar".
  const [filtroInicial, setFiltroInicial] = useState<FiltroLista | undefined>(undefined)
  const [claveListado, setClaveListado] = useState(0)
  const pedido = useNavigationStore(s => s.pedido)
  const verPrecios = useNavigationStore(s => s.modulosVisibles.includes('lista-precios'))
  // 59: cada pestaña, con su módulo prendido. Los servicios y paquetes que ya hay se ven aunque la Agenda esté sacada.
  const conStock = useModulo('stock'), conCodigos = useModulo('cod'), conAgenda = useModulo('agenda')
  const seVePestana = (id: Seccion) => id === 'precios' ? verPrecios : id === 'etiquetas' || id === 'mostrador' ? conCodigos
    : id === 'servicios' || id === 'paquetes' ? conAgenda || productos.some(p => p.tipo === (id === 'servicios' ? 'servicio' : 'paquete')) : conStock
  const seccion = seVePestana(pedida) ? pedida : PESTANAS.find(t => seVePestana(t.id))?.id ?? 'productos'
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('inventario')
    if (p?.seccion === 'por-completar') { seleccionarProducto(null); setSeccion('productos'); setFiltroInicial('completar'); setClaveListado(k => k + 1) }
    if (p?.seccion === 'importar') setPedidoImportar(true)
    if (p?.seccion === 'que-pedir') { seleccionarProducto(null); setSeccion('que-pedir') }
    if (p?.seccion === 'locales') { seleccionarProducto(null); setSeccion('locales') }
    if (p?.seccion === 'servicios') { seleccionarProducto(null); setSeccion('servicios') }
    // 42b: "Llevarme ahí" de la Ayuda.
    if (p?.seccion === 'etiquetas' || p?.seccion === 'paquetes') { seleccionarProducto(null); setSeccion(p.seccion) }
    // 42d: la ruta y los pedidos de Lista de precios.
    if (p?.seccion === 'precios' && verPrecios) { seleccionarProducto(null); setSeccion('precios') }
  }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps
  // Costos, márgenes y rentabilidad: solo quien edita Inventario.
  const verCostos = usePermiso('inventario') === 'editar'
  // La rentabilidad es un reporte de ganancia: además, Finanzas (el Encargado no la ve).
  const verGanancia = verCostos && usePermiso('finanzas') !== 'sin_acceso'

  useEffect(() => {
    cargarProductos()
    cargarCategorias()
  }, [cargarProductos, cargarCategorias])
  // F5 / ↻ (41): vuelve a leer sin perder la sección, el filtro ni el producto abierto.
  useRecarga('inventario', () => Promise.all([cargarProductos(), cargarCategorias()]))

  const verFicha = (p: Producto) => seleccionarProducto(p)

  // Exportar a Excel: sin costos si el rol no los ve.
  const exportar = async () => {
    try {
      const { exportarInventario } = await import('../../lib/excel/exportar')
      if (await exportarInventario()) toast.success('Inventario exportado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo exportar') }
  }

  // Lector: código conocido → abre la ficha; desconocido → Alta rápida (si puede editar).
  const puedeDarAlta = usePermiso('inventario') === 'editar'
  const [altaCodigo, setAltaCodigo] = useState<string | null>(null)
  const [etiqueta, setEtiqueta] = useState<EtiquetaPendiente | null>(null) // balanza: PLU sin cargar
  useEffect(() => { if (pedidoImportar && puedeDarAlta) { setImportar(true); setPedidoImportar(false) } }, [pedidoImportar, puedeDarAlta])

  // ─── Agregar stock ────────────────────────────────────────────────────
  const { abrir: abrirIngreso, buscarAbierto, descartar: descartarIngreso } = useIngresoStore()
  const [enIngreso, setEnIngreso] = useState(false)
  const [ingresoPendiente, setIngresoPendiente] = useState<ResumenIngresoAbierto | null>(null)
  const revisarPendiente = () => {
    if (!puedeDarAlta) { setIngresoPendiente(null); return }
    buscarAbierto().then(setIngresoPendiente).catch(e => console.error('ingreso abierto', e))
  }
  useEffect(revisarPendiente, [puedeDarAlta]) // eslint-disable-line react-hooks/exhaustive-deps
  const iniciarIngreso = async () => {
    try { await abrirIngreso(); setIngresoPendiente(null); setEnIngreso(true) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo abrir el ingreso') }
  }
  const descartarPendiente = async () => {
    if (!ingresoPendiente) return
    try { await descartarIngreso(ingresoPendiente.id); setIngresoPendiente(null); toast.info('Ingreso descartado: el stock no cambió') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo descartar') }
  }

  useEscaneoEnModulo('inventario', ({ codigo, resultado, etiqueta: pendiente }) => {
    if (enIngreso) return // con la sesión de Agregar stock abierta, el escaneo es de ella
    setEtiqueta(null)
    if (!resultado && pendiente) {
      if (pendiente.producto) { setSeccion('productos'); seleccionarProducto(pendiente.producto) } else setEtiqueta(pendiente)
      return
    }
    if (resultado) {
      setSeccion(resultado.producto.tipo === 'conjunto' ? 'conjuntos' : 'productos')
      seleccionarProducto(resultado.producto)
    } else if (puedeDarAlta) {
      setAltaCodigo(codigo)
    } else {
      toast.info(`El código ${codigo} no está registrado. Pedile al encargado que lo dé de alta.`)
    }
  })
  // "Darlo de alta" desde el aviso flotante de otra pantalla.
  useEffect(() => {
    const pendiente = useEscaneoStore.getState().tomarAltaPendiente()
    if (pendiente && puedeDarAlta) setAltaCodigo(pendiente)
  }, [puedeDarAlta])

  // ─── Etiquetas y hoja de mostrador ────────────────────────────────────
  // La lista inicial llega de la ficha, del lote de códigos o del aviso de reimprimir.
  const [listaInicial, setListaInicial] = useState<PedidoItem[]>([])
  const [claveLista, setClaveLista] = useState(0)
  const irAImprimir = (items: PedidoItem[], destino: DestinoEtiquetas = 'etiquetas') => {
    setListaInicial(items)
    setClaveLista(k => k + 1)
    seleccionarProducto(null)
    setSeccion(destino)
  }
  const pedidoEtiquetas = useEtiquetasStore(s => s.pedido)
  useEffect(() => {
    if (!pedidoEtiquetas) return
    const pedido = useEtiquetasStore.getState().tomarPedido()
    if (pedido) irAImprimir(pedido.items, pedido.destino)
  }, [pedidoEtiquetas]) // eslint-disable-line react-hooks/exhaustive-deps

  const irA = (id: Seccion) => {
    seleccionarProducto(null)
    if (id === 'etiquetas' || id === 'mostrador') { setListaInicial([]); setClaveLista(k => k + 1) }
    setSeccion(id)
  }

  const renderContenido = () => {
    if ((seccion === 'productos' || seccion === 'conjuntos') && productoSeleccionado) {
      return <FichaProducto onVolver={() => seleccionarProducto(null)} onIrIngresos={() => irA('ingresos')}
        onImprimirEtiqueta={conCodigos ? (productoId, codigo) => irAImprimir([codigo ? { productoId, codigo } : { productoId }]) : undefined} />
    }
    switch (seccion) {
      case 'productos':    return <ListadoProductos key={claveListado} tipo="simple" onVer={verFicha} verCostos={verCostos} filtroInicial={filtroInicial}
        onImprimirEtiquetas={conCodigos ? ids => irAImprimir(ids.map(productoId => ({ productoId }))) : undefined} />
      case 'conjuntos':    return <ListadoProductos tipo="conjunto" onVer={verFicha} verCostos={verCostos} />
      case 'servicios':    return <Servicios nuevo={nuevoServicio} onNuevoAbierto={() => setNuevoServicio(false)} />
      case 'paquetes':     return <Paquetes nuevo={nuevoPaquete} onNuevoAbierto={() => setNuevoPaquete(false)} />
      case 'precios':      return verPrecios ? <ListaPrecios incrustada /> : <AccesoRestringido />
      case 'que-pedir':    return <QuePedir />
      case 'ingresos':     return <HistorialIngresos />
      case 'etiquetas':    return <ImprimirEtiquetas key={claveLista} inicial={listaInicial} />
      case 'mostrador':    return <HojaMostrador key={claveLista} inicial={listaInicial} />
      case 'rotacion':     return <ReporteRotacion />
      case 'rentabilidad': return verCostos ? <InformeRentabilidad /> : <AccesoRestringido />
      case 'locales':      return <TodosLosLocales verCostos={verCostos} puedeEditar={puedeDarAlta} />
    }
  }

  // Antes del return de la sesión de ingreso: un hook después de un return temprano rompe la
  // pantalla (React ve menos hooks que antes y queda en blanco).
  const resumen = useMemo(() => {
    const visibles = productos.filter(p => !p.borrador && p.tipo !== 'servicio' && p.tipo !== 'paquete')
    const valor = visibles.reduce((s, p) => s + (p.tipo === 'simple' && p.stock > 0 ? Math.round(p.stock * p.precioCosto) : 0), 0)
    return { cantidad: visibles.length, valor }
  }, [productos])

  // La sesión de ingreso ocupa todo el módulo (Stock.dc.html).
  if (enIngreso) return <SesionIngreso onSalir={() => { setEnIngreso(false); revisarPendiente() }} />

  const enFicha = (seccion === 'productos' || seccion === 'conjuntos') && productoSeleccionado

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      {!enFicha && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 px-1">
            <p className="text-seccion text-texto-2">
              {seccion === 'servicios' ? 'Los servicios se venden en el punto de venta y se agendan en la Agenda. No llevan stock.'
                : seccion === 'paquetes' ? 'Un paquete se vende una vez y el cliente usa las sesiones en sus turnos.' : <>
              {resumen.cantidad} producto{resumen.cantidad === 1 ? '' : 's'}
              {verCostos && <> · valor del stock a costo <span className="font-mono">{formatearPesos(resumen.valor)}</span></>}
              </>}
            </p>
            <div className="flex flex-wrap gap-2">
              {conStock && puedeDarAlta && <Boton onClick={() => void iniciarIngreso()}><PackagePlus size={14} />Agregar stock</Boton>}
              {conCodigos && <Boton onClick={() => irA('etiquetas')}><Tags size={14} />Imprimir etiquetas</Boton>}
              {conCodigos && <Boton onClick={() => irA('mostrador')}><ClipboardList size={14} />Hoja de mostrador</Boton>}
              {conStock && puedeDarAlta && <Boton onClick={() => setImportar(true)}><FileUp size={14} />Importar</Boton>}
              {conStock && <Boton onClick={() => void exportar()}><FileDown size={14} />Exportar</Boton>}
              {seccion === 'servicios'
                ? <Boton principal onClick={() => setNuevoServicio(true)} {...ed}><Plus size={14} />Nuevo servicio</Boton>
                : seccion === 'paquetes' ? <Boton principal onClick={() => setNuevoPaquete(true)} {...ed}><Plus size={14} />Nuevo paquete</Boton>
                : conStock && <Boton principal onClick={() => setNuevo(true)} {...ed}><Plus size={14} />{seccion === 'conjuntos' ? 'Nuevo conjunto' : 'Nuevo producto'}</Boton>}
            </div>
          </header>
          <Segmentado etiqueta="Secciones de Inventario" valor={seccion} onCambiar={irA}
            opciones={[...PESTANAS.filter(t => (verGanancia || t.id !== 'rentabilidad') && seVePestana(t.id)), ...(variosLocales && conStock ? [{ id: 'locales' as const, label: 'Todos los locales' }] : [])]} />
        </>
      )}
      <section className="flex min-h-0 flex-1 flex-col">
        {etiqueta && (
          <BarraEtiquetaBalanza pendiente={etiqueta} puedeAsignar={puedeDarAlta} onCerrar={() => setEtiqueta(null)}
            onAsignado={r => { setEtiqueta(null); setSeccion('productos'); seleccionarProducto(r.producto) }} />
        )}
        {ingresoPendiente && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-tarjeta border border-acento/30 bg-superficie px-4 py-3 text-cuerpo text-texto">
            <span className="flex-[1_1_260px] text-seccion">
              <strong className="font-semibold">Tenés un ingreso sin confirmar</strong>{' '}
              ({numeroIngreso(ingresoPendiente.numero)} · {ingresoPendiente.productos} producto{ingresoPendiente.productos === 1 ? '' : 's'}). El stock todavía no cambió.
            </span>
            <button type="button" onClick={() => void iniciarIngreso()}
              className="h-[34px] rounded-pastilla bg-texto px-3.5 text-cuerpo font-medium text-superficie hover:opacity-90">Retomar</button>
            <button type="button" onClick={() => void descartarPendiente()}
              className="h-[34px] rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-cuerpo hover:bg-superficie-suave">Descartar</button>
          </div>
        )}
        <div className="min-h-0 flex-1">{renderContenido()}</div>
      </section>

      {importar && (
        <Suspense fallback={null}>
          <AsistenteImportar tipo="productos" onCerrar={() => setImportar(false)} />
        </Suspense>
      )}

      <ModalProducto open={nuevo} producto={null} tipoInicial={seccion === 'conjuntos' ? 'conjunto' : 'simple'} onClose={() => setNuevo(false)} />

      {altaCodigo && (
        <AltaRapida codigo={altaCodigo} contexto="inventario" onCerrar={() => setAltaCodigo(null)}
          onCreado={(p, borrador) => {
            setAltaCodigo(null)
            toast.success(borrador ? 'Guardado como borrador: queda en Productos por completar.' : `«${p.nombre}» dado de alta`)
            if (!borrador) { setSeccion('productos'); seleccionarProducto(p) }
          }} />
      )}
    </div>
  )
}

export default Inventario
