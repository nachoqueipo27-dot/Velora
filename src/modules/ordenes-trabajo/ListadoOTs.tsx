import { useEffect, useMemo, useState } from 'react'
import { Check, ClipboardList, PackageCheck, Play, Search, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useOTStore } from '../../store/otStore'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { ESTADOS_OT, UMBRAL_DIAS_SIN_MOVIMIENTO, type OrdenTrabajo } from '../../types/ordenesTrabajo'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { BotonIcono, cabeceraTabla, campo, panel } from '../../components/ui/kit'
import { EstadoBadgeOT } from './components/EstadoBadgeOT'
import { EtiquetaChip } from './components/EtiquetaChip'
import { KanbanOTs } from './KanbanOTs'
import { ModalCancelacion } from './ModalCancelacion'
import { COLOR_TONO, entregaDe, numeroOT } from './comun'

interface ListadoOTsProps { vista: 'lista' | 'tablero'; onVer: (ot: OrdenTrabajo) => void }

const abierta = (o: OrdenTrabajo) => o.estado !== 'entregado' && o.estado !== 'cancelado'

/** Lista o tablero de OT con los mismos filtros (buscador, estado, técnico y etiqueta). */
export const ListadoOTs = ({ vista, onVer }: ListadoOTsProps) => {
  const { ots, etiquetas, loading, cargarOTs, cargarEtiquetas, cambiarEstado } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const { empleados, cargarEmpleados } = useEmpleadosStore()
  const [busqueda, setBusqueda] = useState('')
  const [fEstado, setFEstado] = useState('Todos')
  const [fEmpleado, setFEmpleado] = useState('Todos')
  const [fEtiqueta, setFEtiqueta] = useState('Todas')
  const [cancelar, setCancelar] = useState<OrdenTrabajo | null>(null)

  useEffect(() => { void cargarOTs(); void cargarEtiquetas(); void cargarEmpleados() }, [cargarOTs, cargarEtiquetas, cargarEmpleados])

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase().replace(/^#/, '')
    return ots.filter(o =>
      (fEstado === 'Todos' || o.estado === fEstado) &&
      (fEmpleado === 'Todos' || String(o.empleadoId) === fEmpleado) &&
      (fEtiqueta === 'Todas' || o.etiquetas.some(e => String(e.id) === fEtiqueta)) &&
      (q === '' || String(o.numero) === q.replace(/^0+/, '') || o.clienteNombre.toLowerCase().includes(q)
        || o.productoNombre.toLowerCase().includes(q) || (o.descripcion ?? '').toLowerCase().includes(q)))
  }, [ots, busqueda, fEstado, fEmpleado, fEtiqueta])

  const filtros = (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex h-[38px] min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-control border border-borde bg-superficie px-3 focus-within:border-texto">
        <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
        <span className="sr-only">Buscar orden</span>
        <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Número, cliente o trabajo"
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
      </label>
      {vista === 'lista' && (
        <select value={fEstado} onChange={e => setFEstado(e.target.value)} aria-label="Estado" className={cn(campo, 'h-[38px] w-auto')}>
          <option value="Todos">Todos los estados</option>
          {ESTADOS_OT.map(e => <option key={e.value} value={e.value}>{e.label}</option>)}
        </select>
      )}
      <select value={fEmpleado} onChange={e => setFEmpleado(e.target.value)} aria-label="Técnico" className={cn(campo, 'h-[38px] w-auto')}>
        <option value="Todos">Todos los técnicos</option>
        {empleados.map(e => <option key={e.id} value={String(e.id)}>{e.nombre}</option>)}
      </select>
      {etiquetas.length > 0 && (
        <select value={fEtiqueta} onChange={e => setFEtiqueta(e.target.value)} aria-label="Etiqueta" className={cn(campo, 'h-[38px] w-auto')}>
          <option value="Todas">Todas las etiquetas</option>
          {etiquetas.map(e => <option key={e.id} value={String(e.id)}>{e.nombre}</option>)}
        </select>
      )}
    </div>
  )

  if (vista === 'tablero') {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {filtros}
        <KanbanOTs ots={filtradas} onVer={onVer} />
      </div>
    )
  }

  return (
    <section className={cn(panel, 'flex min-h-0 flex-1 flex-col overflow-hidden')}>
      <div className="border-b border-borde px-[18px] py-3.5">{filtros}</div>
      <div className="min-h-0 flex-1 overflow-auto">
        {loading && ots.length === 0 ? (
          <div className="flex flex-col gap-2 p-[18px]">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-control bg-superficie-suave" />)}</div>
        ) : filtradas.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
            <ClipboardList size={22} aria-hidden="true" />
            <p className="text-[13px]">{ots.length === 0 ? 'Todavía no hay órdenes de trabajo.' : 'No hay órdenes que coincidan.'}</p>
          </div>
        ) : (
          <table className="w-full min-w-[820px] border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-3.5 font-normal">Número</th>
                <th className="px-2 py-3.5 font-normal">Trabajo</th>
                <th className="px-2 py-3.5 font-normal">Estado</th>
                <th className="px-2 py-3.5 font-normal">Técnico</th>
                <th className="px-2 py-3.5 font-normal">Fecha</th>
                <th className="px-2 py-3.5 text-right font-normal">Total</th>
                <th className="px-[18px] py-3.5 text-right font-normal">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map(o => {
                const quieta = abierta(o) && o.diasSinMovimiento > UMBRAL_DIAS_SIN_MOVIMIENTO
                return (
                  <tr key={o.id} onClick={() => onVer(o)} className="cursor-pointer border-b border-borde last:border-0 hover:bg-superficie-suave/60">
                    <td className="px-[18px] py-3 font-mono">{numeroOT(o.numero)}</td>
                    <td className="px-2 py-3">
                      <div className="font-medium">{o.productoNombre}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-texto-2">
                        {o.clienteNombre}{o.etiquetas.map(e => <EtiquetaChip key={e.id} etiqueta={e} />)}
                      </div>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex flex-wrap items-center gap-1.5"><EstadoBadgeOT estado={o.estado} />{o.cobradaEn && <span className="text-[12px] text-ok">Cobrada</span>}</div>
                    </td>
                    <td className="px-2 py-3 text-texto-2">{o.empleadoNombre ?? 'Sin asignar'}</td>
                    <td className="px-2 py-3">
                      <div className="font-mono text-texto-2">{new Date(o.creadoEn).toLocaleDateString('es-AR')}</div>
                      {(() => {
                        // Con entrega comprometida se muestra esa fecha; si no, los días sin movimiento.
                        const ent = entregaDe(o)
                        if (ent) return <div className={cn('text-[12px] font-medium', COLOR_TONO[ent.tono])}>{ent.texto}</div>
                        return abierta(o) && <div className={cn('text-[12px]', quieta ? 'text-error' : 'text-texto-3')}>
                          {o.diasSinMovimiento === 0 ? 'Movida hoy' : `Sin movimiento hace ${o.diasSinMovimiento} día${o.diasSinMovimiento === 1 ? '' : 's'}`}
                        </div>
                      })()}
                    </td>
                    <td className="px-2 py-3 text-right font-mono font-medium">{formatearPesos(o.totalFinal)}</td>
                    <td className="px-[18px] py-3" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-0.5">
                        {o.estado === 'recepcion' && <BotonIcono title="Pasar a En proceso" aria-label="Pasar a En proceso" onClick={() => void cambiarEstado(o.id, 'en_proceso')} {...ed}><Play size={14} /></BotonIcono>}
                        {o.estado === 'en_proceso' && <BotonIcono title="Finalizar" aria-label="Finalizar" onClick={() => void cambiarEstado(o.id, 'finalizado')} {...ed}><Check size={14} /></BotonIcono>}
                        {(o.estado === 'en_proceso' || o.estado === 'finalizado') && <BotonIcono title="Entregar" aria-label="Entregar" onClick={() => void cambiarEstado(o.id, 'entregado')} {...ed}><PackageCheck size={14} /></BotonIcono>}
                        {abierta(o) && <BotonIcono title="Cancelar" aria-label="Cancelar" onClick={() => setCancelar(o)} {...ed} className="hover:text-error"><X size={14} /></BotonIcono>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <ModalCancelacion open={cancelar !== null} ot={cancelar} onClose={() => setCancelar(null)} />
    </section>
  )
}
