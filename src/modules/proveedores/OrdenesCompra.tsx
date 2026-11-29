import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { FileText, PackageCheck, Search, Send, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useProveedoresStore } from '../../store/proveedoresStore'
import type { OrdenCompra, EstadoOrdenCompra } from '../../types/proveedores'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { BotonIcono, Segmentado, cabeceraTabla, panel } from '../../components/ui/kit'
import { PastillaOrden } from './comun'

interface OrdenesCompraProps {
  onVerDetalle: (o: OrdenCompra) => void
  /** Abre la recepción por escaneo de la orden (enviada o parcial). */
  onRecibir: (o: OrdenCompra) => void
}

type Filtro = 'todas' | EstadoOrdenCompra
const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'todas', label: 'Todas' }, { id: 'borrador', label: 'Borradores' }, { id: 'enviada', label: 'Enviadas' },
  { id: 'parcial', label: 'Parciales' }, { id: 'recibida', label: 'Recibidas' },
]

/** Órdenes de compra: estado en pastilla, filtros y la acción que sigue (enviar o recibir). */
export const OrdenesCompra = ({ onVerDetalle, onRecibir }: OrdenesCompraProps) => {
  const { ordenes, proveedores, loading, cargarOrdenes, cargarProveedores, actualizarEstadoOrden, eliminarOrden } = useProveedoresStore()
  const ed = useEdicion('proveedores')
  const verCostos = usePermiso('proveedores') === 'editar'
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [proveedorId, setProveedorId] = useState<number | ''>('')
  const [busqueda, setBusqueda] = useState('')
  const [confirmEliminar, setConfirmEliminar] = useState<number | null>(null)

  useEffect(() => { void cargarOrdenes(); void cargarProveedores() }, [cargarOrdenes, cargarProveedores])

  const filtradas = useMemo(() => {
    const q = busqueda.trim().replace(/^#/, '').replace(/^0+/, '')
    return ordenes.filter(o =>
      (filtro === 'todas' || o.estado === filtro) &&
      (proveedorId === '' || o.proveedorId === proveedorId) &&
      (q === '' || String(o.numero) === q || o.proveedorNombre.toLowerCase().includes(busqueda.trim().toLowerCase())))
  }, [ordenes, filtro, proveedorId, busqueda])

  return (
    <section className={cn(panel, 'overflow-hidden')}>
      <div className="flex flex-wrap items-center gap-2 border-b border-borde px-[18px] py-3.5">
        <label className="flex h-[38px] min-w-[180px] flex-[1_1_200px] items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
          <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
          <span className="sr-only">Buscar orden</span>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Número o proveedor"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
        </label>
        <select value={proveedorId} onChange={e => setProveedorId(e.target.value === '' ? '' : Number(e.target.value))} aria-label="Proveedor"
          className="h-[38px] rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto">
          <option value="">Todos los proveedores</option>
          {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <Segmentado etiqueta="Estado" chico valor={filtro} onCambiar={setFiltro} opciones={FILTROS} />
      </div>

      <div className="overflow-x-auto">
        {loading && ordenes.length === 0 ? (
          <div className="flex flex-col gap-2 p-[18px]">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-control bg-superficie-suave" />)}</div>
        ) : filtradas.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
            <FileText size={22} aria-hidden="true" />
            <p className="text-[13px]">{ordenes.length === 0 ? 'Todavía no hay órdenes de compra.' : 'No hay órdenes que coincidan.'}</p>
          </div>
        ) : (
          <table className="w-full min-w-[720px] border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-3.5 font-normal">Número</th>
                <th className="px-2 py-3.5 font-normal">Proveedor</th>
                <th className="px-2 py-3.5 font-normal">Estado</th>
                <th className="px-2 py-3.5 font-normal">Fecha</th>
                {verCostos && <th className="px-2 py-3.5 text-right font-normal">Total</th>}
                <th className="px-[18px] py-3.5 text-right font-normal">Acción</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map(o => (
                <tr key={o.id} onClick={() => onVerDetalle(o)} className="cursor-pointer border-b border-borde last:border-0 hover:bg-superficie-suave/60">
                  <td className="px-[18px] py-3 font-mono">#{conCaja(o.numero, 4)}</td>
                  <td className="px-2 py-3 font-medium">{o.proveedorNombre}</td>
                  <td className="px-2 py-3"><PastillaOrden estado={o.estado} /></td>
                  <td className="px-2 py-3 font-mono text-texto-2">
                    {new Date(o.fechaEnvio ?? o.creadoEn).toLocaleDateString('es-AR')}
                    <span className="ml-1.5 font-sans text-[12px] text-texto-3">{o.fechaEnvio ? 'enviada' : 'creada'}</span>
                  </td>
                  {verCostos && <td className="px-2 py-3 text-right font-mono font-medium">{formatearPesos(o.total)}</td>}
                  <td className="px-[18px] py-3" onClick={e => e.stopPropagation()}>
                    {confirmEliminar === o.id ? (
                      <div className="flex items-center justify-end gap-2 text-[12px]">
                        <span className="text-texto-2">¿Eliminar?</span>
                        <button type="button" onClick={() => { void eliminarOrden(o.id); setConfirmEliminar(null) }} className="font-medium text-error hover:underline">Sí</button>
                        <button type="button" onClick={() => setConfirmEliminar(null)} className="text-texto-2 hover:underline">No</button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        {o.estado === 'borrador' && <>
                          <button type="button" onClick={() => void actualizarEstadoOrden(o.id, 'enviada')} {...ed}
                            className="flex h-8 items-center gap-1.5 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] hover:bg-superficie-suave disabled:opacity-40"><Send size={13} />Marcar enviada</button>
                          <BotonIcono title="Eliminar" aria-label="Eliminar" onClick={() => setConfirmEliminar(o.id)} {...ed} className="hover:text-error"><Trash2 size={14} /></BotonIcono>
                        </>}
                        {(o.estado === 'enviada' || o.estado === 'parcial') && (
                          <button type="button" onClick={() => onRecibir(o)} {...ed}
                            className="flex h-8 items-center gap-1.5 rounded-pastilla bg-texto px-3 text-[12px] font-medium text-superficie hover:opacity-90 disabled:opacity-40"><PackageCheck size={13} />Recibir</button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
