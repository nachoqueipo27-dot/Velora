import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { FileText, Search } from 'lucide-react'
import { cn } from '../../lib/utils'
import { usePresupuestosStore } from '../../store/presupuestosStore'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import type { Presupuesto } from '../../types/presupuestos'
import { Segmentado, cabeceraTabla, panel } from '../../components/ui/kit'
import {
  BarraVigencia, DialogoConvertir, DialogoEnviar, PastillaPresupuesto, duplicarPresupuesto, estadoVisible,
  numeroPresupuesto, renovarConPreciosDeHoy, type EstadoVisible,
} from './acciones'

interface ListadoPresupuestosProps { onVer: (p: Presupuesto) => void }

type Filtro = 'todos' | EstadoVisible

const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'borrador', label: 'Borradores' },
  { id: 'enviado', label: 'Enviados' },
  { id: 'vencido', label: 'Vencidos' },
  { id: 'aprobado', label: 'Aprobados' },
  { id: 'convertido', label: 'Pasados a orden' },
  { id: 'rechazado', label: 'Rechazados' },
]

/** Lista de Presupuestos.dc.html: número, cliente, estado, vigencia, total y la acción que sigue. */
export const ListadoPresupuestos = ({ onVer }: ListadoPresupuestosProps) => {
  const { presupuestos, loading, cargarPresupuestos } = usePresupuestosStore()
  const ed = useEdicion('presupuestos')
  const edConvertir = useEdicion('presupuestos', 'ordenes-trabajo')
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [enviar, setEnviar] = useState<Presupuesto | null>(null)
  const [convertir, setConvertir] = useState<Presupuesto | null>(null)
  const [otNumero, setOtNumero] = useState<Map<number, number>>(new Map())
  const [conTelefono, setConTelefono] = useState<Set<number>>(new Set())
  const [ocupado, setOcupado] = useState<number | null>(null)

  useEffect(() => { void cargarPresupuestos() }, [cargarPresupuestos])
  useEffect(() => {
    ;(async () => {
      const db = await getDb()
      const ots = await db.select<{ id: number; numero: number }[]>('SELECT id, numero FROM ordenes_trabajo WHERE presupuesto_id IS NOT NULL')
      setOtNumero(new Map(ots.map(o => [o.id, o.numero])))
      const tel = await db.select<{ id: number }[]>("SELECT id FROM clientes WHERE TRIM(COALESCE(telefono, '')) <> ''")
      setConTelefono(new Set(tel.map(t => t.id)))
    })().catch(e => console.error('presupuestos: datos de la lista', e))
  }, [presupuestos])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase().replace(/^#/, '')
    return presupuestos.filter(p => {
      if (filtro !== 'todos' && estadoVisible(p) !== filtro) return false
      if (!q) return true
      return p.clienteNombre.toLowerCase().includes(q) || p.descripcion.toLowerCase().includes(q)
        || String(p.numero) === q.replace(/^0+/, '') || conCaja(p.numero, 4).includes(q)
    })
  }, [presupuestos, busqueda, filtro])

  const correr = async (p: Presupuesto, fn: () => Promise<void>, ok: string) => {
    setOcupado(p.id)
    try { await fn(); toast.success(ok) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo completar') } finally { setOcupado(null) }
  }

  /** La acción que sigue según el estado (una por fila, como en el diseño). */
  const accion = (p: Presupuesto): { label: string; onClick: () => void; ed: ReturnType<typeof useEdicion> } | null => {
    switch (estadoVisible(p)) {
      case 'borrador': return { label: 'Enviar', onClick: () => setEnviar(p), ed }
      case 'enviado': return conTelefono.has(p.clienteId) ? { label: 'Recordar por WhatsApp', onClick: () => setEnviar(p), ed } : null
      case 'aprobado': return { label: 'Pasar a orden', onClick: () => setConvertir(p), ed: edConvertir }
      case 'convertido': return p.otId
        ? { label: `Ver orden #${String(otNumero.get(p.otId) ?? p.otId).padStart(4, '0')}`, onClick: () => useNavigationStore.getState().pedir({ modulo: 'ordenes-trabajo', seccion: 'ficha', id: p.otId! }), ed: {} }
        : null
      case 'vencido': return { label: 'Renovar con precios de hoy', onClick: () => void correr(p, () => renovarConPreciosDeHoy(p), `Presupuesto ${numeroPresupuesto(p.numero)} renovado`), ed }
      case 'rechazado': return { label: 'Duplicar', onClick: () => void correr(p, () => duplicarPresupuesto(p), 'Se creó un borrador nuevo con los mismos ítems'), ed }
    }
  }

  return (
    <section className={cn(panel, 'flex min-h-0 flex-1 flex-col overflow-hidden')}>
      <div className="flex flex-wrap items-center gap-2 border-b border-borde px-[18px] py-3.5">
        <label className="flex h-[38px] min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
          <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
          <span className="sr-only">Buscar presupuesto</span>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Cliente, número o descripción"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
        </label>
        <Segmentado etiqueta="Filtrar por estado" valor={filtro} onCambiar={setFiltro} opciones={FILTROS} chico />
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {loading && presupuestos.length === 0 ? (
          <div className="flex flex-col gap-2 p-[18px]">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-control bg-superficie-suave" />)}</div>
        ) : filtrados.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
            <FileText size={22} aria-hidden="true" />
            <p className="text-[13px]">{presupuestos.length === 0 ? 'Todavía no hay presupuestos.' : 'No hay presupuestos que coincidan.'}</p>
          </div>
        ) : (
          <table className="w-full min-w-[760px] border-collapse text-seccion tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-3.5 font-normal">Número</th>
                <th className="px-2 py-3.5 font-normal">Cliente</th>
                <th className="px-2 py-3.5 font-normal">Estado</th>
                <th className="px-2 py-3.5 font-normal">Vigencia</th>
                <th className="px-2 py-3.5 text-right font-normal">Total</th>
                <th className="px-[18px] py-3.5 text-right font-normal">Acción</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(p => {
                const a = accion(p)
                return (
                  <tr key={p.id} onClick={() => onVer(p)} className="cursor-pointer border-b border-borde last:border-0 hover:bg-superficie-suave/60">
                    <td className="px-[18px] py-3 font-mono text-[13px]">{numeroPresupuesto(p.numero)}</td>
                    <td className="px-2 py-3">
                      <div className="font-medium">{p.clienteNombre}</div>
                      <div className="mt-0.5 max-w-[320px] truncate text-[12px] text-texto-2">{p.descripcion || 'Sin descripción'}</div>
                    </td>
                    <td className="px-2 py-3" title={p.estado === 'rechazado' ? (p.motivoRechazo ?? '') : undefined}><PastillaPresupuesto p={p} /></td>
                    <td className="min-w-[150px] px-2 py-3"><BarraVigencia p={p} /></td>
                    <td className="px-2 py-3 text-right font-mono font-semibold">{formatearPesos(p.totalFinal)}</td>
                    <td className="px-[18px] py-3 text-right">
                      {a && (
                        <button type="button" onClick={e => { e.stopPropagation(); a.onClick() }} disabled={ocupado === p.id} {...a.ed}
                          className="h-8 whitespace-nowrap rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[12px] hover:bg-superficie-suave disabled:opacity-40">
                          {ocupado === p.id ? 'Un momento…' : a.label}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      <DialogoEnviar presupuesto={enviar} onCerrar={() => setEnviar(null)} />
      <DialogoConvertir presupuesto={convertir} onCerrar={() => setConvertir(null)} />
    </section>
  )
}
