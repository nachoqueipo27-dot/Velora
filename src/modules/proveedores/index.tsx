import { lazy, Suspense, useEffect, useState } from 'react'
import { FileDown, FileUp, Plus } from 'lucide-react'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useRecepcionStore, numeroOrden, numeroRecepcion, type ResultadoRecepcion, type ResumenAbierta } from '../../store/recepcionStore'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { formatearPesos } from '../../lib/dinero'
import { toast } from '../../store/toastStore'
import type { OrdenCompra, Proveedor } from '../../types/proveedores'
import { Boton, Segmentado, campo, etiqueta, panel } from '../../components/ui/kit'
import { ListadoProveedores, type ResumenProveedores } from './ListadoProveedores'
import { FichaProveedor } from './FichaProveedor'
import { OrdenesCompra } from './OrdenesCompra'
import { RecepcionMercaderia } from './RecepcionMercaderia'
import { ModalProveedor } from './ModalProveedor'
import { ModalOrdenCompra } from './ModalOrdenCompra'
import { SesionRecepcion } from './recepcion/SesionRecepcion'
import { CierreRecepcion } from './recepcion/CierreRecepcion'
import { HistorialRecepciones } from './recepcion/HistorialRecepciones'

// Excel (desde 3.4.0): se carga recién al usarlo.
const AsistenteImportar = lazy(() => import('../importar/AsistenteImportar'))

type Seccion = 'registro' | 'ordenes' | 'directa' | 'recepciones'

const PESTANAS: { id: Seccion; label: string }[] = [
  { id: 'registro', label: 'Proveedores' },
  { id: 'ordenes', label: 'Órdenes de compra' },
  { id: 'directa', label: 'Recepción directa' },
  { id: 'recepciones', label: 'Recepciones' },
]

