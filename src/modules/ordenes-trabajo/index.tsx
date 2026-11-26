import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { useOTStore } from '../../store/otStore'
import { useNavigationStore } from '../../store/navigationStore'
import type { OrdenTrabajo } from '../../types/ordenesTrabajo'
import { useEdicion } from '../../lib/permisos'
import { Boton, Segmentado } from '../../components/ui/kit'
import { ListadoOTs } from './ListadoOTs'
import { CrearOT } from './CrearOT'
import { DetalleOT } from './DetalleOT'
import { GarantiasActivas } from './GarantiasActivas'
import { PlantillasOT } from './PlantillasOT'

type Seccion = 'lista' | 'tablero' | 'plantillas' | 'garantias'

const PESTANAS: { id: Seccion; label: string }[] = [
  { id: 'lista', label: 'Lista' },
  { id: 'tablero', label: 'Tablero' },
  { id: 'plantillas', label: 'Plantillas' },
  { id: 'garantias', label: 'Garantías activas' },
]

// Órdenes de trabajo (OT.dc.html): resumen, lista o tablero por estado, plantillas y garantías.
const OrdenesTrabajo = () => {
  const { ots, garantias, otActiva, seleccionar, procesarOTsRecurrentes, cargarOTs, cargarGarantias } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const [seccion, setSeccion] = useState<Seccion>('lista')
  const [creando, setCreando] = useState(false)

  // Al entrar al módulo, procesar las OT recurrentes vencidas.
  useEffect(() => { void procesarOTsRecurrentes(); void cargarGarantias() }, [procesarOTsRecurrentes, cargarGarantias])
  useEffect(() => () => seleccionar(null), [seleccionar])

  /** Abre una OT por id (después de crearla, o pedida desde Presupuestos o Inicio). */
  const abrir = async (id: number | null) => {
    setCreando(false)
    if (!id) return
    let ot = useOTStore.getState().ots.find(o => o.id === id)
    if (!ot) { await cargarOTs(); ot = useOTStore.getState().ots.find(o => o.id === id) }
    if (ot) seleccionar(ot)
  }

  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('ordenes-trabajo')
    if (p?.seccion === 'ficha' && p.id) void abrir(p.id)
  }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps

  const abiertas = ots.filter(o => o.estado !== 'entregado' && o.estado !== 'cancelado').length
  const paraEntregar = ots.filter(o => o.estado === 'finalizado').length
  const ver = (ot: OrdenTrabajo) => seleccionar(ot)

  const contenido = () => {
    if (otActiva) return <DetalleOT onVolver={() => seleccionar(null)} />
    if (creando) return <CrearOT onCreada={id => void abrir(id)} onVolver={() => setCreando(false)} />
    return (
      <>
        <header className="flex flex-wrap items-end justify-between gap-4 px-1">
          <p className="text-seccion text-texto-2">
            {abiertas} abierta{abiertas === 1 ? '' : 's'} · {paraEntregar} para entregar · {garantias.length} garantía{garantias.length === 1 ? '' : 's'} activa{garantias.length === 1 ? '' : 's'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Segmentado etiqueta="Vista" valor={seccion} onCambiar={setSeccion} opciones={PESTANAS} />
            <Boton principal onClick={() => setCreando(true)} {...ed}><Plus size={14} />Nueva orden</Boton>
          </div>
        </header>
        {(seccion === 'lista' || seccion === 'tablero') && <ListadoOTs vista={seccion} onVer={ver} />}
        {seccion === 'plantillas' && <PlantillasOT />}
        {seccion === 'garantias' && <GarantiasActivas />}
      </>
    )
  }

  return <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">{contenido()}</div>
}

export default OrdenesTrabajo
