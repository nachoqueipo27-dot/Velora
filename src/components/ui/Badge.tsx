import { cn } from '../../lib/utils'

interface BadgeProps {
  label: string
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info'
  className?: string
}

/** Pastilla chica (API de antes; en pantallas nuevas, `Pastilla` de kit.tsx). */
export const Badge = ({ label, variant = 'default', className }: BadgeProps) => (
  <span className={cn(
    'inline-flex items-center rounded-pastilla border px-2.5 py-0.5 text-[12px]',
    variant === 'default' && 'border-borde text-texto-2',
    variant === 'success' && 'border-ok/30 bg-ok-suave text-ok',
    variant === 'warning' && 'border-alerta/30 bg-alerta-suave text-alerta',
    variant === 'error' && 'border-error/30 bg-error/10 text-error',
    variant === 'info' && 'border-info/30 text-info',
    className,
  )}>
    {label}
  </span>
)
