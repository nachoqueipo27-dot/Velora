import { Pastilla } from '../../../components/ui/kit'
import { ESTADOS_OT, type EstadoOT } from '../../../types/ordenesTrabajo'

/** Tono de cada estado (tokens; el color de ESTADOS_OT queda para gráficos y reportes). */
export const TONO_ESTADO_OT: Record<EstadoOT, 'neutro' | 'info' | 'alerta' | 'ok' | 'error'> = {
  recepcion: 'info',
  en_proceso: 'alerta',
  finalizado: 'ok',
  entregado: 'neutro',
  cancelado: 'error',
}

export const EstadoBadgeOT = ({ estado }: { estado: EstadoOT }) => {
  const def = ESTADOS_OT.find(e => e.value === estado)
  if (!def) return null
  return <Pastilla tono={TONO_ESTADO_OT[estado]}>{def.label}</Pastilla>
}
