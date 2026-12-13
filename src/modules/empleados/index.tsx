import { useEffect, useState } from 'react'
import { CalendarOff, Plus } from 'lucide-react'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { useNavigationStore } from '../../store/navigationStore'
import type { Empleado } from '../../types/empleados'
import { useEdicion } from '../../lib/permisos'
import { resumenEmpleados, type ResumenEmpleado } from '../../lib/empleados/resumen'
import { Boton, Segmentado } from '../../components/ui/kit'
import { ListadoEmpleados } from './ListadoEmpleados'
import { FichaEmpleado } from './FichaEmpleado'
import { ControlHorario } from './ControlHorario'
import { AusenciasVacaciones } from './AusenciasVacaciones'
import { HorariosTurnos } from './HorariosTurnos'
import { ModalEmpleado } from './ModalEmpleado'
import { ModalAusencia } from './ModalAusencia'
import { FichajesDeHoy } from './Fichajes'
import { AvisoSinPin } from './CodigoPin'

type Seccion = 'equipo' | 'horarios' | 'horas' | 'ausencias'

const PESTANAS: { id: Seccion; label: string }[] = [
  { id: 'equipo', label: 'Equipo' },
  { id: 'horarios', label: 'Horarios y turnos' },
  { id: 'horas', label: 'Fichajes y horas extra' },
  { id: 'ausencias', label: 'Faltas y vacaciones' },
]

// Empleados (Empleados.dc.html): resumen del equipo, una tarjeta por persona y las pestañas.
const Empleados = () => {
  const { empleados, empleadoSeleccionado, seleccionarEmpleado } = useEmpleadosStore()
  const ed = useEdicion('empleados')
  const [seccion, setSeccion] = useState<Seccion>('equipo')
  const [resumen, setResumen] = useState<Map<number, ResumenEmpleado>>(new Map())
  const [nuevo, setNuevo] = useState(false)
  const [ausencia, setAusencia] = useState(false)
  const [recargar, setRecargar] = useState(0)

  useEffect(() => {
    resumenEmpleados().then(setResumen).catch(e => console.error('resumen de empleados', e))
  }, [empleados, recargar])
  useEffect(() => () => seleccionarEmpleado(null), [seleccionarEmpleado])

  // Configuración → Reservas online pide abrir la ficha de alguien en "Servicios que hace" (49).
  const [enfocarServicios, setEnfocarServicios] = useState(false)
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('empleados')
    if (p?.seccion !== 'servicios' || !p.id) return
    const abrir = () => {
      const e = useEmpleadosStore.getState().empleados.find(x => x.id === p.id)
      if (e) { setSeccion('equipo'); setEnfocarServicios(true); seleccionarEmpleado(e) }
    }
    if (useEmpleadosStore.getState().empleados.length) abrir()
    else void useEmpleadosStore.getState().cargarEmpleados().then(abrir)
  }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps

  const activos = empleados.filter(e => e.activo)
  const ausentes = activos.filter(e => resumen.get(e.id)?.ausenteHoy).length
  const ver = (e: Empleado) => seleccionarEmpleado(e)

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      {empleadoSeleccionado ? (
        <FichaEmpleado onVolver={() => { setEnfocarServicios(false); seleccionarEmpleado(null) }} resumen={resumen.get(empleadoSeleccionado.id)} enfocarServicios={enfocarServicios} />
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 px-1">
            <p className="text-seccion text-texto-2">
              {activos.length} persona{activos.length === 1 ? '' : 's'}{ausentes > 0 ? ` · ${ausentes} ausente${ausentes === 1 ? '' : 's'} hoy` : ' · todos disponibles hoy'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Boton onClick={() => setAusencia(true)} {...ed}><CalendarOff size={14} />Cargar ausencia</Boton>
              <Boton principal onClick={() => setNuevo(true)} {...ed}><Plus size={14} />Nuevo empleado</Boton>
            </div>
          </header>
          <AvisoSinPin />
          <Segmentado etiqueta="Secciones de Empleados" valor={seccion} onCambiar={setSeccion} opciones={PESTANAS} />
          {seccion === 'equipo' && <ListadoEmpleados onVer={ver} resumen={resumen} />}
          {seccion === 'equipo' && <FichajesDeHoy recargar={recargar} />}
          {seccion === 'horarios' && <HorariosTurnos />}
          {seccion === 'horas' && <ControlHorario />}
          {seccion === 'ausencias' && <AusenciasVacaciones recargar={recargar} />}
        </>
      )}
      <ModalEmpleado open={nuevo} empleado={null} onClose={() => setNuevo(false)} />
      <ModalAusencia open={ausencia} onClose={() => setAusencia(false)} onGuardada={() => setRecargar(n => n + 1)} />
    </div>
  )
}

export default Empleados
