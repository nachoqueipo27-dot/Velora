import { useMemo } from 'react'
import { tokens } from '../../../lib/tokens'
import { caminoQr } from '../../../lib/gastronomia/qrCarta'

// Un QR en pantalla con el color elegido (el del local o negro), sobre blanco (54).
export const QrSvg = ({ datos, lado, color, etiqueta }: { datos: string; lado: number; color: string; etiqueta: string }) => {
  const { d, n } = useMemo(() => caminoQr(datos), [datos])
  return (
    <svg width={lado} height={lado} viewBox={`0 0 ${n} ${n}`} role="img" aria-label={etiqueta} shapeRendering="crispEdges" className="shrink-0">
      <rect width={n} height={n} fill={tokens.colores.superficie} />
      <path d={d} fill={color} />
    </svg>
  )
}

/** El nombre, el logo y el color del local para los QR y sus carteles. */
export interface MarcaLocal { nombre: string; color: string; logoUrl: string | null }
