import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * Aviso de la barra superior: una pastilla corta y, al tocarla, el detalle con sus botones.
 * Lo usan los avisos de actualización, licencia y reimprimir etiquetas (la lógica es de cada uno).
 */
export const ChipAviso = ({ etiqueta, children, tono = 'acento', abiertoAlInicio = false, progreso }: {
  etiqueta: ReactNode
  children: ReactNode
  tono?: 'acento' | 'neutro'
  abiertoAlInicio?: boolean
  /** 0 a 100: barrita debajo de la pastilla (descarga de la actualización). null = sin porcentaje. */
  progreso?: number | null
}) => {
  const [abierto, setAbierto] = useState(abiertoAlInicio)
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierto) return
    const afuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false) }
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false) }
    document.addEventListener('mousedown', afuera)
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('mousedown', afuera); document.removeEventListener('keydown', tecla) }
  }, [abierto])

  return (
    <div ref={caja} className="relative">
      <button type="button" onClick={() => setAbierto(a => !a)} aria-expanded={abierto} aria-haspopup="dialog"
        className={cn('relative flex h-8 max-w-[260px] items-center gap-1.5 overflow-hidden rounded-pastilla px-3 text-[12px] font-medium transition-colors',
          tono === 'acento' ? 'bg-acento-suave text-acento-texto hover:bg-acento/20' : 'border border-borde-fuerte bg-superficie text-texto-2 hover:text-texto')}>
        <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', tono === 'acento' ? 'bg-acento' : 'bg-texto-3')} />
        <span className="truncate">{etiqueta}</span>
        {progreso !== undefined && (
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-acento/15">
            <span className={cn('block h-full bg-acento transition-[width] duration-200', progreso === null && 'animate-pulse')}
              style={{ width: `${progreso ?? 100}%` }} />
          </span>
        )}
      </button>
      {abierto && (
        <div role="dialog" className="absolute right-0 top-10 z-[60] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-tarjeta border border-borde bg-superficie p-4 text-cuerpo text-texto shadow-lg">
          {children}
        </div>
      )}
    </div>
  )
}

/** Botones de los avisos (mismo estilo en todos). */
export const BotonAviso = ({ principal, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { principal?: boolean }) => (
  <button type="button" {...p}
    className={cn('h-8 rounded-pastilla px-3 text-[12px]', principal ? 'bg-texto font-medium text-superficie hover:opacity-90' : 'text-texto-2 hover:bg-superficie-suave hover:text-texto', className)} />
)
