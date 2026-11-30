import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useEdicion } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { CASAS, guardarDolarPreferido, leerDolarPreferido, type Casa } from '../../lib/finanzas/cotizaciones'
import { REDONDEOS, guardarRedondeo, leerRedondeo, type Redondeo } from '../../lib/finanzas/avisos'

const ETIQUETA_REDONDEO: Record<Redondeo, string> = { 0: 'Sin redondeo', 10: 'A $ 10', 50: 'A $ 50', 100: 'A $ 100' }

const opcion = (activa: boolean) => cn('h-9 rounded-control border px-3.5 text-[13px]',
  activa ? 'border-texto bg-superficie font-medium' : 'border-borde-fuerte bg-superficie text-texto-2 hover:text-texto')

/** Configuración → Finanzas. */
export const ConfigFinanzas = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const [dolar, setDolar] = useState<Casa>('mep')
  const [redondeo, setRedondeo] = useState<Redondeo>(10)

  useEffect(() => {
    leerDolarPreferido().then(setDolar).catch(e => console.error('dólar preferido', e))
    leerRedondeo().then(setRedondeo).catch(e => console.error('redondeo', e))
  }, [])

  const elegirRedondeo = async (r: Redondeo) => {
    const antes = redondeo
    setRedondeo(r)
    try { await guardarRedondeo(r); toast.success('Guardado') }
    catch (e) { setRedondeo(antes); toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  const elegirDolar = async (c: Casa) => {
    const antes = dolar
    setDolar(c)
    try { await guardarDolarPreferido(c); toast.success('Guardado') }
    catch (e) { setDolar(antes); toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  return (
    <div className="max-w-2xl flex flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="font-mono text-etiqueta uppercase text-texto-3">Dólar preferido y redondeo</h2>
        <p className="text-[12px] text-texto-3">Cómo se muestran los números de Finanzas.</p>
      </header>

      <fieldset className="m-0 flex flex-col gap-2 rounded-panel border border-borde bg-superficie px-5 py-4" disabled={bloqueado} title={ed.title}>
        <legend className="sr-only">Dólar preferido</legend>
        <span className="text-seccion font-medium">Dólar preferido</span>
        <div role="radiogroup" aria-label="Dólar preferido" className="flex flex-wrap gap-2">
          {CASAS.map(c => (
            <button key={c.id} type="button" role="radio" aria-checked={dolar === c.id} onClick={() => void elegirDolar(c.id)} className={opcion(dolar === c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-texto-2">
          El que aparece elegido al ver Finanzas en USD y el que sugiere Multimoneda. Cada monto se divide por la cotización de ese
          dólar del día del movimiento (si ese día no hubo, la del día hábil anterior).
        </p>
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-2 rounded-panel border border-borde bg-superficie px-5 py-4" disabled={bloqueado} title={ed.title}>
        <legend className="sr-only">Redondeo del precio sugerido</legend>
        <span className="text-seccion font-medium">Redondeo del precio sugerido</span>
        <div role="radiogroup" aria-label="Redondeo del precio sugerido" className="flex flex-wrap gap-2">
          {REDONDEOS.map(r => (
            <button key={r} type="button" role="radio" aria-checked={redondeo === r} onClick={() => void elegirRedondeo(r)} className={opcion(redondeo === r)}>
              {ETIQUETA_REDONDEO[r]}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-texto-2">
          Cuando un producto pierde margen porque subió su costo, la alerta de reposición sugiere el precio que mantiene el margen
          de antes, redondeado a este múltiplo (ej. $ 1.703 → $ 1.700 a $ 10).
        </p>
      </fieldset>
    </div>
  )
}
