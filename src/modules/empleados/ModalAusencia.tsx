import { useEffect, useState } from 'react'
import { Paperclip } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { toast } from '../../store/toastStore'
import { TIPOS_AUSENCIA, type TipoAusencia } from '../../types/empleados'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { Ayuda } from './comun'

interface ModalAusenciaProps {
  open: boolean
  onClose: () => void
  onGuardada?: () => void
}

const hoyFecha = () => new Date().toISOString().slice(0, 10)
const chip = 'rounded-pastilla border border-borde-fuerte bg-superficie px-2.5 py-1 text-[12px] text-texto-2 hover:bg-superficie-suave hover:text-texto'

/** Cargar una falta, vacaciones o licencia. */
export const ModalAusencia = ({ open, onClose, onGuardada }: ModalAusenciaProps) => {
  const { empleados, turnos, cargarEmpleados, cargarTurnos, obtenerHorarioVigente, registrarAusencia } = useEmpleadosStore()
  const ed = useEdicion('empleados')
  const [empleadoId, setEmpleadoId] = useState<number | ''>('')
  const [tipo, setTipo] = useState<TipoAusencia>('injustificada')
  const [fechaInicio, setFechaInicio] = useState(hoyFecha())
  const [fechaFin, setFechaFin] = useState(hoyFecha())
  const [horarioAfectado, setHorarioAfectado] = useState('Día completo')
  const [observacion, setObservacion] = useState('')
  const [comprobante, setComprobante] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (!open) return
    void cargarEmpleados(); void cargarTurnos()
    setEmpleadoId(''); setTipo('injustificada'); setFechaInicio(hoyFecha()); setFechaFin(hoyFecha())
    setHorarioAfectado('Día completo'); setObservacion(''); setComprobante(null); setTouched(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const elegirEmpleado = async (id: number) => {
    setEmpleadoId(id)
    const h = await obtenerHorarioVigente(id, fechaInicio)
    setHorarioAfectado(h ? `${h.entrada}-${h.salida}` : 'Día completo')
  }

  const invalido = empleadoId === '' || observacion.trim() === '' || fechaFin < fechaInicio

  const guardar = async () => {
    if (invalido) { setTouched(true); return }
    setGuardando(true)
    try {
      await registrarAusencia({ empleadoId: Number(empleadoId), tipo, fechaInicio, fechaFin, horarioAfectado, observacion: observacion.trim(), comprobante })
      toast.success('Ausencia registrada')
      onGuardada?.()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo registrar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto={open} titulo="Cargar falta, vacaciones o licencia" onCerrar={onClose} ancho="w-[520px]"
      acciones={<><Boton onClick={onClose} disabled={guardando}>Cancelar</Boton><Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Registrar'}</Boton></>}>
      <div className="flex flex-col gap-3.5 pb-1">
        <label className={etiqueta}>Empleado *
          <select value={empleadoId} onChange={e => e.target.value && void elegirEmpleado(Number(e.target.value))} className={cn(campo, touched && empleadoId === '' && 'border-error')}>
            <option value="">Elegí un empleado…</option>
            {empleados.map(e => <option key={e.id} value={e.id}>{e.nombre} — {e.rolNombre}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Tipo
          <select value={tipo} onChange={e => setTipo(e.target.value as TipoAusencia)} className={campo}>
            {TIPOS_AUSENCIA.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <Ayuda>Mientras dure, la persona figura como ausente y no se le sugieren órdenes de trabajo.</Ayuda>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={etiqueta}>Desde
            <input type="date" value={fechaInicio} onChange={e => { setFechaInicio(e.target.value); if (fechaFin < e.target.value) setFechaFin(e.target.value) }} className={campo} />
          </label>
          <label className={etiqueta}>Hasta
            <input type="date" value={fechaFin} min={fechaInicio} onChange={e => setFechaFin(e.target.value)} className={campo} />
          </label>
        </div>
        <div className={etiqueta}>Horario afectado
          <input value={horarioAfectado} onChange={e => setHorarioAfectado(e.target.value)} className={campo} />
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setHorarioAfectado('Día completo')} className={chip}>Día completo</button>
            {turnos.map(t => <button key={t.id} type="button" onClick={() => setHorarioAfectado(`${t.entrada}-${t.salida}`)} className={chip}>{t.nombre}</button>)}
          </div>
          <Ayuda>Sale del horario de la persona; se puede cambiar o elegir un turno.</Ayuda>
        </div>
        <label className={etiqueta}>Observación *
          <textarea value={observacion} onChange={e => setObservacion(e.target.value)} rows={2} className={cn(campo, 'h-auto resize-none py-2', touched && observacion.trim() === '' && 'border-error')} />
          {touched && observacion.trim() === '' ? <span className="text-[12px] text-error">Contá brevemente el motivo.</span> : <Ayuda>El motivo (por ejemplo, "turno médico").</Ayuda>}
        </label>
        <div className={etiqueta}>Comprobante
          <label className="flex cursor-pointer items-center gap-2 rounded-control border border-dashed border-borde-fuerte px-3 py-2 text-[13px] text-texto-2 hover:bg-superficie-suave">
            <Paperclip size={14} />{comprobante ?? 'Adjuntar archivo…'}
            <input type="file" onChange={e => setComprobante(e.target.files?.[0]?.name ?? null)} className="hidden" />
          </label>
          <Ayuda>Opcional. Se guarda el nombre del archivo como referencia.</Ayuda>
        </div>
      </div>
    </Dialogo>
  )
}
