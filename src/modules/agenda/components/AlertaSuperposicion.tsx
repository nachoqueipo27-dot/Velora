import { AlertTriangle } from 'lucide-react'
import { horaDe } from '../../../lib/fecha'
import type { Cita } from '../../../types/agenda'
import { Boton } from '../../../components/ui/kit'

interface AlertaSuperposicionProps {
  conflictos: Cita[]
  onCambiar: () => void
  onGuardarIgual: () => void
}

/** Al guardar: el empleado ya tiene otra cita en ese horario. Se puede cambiar o guardar igual. */
export const AlertaSuperposicion = ({ conflictos, onCambiar, onGuardarIgual }: AlertaSuperposicionProps) => (
  <div className="flex flex-col gap-2 rounded-control border border-alerta/30 bg-alerta-suave px-3 py-2.5">
    <div className="flex items-start gap-2">
      <AlertTriangle size={15} className="mt-0.5 shrink-0 text-alerta" aria-hidden="true" />
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-medium text-alerta">Este empleado ya tiene una cita en este horario:</span>
        <ul className="flex flex-col gap-0.5">
          {conflictos.map(c => (
            <li key={c.id} className="text-[12px] text-texto-2"><span className="font-mono">{horaDe(c.fechaInicio)}–{horaDe(c.fechaFin)}</span> · {c.titulo}</li>
          ))}
        </ul>
        <span className="text-[12px] text-texto-3">Si la guardás igual, las dos se ven una al lado de la otra y quedan marcadas en rojo.</span>
      </div>
    </div>
    <div className="flex justify-end gap-2">
      <Boton className="h-8 px-3" onClick={onCambiar}>Cambiar horario</Boton>
      <Boton principal className="h-8 px-3" onClick={onGuardarIgual}>Guardar igual</Boton>
    </div>
  </div>
)