// Proveedores (Proveedores.dc.html): pestañas como Inventario; la sesión de recepción y su
// cierre (Recepcion.dc.html) ocupan todo el módulo.
const Proveedores = () => {
  const { seleccionarOrden, ordenSeleccionada, cargarOrdenes } = useProveedoresStore()
  const { abrir, retomar, buscarAbierta, descartar } = useRecepcionStore()
  const puedeRecibir = usePermiso('proveedores') === 'editar'
  const ed = useEdicion('proveedores')
  const [seccion, setSeccion] = useState<Seccion>('registro')
  const [resumen, setResumen] = useState<ResumenProveedores | null>(null)
  const [nuevoProveedor, setNuevoProveedor] = useState(false)
  const [importar, setImportar] = useState(false)
  const exportar = async () => {
    try {
      const { exportarProveedores } = await import('../../lib/excel/exportar')
      if (await exportarProveedores()) toast.success('Proveedores exportados')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo exportar') }
  }
  const [nuevaOrden, setNuevaOrden] = useState<{ proveedorId: number | null } | null>(null)

  // ─── Recepción por escaneo ────────────────────────────────────────────
  const [enSesion, setEnSesion] = useState(false)
  const [resultado, setResultado] = useState<ResultadoRecepcion | null>(null)
  const [pendiente, setPendiente] = useState<ResumenAbierta | null>(null)
  const revisarPendiente = () => {
    if (!puedeRecibir) { setPendiente(null); return }
    buscarAbierta().then(setPendiente).catch(e => console.error('recepción abierta', e))
  }
  useEffect(revisarPendiente, [puedeRecibir]) // eslint-disable-line react-hooks/exhaustive-deps

  const empezar = async (destino: { ordenId: number } | { proveedorId: number }) => {
    try { await abrir(destino); setPendiente(null); setEnSesion(true) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo abrir la recepción'); revisarPendiente() }
  }
  const retomarPendiente = async () => {
    try { await retomar(); setPendiente(null); setEnSesion(true) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo retomar') }
  }
  const descartarPendiente = async () => {
    if (!pendiente) return
    try { await descartar(pendiente.id); setPendiente(null); toast.info('Recepción descartada: el stock no cambió') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo descartar') }
  }
  const salirDeSesion = () => {
    setEnSesion(false); setResultado(null); revisarPendiente(); void cargarOrdenes()
  }

  // Ficha del proveedor (se abre desde la lista).
  const [ficha, setFicha] = useState<Proveedor | null>(null)

  // El menú (Recepción), Inicio y el buscador global piden abrir una sección o una ficha.
  const pedido = useNavigationStore(s => s.pedido)
  const setSubseccion = useNavigationStore(s => s.setSubseccion)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('proveedores')
    if (!p) return
    if (p.seccion === 'recepciones') { seleccionarOrden(null); setFicha(null); setSeccion('recepciones') }
    if (p.seccion === 'ordenes') { seleccionarOrden(null); setFicha(null); setSeccion('ordenes') }
    if (p.seccion === 'ficha' && p.id) {
      const id = p.id
      void (async () => {
        const st = useProveedoresStore.getState()
        if (st.proveedores.length === 0) await st.cargarProveedores()
        const prov = useProveedoresStore.getState().proveedores.find(x => x.id === id)
        if (prov) { seleccionarOrden(null); setSeccion('registro'); setFicha(prov) }
      })()
    }
  }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps
  // El menú marca "Recepción" con estas secciones ('recepcion' = el detalle de una orden).
  useEffect(() => { setSubseccion(ordenSeleccionada ? 'recepcion' : seccion) }, [seccion, ordenSeleccionada, setSubseccion])
  useEffect(() => () => { setSubseccion(null); seleccionarOrden(null) }, [setSubseccion, seleccionarOrden])

  const verDetalle = (o: OrdenCompra) => { setFicha(null); setSeccion('ordenes'); seleccionarOrden(o) }
  const irA = (id: Seccion) => { seleccionarOrden(null); setFicha(null); setSeccion(id) }

  if (resultado) return <CierreRecepcion resultado={resultado} onSalir={salirDeSesion} />
  if (enSesion) return <SesionRecepcion onSalir={salirDeSesion} onConfirmada={r => { setEnSesion(false); setResultado(r) }} />

  const enDetalle = !!ficha || !!ordenSeleccionada

  const contenido = () => {
    if (ordenSeleccionada) return <RecepcionMercaderia onVolver={() => seleccionarOrden(null)} onRecibir={() => void empezar({ ordenId: ordenSeleccionada.id })} />
    if (ficha) return <FichaProveedor proveedor={ficha} onVolver={() => setFicha(null)} onVerOrden={verDetalle} />
    switch (seccion) {
      case 'registro': return <ListadoProveedores onAbrir={setFicha} onResumen={setResumen} />
      case 'ordenes': return <OrdenesCompra onVerDetalle={verDetalle} onRecibir={o => void empezar({ ordenId: o.id })} />
      case 'directa': return <RecepcionDirecta puedeRecibir={puedeRecibir} onEmpezar={proveedorId => void empezar({ proveedorId })} />
      case 'recepciones': return <HistorialRecepciones />
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      {!enDetalle && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 px-1">
            <p className="text-seccion text-texto-2">
              {resumen ? <>{resumen.cantidad} proveedor{resumen.cantidad === 1 ? '' : 'es'}{resumen.deudaTotal !== null && <> · deuda total <span className="font-mono">{formatearPesos(resumen.deudaTotal)}</span></>}</> : 'Proveedores, órdenes de compra y recepciones'}
            </p>
            <div className="flex flex-wrap gap-2">
              {puedeRecibir && <Boton onClick={() => setImportar(true)}><FileUp size={14} />Importar</Boton>}
              <Boton onClick={() => void exportar()}><FileDown size={14} />Exportar</Boton>
              <Boton onClick={() => setNuevoProveedor(true)} {...ed}><Plus size={14} />Nuevo proveedor</Boton>
              <Boton principal onClick={() => setNuevaOrden({ proveedorId: null })} {...ed}><Plus size={14} />Nueva orden de compra</Boton>
            </div>
          </header>
          <Segmentado etiqueta="Secciones de Proveedores" valor={seccion} onCambiar={irA}
            opciones={PESTANAS.filter(t => puedeRecibir || t.id !== 'directa')} />
        </>
      )}

      {pendiente && (
        <div className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-acento/30 bg-superficie px-4 py-3">
          <span className="flex-[1_1_260px] text-seccion">
            <strong className="font-semibold">Tenés una recepción sin confirmar</strong>{' '}
            ({numeroRecepcion(pendiente.numero)} · {pendiente.ordenNumero ? `${numeroOrden(pendiente.ordenNumero)} · ` : ''}{pendiente.proveedorNombre} · {pendiente.productos} producto{pendiente.productos === 1 ? '' : 's'}). El stock todavía no cambió.
          </span>
          <Boton principal className="h-[34px] px-3.5" onClick={() => void retomarPendiente()}>Retomar</Boton>
          <Boton className="h-[34px] px-3.5" onClick={() => void descartarPendiente()}>Descartar</Boton>
        </div>
      )}

      {contenido()}

      {importar && <Suspense fallback={null}><AsistenteImportar tipo="proveedores" onCerrar={() => setImportar(false)} /></Suspense>}
      <ModalProveedor open={nuevoProveedor} proveedor={null} onClose={() => setNuevoProveedor(false)} />
      <ModalOrdenCompra open={nuevaOrden !== null} proveedorInicial={nuevaOrden?.proveedorId ?? null}
        onClose={() => { setNuevaOrden(null); void cargarOrdenes() }} />
    </div>
  )
}

/** Recepción directa: sin orden de compra; se elige el proveedor y se escanea. */
const RecepcionDirecta = ({ puedeRecibir, onEmpezar }: { puedeRecibir: boolean; onEmpezar: (proveedorId: number) => void }) => {
  const { proveedores, cargarProveedores } = useProveedoresStore()
  const [proveedorId, setProveedorId] = useState<number | ''>('')
  useEffect(() => { void cargarProveedores() }, [cargarProveedores])
  const activos = proveedores.filter(p => p.activo)
  return (
    <section className={`${panel} flex max-w-xl flex-col gap-3 p-5`}>
      <p className="text-[13px] text-texto-2">Para mercadería que llega sin orden de compra: elegís el proveedor, escaneás y cargás cantidad y costo de cada producto.</p>
      <label className={etiqueta}>Proveedor
        <select value={proveedorId} onChange={e => setProveedorId(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
          <option value="">Elegí un proveedor…</option>
          {activos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <span className="text-[12px] text-texto-3">El costo de cada producto viene con el actual: si te cobraron otro, lo corregís en la fila y al confirmar se actualiza.</span>
      </label>
      <Boton principal className="self-start" disabled={!puedeRecibir || proveedorId === ''} onClick={() => proveedorId !== '' && onEmpezar(proveedorId)}>Empezar recepción</Boton>
      {activos.length === 0 && <p className="text-[12px] text-alerta">No hay proveedores activos: cargá uno en la pestaña Proveedores.</p>}
    </section>
  )
}

export default Proveedores
