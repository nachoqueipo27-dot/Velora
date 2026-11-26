import { cn } from '../../lib/utils'
import { ButtonHTMLAttributes, forwardRef } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
}

/** Botón con la API de antes y el estilo nuevo (tokens). Para pantallas nuevas, `Boton` de kit.tsx. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', className, children, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        'inline-flex select-none items-center justify-center gap-1.5 rounded-pastilla font-medium transition-opacity duration-150',
        'outline-none focus-visible:ring-2 focus-visible:ring-texto focus-visible:ring-offset-2 focus-visible:ring-offset-superficie',
        'disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' && 'h-8 px-3 text-[12px]',
        size === 'md' && 'h-10 px-4 text-[13px]',
        size === 'lg' && 'h-11 px-5 text-seccion',
        variant === 'primary' && 'bg-texto text-superficie hover:opacity-90',
        variant === 'secondary' && 'border border-borde-fuerte bg-superficie font-normal text-texto hover:bg-superficie-suave',
        variant === 'ghost' && 'bg-transparent font-normal text-texto-2 hover:bg-superficie-suave hover:text-texto',
        variant === 'danger' && 'bg-error text-superficie hover:opacity-90',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  ),
)
Button.displayName = 'Button'
