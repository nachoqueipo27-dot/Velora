import { useEffect, useRef, useState } from 'react'
import { cn } from '../../../lib/utils'

type Color = 'default' | 'success' | 'warning' | 'error'

interface CardMetricaProps {
  titulo: string
  valor: string | number
  subtitulo?: string
  color?: Color
  onClick?: () => void
  icono?: React.ReactNode
  formato?: (n: number) => string
  /** Una línea más abajo (ej. la comparación con la semana pasada). */
  extra?: React.ReactNode
}

const VALOR_COLOR: Record<Color, string> = {
  default: 'text-texto',
  success: 'text-ok',
  warning: 'text-alerta',
  error:   'text-error',
}

function useCountUp(target: number, run: boolean, duration = 800) {
  const [v, setV] = useState(0)
  const raf = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!run) return
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration)
      setV(target * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => { if (raf.current) cancelAnimationFrame(raf.current) }
  }, [target, run, duration])
  return v
}

/** Tarjeta de un número (Inicio.dc.html): etiqueta en mono, valor grande y una nota. */
export const CardMetrica = ({ titulo, valor, subtitulo, color = 'default', onClick, icono, formato, extra }: CardMetricaProps) => {
  const esNum = typeof valor === 'number'
  const animado = useCountUp(esNum ? valor : 0, esNum)
  const display = esNum ? (formato ? formato(animado) : Math.round(animado).toLocaleString('es-AR')) : valor
  const Raiz = onClick ? 'button' : 'div'

  return (
    <Raiz type={onClick ? 'button' : undefined} onClick={onClick}
      className={cn('flex min-w-0 flex-col gap-1 rounded-tarjeta border border-borde bg-superficie p-4 text-left text-texto transition-colors duration-200',
        onClick && 'hover:border-borde-fuerte')}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-etiqueta uppercase text-texto-3">{titulo}</span>
        {icono && <span className="shrink-0 text-texto-3">{icono}</span>}
      </div>
      <span className={cn('mt-1 truncate font-mono text-[24px] font-semibold leading-tight tracking-[-0.02em] tabular-nums', VALOR_COLOR[color])}>{display}</span>
      {subtitulo && <span className="truncate text-[12px] text-texto-2">{subtitulo}</span>}
      {extra}
    </Raiz>
  )
}
