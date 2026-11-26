import { Check } from 'lucide-react'
import { useOnboardingStore } from '../../store/onboardingStore'
import { cn } from '../../lib/utils'
import { VeloraLogo } from '../../components/ui/VeloraLogo'
import { Paso1 } from './Paso1'
import { Paso2 } from './Paso2'
import { Paso3 } from './Paso3'
import { Paso4 } from './Paso4'
import { ResumenFinal } from './ResumenFinal'

const TOTAL_PASOS = 4
const PASOS = ['Tu negocio', 'Tu usuario', 'Preferencias', 'Funciones', 'Revisión']

// Onboarding.dc.html: a la izquierda los pasos, a la derecha el paso actual.
export const Onboarding = () => {
  const { paso, setPaso, relanzado, salirDeRelanzado } = useOnboardingStore()

  const goNext = () => setPaso(Math.min(paso + 1, TOTAL_PASOS + 1))
  const goBack = () => setPaso(Math.max(paso - 1, 1))

  const renderPaso = () => {
    switch (paso) {
      case 1: return <Paso1 onNext={goNext} />
      case 2: return <Paso2 onNext={goNext} onBack={goBack} />
      case 3: return <Paso3 onNext={goNext} onBack={goBack} />
      case 4: return <Paso4 onNext={goNext} onBack={goBack} />
      default: return <ResumenFinal onBack={() => setPaso(TOTAL_PASOS)} />
    }
  }

  const enResumen = paso > TOTAL_PASOS
  const actual = Math.min(paso, TOTAL_PASOS + 1)

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-fondo text-cuerpo text-texto">
      <nav aria-label="Pasos" className="hidden w-[260px] shrink-0 flex-col gap-1 border-r border-borde bg-superficie px-5 py-6 md:flex">
        <div className="mb-6 flex items-center gap-2.5 px-1">
          <VeloraLogo size={26} />
          <span className="text-[16px] font-semibold tracking-[-0.01em]">Velora</span>
        </div>
        {PASOS.map((t, i) => {
          const n = i + 1
          const hecho = n < actual
          const ahora = n === actual
          return (
            <div key={t} className={cn('flex items-center gap-3 rounded-control px-2 py-2', ahora && 'bg-superficie-suave')}>
              <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px]',
                hecho ? 'bg-texto text-superficie' : ahora ? 'border-2 border-acento text-acento-texto' : 'border border-borde-fuerte text-texto-3')}>
                {hecho ? <Check size={13} strokeWidth={3} /> : n}
              </span>
              <span className={cn('text-[13px]', ahora ? 'font-medium text-texto' : hecho ? 'text-texto-2' : 'text-texto-3')}>{t}</span>
            </div>
          )
        })}
        {relanzado && (
          <button type="button" onClick={salirDeRelanzado} className="mt-auto px-2 text-left text-[13px] text-texto-3 transition-colors hover:text-texto">
            Salir y volver a Velora
          </button>
        )}
      </nav>

      <main className="flex min-w-0 flex-1 justify-center overflow-y-auto px-6 py-10">
        <div className="flex w-full max-w-[620px] flex-col gap-4">
          <div className="font-mono text-etiqueta uppercase text-texto-3">{enResumen ? 'Revisión final' : `Paso ${actual} de ${TOTAL_PASOS}`}</div>
          <div key={paso} className="rounded-panel border border-borde bg-superficie p-7 animate-fade-slide-down">
            {renderPaso()}
          </div>
          {relanzado && (
            <button type="button" onClick={salirDeRelanzado} className="self-center text-[13px] text-texto-3 transition-colors hover:text-texto md:hidden">
              Salir y volver a Velora
            </button>
          )}
        </div>
      </main>
    </div>
  )
}
