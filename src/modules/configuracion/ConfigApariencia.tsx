import { cn } from '../../lib/utils'
import { OPCIONES_ANIMACIONES, guardarModoAnimaciones, useModoAnimaciones, windowsReduce } from '../../lib/animaciones'

/** Configuración → Apariencia: cómo se mueve Velora en esta PC (también la pantalla del cliente). */
export const ConfigApariencia = () => {
  const modo = useModoAnimaciones()
  const reduce = windowsReduce()

  return (
    <div className="flex max-w-2xl flex-col gap-5 text-cuerpo text-texto">
      <fieldset className="m-0 flex flex-col gap-1 rounded-panel border border-borde bg-superficie px-5 py-4">
        <legend className="float-left mb-1 p-0 font-mono text-etiqueta uppercase text-texto-3">Animaciones</legend>
        <p className="clear-both mb-2 text-[13px] text-texto-2">
          Cómo se mueven las ventanas, la tilde de cobro y la pantalla del cliente en esta computadora. Los indicadores de espera
          (el círculo que gira mientras se espera una transferencia o un pago) giran siempre, en cualquier opción.
        </p>
        {OPCIONES_ANIMACIONES.map((o, i) => (
          <label key={o.id} className={cn('flex cursor-pointer items-start gap-3 py-3', i > 0 && 'border-t border-borde')}>
            <input type="radio" name="animaciones" checked={modo === o.id} onChange={() => guardarModoAnimaciones(o.id)} className="mt-1 accent-acento" />
            <span>
              <span className="block text-seccion font-medium">{o.titulo}{o.id === 'siempre' ? ' (recomendado)' : ''}</span>
              <span className="mt-0.5 block text-[13px] text-texto-2">{o.ayuda}</span>
            </span>
          </label>
        ))}
        <p className="mt-1 text-[12px] text-texto-3">
          {reduce
            ? 'En esta computadora Windows tiene apagado «Efectos de animación» (Configuración de Windows → Accesibilidad → Efectos visuales).'
            : 'En esta computadora Windows tiene encendido «Efectos de animación».'}
          {' '}Vale también para las ventanas de la pantalla externa.
        </p>
      </fieldset>
    </div>
  )
}
