import { cn } from '../../lib/utils'
import { SelectHTMLAttributes, forwardRef } from 'react'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
}

/** Lista desplegable con etiqueta (estilo nuevo, tokens). */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, className, children, ...props }, ref) => (
    <div className="flex flex-col gap-1.5">
      {label && <label className="text-[12px] text-texto-2">{label}</label>}
      <select
        ref={ref}
        className={cn('h-10 w-full rounded-control border border-borde-fuerte bg-superficie px-2.5 text-cuerpo text-texto outline-none transition-colors focus:border-texto', className)}
        {...props}
      >
        {children}
      </select>
    </div>
  ),
)
Select.displayName = 'Select'
