import { useOnboardingStore } from '../../store/onboardingStore'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/utils'
import { Check, Minus, ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { DESCRIPCION_FUNCION, FUNCIONES_DISPONIBLES, TODOS_LOS_IDS, activarTodas, type FuncionDisponible, type PasoProps } from './types'

interface CheckBoxProps {
  state: 'on' | 'off' | 'partial'
  onClick: () => void
}

const CheckBox = ({ state, onClick }: CheckBoxProps) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-all duration-120',
      state !== 'off'
        ? 'bg-texto border-texto text-superficie'
        : 'border-borde text-transparent hover:border-borde-fuerte',
    )}
  >
    {state === 'on' && <Check size={11} strokeWidth={3} />}
    {state === 'partial' && <Minus size={11} strokeWidth={3} />}
  </button>
)

export const Paso4 = ({ onNext, onBack }: PasoProps) => {
  const { data, updateData } = useOnboardingStore()
  const [expanded, setExpanded] = useState<string[]>([])

  // Default: todo tildado.
  useEffect(() => {
    if (data.funcionesHabilitadas === undefined) {
      updateData({ funcionesHabilitadas: TODOS_LOS_IDS })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const enabled = data.funcionesHabilitadas ?? TODOS_LOS_IDS

  const setEnabled = (next: string[]) => updateData({ funcionesHabilitadas: next })

  const moduleState = (f: FuncionDisponible): 'on' | 'off' | 'partial' => {
    const moduleOn = enabled.includes(f.id)
    if (f.subfunciones.length === 0) return moduleOn ? 'on' : 'off'
    const subsOn = f.subfunciones.filter(s => enabled.includes(s.id)).length
    if (!moduleOn && subsOn === 0) return 'off'
    if (moduleOn && subsOn === f.subfunciones.length) return 'on'
    return 'partial'
  }

  const toggleModule = (f: FuncionDisponible) => {
    const turningOn = !enabled.includes(f.id) || moduleState(f) !== 'on'
    const ids = [f.id, ...f.subfunciones.map(s => s.id)]
    if (turningOn) {
      setEnabled(Array.from(new Set([...enabled, ...ids])))
    } else {
      setEnabled(enabled.filter(id => !ids.includes(id)))
    }
  }

  const toggleSub = (f: FuncionDisponible, subId: string) => {
    if (enabled.includes(subId)) {
      setEnabled(enabled.filter(id => id !== subId))
    } else {
      setEnabled(Array.from(new Set([...enabled, subId, f.id])))
    }
  }

  const toggleExpand = (id: string) =>
    setExpanded(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-texto">
          Funciones a habilitar
        </h2>
        <p className="text-[14px] text-texto-2 leading-relaxed">
          Seleccioná las funciones que querés habilitar. Podés cambiarlas en cualquier momento
          desde Configuración &gt; Funciones.
        </p>
      </div>

      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => setEnabled(activarTodas(enabled))}>
          Activar todas las funciones
        </Button>
      </div>

      <div className={cn(
        'flex flex-col rounded-tarjeta border overflow-y-auto max-h-[320px]',
        'border-borde',
      )}>
        {FUNCIONES_DISPONIBLES.map((f, idx) => {
          const hasSubs = f.subfunciones.length > 0
          const isExpanded = expanded.includes(f.id)
          return (
            <div
              key={f.id}
              className={cn(
                idx !== 0 && 'border-t border-borde',
              )}
            >
              <div className="flex items-center gap-3 px-4 py-2.5">
                <CheckBox state={moduleState(f)} onClick={() => toggleModule(f)} />
                <button
                  type="button"
                  onClick={() => hasSubs && toggleExpand(f.id)}
                  className={cn(
                    'flex-1 flex items-center justify-between text-left text-sm',
                    'text-texto',
                    hasSubs ? 'cursor-pointer' : 'cursor-default',
                  )}
                >
                  <span>
                    <span className="block text-seccion font-medium">{f.label}</span>
                    {DESCRIPCION_FUNCION[f.id] && <span className="mt-0.5 block text-[12px] font-normal text-texto-2">{DESCRIPCION_FUNCION[f.id]}</span>}
                  </span>
                  {hasSubs && (
                    <span className="text-texto-3">
                      {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                  )}
                </button>
              </div>

              {hasSubs && isExpanded && (
                <div className="flex flex-col pb-2">
                  {f.subfunciones.map(s => (
                    <div key={s.id} className="flex items-center gap-3 pl-11 pr-4 py-1.5">
                      <CheckBox
                        state={enabled.includes(s.id) ? 'on' : 'off'}
                        onClick={() => toggleSub(f, s.id)}
                      />
                      <span className="text-[13px] text-texto-2">{s.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex justify-between pt-1">
        <Button variant="ghost" onClick={onBack}>Anterior</Button>
        <Button onClick={onNext}>Finalizar</Button>
      </div>
    </div>
  )
}
