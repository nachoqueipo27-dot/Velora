import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { ErrorValidacion } from '../../db/acceso'
import { toast } from '../../store/toastStore'
import { DIAS_SEMANA, type Empleado, type HorarioFijo } from '../../types/empleados'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Segmentado, campo, etiqueta } from '../../components/ui/kit'
import { mostrarCodigosPin } from './CodigoPin'
import { rolDeFabrica } from '../../lib/roles'

interface ModalEmpleadoProps {
  open: boolean
  onClose: () => void
  empleado?: Empleado | null
}

const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0]
const horariosPorDefecto = (): HorarioFijo[] =>
  ORDEN_DIAS.map(d => ({ diaSemana: d, entrada: '09:00', salida: '18:00', laborable: d >= 1 && d <= 5 }))
const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>
const ErrorCampo = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-error">{children}</span>

/** Nuevo / Editar empleado: datos de acceso, rol y horario (fijo o por turno). */
export const ModalEmpleado = ({ open, onClose, empleado }: ModalEmpleadoProps) => {
  const { roles, turnos, crearEmpleado, actualizarEmpleado, cargarRoles, cargarTurnos, cargarHorarioFijo } = useEmpleadosStore()
  const ed = useEdicion('empleados')
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const esEdicion = !!empleado

  const [nombre, setNombre] = useState('')
  const [dni, setDni] = useState('')
  const [password, setPassword] = useState('')
  const [rolId, setRolId] = useState<number | ''>('')
  const [tipoHorario, setTipoHorario] = useState<'fijo' | 'turno'>('fijo')
  const [turnoId, setTurnoId] = useState<number | ''>('')
  const [activo, setActivo] = useState(true)
  const [horarios, setHorarios] = useState<HorarioFijo[]>(horariosPorDefecto())
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)

  // Solo el dueño asigna roles de administrador (también lo valida empleadosStore).
  const rolesDisponibles = roles.filter(r => soyDueno || !r.esAdmin)

  useEffect(() => {
    if (!open) return
    void cargarRoles(); void cargarTurnos()
    if (empleado) {
      setNombre(empleado.nombre); setDni(empleado.dni ?? ''); setPassword(''); setRolId(empleado.rolId)
      setTipoHorario(empleado.tipoHorario); setActivo(empleado.activo)
      if (empleado.tipoHorario === 'fijo') {
        void cargarHorarioFijo(empleado.id).then(rows => setHorarios(rows.length
          ? ORDEN_DIAS.map(d => rows.find(r => r.diaSemana === d) ?? { diaSemana: d, entrada: '09:00', salida: '18:00', laborable: false })
          : horariosPorDefecto()))
      }
    } else {
      setNombre(''); setDni(''); setPassword(''); setRolId(''); setTipoHorario('fijo'); setTurnoId(''); setActivo(true); setHorarios(horariosPorDefecto())
    }
    setTouched(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, empleado])

  const nombreInvalido = nombre.trim() === ''
  const dniInvalido = !/^\d{7,}$/.test(dni.trim())
  const reactivando = !!empleado && !empleado.activo && activo
  // Desde 2.7.0 solo el dueño, los admin y los encargados usan contraseña; el resto, DNI + PIN.
  const rolSel = roles.find(r => r.id === rolId)
  const usaClave = !!rolSel && (rolSel.esAdmin || rolDeFabrica(rolSel.nombre) === 'encargado')
  const passwordInvalido = (reactivando || (!esEdicion && usaClave)) && password.trim() === ''
  const rolInvalido = rolId === ''
  const invalido = nombreInvalido || dniInvalido || passwordInvalido || rolInvalido

  const setDia = (idx: number, patch: Partial<HorarioFijo>) => setHorarios(h => h.map((d, i) => (i === idx ? { ...d, ...patch } : d)))

  const guardar = async () => {
    if (invalido) { setTouched(true); return }
    setGuardando(true)
    try {
      const payload = {
        nombre: nombre.trim(), dni: dni.trim(), rolId: Number(rolId), password, tipoHorario, activo,
        horariosFijos: tipoHorario === 'fijo' ? horarios : undefined,
        turnoId: tipoHorario === 'turno' ? (turnoId === '' ? null : Number(turnoId)) : undefined,
      }
      if (esEdicion && empleado) await actualizarEmpleado(empleado.id, payload)
      else {
        const { codigoPin } = await crearEmpleado(payload)
        if (codigoPin) mostrarCodigosPin([{ nombre: payload.nombre, codigo: codigoPin }])
      }
      toast.success(esEdicion ? 'Empleado guardado' : `Empleado «${payload.nombre}» creado`)
      onClose()
    } catch (e) {
      toast.error(e instanceof ErrorValidacion ? e.message : 'No se pudo guardar el empleado')
      console.error(e)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto={open} titulo={esEdicion ? 'Editar empleado' : 'Nuevo empleado'} onCerrar={onClose} ancho="w-[560px]"
      acciones={<>
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      <div className="flex flex-col gap-3.5 pb-1">
        <label className={etiqueta}>Nombre y apellido *
          <input value={nombre} onChange={e => setNombre(e.target.value)} autoFocus className={cn(campo, touched && nombreInvalido && 'border-error')} />
          {touched && nombreInvalido ? <ErrorCampo>El nombre es obligatorio.</ErrorCampo> : <Ayuda>Así aparece en las ventas, las OT y la Agenda.</Ayuda>}
        </label>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className={etiqueta}>DNI *
            <input value={dni} inputMode="numeric" onChange={e => setDni(e.target.value.replace(/\D/g, ''))} placeholder="Solo números"
              className={cn(campo, 'font-mono', touched && dniInvalido && 'border-error')} />
            {touched && dniInvalido ? <ErrorCampo>DNI inválido (mínimo 7 dígitos).</ErrorCampo> : <Ayuda>Con el DNI entra a Velora.</Ayuda>}
          </label>
          <label className={etiqueta}>{reactivando ? 'Contraseña nueva *' : esEdicion ? 'Contraseña nueva' : usaClave ? 'Contraseña *' : 'Contraseña (no hace falta)'}
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} className={cn(campo, touched && passwordInvalido && 'border-error')} />
            {touched && passwordInvalido ? <ErrorCampo>Poné una contraseña.</ErrorCampo> : <Ayuda>{esEdicion ? 'Dejala vacía para no cambiarla.' : usaClave ? 'Se pide después del PIN, la primera vez del día. Se guarda cifrada.' : 'Entra con DNI + PIN: el PIN lo crea en su primer ingreso.'}</Ayuda>}
          </label>
        </div>
        <label className={etiqueta}>Rol *
          <select value={rolId} onChange={e => setRolId(e.target.value === '' ? '' : Number(e.target.value))} className={cn(campo, touched && rolInvalido && 'border-error')}>
            <option value="">Elegí un rol…</option>
            {rolesDisponibles.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
          {touched && rolInvalido ? <ErrorCampo>Elegí el rol.</ErrorCampo> : <Ayuda>Define qué puede ver y editar (Configuración → Usuarios y roles).</Ayuda>}
        </label>

        <div className={etiqueta}>Horario
          <Segmentado etiqueta="Tipo de horario" valor={tipoHorario} onCambiar={setTipoHorario}
            opciones={[{ id: 'fijo', label: 'Fijo' }, { id: 'turno', label: 'Por turno' }]} />
          <Ayuda>Fijo: los mismos días y horas cada semana. Por turno: se le asigna un turno (mañana, tarde…).</Ayuda>
        </div>

        {tipoHorario === 'fijo' ? (
          <div className="flex flex-col gap-1 rounded-tarjeta border border-borde p-3">
            {horarios.map((d, i) => (
              <div key={d.diaSemana} className="flex items-center gap-2">
                <label className="flex w-28 cursor-pointer items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={d.laborable} onChange={() => setDia(i, { laborable: !d.laborable })} className="accent-acento" />
                  <span className={d.laborable ? 'text-texto' : 'text-texto-3'}>{DIAS_SEMANA[d.diaSemana]}</span>
                </label>
                <input type="time" value={d.entrada ?? ''} disabled={!d.laborable} onChange={e => setDia(i, { entrada: e.target.value })} aria-label={`Entrada ${DIAS_SEMANA[d.diaSemana]}`}
                  className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 font-mono text-[12px] text-texto outline-none focus:border-texto disabled:opacity-40" />
                <span className="text-[12px] text-texto-3">a</span>
                <input type="time" value={d.salida ?? ''} disabled={!d.laborable} onChange={e => setDia(i, { salida: e.target.value })} aria-label={`Salida ${DIAS_SEMANA[d.diaSemana]}`}
                  className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 font-mono text-[12px] text-texto outline-none focus:border-texto disabled:opacity-40" />
              </div>
            ))}
          </div>
        ) : (
          <label className={etiqueta}>Turno
            <select value={turnoId} onChange={e => setTurnoId(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
              <option value="">Elegí un turno…</option>
              {turnos.map(t => <option key={t.id} value={t.id}>{t.nombre} ({t.entrada}–{t.salida})</option>)}
            </select>
            <Ayuda>Los turnos se crean en Empleados → Horarios y turnos.</Ayuda>
          </label>
        )}

        <label className="flex cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} className="accent-acento" />
          Activo
          <span className="text-[12px] text-texto-3">· Inactivo: no puede entrar a Velora.</span>
        </label>
      </div>
    </Dialogo>
  )
}
