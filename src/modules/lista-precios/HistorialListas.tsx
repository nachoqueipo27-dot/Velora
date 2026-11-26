import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, History, Plus, RotateCcw } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useListaPreciosStore } from '../../store/listaPreciosStore'
import { toast } from '../../store/toastStore'
import type { SnapshotLista } from '../../types/listaPrecios'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Segmentado, cabeceraTabla, campo, etiqueta, panel } from '../../components/ui/kit'

const money = formatearPesos
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
type Tab = 'listas' | 'cambios'

/** Listas guardadas (con restaurar) e historial de cambios de precio. */
export const HistorialListas = () => {
  const { snapshots, historial, cargarSnapshots, cargarHistorial, guardarSnapshot, restaurarSnapshot } = useListaPreciosStore()
  const ed = useEdicion('lista-precios')
  const [tab, setTab] = useState<Tab>('listas')
  const [expandido, setExpandido] = useState<number | null>(null)
  const [modalGuardar, setModalGuardar] = useState(false)
  const [restaurar, setRestaurar] = useState<SnapshotLista | null>(null)
  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [filtroProd, setFiltroProd] = useState('')

  useEffect(() => { void cargarSnapshots(); void cargarHistorial() }, [cargarSnapshots, cargarHistorial])

  const productosHist = useMemo(() => Array.from(new Set(historial.map(h => h.productoNombre))).sort(), [historial])
  const historialFiltrado = useMemo(() => historial.filter(h => !filtroProd || h.productoNombre === filtroProd), [historial, filtroProd])

  const guardar = async () => {
    if (nombre.trim() === '') return
    try { await guardarSnapshot(nombre.trim(), descripcion.trim()); toast.success('Lista guardada'); setModalGuardar(false); setNombre(''); setDescripcion('') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const confirmarRestaurar = async () => {
    if (!restaurar) return
    try { await restaurarSnapshot(restaurar.id); toast.success(`Precios restaurados a «${restaurar.nombre}»`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo restaurar') }
    setRestaurar(null)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmentado etiqueta="Historial" valor={tab} onCambiar={setTab} opciones={[{ id: 'listas', label: 'Listas guardadas' }, { id: 'cambios', label: 'Historial de cambios' }]} />
        {tab === 'listas'
          ? <Boton onClick={() => setModalGuardar(true)} {...ed}><Plus size={14} />Guardar la lista actual</Boton>
          : <select value={filtroProd} onChange={e => setFiltroProd(e.target.value)} aria-label="Producto"
              className="h-[38px] rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto">
              <option value="">Todos los productos</option>
              {productosHist.map(p => <option key={p} value={p}>{p}</option>)}
            </select>}
      </div>

      <section className={cn(panel, 'overflow-hidden')}>
        {tab === 'listas' ? (
          snapshots.length === 0 ? <Vacio texto="Todavía no hay listas guardadas." /> : snapshots.map(s => (
            <div key={s.id} className="border-b border-borde last:border-0">
              <div className="flex flex-wrap items-center gap-3 px-[18px] py-3">
                <button type="button" onClick={() => setExpandido(expandido === s.id ? null : s.id)} aria-expanded={expandido === s.id}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left">
                  {expandido === s.id ? <ChevronDown size={14} className="shrink-0 text-texto-3" /> : <ChevronRight size={14} className="shrink-0 text-texto-3" />}
                  <span className="min-w-0">
                    <span className="block truncate text-seccion font-medium">{s.nombre}</span>
                    <span className="block truncate text-[12px] text-texto-2">{s.descripcion || 'Sin descripción'}</span>
                  </span>
                </button>
                <span className="text-right text-[12px] text-texto-3">
                  <span className="block font-mono">{fechaHora(s.vigenciaDesde)}</span>
                  <span>{s.snapshot.length} productos · {s.creadoPor}</span>
                </span>
                <Boton className="h-8 px-3" onClick={() => setRestaurar(s)} {...ed}><RotateCcw size={13} />Restaurar</Boton>
              </div>
              {expandido === s.id && (
                <div className="max-h-[280px] overflow-y-auto border-t border-borde bg-fondo px-[18px] py-2">
                  <table className="w-full border-collapse text-[13px] tabular-nums">
                    <tbody>
                      {s.snapshot.map(it => (
                        <tr key={it.productoId} className="border-b border-borde/60 last:border-0">
                          <td className="py-1.5 text-texto-2">{it.nombre}</td>
                          <td className="py-1.5 text-right font-mono">{money(it.precio)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))
        ) : historialFiltrado.length === 0 ? <Vacio texto="Sin cambios de precio registrados." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-[18px] py-3 font-normal">Producto</th>
                  <th className="px-2 py-3 text-right font-normal">Antes</th>
                  <th className="px-2 py-3 text-right font-normal">Ahora</th>
                  <th className="px-2 py-3 text-right font-normal">Cambio</th>
                  <th className="px-2 py-3 font-normal">Motivo</th>
                  <th className="px-[18px] py-3 font-normal">Quién y cuándo</th>
                </tr>
              </thead>
              <tbody>
                {historialFiltrado.map(h => {
                  const v = h.precioAnterior > 0 ? ((h.precioNuevo - h.precioAnterior) / h.precioAnterior) * 100 : 0
                  return (
                    <tr key={h.id} className="border-b border-borde last:border-0">
                      <td className="px-[18px] py-2.5 font-medium">{h.productoNombre}</td>
                      <td className="px-2 py-2.5 text-right font-mono text-texto-2">{money(h.precioAnterior)}</td>
                      <td className="px-2 py-2.5 text-right font-mono">{money(h.precioNuevo)}</td>
                      <td className={cn('px-2 py-2.5 text-right font-mono', v >= 0 ? 'text-texto' : 'text-error')}>{v >= 0 ? '+' : ''}{v.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%</td>
                      <td className="max-w-[200px] truncate px-2 py-2.5 text-texto-2">{h.motivo || '—'}</td>
                      <td className="px-[18px] py-2.5 text-texto-2">{h.aplicadoPor} · <span className="font-mono">{fechaHora(h.fecha)}</span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialogo abierto={modalGuardar} titulo="Guardar la lista actual" onCerrar={() => setModalGuardar(false)}
        acciones={<><Boton onClick={() => setModalGuardar(false)}>Cancelar</Boton><Boton principal onClick={() => void guardar()} disabled={nombre.trim() === ''} {...ed}>Guardar</Boton></>}>
        <div className="flex flex-col gap-3.5 pb-1">
          <label className={etiqueta}>Nombre *
            <input value={nombre} onChange={e => setNombre(e.target.value)} autoFocus placeholder="Ej.: Precios de noviembre" className={campo} />
            <span className="text-[12px] text-texto-3">Guarda el precio de hoy de todos los productos, para volver a él cuando quieras.</span>
          </label>
          <label className={etiqueta}>Descripción
            <textarea value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={2} className={cn(campo, 'h-auto resize-none py-2')} />
          </label>
        </div>
      </Dialogo>

      <Dialogo abierto={restaurar !== null} titulo="Restaurar una lista" onCerrar={() => setRestaurar(null)}
        acciones={<><Boton onClick={() => setRestaurar(null)}>Cancelar</Boton><Boton principal onClick={() => void confirmarRestaurar()} {...ed}>Restaurar</Boton></>}>
        <div className="flex flex-col gap-2 pb-1 text-[13px] text-texto-2">
          <p>¿Volver los precios a «<span className="text-texto">{restaurar?.nombre}</span>»?</p>
          <p className="text-[12px] text-texto-3">Cambia los precios actuales por los de esa lista y queda registrado en el historial de cambios.</p>
        </div>
      </Dialogo>
    </div>
  )
}

const Vacio = ({ texto }: { texto: string }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
    <History size={22} aria-hidden="true" /><p className="text-[13px]">{texto}</p>
  </div>
)
