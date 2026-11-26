import { useToastStore, type ToastVariant } from '../../store/toastStore'
import { CheckCircle2, XCircle, AlertTriangle, Info, X } from 'lucide-react'
import { cn } from '../../lib/utils'

const CONFIG: Record<ToastVariant, { icon: React.ReactNode; color: string; barra: string }> = {
  success: { icon: <CheckCircle2 size={16} />, color: 'text-ok', barra: 'bg-ok' },
  error:   { icon: <XCircle size={16} />, color: 'text-error', barra: 'bg-error' },
  warning: { icon: <AlertTriangle size={16} />, color: 'text-alerta', barra: 'bg-alerta' },
  info:    { icon: <Info size={16} />, color: 'text-info', barra: 'bg-info' },
}

export const ToastContainer = () => {
  const { toasts, eliminar } = useToastStore()
  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-[1000] flex w-[320px] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite" aria-atomic="false">
      {toasts.map(t => {
        const c = CONFIG[t.variante]
        return (
          <div key={t.id} role="status"
            className="relative flex items-start gap-2.5 overflow-hidden rounded-tarjeta border border-borde bg-superficie p-3 shadow-lg animate-toast-in">
            <span className={cn('mt-0.5 shrink-0', c.color)}>{c.icon}</span>
            <p className="flex-1 break-words text-cuerpo leading-snug text-texto">{t.mensaje}</p>
            <button type="button" onClick={() => eliminar(t.id)} aria-label="Cerrar notificación"
              className="shrink-0 rounded p-0.5 text-texto-3 transition-colors hover:text-texto">
              <X size={14} />
            </button>
            {/* Barra de progreso */}
            <span className={cn('absolute bottom-0 left-0 h-0.5 origin-left', c.barra)}
              style={{ width: '100%', animation: `toastBar ${t.duracion}ms linear forwards` }} />
          </div>
        )
      })}
      {/* Keyframe local para la barra (depende de la duración) */}
      <style>{`@keyframes toastBar { from { transform: scaleX(1) } to { transform: scaleX(0) } }`}</style>
    </div>
  )
}
