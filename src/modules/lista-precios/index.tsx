import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useListaPreciosStore } from '../../store/listaPreciosStore'
import { useNavigationStore } from '../../store/navigationStore'
import { usePermiso } from '../../lib/permisos'
import { alertasReposicion, leerRedondeo } from '../../lib/finanzas/avisos'
import { Segmentado } from '../../components/ui/kit'
import { PreciosActuales } from './PreciosActuales'
import { ActualizacionMasiva } from './ActualizacionMasiva'
import { HistorialListas } from './HistorialListas'
import { RecalculoDolar } from './RecalculoDolar'
import { Promociones } from './Promociones'
import { ListasPrecio } from './ListasPrecio'

type Seccion = 'actuales' | 'listas' | 'masiva' | 'historial' | 'dolar' | 'promos'

const PESTANAS: { id: Seccion; label: string }[] = [
  { id: 'actuales', label: 'Precios' },
  { id: 'listas', label: 'Listas' }, // 42e
  { id: 'masiva', label: 'Actualizar por porcentaje' },
  { id: 'historial', label: 'Historial de listas' },
  { id: 'dolar', label: 'Dólar' },
  { id: 'promos', label: 'Promociones' },
]

// Lista de precios (Precios.dc.html). El aviso de reimprimir etiquetas sale solo (barra de
// arriba) cada vez que cambia un precio; la alerta de reposición viene de Finanzas.
// 42d: es la pestaña "Precios" de Productos y precios (`incrustada`: sin su propio marco).
const ListaPrecios = ({ incrustada = false }: { incrustada?: boolean }) => {
  const { historial, cargarHistorial } = useListaPreciosStore()
  const verCostos = usePermiso('inventario') === 'editar'
  const verFinanzas = usePermiso('finanzas') !== 'sin_acceso'
  const [seccion, setSeccion] = useState<Seccion>('actuales')
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set())
  const [reposicion, setReposicion] = useState(0)

  useEffect(() => { void cargarHistorial() }, [cargarHistorial])
  useEffect(() => {
    if (!verCostos) return
    leerRedondeo().then(r => alertasReposicion(r)).then(a => setReposicion(a.length)).catch(() => setReposicion(0))
  }, [verCostos, historial])

  // "Última actualización general": el último cambio por porcentaje.
  const ultima = historial.find(h => h.porcentaje != null)

  return (
    <div className={incrustada ? 'flex flex-col gap-4 text-cuerpo text-texto' : 'flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto'}>
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <p className="text-seccion text-texto-2">
          {ultima
            ? <>Última actualización general: <span className="font-mono">{new Date(ultima.fecha).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}</span> · {ultima.porcentaje! > 0 ? '+' : ''}{ultima.porcentaje}%</>
            : 'Todavía no hubo actualizaciones por porcentaje'}
        </p>
      </header>
      <Segmentado etiqueta="Secciones de Lista de precios" valor={seccion} onCambiar={setSeccion} opciones={PESTANAS} />

      {reposicion > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-alerta/40 bg-superficie px-4 py-3">
          <AlertTriangle size={15} className="shrink-0 text-alerta" aria-hidden="true" />
          <span className="flex-[1_1_260px] text-seccion">
            <strong className="font-semibold">{reposicion} producto{reposicion === 1 ? '' : 's'} perdi{reposicion === 1 ? 'ó' : 'eron'} margen</strong> porque subió su costo de reposición.
          </span>
          {verFinanzas && (
            <button type="button" onClick={() => useNavigationStore.getState().setModule('finanzas')}
              className="h-[34px] rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px] hover:bg-superficie-suave">Ver y subir precios en Finanzas</button>
          )}
        </div>
      )}

      {seccion === 'actuales' && <PreciosActuales seleccion={seleccion} onSeleccion={setSeleccion} onAumentarSeleccion={() => setSeccion('masiva')} />}
      {seccion === 'masiva' && <ActualizacionMasiva seleccion={seleccion} onAplicado={() => setSeleccion(new Set())} />}
      {seccion === 'historial' && <HistorialListas />}
      {seccion === 'dolar' && <RecalculoDolar />}
      {seccion === 'promos' && <Promociones />}
      {seccion === 'listas' && <ListasPrecio />}
    </div>
  )
}

export default ListaPrecios
