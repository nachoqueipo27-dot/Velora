import { lazy, Suspense, useState } from 'react'
import { Camera } from 'lucide-react'
import { useHayCamara } from '../../lib/camara'
import { cn } from '../../lib/utils'

// Botón "Escanear con la cámara" (desde 3.5.0). Sin cámara no aparece. La ventana (y zxing) se
// cargan recién al abrirla.
const LectorCamara = lazy(() => import('./LectorCamara'))

export const BotonCamara = ({ className, soloIcono }: { className?: string; soloIcono?: boolean }) => {
  const hay = useHayCamara()
  const [abierto, setAbierto] = useState(false)
  if (!hay) return null
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} title="Escanear con la cámara" aria-label="Escanear con la cámara"
        className={cn('inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[13px] text-texto hover:bg-superficie-suave', className)}>
        <Camera size={14} aria-hidden="true" />{!soloIcono && 'Cámara'}
      </button>
      {abierto && <Suspense fallback={null}><LectorCamara onCerrar={() => setAbierto(false)} /></Suspense>}
    </>
  )
}
