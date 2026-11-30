import { useEffect, useState } from 'react'
import { Maximize } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useAvisoPantallaCompleta } from '../../lib/pantallaCompleta'

// Aviso de PantallaCompleta.dc.html: arriba al centro, 3 segundos, con fundido. Solo al entrar.

export const AvisoPantallaCompleta = () => {
  const desde = useAvisoPantallaCompleta(s => s.visible)
  const [fase, setFase] = useState<'oculto' | 'entrando' | 'visible' | 'saliendo'>('oculto')
  useEffect(() => {
    if (!desde) { setFase('oculto'); return }
    setFase('entrando')
    const t0 = setTimeout(() => setFase('visible'), 20)
    const t1 = setTimeout(() => setFase('saliendo'), 3000)
    const t2 = setTimeout(() => setFase('oculto'), 3400)
    return () => { clearTimeout(t0); clearTimeout(t1); clearTimeout(t2) }
  }, [desde])
  if (fase === 'oculto') return null
  return (
    <div role="status"
      className={cn('pointer-events-none fixed left-1/2 top-[22px] z-[2000] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full bg-texto/90 px-5 py-2.5 text-[14px] text-superficie shadow-lg transition-opacity duration-300',
        fase === 'visible' ? 'opacity-100' : 'opacity-0')}>
      <Maximize size={18} aria-hidden="true" />
      <span>Pantalla completa. Apretá</span>
      <kbd className="rounded-[6px] border border-b-2 border-superficie/50 px-2 py-px font-mono text-[12px]">F12</kbd>
      <span>para salir.</span>
    </div>
  )
}
