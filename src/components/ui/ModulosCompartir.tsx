import { Lock } from 'lucide-react'
import { cn } from '../../lib/utils'
import { MODULOS, PRESETS, aplicarPreset, type Modulo, type Valores } from '../../lib/compartir'

// Los 9 módulos con su interruptor (VincularDispositivo.dc.html, paso 2; también "Qué comparte" en
// Configuración › Dispositivos). Una caja comparte todo con su local: todo prendido y bloqueado.
// Lo que no se puede separar (productos, proveedores, empleados) queda prendido, con el porqué.

interface Props {
  valores: Valores
  onCambiar: (v: Valores) => void
  /** Otra caja de un local: todo compartido, sin elegir. */
  esCaja?: boolean
}

export const ModulosCompartir = ({ valores, onCambiar, esCaja = false }: Props) => {
  const cambiar = (m: Modulo) => onCambiar({ ...valores, [m]: !valores[m] })
  return (
    <div className="flex flex-col gap-4">
      {!esCaja && (
        <div className="flex flex-wrap gap-2">
          {PRESETS.map(p => (
            <button key={p.id} type="button" onClick={() => onCambiar(aplicarPreset(p.valores))}
              className="h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px] text-texto hover:bg-superficie-suave">{p.titulo}</button>
          ))}
        </div>
      )}
      <div className="rounded-[14px] border border-borde">
        {MODULOS.map((m, i) => {
          const fijo = esCaja || m.siempre !== null
          const on = esCaja || m.siempre !== null || valores[m.id]
          return (
            <div key={m.id} className={cn('flex items-center gap-3.5 px-4 py-[11px]', i > 0 && 'border-t border-borde/60')}>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-medium">{m.titulo}</span>
                <span className="mt-0.5 block text-[12.5px] text-texto-3">{m.descripcion}</span>
                {!esCaja && m.siempre && <span className="mt-0.5 block text-[12px] text-texto-2">{m.siempre}</span>}
              </span>
              <span className={cn('w-[70px] text-right text-[12.5px]', on ? 'text-ok' : 'text-texto-3')}>{m.siempre && !esCaja ? 'Siempre' : on ? 'Compartido' : 'Separado'}</span>
              <button type="button" role="switch" aria-checked={on} aria-label={`Compartir ${m.titulo}`} disabled={fijo}
                onClick={() => cambiar(m.id)}
                className={cn('flex h-7 w-[46px] shrink-0 rounded-pastilla p-[3px] transition-colors',
                  on ? 'justify-end' : 'justify-start', on ? (fijo ? 'bg-ok/50' : 'bg-ok') : 'bg-borde-fuerte', fijo ? 'cursor-not-allowed' : 'cursor-pointer')}>
                <span className="h-[22px] w-[22px] rounded-full bg-superficie" />
              </button>
            </div>
          )
        })}
      </div>
      <div className="flex items-start gap-2.5 rounded-[12px] bg-superficie-suave px-3.5 py-3 text-[13px] leading-normal text-texto-2">
        <Lock size={16} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
        <span><b className="font-semibold text-texto">Siempre de cada dispositivo:</b> su caja, su cierre y sus ventas del día. Lo que no se comparte, cada uno lo lleva por separado. Podés cambiarlo después en Configuración › Dispositivos.</span>
      </div>
    </div>
  )
}
