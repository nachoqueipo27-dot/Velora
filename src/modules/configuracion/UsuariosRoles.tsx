import { useEffect, useState } from 'react'
import { KeyRound, Pencil, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { cn, iniciales } from '../../lib/utils'
import { useEmpleadosStore, type NuevoEmpleado } from '../../store/empleadosStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { ErrorValidacion } from '../../db/acceso'
import { useSessionStore } from '../../store/sessionStore'
import { MODULES, type ModuleId } from '../../store/navigationStore'
import { ajustesDeRol, guardarAjustesRol, guardarMenuSimpleRol, menuSimpleRol, nivelesDeRol } from '../../lib/permisos'
import { AJUSTES, GRUPOS, ajusteSeVe, type AjusteId } from '../../lib/configuracion/ajustes'
import { modulosVisiblesDe, useRubros } from '../../lib/modulos'
import { seVe } from '../../lib/rubros'
import { toast } from '../../store/toastStore'
import { Boton, BotonIcono, Dialogo, Pastilla, Segmentado, campo, etiqueta, panel } from '../../components/ui/kit'
import type { Empleado } from '../../types/empleados'
import { rolDeFabrica } from '../../lib/roles'
import { mostrarCodigosPin } from '../empleados/CodigoPin'
import {
  ACCIONES, NIVELES_ACCION, UMBRAL_POR_DEFECTO, guardarNivelesAccionRol, guardarUmbralDescuento, leerUmbralDescuento, nivelesAccionRol,
  type AccionSensible, type NivelAccion, verDiferenciasRol, guardarVerDiferenciasRol,
} from '../../lib/autorizacion'

type Nivel = 'sin_acceso' | 'solo_ver' | 'editar'
const NIVELES: { id: Nivel; label: string }[] = [
  { id: 'sin_acceso', label: 'Sin acceso' },
  { id: 'solo_ver', label: 'Solo ver' },
  { id: 'editar', label: 'Editar' },
]

/** Qué habilita cada módulo (la línea de ayuda de la tabla de permisos). */
const AYUDA: Partial<Record<ModuleId, string>> = {
  'dashboard': 'La pantalla de inicio con el resumen del día. Con "Solo ver" ve los números pero no toca nada.',
  'punto-venta': 'Escanear, armar ventas y cobrar. "Editar" es lo mínimo para atender el mostrador.',
  'caja-diaria': 'Cobros y gastos del día y el cierre de caja. Con "Solo ver" consulta pero no carga ni cierra.',
  'gastronomia': 'El salón, las comandas en vivo, los pedidos de las mesas y la carta de todos los días.',
  'devoluciones': 'Devolver plata o productos mueve la caja y el stock. Conviene darlo solo a quien autoriza.',
  'clientes': 'Datos, deudas y saldo a favor de los clientes.',
  'presupuestos': 'Armar, enviar y aprobar presupuestos.',
  'ordenes-trabajo': 'Crear órdenes, cambiar su estado, cobrarlas y entregarlas.',
  'agenda': 'Citas y turnos con clientes.',
  'inventario': 'Productos, stock e ingresos. "Editar" incluye ver costos y márgenes.',
  'proveedores': 'Proveedores, órdenes de compra y recepción de mercadería (con sus costos).',
  'lista-precios': 'La pestaña Precios de Productos y precios: cambiar precios, incluida la actualización masiva por porcentaje. Cada cambio queda con su nombre en el historial.',
  'finanzas': 'Ganancias, márgenes, cuentas y deudas. Suele quedar solo para el dueño o el encargado.',
  'reportes': 'Reportes de ventas, caja, stock y personal. Son datos sensibles.',
  'empleados': 'Fichas, horarios, horas extra y ausencias del equipo.',
  'documentos': 'Ver, reimprimir y mandar los documentos; su diseño, los sueltos y lo del contador.',
  'ayuda': 'Guías, problemas frecuentes y soporte.',
}

const MODULOS = MODULES.filter(m => m.id !== 'configuracion')

/** Usuarios y permisos (Usuarios.dc.html): la lista de usuarios y la tabla de permisos de su rol. */
export const UsuariosRoles = () => {
  const { empleados, roles, cargarEmpleados, cargarRoles, crearEmpleado, actualizarEmpleado, eliminarEmpleado, guardarPermisosRol, restablecerPin } = useEmpleadosStore()
  const { usuario } = useSessionStore()
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)

  // Alta / edición de usuario
  const [modalOpen, setModalOpen] = useState(false)
  const [editando, setEditando] = useState<Empleado | null>(null)
  const [nombre, setNombre] = useState('')
  const [dni, setDni] = useState('')
  const [password, setPassword] = useState('')
  const [rolId, setRolId] = useState<number | null>(null)
  const [activo, setActivo] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [aEliminar, setAEliminar] = useState<Empleado | null>(null)

  // 59: se muestran solo los de lo que está prendido. Lo de un módulo apagado se guarda como estaba.
  const prendidos = modulosVisiblesDe(useRubros())
  const filas = MODULOS.filter(m => seVe(m.id, id => prendidos.includes(id)))
  const ajustesQueHay = AJUSTES.filter(a => ajusteSeVe(a, prendidos))

  // Permisos del rol elegido
  const [rolSel, setRolSel] = useState<number | null>(null)
  const [usuarioSel, setUsuarioSel] = useState<Empleado | null>(null)
  const [permisos, setPermisos] = useState<Record<string, Nivel>>({})
  const [cambiado, setCambiado] = useState(false)
  const [guardandoPermisos, setGuardandoPermisos] = useState(false)
  // Acciones sensibles del rol (Puede / Con autorización / No puede) y el % del descuento.
  const [acciones, setAcciones] = useState<Record<AccionSensible, NivelAccion> | null>(null)
  const [umbral, setUmbral] = useState(String(UMBRAL_POR_DEFECTO))
  const [verDif, setVerDif] = useState(false)
  // 42d: menú simple del rol (de fábrica, prendido para Cajero).
  const [menuSimple, setMenuSimple] = useState(false)
  // 42d: qué ajustes de Configuración ve el rol (con el nivel de Configuración en algo más que "Sin acceso").
  const [ajustes, setAjustes] = useState<Set<AjusteId>>(new Set())
  const [umbralGuardado, setUmbralGuardado] = useState(String(UMBRAL_POR_DEFECTO))
  useEffect(() => { leerUmbralDescuento().then(n => { setUmbral(String(n)); setUmbralGuardado(String(n)) }).catch(e => console.error('umbral', e)) }, [])

  useEffect(() => { void cargarEmpleados(); void cargarRoles() }, [cargarEmpleados, cargarRoles])

  const rolDe = (id: number | null) => roles.find(r => r.id === id)
  const dniValido = /^\d{7,}$/.test(dni.trim())
  const reactivando = !!editando && !editando.activo && activo
  // Desde 2.7.0 la contraseña es solo para encargados y admin; el resto entra con DNI + PIN.
  const rolElegido = rolDe(rolId)
  const usaClave = !!rolElegido && (rolElegido.esAdmin || rolDeFabrica(rolElegido.nombre) === 'encargado')
  const faltaClave = (reactivando || (!editando && usaClave)) && password.trim() === ''

  // Arranca con el primer rol que no es Admin (o el primero).
  useEffect(() => {
    if (rolSel === null && roles.length) void elegirRol((roles.find(r => !r.esAdmin) ?? roles[0]).id, null)
  }, [roles]) // eslint-disable-line react-hooks/exhaustive-deps

  const elegirRol = async (rid: number, u: Empleado | null) => {
    const rol = rolDe(rid)
    if (!rol) return
    // Si el rol no está configurado se parte de los de fábrica: guardar no le saca accesos.
    setPermisos(await nivelesDeRol(rol))
    setAcciones(await nivelesAccionRol(rid))
    setVerDif(await verDiferenciasRol(rid))
    setMenuSimple(await menuSimpleRol(rid))
    setAjustes(await ajustesDeRol(rid))
    setRolSel(rid); setUsuarioSel(u); setCambiado(false)
  }

  const abrirNuevo = () => { setEditando(null); setNombre(''); setDni(''); setPassword(''); setRolId(null); setActivo(true); setModalOpen(true) }
  const abrirEditar = (e: Empleado) => { setEditando(e); setNombre(e.nombre); setDni(e.dni ?? ''); setPassword(''); setRolId(e.rolId); setActivo(e.activo); setModalOpen(true) }

  const guardar = async () => {
    if (!nombre.trim() || !rolId || !dniValido || faltaClave) return
    setGuardando(true)
    try {
      const payload: NuevoEmpleado = { nombre: nombre.trim(), dni: dni.trim(), rolId, password, tipoHorario: editando?.tipoHorario ?? 'fijo', activo }
      if (editando) { await actualizarEmpleado(editando.id, payload); toast.success('Usuario actualizado') }
      else {
        const { codigoPin } = await crearEmpleado(payload)
        toast.success('Usuario creado')
        if (codigoPin) mostrarCodigosPin([{ nombre: payload.nombre, codigo: codigoPin }])
      }
      setModalOpen(false)
    } catch (e) {
      toast.error(e instanceof ErrorValidacion ? e.message : 'No se pudo guardar el usuario'); console.error(e)
    } finally { setGuardando(false) }
  }

  const confirmarEliminar = async () => {
    if (!aEliminar) return
    try { await eliminarEmpleado(aEliminar.id); toast.success('Usuario eliminado') }
    catch (e) { toast.error(e instanceof ErrorValidacion ? e.message : 'No se pudo eliminar'); console.error(e) }
    finally { setAEliminar(null) }
  }

  const guardarPermisos = async () => {
    if (rolSel == null) return
    setGuardandoPermisos(true)
    try {
      await guardarPermisosRol(rolSel, Object.fromEntries(MODULOS.map(m => [m.id, permisos[m.id] ?? 'sin_acceso'])))
      if (acciones) await guardarNivelesAccionRol(rolSel, acciones)
      await guardarVerDiferenciasRol(rolSel, verDif)
      await guardarMenuSimpleRol(rolSel, menuSimple)
      await guardarAjustesRol(rolSel, ajustes)
      if (umbral !== umbralGuardado) { await guardarUmbralDescuento(Number(umbral || '0')); setUmbralGuardado(umbral) }
      toast.success(`Permisos del rol ${rolDe(rolSel)?.nombre ?? ''} guardados`)
      setCambiado(false)
    } catch (e) {
      toast.error(e instanceof ErrorValidacion ? e.message : 'No se pudieron guardar los permisos'); console.error(e)
    } finally { setGuardandoPermisos(false) }
  }

  const rol = rolDe(rolSel)
  const editable = !!rol && !rol.esAdmin && soyDueno
  const conRol = empleados.filter(e => e.rolId === rolSel).length

  return (
    <div className="flex flex-col gap-5 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-titulo font-semibold">Usuarios y permisos</h2>
          <p className="text-[12px] text-texto-3">Quién entra a Velora y qué puede ver o cambiar. Los permisos van por rol.</p>
        </div>
        <Boton principal onClick={abrirNuevo}><UserPlus size={14} />Nuevo usuario</Boton>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        {/* Usuarios */}
        <section className={cn(panel, 'min-w-0 max-w-[400px] flex-[1_1_320px] overflow-hidden')}>
          {empleados.map(e => {
            const esVos = usuario?.nombre === e.nombre
            // Solo el dueño edita administradores (también lo valida empleadosStore).
            const bloqueado = !soyDueno && (rolDe(e.rolId)?.esAdmin ?? false)
            const sel = usuarioSel?.id === e.id
            return (
              <div key={e.id} className={cn('flex items-center gap-3 border-b border-borde px-[18px] py-3 last:border-0', sel && 'bg-fondo', !e.activo && 'opacity-60')}>
                <button type="button" onClick={() => void elegirRol(e.rolId, e)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[13px] font-semibold text-texto-2">{iniciales(e.nombre)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-seccion font-medium">{e.nombre}{esVos && <span className="ml-1.5 text-[11px] font-normal text-texto-3">(vos)</span>}</span>
                    <span className="block truncate text-[12px] text-texto-2">{e.rolNombre} · DNI <span className="font-mono">{e.dni || '—'}</span>{!e.activo && ' · inactivo'}</span>
                  </span>
                </button>
                {e.dni && <BotonIcono onClick={() => void restablecerPin(e.id).then(codigo => mostrarCodigosPin([{ nombre: e.nombre, codigo }])).catch(err => toast.error(err instanceof Error ? err.message : 'No se pudo restablecer'))}
                  disabled={bloqueado} title="Restablecer PIN: te da un código temporal para que cree uno nuevo" aria-label={`Restablecer el PIN de ${e.nombre}`}><KeyRound size={14} /></BotonIcono>}
                <BotonIcono onClick={() => abrirEditar(e)} disabled={bloqueado} title={bloqueado ? 'Solo el dueño puede editar administradores' : 'Editar'} aria-label={`Editar ${e.nombre}`}><Pencil size={14} /></BotonIcono>
                <BotonIcono onClick={() => setAEliminar(e)} disabled={esVos || bloqueado} className="hover:text-error"
                  title={esVos ? 'No podés eliminar tu propia sesión' : bloqueado ? 'Solo el dueño puede editar administradores' : 'Eliminar'} aria-label={`Eliminar ${e.nombre}`}><Trash2 size={14} /></BotonIcono>
              </div>
            )
          })}
          {empleados.length === 0 && <p className="px-[18px] py-8 text-center text-[13px] text-texto-3">Todavía no hay usuarios.</p>}
        </section>

        {/* Permisos del rol */}
        <section className={cn(panel, 'min-w-0 flex-[999_1_460px] px-5 pb-3 pt-1.5')}>
          <div className="flex flex-wrap items-center gap-1.5 py-3">
            {roles.map(r => (
              <button key={r.id} type="button" onClick={() => void elegirRol(r.id, null)}
                className={cn('flex h-8 items-center gap-1.5 rounded-pastilla border px-3 text-[12px] transition-colors',
                  rolSel === r.id ? 'border-texto bg-texto font-medium text-superficie' : 'border-borde-fuerte bg-superficie text-texto-2 hover:bg-superficie-suave')}>
                <ShieldCheck size={12} />{r.nombre}
              </button>
            ))}
          </div>
          {rol && (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-3 border-t border-borde pb-1.5 pt-3.5">
                <h3 className="text-[15px] font-semibold">{usuarioSel ? `Permisos de ${usuarioSel.nombre} · ${rol.nombre}` : `Permisos del rol ${rol.nombre}`}</h3>
                <span className="text-[12px] text-texto-2">{conRol} usuario{conRol === 1 ? '' : 's'} con este rol · entran con DNI + PIN{rol.esAdmin || rolDeFabrica(rol.nombre) === 'encargado' ? ' y contraseña' : ''}</span>
              </div>
              {rol.esAdmin ? (
                <div className="flex items-center gap-2 py-4 text-[13px] text-texto-2"><Pastilla tono="ok">Acceso total</Pastilla>El rol Admin ve y edita todo, y no se puede cambiar.</div>
              ) : (
                <>
                  {!soyDueno && <p className="py-2 text-[12px] text-alerta">Solo el dueño puede cambiar los permisos.</p>}
                  {filas.map(m => (
                    <div key={m.id} className="flex flex-col gap-2 border-t border-borde py-3.5 first:border-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-seccion font-medium">{m.label}</span>
                        <div className={cn(!editable && 'pointer-events-none opacity-60')} aria-disabled={!editable}>
                          <Segmentado etiqueta={`Permiso en ${m.label}`} chico valor={permisos[m.id] ?? 'sin_acceso'}
                            onCambiar={n => { setPermisos(p => ({ ...p, [m.id]: n })); setCambiado(true) }} opciones={NIVELES} />
                        </div>
                      </div>
                      {AYUDA[m.id] && <p className="rounded-control bg-superficie-suave px-3 py-2 text-[12.5px] leading-relaxed text-texto-2">{AYUDA[m.id]}</p>}
                    </div>
                  ))}
                  {acciones && (
                    <div className="mt-2 border-t border-borde pt-4">
                      <h4 className="text-[15px] font-semibold">Acciones que necesitan autorización</h4>
                      <p className="mt-0.5 text-[12.5px] text-texto-2">
                        Con autorización, un encargado o el dueño pone su PIN en el momento, sin cerrar la sesión de quien atiende. Queda en el Historial quién lo hizo y quién lo autorizó.
                      </p>
                      {ACCIONES.map(a => (
                        <div key={a.id} className="flex flex-col gap-2 border-t border-borde py-3.5 first-of-type:mt-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-seccion font-medium">{a.id === 'descuento' ? `Descuento mayor al ${umbral || '0'}%` : a.label}</span>
                            <div className={cn(!editable && 'pointer-events-none opacity-60')} aria-disabled={!editable}>
                              <Segmentado etiqueta={a.label} chico valor={acciones[a.id]}
                                onCambiar={n => { setAcciones(p => (p ? { ...p, [a.id]: n } : p)); setCambiado(true) }} opciones={NIVELES_ACCION} />
                            </div>
                          </div>
                          <p className="rounded-control bg-superficie-suave px-3 py-2 text-[12.5px] leading-relaxed text-texto-2">{a.ayuda}</p>
                          {a.id === 'descuento' && (
                            <label className="flex flex-wrap items-center gap-2 text-[13px] text-texto-2">
                              Pedir autorización desde un descuento mayor al
                              <input value={umbral} disabled={!editable} inputMode="numeric" aria-label="Porcentaje de descuento"
                                onChange={e => { setUmbral(e.target.value.replace(/\D/g, '').slice(0, 3)); setCambiado(true) }}
                                className="h-8 w-14 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[13px] text-texto outline-none focus:border-texto disabled:opacity-60" />
                              % (vale para todos los roles)
                            </label>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 flex flex-col gap-2 border-t border-borde py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-seccion font-medium">Ver diferencias del cierre de caja</span>
                      <div className={cn(!editable && 'pointer-events-none opacity-60')} aria-disabled={!editable}>
                        <Segmentado etiqueta="Ver diferencias del cierre" chico valor={verDif ? 'si' : 'no'} onCambiar={v => { setVerDif(v === 'si'); setCambiado(true) }}
                          opciones={[{ id: 'si', label: 'Sí' }, { id: 'no', label: 'No' }]} />
                      </div>
                    </div>
                    <p className="rounded-control bg-superficie-suave px-3 py-2 text-[12.5px] leading-relaxed text-texto-2">
                      El cierre de caja es ciego: se cuenta sin ver cuánto debería haber. Con «No», quien cierra solo ve «Cierre registrado» y no ve el efectivo esperado;
                      la diferencia (faltante o sobrante) la revisa alguien con «Sí» en el Historial de la Caja. Por defecto: dueño y encargado sí, cajero no.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 border-t border-borde py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-seccion font-medium">Menú simple</span>
                      <div className={cn(!editable && 'pointer-events-none opacity-60')} aria-disabled={!editable}>
                        <Segmentado etiqueta="Menú simple" chico valor={menuSimple ? 'si' : 'no'} onCambiar={v => { setMenuSimple(v === 'si'); setCambiado(true) }}
                          opciones={[{ id: 'si', label: 'Sí' }, { id: 'no', label: 'No' }]} />
                      </div>
                    </div>
                    <p className="rounded-control bg-superficie-suave px-3 py-2 text-[12.5px] leading-relaxed text-texto-2">
                      Para el mostrador: el menú muestra solo Punto de venta, Clientes, «Mi caja» y, si están prendidos y el rol los ve, Salón, pedidos, Agenda y Órdenes de trabajo, más grandes y sin títulos,
                      y abajo solo Ayuda. «Mi caja» es la caja de esta PC: abrir, cerrar y cargar gastos, sin el cierre del mes del local. Por defecto: sí para Cajero.
                    </p>
                  </div>
                  {(permisos.configuracion ?? 'sin_acceso') !== 'sin_acceso' && (
                    <div className="flex flex-col gap-2 border-t border-borde py-3.5">
                      <span className="text-seccion font-medium">Qué ajustes de Configuración ve</span>
                      <p className="rounded-control bg-superficie-suave px-3 py-2 text-[12.5px] leading-relaxed text-texto-2">
                        Los ajustes tildados aparecen en su Configuración; con «Solo ver» en Configuración los ve sin poder cambiarlos. Licencia y Locales y computadoras
                        son siempre solo del dueño. De fábrica, el encargado no ve los ajustes del dueño (datos del negocio, rubro y funciones, cobros, ARCA, ventas online, dólar,
                        usuarios y actualizaciones); a los roles que ya habías configurado no se les sacó nada.
                      </p>
                      <div className={cn('grid gap-x-4 gap-y-1 sm:grid-cols-2', !editable && 'pointer-events-none opacity-60')} aria-disabled={!editable}>
                        {GRUPOS.filter(g => ajustesQueHay.some(a => a.grupo === g.id)).map(g => (
                          <div key={g.id} className="flex flex-col gap-0.5 py-1">
                            <span className="font-mono text-etiqueta uppercase text-texto-3">{g.titulo}</span>
                            {ajustesQueHay.filter(a => a.grupo === g.id).map(a => {
                              const fijo = a.id === 'licencia' || a.id === 'locales'
                              return (
                                <label key={a.id} className={cn('flex items-center gap-2 text-[13px]', fijo && 'opacity-50')}>
                                  <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--acento))]" disabled={fijo} checked={!fijo && ajustes.has(a.id)}
                                    onChange={e => { setAjustes(s => { const n = new Set(s); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n }); setCambiado(true) }} />
                                  {a.titulo}{fijo && <span className="text-[11.5px] text-texto-3">· solo el dueño</span>}
                                </label>
                              )
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {editable && (
                    <div className="sticky bottom-0 flex items-center justify-end gap-3 border-t border-borde bg-superficie py-3">
                      {cambiado && <span className="text-[12px] text-texto-3">Cambia para todos los usuarios con el rol {rol.nombre}.</span>}
                      <Boton principal onClick={() => void guardarPermisos()} disabled={!cambiado || guardandoPermisos}>{guardandoPermisos ? 'Guardando…' : 'Guardar permisos'}</Boton>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </section>
      </div>

      <Dialogo abierto={modalOpen} titulo={editando ? 'Editar usuario' : 'Nuevo usuario'} onCerrar={() => setModalOpen(false)} ancho="w-[440px]"
        acciones={<>
          <Boton onClick={() => setModalOpen(false)}>Cancelar</Boton>
          <Boton principal onClick={() => void guardar()} disabled={!nombre.trim() || !rolId || !dniValido || faltaClave || guardando}>{guardando ? 'Guardando…' : editando ? 'Guardar' : 'Crear'}</Boton>
        </>}>
        <div className="flex flex-col gap-3.5 pb-1">
          <label className={etiqueta}>Nombre
            <input value={nombre} onChange={e => setNombre(e.target.value)} autoFocus className={campo} />
          </label>
          <label className={etiqueta}>DNI
            <input value={dni} inputMode="numeric" onChange={e => setDni(e.target.value.replace(/\D/g, ''))} placeholder="Solo números" className={cn(campo, 'font-mono', dni !== '' && !dniValido && 'border-error')} />
            {dni !== '' && !dniValido ? <span className="text-[12px] text-error">DNI inválido (mínimo 7 dígitos).</span> : <span className="text-[12px] text-texto-3">Con el DNI inicia sesión.</span>}
          </label>
          <label className={etiqueta}>Contraseña
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} className={campo} />
            <span className="text-[12px] text-texto-3">{reactivando ? 'Obligatoria para reactivarlo.' : editando ? 'Dejala vacía para mantener la actual.' : usaClave ? 'Obligatoria: se pide después del PIN, la primera vez del día.' : 'No hace falta: entra con DNI + PIN y el PIN lo crea en su primer ingreso.'}</span>
          </label>
          <label className={etiqueta}>Rol
            <select value={rolId ?? ''} onChange={e => setRolId(Number(e.target.value) || null)} className={campo}>
              <option value="">Elegí un rol…</option>
              {roles.filter(r => soyDueno || !r.esAdmin).map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
            </select>
            <span className="text-[12px] text-texto-3">Los permisos salen del rol (la tabla de al lado).</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} className="accent-acento" />
            Usuario activo <span className="text-[12px] text-texto-3">· inactivo no puede entrar</span>
          </label>
        </div>
      </Dialogo>

      <Dialogo abierto={aEliminar != null} titulo="Eliminar usuario" onCerrar={() => setAEliminar(null)} ancho="w-[420px]"
        acciones={<><Boton onClick={() => setAEliminar(null)}>Cancelar</Boton><Boton peligro onClick={() => void confirmarEliminar()}>Eliminar</Boton></>}>
        <p className="pb-1 text-[13px] text-texto-2">
          ¿Eliminar a <span className="font-medium text-texto">{aEliminar?.nombre}</span>? Se quita de este local y de su acceso por DNI. No se puede deshacer.
        </p>
      </Dialogo>
    </div>
  )
}
