import { useState } from 'react'
import { cn } from '../../lib/utils'
import { useNegocioStore } from '../../store/negocioStore'
import { Button } from '../../components/ui/Button'
import { Check, Minus, ChevronDown, ChevronRight } from 'lucide-react'
import { DESCRIPCION_FUNCION, FUNCIONES_DISPONIBLES, TODOS_LOS_IDS, activarTodas, type FuncionDisponible } from '../onboarding/types'

const CheckBox = ({ state, onClick }: { state: 'on' | 'off' | 'partial'; onClick: () => void }) => (
  <button type="button" onClick={onClick}
    className={cn('w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-all duration-120',
      state !== 'off'
        ? 'bg-texto border-texto text-superficie'
        : 'border-borde text-transparent hover:border-borde-fuerte')}>
    {state === 'on' && <Check size={11} strokeWidth={3} />}
    {state === 'partial' && <Minus size={11} strokeWidth={3} />}
  </button>
)

export const Funciones = () => {
  const { datos, guardar } = useNegocioStore()
  const [expanded, setExpanded] = useState<string[]>([])
  const enabled = datos.funcionesHabilitadas ?? TODOS_LOS_IDS
  const setEnabled = (next: string[]) => { guardar({ funcionesHabilitadas: next }).catch(e => console.error('funciones', e)) }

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
    setEnabled(turningOn ? Array.from(new Set([...enabled, ...ids])) : enabled.filter(id => !ids.includes(id)))
  }
  const toggleSub = (f: FuncionDisponible, subId: string) =>
    setEnabled(enabled.includes(subId) ? enabled.filter(id => id !== subId) : Array.from(new Set([...enabled, subId, f.id])))
  const toggleExpand = (id: string) => setExpanded(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id])

  return (
    <div className="max-w-2xl flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-semibold text-texto">Funciones</h2>
        <p className="text-[12px] text-texto-3">Los módulos apagados desaparecen del menú (sus datos no se borran). Inicio, Reportes, Finanzas, Configuración y Uso siempre quedan.</p>
      </header>

      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => setEnabled(activarTodas(enabled))}>Activar todas</Button>
      </div>

      <div className="flex flex-col rounded-tarjeta border overflow-hidden border-borde">
        {FUNCIONES_DISPONIBLES.map((f, idx) => {
          const hasSubs = f.subfunciones.length > 0
          const isExpanded = expanded.includes(f.id)
          return (
            <div key={f.id} className={cn(idx !== 0 && 'border-t border-borde')}>
              <div className="flex items-center gap-3 px-4 py-2.5">
                <CheckBox state={moduleState(f)} onClick={() => toggleModule(f)} />
                <button type="button" onClick={() => hasSubs && toggleExpand(f.id)}
                  className={cn('flex-1 flex items-center justify-between text-left text-sm text-texto', hasSubs ? 'cursor-pointer' : 'cursor-default')}>
                  <span>
                    <span className="block text-seccion font-medium">{f.label}</span>
                    {DESCRIPCION_FUNCION[f.id] && <span className="mt-0.5 block text-[12px] text-texto-2">{DESCRIPCION_FUNCION[f.id]}</span>}
                  </span>
                  {hasSubs && <span className="text-texto-3">{isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>}
                </button>
              </div>
              {hasSubs && isExpanded && (
                <div className="flex flex-col pb-2">
                  {f.subfunciones.map(s => (
                    <div key={s.id} className="flex items-center gap-3 pl-11 pr-4 py-1.5">
                      <CheckBox state={enabled.includes(s.id) ? 'on' : 'off'} onClick={() => toggleSub(f, s.id)} />
                      <span className="text-[13px] text-texto-2">{s.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
