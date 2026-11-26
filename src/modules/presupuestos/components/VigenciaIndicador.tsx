import { cn } from '../../../lib/utils'
import { ESTADOS_TERMINALES, type EstadoPresupuesto } from '../../../types/presupuestos'

interface VigenciaIndicadorProps {
  fechaVigencia: string | null
  estado: EstadoPresupuesto
  className?: string
}

export const VigenciaIndicador = ({ fechaVigencia, estado, className }: VigenciaIndicadorProps) => {
  if (ESTADOS_TERMINALES.includes(estado) || !fechaVigencia) {
    return <span className={cn('text-texto-3', className)}>—</span>
  }

  const dias = Math.ceil((new Date(fechaVigencia).getTime() - Date.now()) / 86400000)
  let texto: string
  let color: string
  if (dias < 0) {
    texto = `Vencido hace ${Math.abs(dias)} día${Math.abs(dias) === 1 ? '' : 's'}`
    color = 'text-error'
  } else if (dias <= 3) {
    texto = dias === 0 ? 'Vence hoy' : `Vence en ${dias} día${dias === 1 ? '' : 's'}`
    color = 'text-alerta'
  } else {
    texto = `Válido ${dias} días más`
    color = 'text-ok'
  }
  return <span className={cn(color, className)}>{texto}</span>
}
