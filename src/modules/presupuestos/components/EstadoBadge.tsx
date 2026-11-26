import { Pastilla } from '../../../components/ui/kit'
import type { EstadoPresupuesto } from '../../../types/presupuestos'

const ESTADO: Record<EstadoPresupuesto, { label: string; tono: 'neutro' | 'ok' | 'info' | 'acento' }> = {
  borrador: { label: 'Borrador', tono: 'neutro' },
  enviado: { label: 'Enviado', tono: 'info' },
  aprobado: { label: 'Aprobado', tono: 'ok' },
  rechazado: { label: 'Rechazado', tono: 'neutro' },
  convertido: { label: 'Pasado a orden', tono: 'acento' },
}

/** Estado guardado del presupuesto (para "vencido" ver PastillaPresupuesto en ../acciones). */
export const EstadoBadge = ({ estado }: { estado: EstadoPresupuesto }) => {
  const d = ESTADO[estado]
  return d ? <Pastilla tono={d.tono}>{d.label}</Pastilla> : null
}
