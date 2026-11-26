import { useOnboardingStore } from '../../store/onboardingStore'
import { useThemeStore } from '../../store/themeStore'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/utils'
import { useEffect } from 'react'
import type { PasoProps } from './types'

interface OptionGroupProps<T extends string> {
  label: string
  /** Línea de ayuda debajo de las opciones. */
  ayuda: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}

function OptionGroup<T extends string>({ label, ayuda, value, options, onChange }: OptionGroupProps<T>) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-texto-2">{label}</span>
      <div className="grid grid-cols-2 gap-2">
        {options.map(opt => {
          const selected = value === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={cn(
                'px-4 py-2.5 rounded-control border text-sm font-medium transition-all duration-150',
                selected
                  ? 'border-texto bg-superficie-suave text-texto'
                  : 'border-borde text-texto-2 hover:border-borde-fuerte hover:text-texto',
              )}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
      <span className="text-[12px] text-texto-3">{ayuda}</span>
    </div>
  )
}

export const Paso3 = ({ onNext, onBack }: PasoProps) => {
  const { data, updateData } = useOnboardingStore()
  const { theme, setTheme } = useThemeStore()

  // Defaults iniciales si aún no se eligieron.
  useEffect(() => {
    const patch: Record<string, string> = {}
    if (!data.moneda) patch.moneda = 'ARS'
    if (!data.tema) patch.tema = theme
    if (Object.keys(patch).length) updateData(patch as any)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const moneda = data.moneda ?? 'ARS'

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-texto">
          Preferencias iniciales
        </h2>
        <p className="text-[14px] text-texto-2 leading-relaxed">
          Configurá los valores por defecto. Podés cambiarlos luego desde Configuración.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <OptionGroup
          label="Moneda"
          ayuda="La moneda en que se muestran los precios. Los costos en dólares se cargan producto por producto."
          value={moneda}
          options={[
            { value: 'ARS', label: 'Peso argentino (ARS)' },
            { value: 'USD', label: 'Dólar (USD)' },
          ]}
          onChange={v => updateData({ moneda: v })}
        />

        <OptionGroup
          label="Tema de la interfaz"
          ayuda="Claro u oscuro. Se cambia cuando quieras desde la barra de arriba."
          value={theme}
          options={[
            { value: 'dark', label: 'Oscuro' },
            { value: 'light', label: 'Claro' },
          ]}
          onChange={v => { setTheme(v); updateData({ tema: v }) }}
        />
      </div>

      <div className="flex justify-between pt-2">
        <Button variant="ghost" onClick={onBack}>Anterior</Button>
        <Button onClick={onNext}>Siguiente</Button>
      </div>
    </div>
  )
}
