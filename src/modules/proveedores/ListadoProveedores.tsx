import { useEffect, useMemo, useState } from 'react'
import { Info, Pencil, Power, Search, Trash2, Truck } from 'lucide-react'
import { cn } from '../../lib/utils'
import { getDb } from '../../db'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { listarPorPagar } from '../../lib/finanzas/deudas'
import { estadisticasProveedor, textoDemora, type EstadisticasProveedor } from '../../lib/proveedores/ficha'
import type { OrdenCompra, Proveedor } from '../../types/proveedores'
import { BotonIcono, Segmentado, cabeceraTabla, panel } from '../../components/ui/kit'
import { ModalProveedor } from './ModalProveedor'
import { PastillaOrden } from './comun'

const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`

export interface ResumenProveedores { cantidad: number; deudaTotal: number | null }

/**
 * Lista de Proveedores.dc.html: entregas completas, demora, aumento del año, lo que se le
 * debe y la última orden. Los números salen solos de las recepciones (lib/proveedores/ficha).
 */
export const ListadoProveedores = ({ onAbrir, onResumen }: { onAbrir: (p: Proveedor) => void; onResumen?: (r: ResumenProveedores) => void }) => {
  const { proveedores, ordenes, loading, cargarProveedores, cargarOrdenes, toggleActivoProveedor, eliminarProveedor } = useProveedoresStore()
  const ed = useEdicion('proveedores')
  const verCostos = usePermiso('proveedores') === 'editar'
  const verFinanzas = usePermiso('finanzas') !== 'sin_acceso'
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<'activos' | 'deuda' | 'todos'>('activos')
  const [rubro, setRubro] = useState('')
  const [modal, setModal] = useState<{ open: boolean; proveedor: Proveedor | null }>({ open: false, proveedor: null })
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [aviso, setAviso] = useState<number | null>(null)
  const [stats, setStats] = useState<Map<number, EstadisticasProveedor>>(new Map())
  const [deuda, setDeuda] = useState<Map<number, number> | null>(null)
  const [ultimaEntrega, setUltimaEntrega] = useState<Map<number, string>>(new Map())

  useEffect(() => { void cargarProveedores(); void cargarOrdenes() }, [cargarProveedores, cargarOrdenes])

  useEffect(() => {
    let vivo = true
    void (async () => {
      const m = new Map<number, EstadisticasProveedor>()
      for (const p of proveedores) {
        try { m.set(p.id, await estadisticasProveedor(p.id)) } catch (e) { console.error('estadísticas del proveedor', p.id, e) }
      }
      if (vivo) setStats(m)
      const db = await getDb()
      const filas = await db.select<{ proveedor_id: number; f: string }[]>(
        `SELECT proveedor_id, MAX(confirmado_en) AS f FROM recepciones WHERE estado = 'confirmada' AND confirmado_en IS NOT NULL GROUP BY proveedor_id`)
      if (vivo) setUltimaEntrega(new Map(filas.map(f => [f.proveedor_id, f.f])))
      if (verFinanzas) {
        const deudas = await listarPorPagar()
        const d = new Map<number, number>()
        deudas.forEach(x => { if (x.proveedorId != null) d.set(x.proveedorId, (d.get(x.proveedorId) ?? 0) + x.saldo) })
        if (vivo) setDeuda(d)
      }
    })().catch(e => console.error('datos de la lista de proveedores', e))
    return () => { vivo = false }
  }, [proveedores, verFinanzas])

  const deudaTotal = deuda ? [...deuda.values()].reduce((s, x) => s + x, 0) : null
  useEffect(() => { onResumen?.({ cantidad: proveedores.filter(p => p.activo).length, deudaTotal }) }, [proveedores, deudaTotal]) // eslint-disable-line react-hooks/exhaustive-deps

  const ultimaOrden = useMemo(() => {
    const m = new Map<number, OrdenCompra>()
    ordenes.forEach(o => { const ya = m.get(o.proveedorId); if (!ya || o.numero > ya.numero) m.set(o.proveedorId, o) })
    return m
  }, [ordenes])
  const rubros = useMemo(() => [...new Set(proveedores.map(p => p.rubro.trim()).filter(Boolean))].sort(), [proveedores])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return proveedores.filter(p =>
      (filtro !== 'activos' || p.activo) &&
      (filtro !== 'deuda' || (deuda?.get(p.id) ?? 0) > 0) &&
      (!rubro || p.rubro.trim() === rubro) &&
      (q === '' || p.nombre.toLowerCase().includes(q) || p.rubro.toLowerCase().includes(q) || p.contacto.toLowerCase().includes(q)))
  }, [proveedores, busqueda, filtro, rubro, deuda])

  const intentarEliminar = async (id: number) => {
    const ok = await eliminarProveedor(id)
    setConfirmId(null)
    if (!ok) { setAviso(id); setTimeout(() => setAviso(null), 3000) }
  }

  return (
    <div className="flex flex-col gap-3">
      <section className={cn(panel, 'overflow-hidden')}>
        <div className="flex flex-wrap items-center gap-2 border-b border-borde px-[18px] py-3.5">
          <label className="flex h-[38px] min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
            <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
            <span className="sr-only">Buscar proveedor</span>
            <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Nombre, rubro o contacto"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
          </label>
          {rubros.length > 1 && (
            <select value={rubro} onChange={e => setRubro(e.target.value)} aria-label="Rubro"
              className="h-[38px] rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto">
              <option value="">Todos los rubros</option>
              {rubros.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          )}
          <Segmentado etiqueta="Filtro" chico valor={filtro} onCambiar={setFiltro}
            opciones={[{ id: 'activos', label: 'Activos' }, ...(verFinanzas ? [{ id: 'deuda' as const, label: 'Con deuda' }] : []), { id: 'todos', label: 'Todos' }]} />
        </div>

        <div className="overflow-x-auto">
          {loading && proveedores.length === 0 ? (
            <div className="flex flex-col gap-2 p-[18px]">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-control bg-superficie-suave" />)}</div>
          ) : filtrados.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
              <Truck size={22} aria-hidden="true" />
              <p className="text-[13px]">{proveedores.length === 0 ? 'Todavía no hay proveedores.' : 'No hay proveedores que coincidan.'}</p>
            </div>
          ) : (
            <table className="w-full min-w-[860px] border-collapse text-seccion tabular-nums">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-[18px] py-3.5 font-normal">Proveedor</th>
                  <th className="px-2 py-3.5 font-normal">Entregas completas</th>
                  <th className="px-2 py-3.5 text-right font-normal">Demora promedio</th>
                  {verCostos && <th className="px-2 py-3.5 text-right font-normal">Aumento en {new Date().getFullYear()}</th>}
                  {verFinanzas && <th className="px-2 py-3.5 text-right font-normal">Le debés</th>}
                  <th className="px-2 py-3.5 font-normal">Última orden</th>
                  <th className="px-[18px] py-3.5 text-right font-normal"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map(p => {
                  const s = stats.get(p.id)
                  const o = ultimaOrden.get(p.id)
                  const ent = ultimaEntrega.get(p.id)
                  const pctOk = s?.pctCompletas ?? null
                  return (
                    <tr key={p.id} onClick={() => onAbrir(p)} className={cn('cursor-pointer border-b border-borde last:border-0 hover:bg-superficie-suave/60', !p.activo && 'opacity-50')}>
                      <td className="px-[18px] py-3">
                        <div className="font-medium">{p.nombre}{!p.activo && <span className="ml-2 text-[12px] font-normal text-texto-3">Inactivo</span>}</div>
                        <div className="mt-0.5 text-[12px] text-texto-2">{[p.rubro, ent && `Última entrega ${new Date(ent).toLocaleDateString('es-AR')}`].filter(Boolean).join(' · ') || '—'}</div>
                      </td>
                      <td className="min-w-[160px] px-2 py-3">
                        {pctOk === null ? <span className="text-[13px] text-texto-3">Sin recepciones</span> : (
                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 flex-1 rounded-pastilla bg-superficie-suave">
                              <div className={cn('h-1.5 rounded-pastilla', pctOk >= 85 ? 'bg-ok' : pctOk >= 70 ? 'bg-alerta' : 'bg-error')} style={{ width: `${Math.max(2, pctOk)}%` }} />
                            </div>
                            <span className="w-10 text-right text-[13px]">{Math.round(pctOk)}%</span>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 text-right text-texto-2">{s ? textoDemora(s.demoraDias) : '…'}</td>
                      {verCostos && <td className={cn('px-2 py-3 text-right', (s?.aumentoPromedio ?? 0) > 30 ? 'text-error' : 'text-texto')}>{s?.aumentoPromedio == null ? '—' : pct(s.aumentoPromedio)}</td>}
                      {verFinanzas && <td className="px-2 py-3 text-right font-mono font-semibold">{deuda ? formatearPesos(deuda.get(p.id) ?? 0) : '…'}</td>}
                      <td className="px-2 py-3">{o ? <PastillaOrden estado={o.estado} /> : <span className="text-[13px] text-texto-3">—</span>}</td>
                      <td className="px-[18px] py-3" onClick={e => e.stopPropagation()}>
                        {confirmId === p.id ? (
                          <div className="flex items-center justify-end gap-2 text-[12px]">
                            <span className="text-texto-2">¿Eliminar?</span>
                            <button type="button" onClick={() => void intentarEliminar(p.id)} className="font-medium text-error hover:underline">Sí</button>
                            <button type="button" onClick={() => setConfirmId(null)} className="text-texto-2 hover:underline">No</button>
                          </div>
                        ) : aviso === p.id ? (
                          <span className="flex justify-end text-[12px] text-alerta">Tiene órdenes asociadas</span>
                        ) : (
                          <div className="flex items-center justify-end gap-0.5">
                            <BotonIcono title="Editar" aria-label="Editar" onClick={() => setModal({ open: true, proveedor: p })} {...ed}><Pencil size={14} /></BotonIcono>
                            <BotonIcono title={p.activo ? 'Desactivar' : 'Activar'} aria-label={p.activo ? 'Desactivar' : 'Activar'} onClick={() => void toggleActivoProveedor(p.id)} {...ed}><Power size={14} /></BotonIcono>
                            <BotonIcono title="Eliminar" aria-label="Eliminar" onClick={() => setConfirmId(p.id)} {...ed} className="hover:text-error"><Trash2 size={14} /></BotonIcono>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <div className="flex items-start gap-2 rounded-tarjeta border border-borde bg-superficie-suave/60 px-3.5 py-3 text-[13px] leading-relaxed text-texto-2">
        <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
        <span>Estos números salen solos de cada recepción: cuántas entregas llegaron completas, cuántos días tardaron desde la orden y cuánto subieron los costos desde enero.</span>
      </div>

      <ModalProveedor open={modal.open} proveedor={modal.proveedor} onClose={() => setModal({ open: false, proveedor: null })} />
    </div>
  )
}
