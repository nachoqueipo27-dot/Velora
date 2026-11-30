import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ArrowLeft, FileDown, FileUp, Plus, Users } from 'lucide-react'
import { useClientesStore } from '../../store/clientesStore'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import type { Cliente } from '../../types/clientes'
import { useEdicion } from '../../lib/permisos'
import { Boton } from '../../components/ui/kit'
import { datosListaClientes, type DatosLista } from '../../lib/clientes/resumen'
import { ListadoClientes } from './ListadoClientes'
import { FichaCompleta } from './FichaCompleta'
import { LogComunicaciones } from './LogComunicaciones'
import { ModalCliente } from './ModalCliente'
import { useRecarga } from '../../lib/refrescar'

// Excel (desde 3.4.0): se carga recién al usarlo.
const AsistenteImportar = lazy(() => import('../importar/AsistenteImportar'))

// Clientes (Clientes.dc.html): la lista a la izquierda y la ficha del cliente elegido a la
// derecha. El log de comunicaciones se abre desde la ficha ("Mensajes").
const Clientes = () => {
  const { clientes, loading, cargarClientes, clienteSeleccionado, seleccionarCliente } = useClientesStore()
  const ed = useEdicion('clientes')
  const [datos, setDatos] = useState<DatosLista | null>(null)
  const [modal, setModal] = useState<{ open: boolean; cliente: Cliente | null }>({ open: false, cliente: null })
  const [verLog, setVerLog] = useState(false)
  const [importar, setImportar] = useState(false)
  const exportar = async () => {
    try {
      const { exportarClientes } = await import('../../lib/excel/exportar')
      if (await exportarClientes()) toast.success('Clientes exportados')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo exportar') }
  }

  const recargarDatos = useCallback(() => {
    datosListaClientes().then(setDatos).catch(e => { console.error('datos de clientes', e); toast.error('No se pudieron cargar los totales de los clientes') })
  }, [])
  useEffect(() => { void cargarClientes(); recargarDatos() }, [cargarClientes, recargarDatos])
  // F5 / ↻ (41): vuelve a leer sin cerrar la ficha abierta.
  useRecarga('clientes', async () => { await cargarClientes(); recargarDatos() })
  useEffect(() => () => seleccionarCliente(null), [seleccionarCliente])

  // Otra pantalla (un presupuesto, una OT) pide abrir la ficha de un cliente.
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('clientes')
    if (p?.seccion !== 'ficha' || !p.id) return
    const abrir = () => {
      const c = useClientesStore.getState().clientes.find(x => x.id === p.id)
      if (c) seleccionarCliente(c)
    }
    if (useClientesStore.getState().clientes.length) abrir()
    else void cargarClientes().then(abrir)
  }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps

  // La ficha muestra la versión al día del cliente (después de editarlo).
  const actual = clienteSeleccionado ? clientes.find(c => c.id === clienteSeleccionado.id) ?? clienteSeleccionado : null

  // 39c: la ficha ocupa toda la pantalla (FichaCliente.dc.html).
  if (actual && !verLog) {
    return (
      <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
        <FichaCompleta cliente={actual} onVolver={() => seleccionarCliente(null)} onCambio={recargarDatos}
          onEditar={() => setModal({ open: true, cliente: actual })}
          onEliminado={() => { seleccionarCliente(null); recargarDatos() }}
          onIrLog={() => setVerLog(true)} />
        <ModalCliente open={modal.open} cliente={modal.cliente} onClose={() => { setModal({ open: false, cliente: null }); recargarDatos() }} />
      </div>
    )
  }

  if (verLog && actual) {
    return (
      <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
        <button type="button" onClick={() => setVerLog(false)} className="flex items-center gap-1.5 self-start text-[13px] text-texto-2 hover:text-texto">
          <ArrowLeft size={14} /> Volver a la ficha de {actual.nombre}
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto"><LogComunicaciones /></div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-1">
        <p className="text-seccion text-texto-2">
          {clientes.length} cliente{clientes.length === 1 ? '' : 's'}
          {datos ? ` · ${datos.compraronEsteMes} compr${datos.compraronEsteMes === 1 ? 'ó' : 'aron'} este mes` : ''}
        </p>
        <div className="flex flex-wrap gap-2">
        {!('disabled' in ed) && <Boton onClick={() => setImportar(true)}><FileUp size={14} />Importar</Boton>}
        <Boton onClick={() => void exportar()}><FileDown size={14} />Exportar</Boton>
        <button type="button" onClick={() => setModal({ open: true, cliente: null })} {...ed}
          className="flex h-10 items-center gap-2 rounded-pastilla bg-texto px-4 text-[13px] font-medium text-superficie hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
          <Plus size={15} /> Nuevo cliente
        </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-wrap items-stretch gap-4 overflow-y-auto">
        <div className="flex min-h-[320px] min-w-0 flex-[999_1_480px] flex-col">
          <ListadoClientes clientes={clientes} datos={datos} cargando={loading} seleccionadoId={actual?.id ?? null}
            onVer={c => seleccionarCliente(c)} />
        </div>
        <div className="flex min-h-[320px] min-w-0 max-w-[440px] flex-[1_1_360px] flex-col">
          {(
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-panel border border-dashed border-borde-fuerte p-8 text-center">
              <Users size={20} className="text-texto-3" aria-hidden="true" />
              <p className="text-seccion text-texto-2">Elegí un cliente para ver su ficha</p>
              <p className="text-[12px] text-texto-3">Contacto, lo que compró, lo que debe y su saldo a favor.</p>
            </div>
          )}
        </div>
      </div>

      <ModalCliente open={modal.open} cliente={modal.cliente}
        onClose={() => { setModal({ open: false, cliente: null }); recargarDatos() }} />
      {importar && <Suspense fallback={null}><AsistenteImportar tipo="clientes" onCerrar={() => { setImportar(false); recargarDatos() }} /></Suspense>}
    </div>
  )
}

export default Clientes
