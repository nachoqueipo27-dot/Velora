import { cn } from '../../lib/utils'
import { ESTADOS, type EstadoClienta } from '../../lib/fidelidad/metricas'

// Estado de fidelidad de una clienta (Fidelidad.dc.html): nueva (azul), frecuente (verde), en riesgo
// (terracota) y perdida (gris).

export const CLASES_ESTADO: Record<EstadoClienta, string> = {
  nueva: 'bg-info/10 text-info',
  frecuente: 'bg-ok-suave text-ok',
  riesgo: 'bg-acento-suave text-acento-texto',
  perdida: 'bg-superficie-suave text-texto-2',
}

/** El punto de color de cada estado (tarjetas de Clientes). */
export const PUNTO_ESTADO: Record<EstadoClienta, string> = { nueva: 'bg-info', frecuente: 'bg-ok', riesgo: 'bg-acento', perdida: 'bg-texto-3' }

export const Chip = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium', className)}>{children}</span>
)

export const ChipEstado = ({ estado }: { estado: EstadoClienta | null }) =>
  estado ? <Chip className={CLASES_ESTADO[estado]}>{ESTADOS.find(e => e.id === estado)!.nombre}</Chip> : null
