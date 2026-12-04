import { useId } from 'react'
import { tokens } from '../../lib/tokens'
import { cn } from '../../lib/utils'
import { BARRAS, RADIO_CUADRO, V_PATH as V } from './geometria'

// Logo de Velora (el de diciembre 2026; la geometría está en geometria.ts y docs/marca/).
// Una V hecha con barras de código de barras, crema sobre un cuadrado redondeado terracota.
// Siempre el mismo, con los cortes de las barras, en todos los tamaños. El nombre va en
// minúscula ("velora"), Geist Semibold con letter-spacing -0.045em, a la derecha del ícono.
//
// Variantes:
//  - icono:    solo el cuadrado con la V.
//  - completo: ícono + "velora" (y opcionalmente una línea debajo del nombre, ej. el negocio).
//  - v:        solo la V, terracota o del color que se pase (fondos donde el cuadrado sobra).

/** La máscara con los cortes de las barras (id único por instancia). */
const Mascara = ({ id }: { id: string }) => (
  <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
    <rect width="100" height="100" fill="#fff" />
    {BARRAS.map(([x, w]) => <rect key={x} x={x} width={w} height="100" fill="#000" />)}
  </mask>
)

type Variante = 'icono' | 'completo' | 'v'

interface LogoProps {
  variante?: Variante
  /** Alto del ícono en px (el texto de "completo" se ajusta a este tamaño). */
  tamano?: number
  /** Solo en "v": color de la V (por defecto, terracota). */
  color?: string
  /** Solo en "completo": línea chica debajo de "velora" (ej. el nombre del negocio). */
  subtitulo?: string
  className?: string
}

const Icono = ({ tamano, titulo }: { tamano: number; titulo?: boolean }) => {
  const id = `vlr-barras-${useId().replace(/:/g, '')}`
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 100 100" className="shrink-0" role={titulo ? 'img' : undefined}
      aria-label={titulo ? 'Velora' : undefined} aria-hidden={titulo ? undefined : true}>
      <defs><Mascara id={id} /></defs>
      <rect width="100" height="100" rx={RADIO_CUADRO} fill={tokens.marca.terracota} />
      <path mask={`url(#${id})`} fill={tokens.marca.crema} d={V} />
    </svg>
  )
}

const SoloV = ({ tamano, color }: { tamano: number; color: string }) => {
  const id = `vlr-barras-${useId().replace(/:/g, '')}`
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 100 100" className="shrink-0" role="img" aria-label="Velora">
      <defs><Mascara id={id} /></defs>
      <path mask={`url(#${id})`} fill={color} d={V} />
    </svg>
  )
}

export const Logo = ({ variante = 'completo', tamano = 32, color, subtitulo, className }: LogoProps) => {
  if (variante === 'v') return <span className={cn('inline-flex', className)}><SoloV tamano={tamano} color={color ?? tokens.marca.terracota} /></span>
  if (variante === 'icono') return <span className={cn('inline-flex', className)}><Icono tamano={tamano} titulo /></span>
  // El nombre mide ~56 % del alto del ícono (como en Logo.dc.html: 32 px de ícono, 18 px de texto).
  const texto = Math.round(tamano * 0.56)
  return (
    <span className={cn('inline-flex items-center', className)} style={{ gap: Math.max(6, Math.round(tamano * 0.3)) }}>
      <Icono tamano={tamano} />
      <span className="flex min-w-0 flex-col">
        <span className="font-sans font-semibold leading-[1.1] text-texto" style={{ fontSize: texto, letterSpacing: '-0.045em' }}>velora</span>
        {subtitulo && <span className="truncate text-[12px] text-texto-3">{subtitulo}</span>}
      </span>
    </span>
  )
}
