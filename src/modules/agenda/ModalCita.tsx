import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { MessageCircle, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useAgendaStore } from '../../store/agendaStore'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { useOTStore } from '../../store/otStore'
import { toast } from '../../store/toastStore'
import { COLORES_CITA, type Cita } from '../../types/agenda'
import { isoLocal, horaDe, fechaInput } from '../../lib/fecha'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { ElegirCliente, type ClienteElegido } from '../../components/ui/ElegirCliente'
import { AlertaSuperposicion } from './components/AlertaSuperposicion'
import { DialogoAviso } from '../../components/whatsapp/DialogoAviso'
import { mensajeDeCita } from '../../lib/whatsapp/mensajes'
import { useAvisoActivo } from '../../lib/whatsapp/plantillas'

interface ModalCitaProps {
  open: boolean
  onClose: () => void
  cita?: Cita | null
  fechaInicial?: Date | null  // al tocar una celda vacía
}

const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>

/** Nueva cita / Editar cita: cuándo, con quién, el técnico, la OT y el color. */
export const ModalCita = ({ open, onClose, cita, fechaInicial }: ModalCitaProps) => {
  const { crearCita, actualizarCita, eliminarCita, detectarSuperposicion } = useAgendaStore()
  const ed = useEdicion('agenda')
  const { empleados, cargarEmpleados } = useEmpleadosStore()
  const { ots, cargarOTs } = useOTStore()
  const esEdicion = !!cita

  const [titulo, setTitulo] = useState('')
  const [fecha, setFecha] = useState(fechaInput(new Date()))
  const [horaIni, setHoraIni] = useState('09:00')
  const [fechaFinDia, setFechaFinDia] = useState(fechaInput(new Date()))
  const [horaFin, setHoraFin] = useState('10:00')
  const [cliente, setCliente] = useState<ClienteElegido | null>(null)
  const [empleadoId, setEmpleadoId] = useState<number | ''>('')
  const [otId, setOtId] = useState<number | ''>('')
  const [descripcion, setDescripcion] = useState('')
  const [color, setColor] = useState(COLORES_CITA[0])
  const [conflictos, setConflictos] = useState<Cita[] | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)
  const [borrar, setBorrar] = useState(false)
  // Recordatorio del turno por WhatsApp (39).
  const avisoTurno = useAvisoActivo('turno')
  const [aviso, setAviso] = useState(false)

  useEffect(() => {
    if (!open) return
    void cargarEmpleados(); void cargarOTs()
    if (cita) {
      setTitulo(cita.titulo)
      setFecha(fechaInput(new Date(cita.fechaInicio))); setHoraIni(horaDe(cita.fechaInicio))
      setFechaFinDia(fechaInput(new Date(cita.fechaFin))); setHoraFin(horaDe(cita.fechaFin))
      setCliente(cita.clienteId && cita.clienteNombre ? { id: cita.clienteId, nombre: cita.clienteNombre } : null)
      setEmpleadoId(cita.empleadoId ?? ''); setOtId(cita.otId ?? '')
      setDescripcion(cita.descripcion ?? ''); setColor(cita.color)
    } else {
      const base = fechaInicial ?? new Date()
      const h = String(base.getHours()).padStart(2, '0')
      const hFin = String((base.getHours() + 1) % 24).padStart(2, '0')
      setTitulo('')
      setFecha(fechaInput(base)); setFechaFinDia(fechaInput(base))
      setHoraIni(`${h}:00`); setHoraFin(`${hFin}:00`)
      setCliente(null); setEmpleadoId(''); setOtId(''); setDescripcion(''); setColor(COLORES_CITA[0])
    }
    setConflictos(null); setTouched(false); setBorrar(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cita, fechaInicial])

  const otsActivas = useMemo(() => ots.filter(o => o.estado === 'recepcion' || o.estado === 'en_proceso'), [ots])

  const fechaInicioISO = isoLocal(fecha, horaIni)
  const fechaFinISO = isoLocal(fechaFinDia, horaFin)
  const rangoInvalido = new Date(fechaFinISO) <= new Date(fechaInicioISO)
  const tituloInvalido = titulo.trim() === ''

  const persistir = async () => {
    setGuardando(true)
    try {
      const data = {
        titulo: titulo.trim(), clienteId: cliente?.id ?? null,
        empleadoId: empleadoId === '' ? null : Number(empleadoId), otId: otId === '' ? null : Number(otId),
        fechaInicio: fechaInicioISO, fechaFin: fechaFinISO, descripcion: descripcion.trim(), color,
      }
      if (esEdicion && cita) await actualizarCita(cita.id, data)
      else await crearCita(data)
      toast.success(esEdicion ? 'Cita guardada' : 'Cita agendada')
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar la cita')
    } finally {
      setGuardando(false)
    }
  }

  const guardar = async () => {
    if (tituloInvalido || rangoInvalido) { setTouched(true); return }
    const empId = empleadoId === '' ? null : Number(empleadoId)
    const conf = detectarSuperposicion(empId, fechaInicioISO, fechaFinISO, cita?.id)
    if (conf.length > 0) { setConflictos(conf); return }
    await persistir()
  }

  return (<>
    <Dialogo abierto={open && !aviso} titulo={esEdicion ? 'Editar cita' : 'Nueva cita'} onCerrar={onClose} ancho="w-[560px]"
      acciones={<>
        {esEdicion && cita && (borrar ? (
          <span className="mr-auto flex items-center gap-2">
            <span className="text-[12px] text-texto-2">¿Eliminarla?</span>
            <Boton peligro className="h-9 px-3" onClick={() => { void eliminarCita(cita.id); onClose() }} {...ed}>Sí, eliminar</Boton>
            <Boton className="h-9 px-3" onClick={() => setBorrar(false)}>No</Boton>
          </span>
        ) : (
          <Boton className="mr-auto" onClick={() => setBorrar(true)} {...ed}><Trash2 size={14} />Eliminar</Boton>
        ))}
        {esEdicion && cita?.clienteId && avisoTurno && !borrar && (
          <Boton onClick={() => setAviso(true)} title="Abre WhatsApp con el recordatorio del turno"><MessageCircle size={14} />Recordar por WhatsApp</Boton>
        )}
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      <div className="flex flex-col gap-3.5 pb-1">
        <label className={etiqueta}>Título *
          <input value={titulo} onChange={e => setTitulo(e.target.value)} autoFocus placeholder="Ej.: Visita técnica, Entrega OT #0087"
            className={cn(campo, touched && tituloInvalido && 'border-error')} />
          {touched && tituloInvalido ? <span className="text-[12px] text-error">Poné un título.</span> : <Ayuda>Lo que se ve en la grilla.</Ayuda>}
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className={etiqueta}>Empieza
            <input type="date" value={fecha} onChange={e => { setFecha(e.target.value); if (fechaFinDia < e.target.value) setFechaFinDia(e.target.value) }} className={campo} />
          </label>
          <label className={etiqueta}>Hora
            <input type="time" value={horaIni} onChange={e => setHoraIni(e.target.value)} className={cn(campo, 'font-mono')} />
          </label>
          <label className={etiqueta}>Termina
            <input type="date" value={fechaFinDia} min={fecha} onChange={e => setFechaFinDia(e.target.value)} className={campo} />
          </label>
          <label className={etiqueta}>Hora
            <input type="time" value={horaFin} onChange={e => setHoraFin(e.target.value)} className={cn(campo, 'font-mono')} />
          </label>
        </div>
        {touched && rangoInvalido && <span className="-mt-2 text-[12px] text-error">Tiene que terminar después de empezar.</span>}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className={etiqueta}>Cliente
            <ElegirCliente valor={cliente} onCambiar={setCliente} placeholder="Opcional" />
            <Ayuda>Si la cita es con un cliente.</Ayuda>
          </div>
          <label className={etiqueta}>Empleado
            <select value={empleadoId} onChange={e => setEmpleadoId(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
              <option value="">Sin empleado</option>
              {empleados.filter(e => e.activo).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select>
            <Ayuda>Quién atiende. Avisa si ya tiene otra cita a esa hora.</Ayuda>
          </label>
        </div>

        <label className={etiqueta}>Orden de trabajo
          <select value={otId} onChange={e => setOtId(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
            <option value="">Sin OT</option>
            {otsActivas.map(o => <option key={o.id} value={o.id}>#{conCaja(o.numero, 4)} · {o.clienteNombre} · {o.productoNombre}</option>)}
          </select>
          <Ayuda>Opcional. Para una visita, un retiro o una entrega de esa orden.</Ayuda>
        </label>

        <label className={etiqueta}>Notas
          <textarea value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={2} className={cn(campo, 'h-auto resize-none py-2')} />
        </label>

        <div className={etiqueta}>Color
          <div className="flex flex-wrap gap-2">
            {COLORES_CITA.map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Color ${c}`} aria-pressed={color === c}
                className={cn('h-6 w-6 rounded-full transition-transform', color === c ? 'scale-110 ring-2 ring-texto ring-offset-2 ring-offset-superficie' : 'hover:scale-110')}
                // Colores de la paleta de citas (un dato que se guarda con la cita).
                style={{ backgroundColor: c }} />
            ))}
          </div>
          <Ayuda>Para distinguir tipos de cita en la grilla (por ejemplo, visitas en azul y entregas en verde).</Ayuda>
        </div>

        {conflictos && conflictos.length > 0 && (
          <AlertaSuperposicion conflictos={conflictos} onCambiar={() => setConflictos(null)} onGuardarIgual={() => void persistir()} />
        )}
      </div>
    </Dialogo>
    {cita && <DialogoAviso abierto={open && aviso} cargar={() => mensajeDeCita(cita.id)} onCerrar={() => setAviso(false)} />}
  </>)
}
