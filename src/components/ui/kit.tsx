import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../lib/utils'

// Piezas con los tokens para las pantallas rediseñadas (Caja, Inventario, Devoluciones…).

export const campo = 'h-10 w-full rounded-control border border-borde-fuerte bg-superficie px-3 text-cuerpo text-texto outline-none focus:border-texto disabled:opacity-50'
export const etiqueta = 'flex flex-col gap-1.5 text-[12px] text-texto-2'
export const panel = 'rounded-panel border border-borde bg-superficie'
export const cabeceraTabla = 'border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3'

export const Boton = ({ principal, peligro, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { principal?: boolean; peligro?: boolean }) => (
  <button type="button" {...p}
    className={cn('inline-flex h-10 items-center justify-center gap-1.5 rounded-pastilla px-4 text-[13px] transition-opacity disabled:cursor-not-allowed disabled:opacity-40',
      principal ? 'bg-texto font-medium text-superficie hover:opacity-90'
        : peligro ? 'bg-error font-medium text-superficie hover:opacity-90'
        : 'border border-borde-fuerte bg-superficie text-texto hover:bg-superficie-suave', className)} />
)

export const BotonIcono = ({ className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p}
    className={cn('rounded-control p-1.5 text-texto-3 transition-colors hover:bg-superficie-suave hover:text-texto disabled:cursor-not-allowed disabled:opacity-40', className)} />
)

/** Diálogo con los tokens (Esc y clic afuera cierran, como el Modal de siempre). */
export const Dialogo = ({ abierto, titulo, onCerrar, children, acciones, ancho = 'w-[440px]' }: {
  abierto: boolean; titulo: string; onCerrar: () => void; children: ReactNode; acciones?: ReactNode; ancho?: string
}) => {
  useEffect(() => {
    if (!abierto) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [abierto, onCerrar])
  if (!abierto) return null
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/30 p-6 animate-overlay-in" onMouseDown={onCerrar}>
      <div role="dialog" aria-modal="true" aria-label={titulo} onMouseDown={e => e.stopPropagation()}
        className={cn('flex max-h-[90vh] max-w-full flex-col rounded-panel border border-borde bg-superficie text-cuerpo text-texto shadow-lg animate-modal-in', ancho)}>
        <div className="flex items-center justify-between px-6 pb-3 pt-5">
          <h2 className="text-titulo font-semibold">{titulo}</h2>
          <BotonIcono onClick={onCerrar} aria-label="Cerrar"><X size={16} /></BotonIcono>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6">{children}</div>
        {acciones && <div className="flex justify-end gap-2 px-6 pb-5 pt-4">{acciones}</div>}
      </div>
    </div>
  )
}

/** Pastilla chica (forma de pago, origen, estado). */
export const Pastilla = ({ children, tono = 'neutro' }: { children: ReactNode; tono?: 'neutro' | 'ok' | 'info' | 'alerta' | 'error' | 'acento' }) => (
  <span className={cn('inline-flex shrink-0 items-center rounded-pastilla border px-2.5 py-0.5 text-[12px]',
    tono === 'ok' ? 'border-ok/30 bg-ok-suave text-ok'
      : tono === 'info' ? 'border-info/30 text-info'
      : tono === 'alerta' ? 'border-alerta/30 bg-alerta-suave text-alerta'
      : tono === 'error' ? 'border-error/30 bg-error/10 text-error'
      : tono === 'acento' ? 'border-acento/30 bg-acento-suave text-acento-texto'
      : 'border-borde text-texto-2')}>{children}</span>
)

/** Control segmentado (pestañas o filtros) como en los diseños. */
export function Segmentado<T extends string>({ opciones, valor, onCambiar, etiqueta, chico }: {
  opciones: { id: T; label: ReactNode }[]; valor: T; onCambiar: (v: T) => void; etiqueta: string; chico?: boolean
}) {
  return (
    <div role="tablist" aria-label={etiqueta} className={cn('flex flex-wrap gap-1 bg-superficie-suave', chico ? 'rounded-control p-0.5' : 'rounded-[12px] p-1')}>
      {opciones.map(o => (
        <button key={o.id} type="button" role="tab" aria-selected={valor === o.id} onClick={() => onCambiar(o.id)}
          className={cn(chico ? 'h-7 rounded-[8px] px-3 text-[12px]' : 'h-8 rounded-[9px] px-3.5 text-[13px]', 'transition-colors',
            valor === o.id ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
