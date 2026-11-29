import { conCaja } from '../../../lib/numeracion'
import { ESTADOS_OT, type EstadoOT, type OrdenTrabajo } from '../../../types/ordenesTrabajo'

const COLUMNAS: EstadoOT[] = ['recepcion', 'en_proceso', 'finalizado', 'entregado']

interface KanbanResumenProps {
  porEstado: Record<EstadoOT, OrdenTrabajo[]>
  onVerOT: (ot: OrdenTrabajo) => void
  onVerTodas: () => void
}

// El color de cada estado viene de ESTADOS_OT (es un dato del estado, no un color de pantalla).
export const KanbanResumen = ({ porEstado, onVerOT, onVerTodas }: KanbanResumenProps) => (
  <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    {COLUMNAS.map(estado => {
      const def = ESTADOS_OT.find(e => e.value === estado)!
      const lista = porEstado[estado] ?? []
      return (
        <div key={estado} className="flex flex-col overflow-hidden rounded-tarjeta border border-borde bg-superficie">
          <div className="flex items-center justify-between border-b border-borde px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: def.color }} />
              <span className="text-[13px] font-medium text-texto">{def.label}</span>
            </div>
            <span className="font-mono text-[12px] font-semibold tabular-nums text-texto-3">{lista.length}</span>
          </div>

          <div className="flex min-h-[64px] flex-col gap-1 p-2">
            {lista.length === 0 ? (
              <span className="px-1 py-3 text-center text-[12px] text-texto-3">Sin OTs</span>
            ) : lista.slice(0, 3).map(o => (
              <button key={o.id} type="button" onClick={() => onVerOT(o)}
                className="rounded-control px-2 py-1.5 text-left transition-colors hover:bg-superficie-suave">
                <div className="truncate text-[13px] font-medium text-texto"><span className="font-mono">#{conCaja(o.numero, 3)}</span> · {o.productoNombre}</div>
                <div className="truncate text-[11px] text-texto-3">{o.clienteNombre}</div>
              </button>
            ))}
          </div>

          {lista.length > 0 && (
            <button type="button" onClick={onVerTodas}
              className="border-t border-borde px-3 py-2 text-left text-[12px] text-texto-2 transition-colors hover:text-texto">
              Ver todas{lista.length > 3 ? ` (${lista.length})` : ''} →
            </button>
          )}
        </div>
      )
    })}
  </div>
)
