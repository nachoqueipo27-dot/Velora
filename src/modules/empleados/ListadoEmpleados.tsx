import { useEffect, useMemo, useState } from 'react'
import { Pencil, Power, Search, Users } from 'lucide-react'
import { cn, iniciales } from '../../lib/utils'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { ErrorValidacion } from '../../db/acceso'
import { toast } from '../../store/toastStore'
import { formatMinutos } from '../../lib/time'
import type { Empleado } from '../../types/empleados'
import { useEdicion } from '../../lib/permisos'
import { RESUMEN_VACIO, type ResumenEmpleado } from '../../lib/empleados/resumen'
import { Boton, BotonIcono, Dialogo, Segmentado, campo, etiqueta, panel } from '../../components/ui/kit'
import { ModalEmpleado } from './ModalEmpleado'

interface ListadoEmpleadosProps {
  onVer: (e: Empleado) => void
  resumen: Map<number, ResumenEmpleado>
}

const fechaCorta = (iso: string) => iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/')

/** Empleados.dc.html: una tarjeta por persona con su estado de hoy, horas y lo que hizo. */
export const ListadoEmpleados = ({ onVer, resumen }: ListadoEmpleadosProps) => {
  const { empleados, roles, loading, cargarEmpleados, cargarRoles, toggleActivo } = useEmpleadosStore()
  const ed = useEdicion('empleados')
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  // Solo el dueño edita administradores (también lo valida empleadosStore).
  const bloqueo = (e: Empleado) =>
    !soyDueno && roles.find(r => r.id === e.rolId)?.esAdmin ? { disabled: true, title: 'Solo el dueño puede editar administradores' } : {}
  const [busqueda, setBusqueda] = useState('')
  const [filtroRol, setFiltroRol] = useState('')
  const [estado, setEstado] = useState<'activos' | 'todos'>('activos')
  const [editar, setEditar] = useState<Empleado | null>(null)
  // Reactivar pide contraseña nueva: al dar de baja se quitó el acceso anterior.
  const [aReactivar, setAReactivar] = useState<Empleado | null>(null)
  const [claveNueva, setClaveNueva] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { void cargarEmpleados(); void cargarRoles() }, [cargarEmpleados, cargarRoles])

  const cambiarEstado = async (e: Empleado, clave?: string) => {
    setGuardando(true)
    try { await toggleActivo(e.id, clave); setAReactivar(null) }
    catch (err) { toast.error(err instanceof ErrorValidacion ? err.message : 'No se pudo cambiar el estado del empleado'); console.error(err) }
    finally { setGuardando(false) }
  }
  const alternarActivo = (e: Empleado) => {
    if (e.activo) { void cambiarEstado(e); return }
    setClaveNueva(''); setAReactivar(e)
  }

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return empleados.filter(e => (estado === 'todos' || e.activo) && (!filtroRol || e.rolNombre === filtroRol) && (q === '' || e.nombre.toLowerCase().includes(q)))
  }, [empleados, busqueda, filtroRol, estado])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-[38px] min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-control border border-borde bg-superficie px-3 focus-within:border-texto">
          <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
          <span className="sr-only">Buscar empleado</span>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por nombre"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
        </label>
        <select value={filtroRol} onChange={e => setFiltroRol(e.target.value)} aria-label="Rol"
          className="h-[38px] rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto">
          <option value="">Todos los roles</option>
          {roles.map(r => <option key={r.id} value={r.nombre}>{r.nombre}</option>)}
        </select>
        <Segmentado etiqueta="Estado" chico valor={estado} onCambiar={setEstado} opciones={[{ id: 'activos', label: 'Activos' }, { id: 'todos', label: 'Todos' }]} />
      </div>

      {loading && empleados.length === 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-52 animate-pulse rounded-panel bg-superficie-suave" />)}</div>
      ) : filtrados.length === 0 ? (
        <div className={cn(panel, 'flex flex-col items-center justify-center gap-2 py-16 text-texto-3')}>
          <Users size={22} aria-hidden="true" /><p className="text-[13px]">No hay empleados que coincidan.</p>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {filtrados.map(e => {
            const r = resumen.get(e.id) ?? RESUMEN_VACIO
            const tecnico = r.otsTerminadasMes > 0 || r.otsAbiertas > 0
            const est = !e.activo ? { t: 'Inactivo', c: 'text-texto-3', p: 'bg-texto-3' }
              : r.trabajandoDesde ? { t: `Trabajando desde ${r.trabajandoDesde.replace(/^0/, '')}`, c: 'text-ok', p: 'bg-ok' }
              : r.ausenteHoy ? { t: `${r.ausenteHoy.tipo} hasta el ${fechaCorta(r.ausenteHoy.hasta)}`, c: 'text-alerta', p: 'bg-alerta' }
              : { t: 'Disponible hoy', c: 'text-ok', p: 'bg-ok' }
            return (
              <article key={e.id} className={cn(panel, 'flex flex-col gap-3 p-[18px] transition-colors hover:border-borde-fuerte', !e.activo && 'opacity-60')}>
                <button type="button" onClick={() => onVer(e)} className="flex items-center gap-2.5 text-left">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-seccion font-semibold text-texto-2">{iniciales(e.nombre)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{e.nombre}</span>
                    <span className="block truncate text-[12px] text-texto-2">{e.rolNombre} · horario {e.tipoHorario === 'fijo' ? 'fijo' : 'por turno'}</span>
                  </span>
                </button>
                <div className={cn('flex items-center gap-1.5 text-[13px] font-medium', est.c)}><span className={cn('h-2 w-2 rounded-full', est.p)} />{est.t}</div>
                <div className="flex flex-col text-[13px]">
                  {r.horasSemana !== null && <Fila label="Horas esta semana" valor={`${r.horasSemana.toLocaleString('es-AR')} h`} />}
                  <Fila label="Horas extra del mes" valor={r.extraMes ? formatMinutos(r.extraMes) : '0 h'} />
                  {tecnico
                    ? <Fila label="Órdenes terminadas en el mes" valor={`${r.otsTerminadasMes}${r.otsAbiertas ? ` · ${r.otsAbiertas} abiertas` : ''}`} />
                    : <Fila label="Ventas cobradas hoy" valor={String(r.ventasHoy)} />}
                </div>
                <div className="mt-auto flex justify-end gap-0.5 border-t border-borde pt-2">
                  <BotonIcono title="Editar" aria-label={`Editar ${e.nombre}`} onClick={() => setEditar(e)} {...bloqueo(e)} {...ed}><Pencil size={14} /></BotonIcono>
                  <BotonIcono title={e.activo ? 'Dar de baja' : 'Reactivar'} aria-label={e.activo ? 'Dar de baja' : 'Reactivar'} onClick={() => alternarActivo(e)} {...bloqueo(e)} {...ed}><Power size={14} /></BotonIcono>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <Dialogo abierto={aReactivar != null} titulo="Reactivar empleado" onCerrar={() => setAReactivar(null)} ancho="w-[400px]"
        acciones={<>
          <Boton onClick={() => setAReactivar(null)} disabled={guardando}>Cancelar</Boton>
          <Boton principal onClick={() => aReactivar && void cambiarEstado(aReactivar, claveNueva)} disabled={guardando || claveNueva.trim() === ''}>{guardando ? 'Guardando…' : 'Reactivar'}</Boton>
        </>}>
        <label className={cn(etiqueta, 'pb-1')}>Contraseña nueva *
          <input type="password" value={claveNueva} onChange={ev => setClaveNueva(ev.target.value)} autoFocus className={campo} />
          <span className="text-[12px] text-texto-3">{aReactivar?.nombre ?? ''} la va a usar para volver a entrar.</span>
        </label>
      </Dialogo>

      <ModalEmpleado open={editar !== null} empleado={editar} onClose={() => setEditar(null)} />
    </div>
  )
}

const Fila = ({ label, valor }: { label: string; valor: string }) => (
  <div className="flex justify-between gap-2 border-t border-borde py-2"><span className="text-texto-2">{label}</span><span className="font-medium tabular-nums">{valor}</span></div>
)
