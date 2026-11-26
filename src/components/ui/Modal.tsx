import { cn } from '../../lib/utils'
import { X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  maxWidth?: string
}

/** Diálogo con la API de antes y el estilo de `Dialogo` (kit.tsx). Esc y clic afuera cierran. */
export const Modal = ({ open, onClose, title, children, footer, maxWidth = 'max-w-md' }: ModalProps) => {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/30 p-6 animate-overlay-in" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => e.stopPropagation()}
        className={cn('flex max-h-[90vh] w-full flex-col rounded-panel border border-borde bg-superficie text-cuerpo text-texto shadow-lg animate-modal-in', maxWidth)}>
        <div className="flex shrink-0 items-center justify-between px-6 pb-3 pt-5">
          <h3 className="text-titulo font-semibold">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-control p-1.5 text-texto-3 transition-colors hover:bg-superficie-suave hover:text-texto"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 px-6 pb-5 pt-4">{footer}</div>}
      </div>
    </div>
  )
}
