import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import { Boton, cabeceraTabla, campo, etiqueta, panel } from '../../components/ui/kit'
import { Ayuda } from './comun'

/** Turnos (para los empleados "por turno") y quién trabaja con horario fijo o por turno. */
export const HorariosTurnos = () => {
  const { turnos, empleados, cargarTurnos, cargarEmpleados, crearTurno } = useEmpleadosStore()
  const ed = useEdicion('empleados')
  const [nombre, setNombre] = useState('')
  const [entrada, setEntrada] = useState('09:00')
  const [salida, setSalida] = useState('13:00')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { void cargarTurnos(); void cargarEmpleados() }, [cargarTurnos, cargarEmpleados])

  const crear = async () => {
    if (!nombre.trim()) return
    setGuardando(true)
    try { await crearTurno(nombre.trim(), entrada, salida); toast.success(`Turno «${nombre.trim()}» creado`); setNombre('') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo crear el turno') }
    finally { setGuardando(false) }
  }

  const activos = empleados.filter(e => e.activo)

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'min-w-0 flex-[1_1_360px] overflow-hidden')}>
        <div className="border-b border-borde px-[18px] py-4 text-[15px] font-semibold">Turnos</div>
        {turnos.length === 0 ? <p className="px-[18px] py-8 text-center text-[13px] text-texto-3">Todavía no hay turnos.</p> : (
          <table className="w-full border-collapse text-[13px]">
            <thead><tr className={cabeceraTabla}><th className="px-[18px] py-3 font-normal">Turno</th><th className="px-[18px] py-3 text-right font-normal">Horario</th></tr></thead>
            <tbody>
              {turnos.map(t => (
                <tr key={t.id} className="border-b border-borde last:border-0">
                  <td className="px-[18px] py-2.5 font-medium">{t.nombre}</td>
                  <td className="px-[18px] py-2.5 text-right font-mono">{t.entrada} – {t.salida}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap items-end gap-2 border-t border-borde px-[18px] py-3.5">
          <label className={cn(etiqueta, 'flex-[1_1_140px]')}>Nombre
            <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Mañana" className={campo} />
          </label>
          <label className={etiqueta}>Entra<input type="time" value={entrada} onChange={e => setEntrada(e.target.value)} className={cn(campo, 'w-28 font-mono')} /></label>
          <label className={etiqueta}>Sale<input type="time" value={salida} onChange={e => setSalida(e.target.value)} className={cn(campo, 'w-28 font-mono')} /></label>
          <Boton onClick={() => void crear()} disabled={guardando || !nombre.trim()} {...ed}><Plus size={14} />Agregar</Boton>
          <div className="w-full"><Ayuda>Se asignan desde la ficha del empleado (horario "por turno"). Las ausencias y las horas extra los usan para saber el horario.</Ayuda></div>
        </div>
      </section>

      <section className={cn(panel, 'min-w-0 flex-[1_1_360px] overflow-hidden')}>
        <div className="border-b border-borde px-[18px] py-4 text-[15px] font-semibold">Quién trabaja cómo</div>
        {activos.length === 0 ? <p className="px-[18px] py-8 text-center text-[13px] text-texto-3">No hay empleados activos.</p> : (
          <table className="w-full border-collapse text-[13px]">
            <tbody>
              {activos.map(e => (
                <tr key={e.id} className="border-b border-borde last:border-0">
                  <td className="px-[18px] py-2.5 font-medium">{e.nombre}</td>
                  <td className="px-2 py-2.5 text-texto-2">{e.rolNombre}</td>
                  <td className="px-[18px] py-2.5 text-right text-texto-2">{e.tipoHorario === 'fijo' ? 'Horario fijo' : 'Por turno'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
