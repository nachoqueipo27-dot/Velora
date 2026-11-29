import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useAgendaStore } from '../../store/agendaStore'
import type { Cita, VistaAgenda } from '../../types/agenda'
import { diasSemana, mismoDia, nombreMes, tituloDiaria, tituloMensual } from '../../lib/fecha'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { Boton, Segmentado, panel } from '../../components/ui/kit'
import { NavegadorFecha } from './components/NavegadorFecha'
import { VistaDiaria } from './VistaDiaria'
import { VistaSemanal } from './VistaSemanal'
import { VistaMensual } from './VistaMensual'
import { ModalCita } from './ModalCita'
import { idsEnConflicto, superposiciones } from './superposicion'
import { AgendaTurnos } from './turnos/AgendaTurnos'
import { hayProfesionales } from '../../lib/agenda/profesionales'

const VISTAS: { id: VistaAgenda; label: string }[] = [
  { id: 'diaria', label: 'Día' },
  { id: 'semanal', label: 'Semana' },
  { id: 'mensual', label: 'Mes' },
]

/** "Semana del 23 al 29 de noviembre" (o "del 30 de noviembre al 6 de diciembre"). */
function tituloSemana(d: Date): string {
  const [ini, fin] = [diasSemana(d)[0], diasSemana(d)[6]]
  return ini.getMonth() === fin.getMonth()
    ? `Semana del ${ini.getDate()} al ${fin.getDate()} de ${nombreMes(fin.getMonth())}`
    : `Semana del ${ini.getDate()} de ${nombreMes(ini.getMonth())} al ${fin.getDate()} de ${nombreMes(fin.getMonth())}`
}

// 39b: con profesionales que atienden turnos, la agenda de turnos (5 vistas). Sin profesionales,
// las citas como siempre: un comercio que no usa turnos no nota el cambio.
const Agenda = () => {
  const [conTurnos, setConTurnos] = useState<boolean | null>(null)
  useEffect(() => { void hayProfesionales().then(setConTurnos).catch(() => setConTurnos(false)) }, [])
  if (conTurnos === null) return <div className="h-full bg-fondo" />
  return conTurnos ? <AgendaTurnos /> : <AgendaCitas />
}

// Agenda (Agenda.dc.html): resumen del período, aviso de superposiciones y la grilla.
const AgendaCitas = () => {
  const { vistaActiva, setVista, fechaActiva, citas, recargarRango, citaSeleccionada, seleccionar } = useAgendaStore()
  const ed = useEdicion('agenda')
  const [modal, setModal] = useState<{ open: boolean; fecha: Date | null }>({ open: false, fecha: null })

  useEffect(() => { void recargarRango() }, [recargarRango])

  // Las citas del período que se ve (el store trae un día de más a cada lado).
  const visibles = useMemo(() => citas.filter(c => {
    const d = new Date(c.fechaInicio)
    if (vistaActiva === 'diaria') return mismoDia(d, fechaActiva)
    if (vistaActiva === 'semanal') return diasSemana(fechaActiva).some(x => mismoDia(x, d))
    return d.getMonth() === fechaActiva.getMonth() && d.getFullYear() === fechaActiva.getFullYear()
  }), [citas, vistaActiva, fechaActiva])
  const pisadas = useMemo(() => superposiciones(visibles), [visibles])
  const conflictos = useMemo(() => idsEnConflicto(pisadas), [pisadas])

  const titulo = vistaActiva === 'diaria' ? tituloDiaria(fechaActiva) : vistaActiva === 'semanal' ? tituloSemana(fechaActiva) : tituloMensual(fechaActiva)

  const nuevaEn = (fecha: Date) => { if (!ed.disabled) setModal({ open: true, fecha }) }
  const verCita = (c: Cita) => seleccionar(c)
  const irADia = (fecha: Date) => { useAgendaStore.setState({ fechaActiva: fecha, vistaActiva: 'diaria' }); void recargarRango() }
  const cerrarModal = () => { setModal({ open: false, fecha: null }); seleccionar(null) }

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-1">
        <p className="text-seccion text-texto-2">
          {titulo} · {visibles.length} cita{visibles.length === 1 ? '' : 's'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Segmentado etiqueta="Vista" valor={vistaActiva} onCambiar={setVista} opciones={VISTAS} />
          <NavegadorFecha />
          <Boton principal onClick={() => setModal({ open: true, fecha: new Date(fechaActiva) })} {...ed}><Plus size={14} />Nueva cita</Boton>
        </div>
      </header>

      {pisadas.length > 0 && (
        <div role="status" className="shrink-0 rounded-tarjeta border border-alerta/40 bg-superficie px-4 py-3 text-seccion">
          <strong className="font-semibold">Superposición:</strong> {pisadas[0].empleado} tiene dos citas que se pisan el {pisadas[0].cuando}.
          {pisadas.length > 1 && <span className="text-texto-2"> Hay {pisadas.length - 1} más en este período (marcadas en rojo).</span>}
        </div>
      )}

      <section className={cn(panel, 'min-h-0 flex-1 overflow-auto p-3')}>
        {vistaActiva === 'diaria' && <VistaDiaria onNuevaEn={nuevaEn} onVerCita={verCita} conflictos={conflictos} />}
        {vistaActiva === 'semanal' && <VistaSemanal onNuevaEn={nuevaEn} onVerCita={verCita} conflictos={conflictos} />}
        {vistaActiva === 'mensual' && <VistaMensual onIrADia={irADia} onVerCita={verCita} onNuevaEn={nuevaEn} conflictos={conflictos} />}
      </section>

      <ModalCita open={modal.open || citaSeleccionada !== null} cita={citaSeleccionada} fechaInicial={modal.fecha} onClose={cerrarModal} />
    </div>
  )
}

export default Agenda
