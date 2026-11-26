import type { ReactNode } from 'react'
import { cn } from '../../../lib/utils'
import { Info, AlertTriangle, AlertOctagon } from 'lucide-react'

type Tipo = 'tip' | 'advertencia' | 'importante'

interface TipUsoProps {
  tipo: Tipo
  children: ReactNode
}

const CONFIG: Record<Tipo, { color: string; bg: string; border: string; label: string; icon: React.ReactNode }> = {
  tip:         { color: 'text-info', bg: 'bg-info/[0.08]', border: 'border-info/30', label: 'Tip',         icon: <Info size={15} /> },
  advertencia: { color: 'text-alerta', bg: 'bg-alerta/[0.08]', border: 'border-alerta/30', label: 'Advertencia', icon: <AlertTriangle size={15} /> },
  importante:  { color: 'text-error', bg: 'bg-error/[0.08]', border: 'border-error/35', label: 'Importante',  icon: <AlertOctagon size={15} /> },
}

export const TipUso = ({ tipo, children }: TipUsoProps) => {
  const c = CONFIG[tipo]
  return (
    <div className={cn('flex gap-2.5 rounded-tarjeta border p-3', c.bg, c.border)}>
      <span className={cn("shrink-0 mt-0.5", c.color)}>{c.icon}</span>
      <div className="flex flex-col gap-0.5">
        <span className={cn("font-mono text-etiqueta uppercase", c.color)}>{c.label}</span>
        <p className="text-[13px] leading-relaxed text-texto-2">{children}</p>
      </div>
    </div>
  )
}
