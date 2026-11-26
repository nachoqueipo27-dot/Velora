import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Clock } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useEmpleadosStore, type HorarioVigente } from '../../store/empleadosStore'
import { useSessionStore } from '../../store/sessionStore'
import { toast } from '../../store/toastStore'
import { minutosEntre, formatMinutos } from '../../lib/time'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Segmentado, campo, etiqueta } from '../../components/ui/kit'
import { Ayuda } from './comun'

interface ModalHoraExtraProps {
  open: boolean
  onClose: () => void
}

const TIPOS = [
  { id: 'comun', label: 'Común' },
  { id: 'nocturna', label: 'Nocturna' },
  { id: 'feriado', label: 'Feriado' },
] as const
type TipoExtra = typeof TIPOS[number]['id']
const hora = 'h-9 rounded-control border border-borde-fuerte bg-superficie px-2 font-mono text-[13px] text-texto outline-none focus:border-texto'

/** Registrar hora extra de hoy: se confirma el horario de la persona y se carga a qué hora salió. */
export const ModalHoraExtra = ({ open, onClose }: ModalHoraExtraProps) => {
  const { empleados, turnos, cargarEmpleados, cargarTurnos, obtenerHorarioVigente, registrarHoraExtra } = useEmpleadosStore()
  const ed = useEdicion('empleados')
  const { usuario } = useSessionStore()
  const [empleadoId, setEmpleadoId] = useState<number | ''>('')
  const [detectado, setDetectado] = useState<HorarioVigente | 'idle' | 'loading' | 'none'>('idle')
  const [correccion, setCorreccion] = useState<'none' | 'turno' | 'manual'>('none')
  const [horarioFinal, setHorarioFinal] = useState<{ entrada: string; salida: string } | null>(null)
  const [horaSalidaReal, setHoraSalidaReal] = useState('')
  const [tipo, setTipo] = useState<TipoExtra>('comun')
  const [observacion, setObservacion] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [manual, setManual] = useState({ entrada: '09:00', salida: '18:00' })
  const hoyISO = new Date().toISOString()

  useEffect(() => {
    if (!open) return
    void cargarEmpleados(); void cargarTurnos()
    setEmpleadoId(''); setDetectado('idle'); setCorreccion('none'); setHorarioFinal(null); setHoraSalidaReal(''); setTipo('comun'); setObservacion('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const elegirEmpleado = async (id: number) => {
    setEmpleadoId(id); setCorreccion('none'); setHorarioFinal(null); setHoraSalidaReal(''); setDetectado('loading')
    const h = await obtenerHorarioVigente(id, hoyISO)
    setDetectado(h ?? 'none')
  }

  const minutosExtra = horarioFinal && horaSalidaReal ? minutosEntre(horarioFinal.salida, horaSalidaReal) : 0
  const salidaValida = minutosExtra > 0

  const registrar = async () => {
    if (!horarioFinal || empleadoId === '' || !salidaValida) return
    setGuardando(true)
    try {
      await registrarHoraExtra({
        empleadoId: Number(empleadoId), fecha: hoyISO, horarioVigente: `${horarioFinal.entrada}-${horarioFinal.salida}`,
        horaSalidaReal, minutosExtra, tipo, observacion: observacion.trim() || null, registradoPor: usuario?.nombre ?? 'Admin',
      })
      toast.success(`+${formatMinutos(minutosExtra)} registradas`)
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo registrar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto={open} titulo="Registrar hora extra" onCerrar={onClose} ancho="w-[500px]"
      acciones={horarioFinal ? <>
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void registrar()} disabled={guardando || !salidaValida} {...ed}>{guardando ? 'Registrando…' : 'Registrar'}</Boton>
      </> : undefined}>
      <div className="flex flex-col gap-3.5 pb-1">
        <label className={etiqueta}>Empleado
          <select value={empleadoId} onChange={e => e.target.value && void elegirEmpleado(Number(e.target.value))} className={campo}>
            <option value="">Elegí un empleado…</option>
            {empleados.filter(e => e.activo).map(e => <option key={e.id} value={e.id}>{e.nombre} — {e.rolNombre}</option>)}
          </select>
          <Ayuda>Se carga para hoy.</Ayuda>
        </label>

        {detectado === 'loading' && <p className="text-[12px] text-texto-3">Buscando su horario de hoy…</p>}

        {detectado !== 'idle' && detectado !== 'loading' && !horarioFinal && (
          <div className="flex flex-col gap-3 rounded-tarjeta border border-borde p-4">
            {detectado !== 'none' ? (
              <>
                <div className="flex items-center gap-2 text-[13px]">
                  <Clock size={15} className="text-info" aria-hidden="true" />
                  <span className="font-mono font-medium">{detectado.entrada} – {detectado.salida}</span>
                  <span className="text-[12px] text-texto-3">({detectado.descripcion})</span>
                </div>
                <p className="text-[13px] text-texto-2">¿Es el horario de hoy?</p>
                <div className="flex gap-2">
                  <Boton principal className="h-8 px-3" onClick={() => setHorarioFinal({ entrada: detectado.entrada, salida: detectado.salida })}><Check size={14} />Sí</Boton>
                  <Boton className="h-8 px-3" onClick={() => setCorreccion('turno')}>No, corregir</Boton>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-[13px] text-texto-2"><AlertTriangle size={15} className="text-alerta" aria-hidden="true" />No tiene horario para hoy: elegí un turno o cargalo a mano.</div>
                <div className="flex gap-2">
                  <Boton className="h-8 px-3" onClick={() => setCorreccion('turno')}>Elegir turno</Boton>
                  <Boton className="h-8 px-3" onClick={() => setCorreccion('manual')}>Cargar a mano</Boton>
                </div>
              </>
            )}
            {correccion === 'turno' && (
              <label className={etiqueta}>Turno
                <select defaultValue="" onChange={e => { const t = turnos.find(x => x.id === Number(e.target.value)); if (t) setHorarioFinal({ entrada: t.entrada, salida: t.salida }) }} className={campo}>
                  <option value="">Elegí…</option>
                  {turnos.map(t => <option key={t.id} value={t.id}>{t.nombre} ({t.entrada}–{t.salida})</option>)}
                </select>
                <button type="button" onClick={() => setCorreccion('manual')} className="w-fit text-[12px] text-texto-3 hover:text-texto">o cargarlo a mano</button>
              </label>
            )}
            {correccion === 'manual' && (
              <div className="flex flex-wrap items-end gap-2">
                <label className={etiqueta}>Entrada<input type="time" value={manual.entrada} onChange={e => setManual(m => ({ ...m, entrada: e.target.value }))} className={hora} /></label>
                <label className={etiqueta}>Salida<input type="time" value={manual.salida} onChange={e => setManual(m => ({ ...m, salida: e.target.value }))} className={hora} /></label>
                <Boton className="h-9 px-3" onClick={() => setHorarioFinal(manual)}>Usar este horario</Boton>
              </div>
            )}
          </div>
        )}

        {horarioFinal && (
          <>
            <p className="text-[12px] text-texto-3">Horario de hoy: <span className="font-mono text-texto-2">{horarioFinal.entrada} – {horarioFinal.salida}</span>
              <button type="button" onClick={() => setHorarioFinal(null)} className="ml-2 text-texto-2 hover:underline">cambiar</button></p>
            <div className="flex flex-wrap items-end gap-3">
              <label className={etiqueta}>¿A qué hora salió?
                <input type="time" value={horaSalidaReal} onChange={e => setHoraSalidaReal(e.target.value)} autoFocus className={cn(hora, 'w-32')} />
              </label>
              {horaSalidaReal && (salidaValida
                ? <span className="pb-2 font-mono text-seccion font-semibold text-ok">+{formatMinutos(minutosExtra)} extra</span>
                : <span className="pb-2 text-[12px] text-error">Tiene que ser después de las {horarioFinal.salida}.</span>)}
            </div>
            <div className={etiqueta}>Tipo
              <Segmentado etiqueta="Tipo de hora extra" chico valor={tipo} onCambiar={setTipo} opciones={TIPOS.map(t => ({ id: t.id, label: t.label }))} />
            </div>
            <label className={etiqueta}>Observación
              <textarea value={observacion} onChange={e => setObservacion(e.target.value)} rows={2} className={cn(campo, 'h-auto resize-none py-2')} />
            </label>
          </>
        )}
      </div>
    </Dialogo>
  )
}
