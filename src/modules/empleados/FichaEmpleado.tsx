import { useEffect, useState } from 'react'
import { ArrowLeft, KeyRound, Pencil } from 'lucide-react'
import { toast } from '../../store/toastStore'
import { usePermiso } from '../../lib/permisos'
import { cn, iniciales } from '../../lib/utils'
import { useEmpleadosStore, type HorarioVigente } from '../../store/empleadosStore'
import { DIAS_SEMANA, type HorarioFijo } from '../../types/empleados'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useEdicion } from '../../lib/permisos'
import { formatearPesos } from '../../lib/dinero'
import { formatMinutos } from '../../lib/time'
import { RESUMEN_VACIO, type ResumenEmpleado } from '../../lib/empleados/resumen'
import { Boton, Pastilla, panel } from '../../components/ui/kit'
import { ModalEmpleado } from './ModalEmpleado'
import { mostrarCodigosPin } from './CodigoPin'
import { AgendaProfesional } from './AgendaProfesional'

const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0]

const Tarjeta = ({ etiqueta, valor, nota }: { etiqueta: string; valor: string; nota?: string }) => (
  <div className="rounded-tarjeta border border-borde bg-superficie p-4">
    <div className="font-mono text-etiqueta uppercase text-texto-3">{etiqueta}</div>
    <div className="mt-2 font-mono text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{valor}</div>
    {nota && <div className="mt-1 text-[12px] text-texto-2">{nota}</div>}
  </div>
)

/** Ficha del empleado: datos, horario, y lo que hizo en el mes (ventas, órdenes, horas extra). */
export const FichaEmpleado = ({ onVolver, resumen, enfocarServicios }: { onVolver: () => void; resumen: ResumenEmpleado | undefined; enfocarServicios?: boolean }) => {
  const { empleadoSeleccionado, roles, cargarHorarioFijo, obtenerHorarioVigente, restablecerPin } = useEmpleadosStore()
  const puedeEditar = usePermiso('empleados') === 'editar'
  const ed = useEdicion('empleados')
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const [horarioFijo, setHorarioFijo] = useState<HorarioFijo[]>([])
  const [turnoVigente, setTurnoVigente] = useState<HorarioVigente | null>(null)
  const [editar, setEditar] = useState(false)
  const e = empleadoSeleccionado
  const r = resumen ?? RESUMEN_VACIO

  useEffect(() => {
    if (!e) return
    if (e.tipoHorario === 'fijo') void cargarHorarioFijo(e.id).then(setHorarioFijo)
    else void obtenerHorarioVigente(e.id, new Date().toISOString()).then(setTurnoVigente)
  }, [e, cargarHorarioFijo, obtenerHorarioVigente])

  if (!e) return null
  const bloqueado = !soyDueno && roles.find(x => x.id === e.rolId)?.esAdmin

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVolver} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto">
        <ArrowLeft size={14} />Empleados
      </button>

      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-superficie-suave text-titulo font-semibold text-texto-2">{iniciales(e.nombre)}</span>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{e.nombre}</h1>
              {e.activo ? (r.ausenteHoy ? <Pastilla tono="alerta">{r.ausenteHoy.tipo}</Pastilla> : <Pastilla tono="ok">Activo</Pastilla>) : <Pastilla>Inactivo</Pastilla>}
            </div>
            <p className="mt-0.5 text-seccion text-texto-2">{e.rolNombre} · DNI <span className="font-mono">{e.dni || '—'}</span> · desde el {new Date(e.creadoEn).toLocaleDateString('es-AR')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {e.dni && puedeEditar && (
            <Boton onClick={() => void restablecerPin(e.id).then(codigo => mostrarCodigosPin([{ nombre: e.nombre, codigo }])).catch(err => toast.error(err instanceof Error ? err.message : 'No se pudo restablecer'))}
              title="Borra su PIN y te da un código temporal para que cree uno nuevo"><KeyRound size={14} />Restablecer PIN</Boton>
          )}
          <Boton onClick={() => setEditar(true)} {...(bloqueado ? { disabled: true, title: 'Solo el dueño puede editar administradores' } : {})} {...ed}><Pencil size={14} />Editar</Boton>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tarjeta etiqueta="Ventas del mes" valor={String(r.ventasMes)} nota={`${formatearPesos(r.totalVentasMes)} cobrados · ${r.ventasHoy} hoy`} />
        <Tarjeta etiqueta="Órdenes terminadas" valor={String(r.otsTerminadasMes)} nota={`En el mes · ${r.otsAbiertas} abiertas asignadas`} />
        <Tarjeta etiqueta="Horas extra del mes" valor={r.extraMes ? formatMinutos(r.extraMes) : '0 h'} />
        <Tarjeta etiqueta="Horas esta semana" valor={r.horasSemana === null ? '—' : `${r.horasSemana.toLocaleString('es-AR')} h`} nota={r.horasSemana === null ? 'Sin fichajes cargados' : 'Según los fichajes'} />
      </div>

      <section className={cn(panel, 'flex max-w-xl flex-col gap-1 p-5')}>
        <h2 className="mb-1 text-seccion font-semibold">Horario {e.tipoHorario === 'fijo' ? 'fijo' : 'por turno'}</h2>
        {e.tipoHorario === 'fijo' ? ORDEN_DIAS.map(d => {
          const h = horarioFijo.find(x => x.diaSemana === d)
          const laborable = h?.laborable && h.entrada && h.salida
          return (
            <div key={d} className="flex items-center justify-between border-t border-borde py-2 text-[13px] first:border-0">
              <span className="text-texto-2">{DIAS_SEMANA[d]}</span>
              <span className={cn('font-mono', laborable ? 'text-texto' : 'text-texto-3')}>{laborable ? `${h!.entrada} – ${h!.salida}` : 'No trabaja'}</span>
            </div>
          )
        }) : turnoVigente
          ? <p className="text-[13px]"><span className="font-mono font-medium">{turnoVigente.entrada} – {turnoVigente.salida}</span> <span className="text-texto-3">({turnoVigente.descripcion})</span></p>
          : <p className="text-[13px] text-texto-3">Sin turno asignado ahora.</p>}
      </section>

      {/* 39b: profesional de la agenda de turnos. */}
      <AgendaProfesional empleadoId={e.id} nombre={e.nombre} enfocarServicios={enfocarServicios} />

      <ModalEmpleado open={editar} empleado={e} onClose={() => setEditar(false)} />
    </div>
  )
}
