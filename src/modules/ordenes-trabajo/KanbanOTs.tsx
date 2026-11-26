import { useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { useOTStore } from '../../store/otStore'
import { ESTADOS_OT, UMBRAL_DIAS_SIN_MOVIMIENTO, type EstadoOT, type OrdenTrabajo } from '../../types/ordenesTrabajo'
import { useEdicion } from '../../lib/permisos'
import { EtiquetaChip } from './components/EtiquetaChip'
import { COLOR_TONO, entregaDe, iniciales, numeroOT } from './comun'

interface KanbanOTsProps { ots: OrdenTrabajo[]; onVer: (ot: OrdenTrabajo) => void }

const COLUMNAS: EstadoOT[] = ['recepcion', 'en_proceso', 'finalizado', 'entregado']

/** Tablero de OT.dc.html: una columna por estado; las tarjetas se arrastran para cambiar el estado. */
export const KanbanOTs = ({ ots, onVer }: KanbanOTsProps) => {
  const { cambiarEstado } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const [dragId, setDragId] = useState<number | null>(null)
  const [overCol, setOverCol] = useState<EstadoOT | null>(null)

  const porEstado = useMemo(() => {
    const m = new Map<EstadoOT, OrdenTrabajo[]>()
    COLUMNAS.forEach(c => m.set(c, []))
    ots.forEach(o => m.get(o.estado)?.push(o))
    return m
  }, [ots])

  const onDrop = (estado: EstadoOT) => {
    setOverCol(null)
    if (dragId === null) return
    const ot = ots.find(o => o.id === dragId)
    setDragId(null)
    if (!ot || ot.estado === estado) return
    void cambiarEstado(ot.id, estado)
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[repeat(4,minmax(220px,1fr))] items-start gap-3 overflow-x-auto pb-2">
      {COLUMNAS.map(col => {
        const def = ESTADOS_OT.find(e => e.value === col)!
        const items = porEstado.get(col) ?? []
        return (
          <section key={col} aria-label={def.label}
            onDragOver={e => { e.preventDefault(); setOverCol(col) }}
            onDragLeave={() => setOverCol(c => (c === col ? null : c))}
            onDrop={() => onDrop(col)}
            className={cn('flex min-h-[420px] flex-col gap-2.5 rounded-panel border border-transparent bg-superficie-suave p-3 transition-colors',
              overCol === col && 'border-borde-fuerte')}>
            <div className="flex items-center justify-between px-1 py-0.5">
              <h2 className="text-seccion font-semibold">{def.label}</h2>
              <span className="font-mono text-[11px] text-texto-3">{items.length}</span>
            </div>
            {items.map(o => {
              const abierta = o.estado !== 'entregado'
              const quieta = abierta && o.diasSinMovimiento > UMBRAL_DIAS_SIN_MOVIMIENTO
              return (
                <article key={o.id} draggable={!ed.disabled} title={ed.title}
                  onDragStart={() => setDragId(o.id)} onDragEnd={() => { setDragId(null); setOverCol(null) }}
                  onClick={() => onVer(o)}
                  className={cn('flex flex-col gap-2 rounded-tarjeta border border-borde bg-superficie p-3 transition-opacity',
                    ed.disabled ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing', dragId === o.id && 'opacity-50')}>
                  <div className="flex justify-between gap-2">
                    <span className="font-mono text-[11px] text-texto-3">OT {numeroOT(o.numero)}</span>
                    {(() => {
                      const ent = entregaDe(o)
                      if (ent && abierta) return <span className={cn('text-[11px] font-medium', COLOR_TONO[ent.tono])}>{ent.texto}</span>
                      return (
                        <span className={cn('text-[11px] font-medium', quieta ? 'text-error' : 'text-texto-2')}>
                          {!abierta ? (o.cobradaEn ? 'Cobrada' : new Date(o.actualizadoEn).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }))
                            : o.diasSinMovimiento === 0 ? 'Hoy' : `Hace ${o.diasSinMovimiento} día${o.diasSinMovimiento === 1 ? '' : 's'}`}
                        </span>
                      )
                    })()}
                  </div>
                  <div className="text-seccion font-medium leading-snug">{o.productoNombre}</div>
                  <div className="text-[12px] text-texto-2">{o.clienteNombre}</div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="flex min-w-0 flex-wrap gap-1">
                      {o.etiquetas.length > 0
                        ? o.etiquetas.slice(0, 2).map(e => <EtiquetaChip key={e.id} etiqueta={e} />)
                        : <span className="rounded-pastilla bg-superficie-suave px-2.5 py-0.5 text-[11px] text-texto-2">{o.tipoItem === 'conjunto' ? 'Conjunto' : 'Producto'}</span>}
                    </span>
                    <span title={o.empleadoNombre ?? 'Sin asignar'}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[10px] font-semibold text-texto-2">
                      {iniciales(o.empleadoNombre)}
                    </span>
                  </div>
                </article>
              )
            })}
            {items.length === 0 && <p className="py-4 text-center text-[12px] text-texto-3">Sin órdenes</p>}
          </section>
        )
      })}
    </div>
  )
}
