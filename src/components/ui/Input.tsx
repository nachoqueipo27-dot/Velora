import { cn } from '../../lib/utils'
import { InputHTMLAttributes, forwardRef } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  /** Línea de ayuda debajo del campo. */
  hint?: string
}

/** Campo con etiqueta, error y ayuda (estilo nuevo, tokens). */
export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className, ...props }, ref) => (
    <div className="flex flex-col gap-1.5">
      {label && <label className="text-[12px] text-texto-2">{label}</label>}
      <input
        ref={ref}
        className={cn(
          'h-10 w-full rounded-control border border-borde-fuerte bg-superficie px-3 text-cuerpo text-texto outline-none transition-colors',
          'placeholder:text-texto-3 focus:border-texto disabled:opacity-50',
          error && 'border-error focus:border-error',
          className,
        )}
        {...props}
      />
      {error && <span className="text-[12px] text-error" role="alert">{error}</span>}
      {hint && !error && <span className="text-[12px] text-texto-3">{hint}</span>}
    </div>
  ),
)
Input.displayName = 'Input'
