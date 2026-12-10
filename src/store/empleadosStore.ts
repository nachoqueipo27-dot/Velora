import { create } from 'zustand'
import { getDb } from '../db'
import { getMasterDb, guardarUsuarioLocal, esDueno, revocarAcceso, cambiarDniDueno } from '../db/master'
import {
  ErrorValidacion, exigirDueno, exigirPuedeTocarEmpleado, exigirDniLibre, esFichaPropiaDelDueno, rolUsaContrasena,
} from '../db/acceso'
import { marcarDebeCrearPin, restablecerPin as restablecerPinDni, generarCodigoPin, dnisSinCodigoPin } from '../db/pin'
import { useAuthGlobalStore } from './authGlobalStore'
import { hashPassword } from '../lib/crypto'
import { registrarActividad } from '../lib/registrarActividad'
import { exigirEditar } from '../lib/permisos'
import { horasEntre } from '../lib/empleados/fichaje'
import { useSessionStore } from './sessionStore'
import { avisarCambioAgenda } from '../lib/agenda/cambiosAgenda'
import type {
  Empleado, Rol, Turno, Fichaje, HoraExtra, Ausencia, HorarioFijo, NivelPermiso,
} from '../types/empleados'

export interface HorarioVigente {
  entrada: string
  salida: string
  descripcion: string
}

export interface NuevoEmpleado {
  nombre: string
  dni: string
  rolId: number
  password: string
  tipoHorario: 'fijo' | 'turno'
  activo: boolean
  horariosFijos?: HorarioFijo[]
  turnoId?: number | null
}

export interface AusenciaFiltros {
  year?: number
  month?: number
  empleadoId?: number | null
  tipo?: string | null
}

interface EmpleadosStore {
  empleados: Empleado[]
  roles: Rol[]
  turnos: Turno[]
  fichajes: Fichaje[]
  horasExtras: HoraExtra[]
  ausencias: Ausencia[]
  loading: boolean
  empleadoSeleccionado: Empleado | null

  cargarEmpleados: () => Promise<void>
  cargarRoles: () => Promise<void>
  cargarTurnos: () => Promise<void>
  crearTurno: (nombre: string, entrada: string, salida: string) => Promise<void>
  /** Devuelve el código temporal para crear el PIN (se muestra una sola vez), si corresponde. */
  crearEmpleado: (data: NuevoEmpleado) => Promise<{ codigoPin: string | null }>
  actualizarEmpleado: (id: number, data: NuevoEmpleado) => Promise<void>
  eliminarEmpleado: (id: number) => Promise<void>
  /** Para reactivar hace falta una contraseña nueva. */
  toggleActivo: (id: number, claveNueva?: string) => Promise<void>
  /** Borra el PIN del empleado: en su próximo ingreso crea uno nuevo. Solo dueño o encargado. */
  restablecerPin: (id: number) => Promise<string>
  /** ¿Quien está usando Velora puede restablecer PIN? (dueño o encargado) */
  puedoRestablecerPin: () => Promise<boolean>
  /** Empleados activos que tienen que crear su PIN y no tienen un código vigente. */
  empleadosSinCodigoPin: () => Promise<{ id: number; nombre: string }[]>
  /** Genera el código temporal de cada uno (se muestran una sola vez). */
  generarCodigosPin: (ids: number[]) => Promise<{ nombre: string; codigo: string }[]>
  seleccionarEmpleado: (e: Empleado | null) => void
  /** Reemplaza los permisos del rol. Solo el dueño. */
  guardarPermisosRol: (rolId: number, niveles: Record<string, NivelPermiso>) => Promise<void>

  cargarHorarioFijo: (empleadoId: number) => Promise<HorarioFijo[]>
  obtenerHorarioVigente: (empleadoId: number, fechaISO: string) => Promise<HorarioVigente | null>

  cargarFichajes: (empleadoId: number, year: number, month: number) => Promise<void>
  /** Corrige la entrada o la salida de un fichaje (p. ej. "Salida sin registrar"). */
  corregirFichaje: (id: number, entrada: string, salida: string | null) => Promise<void>
  cargarHorasExtras: (year: number, month: number) => Promise<void>
  registrarHoraExtra: (data: Omit<HoraExtra, 'id'>) => Promise<void>
  cargarAusencias: (filtros: AusenciaFiltros) => Promise<void>
  registrarAusencia: (data: Omit<Ausencia, 'id'>) => Promise<void>
}

const mapEmpleado = (r: any): Empleado => ({
  id: r.id,
  nombre: r.nombre,
  dni: r.dni ?? '',
  rolId: r.rol_id,
  rolNombre: r.rol_nombre ?? '',
  avatar: r.avatar ?? null,
  activo: r.activo === 1 || r.activo === true,
  tipoHorario: (r.tipo_horario ?? 'fijo') as 'fijo' | 'turno',
  creadoEn: r.creado_en,
  actualizadoEn: r.actualizado_en,
})

async function guardarHorarios(
  db: Awaited<ReturnType<typeof getDb>>,
  empleadoId: number,
  data: NuevoEmpleado,
) {
  const now = new Date().toISOString()
  if (data.tipoHorario === 'fijo' && data.horariosFijos) {
    await db.execute('DELETE FROM horarios_fijos WHERE empleado_id = ?', [empleadoId])
    for (const h of data.horariosFijos) {
      await db.execute(
        `INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable)
         VALUES (?, ?, ?, ?, ?)`,
        [empleadoId, h.diaSemana, h.laborable ? h.entrada : null, h.laborable ? h.salida : null, h.laborable ? 1 : 0]
      )
    }
  }
  if (data.tipoHorario === 'turno' && data.turnoId) {
    // Cerrar asignaciones abiertas e insertar la nueva
    await db.execute(
      'UPDATE asignacion_turnos SET hasta = ? WHERE empleado_id = ? AND hasta IS NULL',
      [now, empleadoId]
    )
    await db.execute(
      'INSERT INTO asignacion_turnos (empleado_id, turno_id, desde, hasta) VALUES (?, ?, ?, ?)',
      [empleadoId, data.turnoId, now, null]
    )
  }
}

// Falta la contraseña para poder guardar.
class ErrorFaltaClave extends ErrorValidacion {}

// Quién está haciendo el cambio (la cuenta con la que se ingresó).
const actorDni = () => useAuthGlobalStore.getState().usuario?.dni ?? null

type FilaEmpleado = { id: number; dni: string | null; rol_id: number; activo: number | null }
async function leerEmpleado(db: Awaited<ReturnType<typeof getDb>>, id: number): Promise<FilaEmpleado> {
  const [fila] = await db.select<FilaEmpleado[]>('SELECT id, dni, rol_id, activo FROM empleados WHERE id = ?', [id])
  if (!fila) throw new ErrorValidacion('Ese empleado ya no existe.')
  return fila
}

const tieneClave = (data: NuevoEmpleado) => data.password.trim() !== ''

const HORAS_CODIGO_TXT = '24 horas'

/** Solo el dueño o un encargado restablece un PIN (o genera su código). */
async function actorPuedeRestablecer(): Promise<boolean> {
  const actor = actorDni()
  if (actor !== null && await esDueno(actor)) return true
  const yo = useAuthGlobalStore.getState().usuario
  if (!yo?.empleadoId) return false
  const db = await getDb()
  const rolActor = (await db.select<{ rol_id: number }[]>('SELECT rol_id FROM empleados WHERE id = ?', [yo.empleadoId]))[0]?.rol_id
  return rolActor !== undefined && await rolUsaContrasena(rolActor)
}

/** Reglas para restablecer el PIN de un empleado; la cuenta del dueño, solo él (06 y 07). */
async function exigirPuedeRestablecer(id: number): Promise<{ dni: string; rol_id: number }> {
  exigirEditar('empleados')
  const db = await getDb()
  const fila = await leerEmpleado(db, id)
  if (!fila.dni) throw new ErrorValidacion('Ese empleado no tiene DNI: no entra a Velora.')
  if (!(await actorPuedeRestablecer())) throw new ErrorValidacion('Solo el dueño o un encargado puede restablecer un PIN.')
  await exigirPuedeTocarEmpleado(actorDni(), { dni: fila.dni, rolId: fila.rol_id }, { dni: fila.dni, rolId: fila.rol_id, cambiaClave: true, activo: true })
  return { dni: fila.dni, rol_id: fila.rol_id }
}

/** Contraseña que nadie conoce, para las cuentas que entran solo con PIN. */
const claveAlAzar = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('')

// Al editar sin contraseña, el DNI ya tiene que tener acceso en master.db: si no, habría
// que inventarle una contraseña. Se llama ANTES de guardar nada.
async function exigirClaveSiNoTieneAcceso(data: NuevoEmpleado) {
  const dni = data.dni?.trim()
  if (!dni || tieneClave(data)) return
  const masterDb = await getMasterDb()
  const existe = await masterDb.select<{ id: number }[]>(`SELECT id FROM usuarios_master WHERE dni = ?`, [dni])
  if (existe.length === 0) {
    throw new ErrorFaltaClave('Ingresá una contraseña: ese DNI todavía no tiene acceso al sistema.')
  }
}

// Quita el acceso por DNI, salvo que otro empleado activo use el mismo (o sea el dueño).
async function quitarAcceso(db: Awaited<ReturnType<typeof getDb>>, id: number, dni: string | null) {
  if (!dni) return
  const otros = await db.select<{ n: number }[]>(
    'SELECT COUNT(*) AS n FROM empleados WHERE dni = ? AND id <> ? AND activo = 1', [dni, id]
  )
  if ((otros[0]?.n ?? 0) === 0) await revocarAcceso(dni)
}

// Registra/actualiza el usuario en master.db (login global por DNI). Si hay
// password la cifra (bcrypt vía guardarUsuarioLocal); si no, solo actualiza
// nombre/rol sin tocar la contraseña. No hace nada si no hay DNI o si el empleado está
// inactivo (salvo el dueño, que siempre conserva su acceso).
async function syncUsuarioMaster(data: NuevoEmpleado, roles: Rol[]) {
  const dni = data.dni?.trim()
  if (!dni || (!data.activo && !(await esDueno(dni)))) return
  const rol = (roles.find(r => r.id === data.rolId)?.nombre ?? 'usuario').toLowerCase()
  const masterDb = await getMasterDb()

  if (tieneClave(data)) {
    await guardarUsuarioLocal({ nombre: data.nombre, dni, rol }, data.password)
  } else {
    await masterDb.execute(`UPDATE usuarios_master SET nombre = ?, rol = CASE WHEN rol = 'admin_master' THEN rol ELSE ? END WHERE dni = ?`, [data.nombre, rol, dni])
  }
}

// Si el cambio fue sobre la propia cuenta, la sesión toma el rol, el nombre o la baja nuevos.
async function refrescarSesionPropia(empleadoId: number, dniDueno: string | null = null) {
  const { usuario, revalidar } = useAuthGlobalStore.getState()
  if (!usuario) return
  if (dniDueno) useAuthGlobalStore.setState({ usuario: { ...usuario, dni: dniDueno } })
  if (dniDueno || usuario.empleadoId === empleadoId) await revalidar()
}

export const useEmpleadosStore = create<EmpleadosStore>((set, get) => ({
  empleados: [],
  roles: [],
  turnos: [],
  fichajes: [],
  horasExtras: [],
  ausencias: [],
  loading: false,
  empleadoSeleccionado: null,

  cargarEmpleados: async () => {
    set({ loading: true })
    try {
      const db = await getDb()
      const rows = await db.select<any[]>(
        `SELECT e.*, r.nombre as rol_nombre
         FROM empleados e JOIN roles r ON e.rol_id = r.id
         ORDER BY e.nombre ASC`
      )
      set({ empleados: rows.map(mapEmpleado), loading: false })
    } catch (e) {
      console.error('cargarEmpleados', e)
      set({ loading: false })
    }
  },

  cargarRoles: async () => {
    const db = await getDb()
    const rows = await db.select<any[]>('SELECT * FROM roles ORDER BY id ASC')
    set({ roles: rows.map(r => ({ id: r.id, nombre: r.nombre, esAdmin: r.es_admin === 1 })) })
  },

  cargarTurnos: async () => {
    const db = await getDb()
    const rows = await db.select<any[]>('SELECT * FROM turnos ORDER BY entrada ASC')
    set({ turnos: rows.map(r => ({ id: r.id, nombre: r.nombre, entrada: r.entrada, salida: r.salida })) })
  },

  crearTurno: async (nombre, entrada, salida) => {
    exigirEditar('empleados')
    const db = await getDb()
    await db.execute(
      'INSERT INTO turnos (nombre, entrada, salida, creado_en) VALUES (?, ?, ?, ?)',
      [nombre, entrada, salida, new Date().toISOString()]
    )
    await get().cargarTurnos()
  },

  crearEmpleado: async (data) => {
    exigirEditar('empleados')
    // Desde 2.7.0 la contraseña es solo para encargados y admin; el resto entra con DNI + PIN
    // (lo crea en su primer ingreso). La cuenta igual necesita una: se pone una al azar.
    const sinClave = !tieneClave(data)
    if (sinClave && await rolUsaContrasena(data.rolId)) throw new ErrorFaltaClave('Ingresá una contraseña: los encargados y administradores la usan además del PIN.')
    if (sinClave) data = { ...data, password: claveAlAzar() }
    const dni = data.dni?.trim() || null
    await exigirPuedeTocarEmpleado(actorDni(), null, { dni, rolId: data.rolId, cambiaClave: true, activo: data.activo })
    if (dni) await exigirDniLibre(actorDni(), dni, data.rolId, null)
    const passwordHash = await hashPassword(data.password)
    const db = await getDb()
    const now = new Date().toISOString()
    const res = await db.execute(
      `INSERT INTO empleados (nombre, dni, rol_id, password, activo, tipo_horario, creado_en, actualizado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.nombre, dni, data.rolId, passwordHash, data.activo ? 1 : 0, data.tipoHorario, now, now]
    )
    const empleadoId = Number(res.lastInsertId)
    await guardarHorarios(db, empleadoId, data)
    // Registrar también en master.db para login global por DNI.
    await syncUsuarioMaster(data, get().roles)
    const codigoPin = dni ? await marcarDebeCrearPin(dni) : null
    await registrarActividad({ modulo: 'Empleados', accion: 'Creó un empleado', detalle: data.nombre, entidadTipo: 'empleado', entidadId: empleadoId })
    await get().cargarEmpleados()
    return { codigoPin }
  },

  actualizarEmpleado: async (id, data) => {
    exigirEditar('empleados')
    const db = await getDb()
    const now = new Date().toISOString()
    const previo = await leerEmpleado(db, id)
    const actor = actorDni()
    const dni = data.dni?.trim() || null
    const cambiaDni = dni !== previo.dni
    const ficha = { dni: previo.dni, rolId: previo.rol_id }
    await exigirPuedeTocarEmpleado(actor, ficha, {
      dni, rolId: data.rolId, cambiaClave: tieneClave(data), activo: data.activo,
    })
    const esPropiaDelDueno = await esFichaPropiaDelDueno(actor, ficha)
    if (dni && cambiaDni) {
      await exigirDniLibre(actor, dni, data.rolId, previo)
      // Una cuenta suelta con ese DNI (p. ej. de un empleado ya eliminado) no se hereda.
      await revocarAcceso(dni)
      if (esPropiaDelDueno && previo.dni) await cambiarDniDueno(previo.dni, dni)
    }
    if (data.activo) {
      if (previo.activo !== 1 && !tieneClave(data)) {
        throw new ErrorFaltaClave('Para reactivar al empleado ingresá una contraseña nueva.')
      }
      await exigirClaveSiNoTieneAcceso(data)
    }
    // Baja o cambio de DNI: el DNI anterior deja de tener acceso (antes de guardar, así un
    // corte en el medio nunca deja entrando a alguien dado de baja).
    if (!data.activo || cambiaDni) {
      await quitarAcceso(db, id, previo.dni)
    }
    if (tieneClave(data)) {
      const passwordHash = await hashPassword(data.password)
      await db.execute(
        `UPDATE empleados SET nombre = ?, dni = ?, rol_id = ?, password = ?, debe_cambiar_clave = 0, activo = ?, tipo_horario = ?, actualizado_en = ? WHERE id = ?`,
        [data.nombre, dni, data.rolId, passwordHash, data.activo ? 1 : 0, data.tipoHorario, now, id]
      )
    } else {
      await db.execute(
        `UPDATE empleados SET nombre = ?, dni = ?, rol_id = ?, activo = ?, tipo_horario = ?, actualizado_en = ? WHERE id = ?`,
        [data.nombre, dni, data.rolId, data.activo ? 1 : 0, data.tipoHorario, now, id]
      )
    }
    await guardarHorarios(db, id, data)
    // Reflejar cambios en master.db (login global por DNI).
    await syncUsuarioMaster(data, get().roles)
    await registrarActividad({ modulo: 'Empleados', accion: 'Editó un empleado', detalle: data.nombre, entidadTipo: 'empleado', entidadId: id })
    await get().cargarEmpleados()
    // 48: el nombre, el horario o si está activo cambian lo que se ve en las reservas online.
    avisarCambioAgenda('profesionales', 'jornadas')
    const sel = get().empleadoSeleccionado
    if (sel && sel.id === id) {
      const actualizado = get().empleados.find(e => e.id === id) ?? null
      set({ empleadoSeleccionado: actualizado })
    }
    await refrescarSesionPropia(id, esPropiaDelDueno ? dni : null)
  },

  eliminarEmpleado: async (id) => {
    exigirEditar('empleados')
    const db = await getDb()
    const emp = get().empleados.find(e => e.id === id)
    const fila = await leerEmpleado(db, id)
    await exigirPuedeTocarEmpleado(actorDni(), { dni: fila.dni, rolId: fila.rol_id }, null)
    await quitarAcceso(db, id, fila.dni)
    // Limpiar dependencias y el empleado en la DB del negocio.
    try { await db.execute('DELETE FROM horarios_fijos WHERE empleado_id = ?', [id]) } catch { /* tabla opcional */ }
    try { await db.execute('DELETE FROM asignacion_turnos WHERE empleado_id = ?', [id]) } catch { /* tabla opcional */ }
    await db.execute('DELETE FROM empleados WHERE id = ?', [id])
    await registrarActividad({ modulo: 'Empleados', accion: 'Eliminó un empleado', detalle: emp?.nombre ?? String(id), entidadTipo: 'empleado', entidadId: id })
    await get().cargarEmpleados()
    avisarCambioAgenda('profesionales', 'jornadas')
    await refrescarSesionPropia(id)
  },

  toggleActivo: async (id, claveNueva = '') => {
    exigirEditar('empleados')
    const db = await getDb()
    const emp = get().empleados.find(e => e.id === id)
    if (!emp) return
    const now = new Date().toISOString()
    const fila = await leerEmpleado(db, id)
    const ficha = { dni: fila.dni, rolId: fila.rol_id }
    await exigirPuedeTocarEmpleado(actorDni(), ficha, { ...ficha, cambiaClave: !emp.activo, activo: !emp.activo })
    if (emp.activo) {
      await quitarAcceso(db, id, emp.dni)
      await db.execute('UPDATE empleados SET activo = 0, actualizado_en = ? WHERE id = ?', [now, id])
    } else {
      if (claveNueva.trim() === '') throw new ErrorFaltaClave('Para reactivar al empleado ingresá una contraseña nueva.')
      const passwordHash = await hashPassword(claveNueva)
      await db.execute(
        'UPDATE empleados SET activo = 1, password = ?, debe_cambiar_clave = 0, actualizado_en = ? WHERE id = ?',
        [passwordHash, now, id]
      )
      if (emp.dni) await guardarUsuarioLocal({ nombre: emp.nombre, dni: emp.dni, rol: emp.rolNombre.toLowerCase() }, claveNueva)
    }
    await get().cargarEmpleados()
    avisarCambioAgenda('profesionales', 'jornadas')
    await refrescarSesionPropia(id)
  },

  seleccionarEmpleado: (e) => set({ empleadoSeleccionado: e }),

  restablecerPin: async (id) => {
    const fila = await exigirPuedeRestablecer(id)
    const codigo = await restablecerPinDni(fila.dni)
    const emp = get().empleados.find(e => e.id === id)
    await registrarActividad({ modulo: 'Empleados', accion: 'Restableció un PIN', detalle: `${emp?.nombre ?? fila.dni} · código temporal por ${HORAS_CODIGO_TXT}`, entidadTipo: 'empleado', entidadId: id })
    return codigo
  },

  puedoRestablecerPin: async () => {
    try { return await actorPuedeRestablecer() } catch { return false }
  },

  empleadosSinCodigoPin: async () => {
    const dnis = new Set(await dnisSinCodigoPin())
    if (dnis.size === 0) return []
    const db = await getDb()
    const filas = await db.select<{ id: number; nombre: string; dni: string }[]>('SELECT id, nombre, dni FROM empleados WHERE activo = 1 AND dni IS NOT NULL ORDER BY nombre')
    return filas.filter(f => dnis.has(f.dni)).map(f => ({ id: f.id, nombre: f.nombre }))
  },

  generarCodigosPin: async (ids) => {
    const res: { nombre: string; codigo: string }[] = []
    for (const id of ids) {
      const fila = await exigirPuedeRestablecer(id)
      const codigo = await generarCodigoPin(fila.dni)
      const nombre = get().empleados.find(e => e.id === id)?.nombre ?? fila.dni
      await registrarActividad({ modulo: 'Empleados', accion: 'Generó un código para crear el PIN', detalle: nombre, entidadTipo: 'empleado', entidadId: id })
      res.push({ nombre, codigo })
    }
    return res
  },

  guardarPermisosRol: async (rolId, niveles) => {
    await exigirDueno(actorDni(), 'Solo el dueño puede editar los permisos de los roles.')
    const db = await getDb()
    const [rol] = await db.select<{ nombre: string; es_admin: number | null }[]>(
      'SELECT nombre, es_admin FROM roles WHERE id = ?', [rolId]
    )
    if (!rol || rol.es_admin === 1) throw new ErrorValidacion('Los permisos de ese rol no se pueden editar.')
    // Un solo execute de BEGIN a COMMIT (ver migraciones.ts): si fallara entre el DELETE y
    // los INSERT, el rol quedaría sin configurar. Los literales se validan antes.
    const filas = Object.entries(niveles).map(([modulo, nivel]) => {
      if (!/^[a-z-]+$/.test(modulo) || !['sin_acceso', 'solo_ver', 'editar'].includes(nivel)) {
        throw new Error(`Permiso inválido: ${modulo} / ${nivel}`)
      }
      return `INSERT INTO permisos (rol_id, modulo, nivel) VALUES (${Number(rolId)}, '${modulo}', '${nivel}');`
    })
    try {
      await db.execute(['BEGIN;', `DELETE FROM permisos WHERE rol_id = ${Number(rolId)};`, ...filas, 'COMMIT;'].join('\n'))
    } catch (e) {
      try { await db.execute('ROLLBACK') } catch { /* no había transacción abierta en esta conexión */ }
      throw e
    }
    await registrarActividad({ modulo: 'Configuración', accion: 'Editó los permisos de un rol', detalle: rol.nombre, entidadTipo: 'rol', entidadId: rolId })
  },

  cargarHorarioFijo: async (empleadoId) => {
    const db = await getDb()
    const rows = await db.select<any[]>(
      'SELECT * FROM horarios_fijos WHERE empleado_id = ? ORDER BY dia_semana ASC',
      [empleadoId]
    )
    return rows.map(r => ({
      diaSemana: r.dia_semana,
      entrada: r.entrada ?? null,
      salida: r.salida ?? null,
      laborable: r.laborable === 1,
    }))
  },

  obtenerHorarioVigente: async (empleadoId, fechaISO) => {
    const db = await getDb()
    const empRows = await db.select<any[]>('SELECT tipo_horario FROM empleados WHERE id = ?', [empleadoId])
    if (empRows.length === 0) return null
    const tipo = empRows[0].tipo_horario as 'fijo' | 'turno'
    const fecha = new Date(fechaISO)

    if (tipo === 'fijo') {
      const dia = fecha.getDay()
      const rows = await db.select<any[]>(
        'SELECT * FROM horarios_fijos WHERE empleado_id = ? AND dia_semana = ?',
        [empleadoId, dia]
      )
      const h = rows[0]
      if (h && h.laborable === 1 && h.entrada && h.salida) {
        return { entrada: h.entrada, salida: h.salida, descripcion: 'Horario fijo' }
      }
      return null
    }

    // tipo turno
    const fechaStr = fecha.toISOString()
    const rows = await db.select<any[]>(
      `SELECT t.nombre, t.entrada, t.salida FROM asignacion_turnos a
       JOIN turnos t ON a.turno_id = t.id
       WHERE a.empleado_id = ? AND a.desde <= ? AND (a.hasta IS NULL OR a.hasta >= ?)
       ORDER BY a.desde DESC LIMIT 1`,
      [empleadoId, fechaStr, fechaStr]
    )
    const t = rows[0]
    if (t) return { entrada: t.entrada, salida: t.salida, descripcion: `Turno: ${t.nombre}` }
    return null
  },

  cargarFichajes: async (empleadoId, year, month) => {
    const db = await getDb()
    const prefix = `${year}-${String(month).padStart(2, '0')}`
    const rows = await db.select<any[]>(
      `SELECT * FROM fichajes WHERE empleado_id = ? AND fecha LIKE ? ORDER BY fecha DESC`,
      [empleadoId, `${prefix}%`]
    )
    set({
      fichajes: rows.map(r => ({
        id: r.id,
        empleadoId: r.empleado_id,
        fecha: r.fecha,
        entrada: r.entrada ?? null,
        salida: r.salida ?? null,
        horasTrabajadas: r.horas_trabajadas ?? null,
        editadoPor: r.editado_por ?? null,
      })),
    })
  },

  corregirFichaje: async (id, entrada, salida) => {
    exigirEditar('empleados')
    const hora = /^([01]\d|2[0-3]):[0-5]\d$/
    if (!hora.test(entrada) || (salida !== null && !hora.test(salida))) throw new ErrorValidacion('Usá horas como 09:00.')
    const db = await getDb()
    const antes = (await db.select<{ empleado_id: number; fecha: string; entrada: string | null; salida: string | null }[]>(
      'SELECT empleado_id, fecha, entrada, salida FROM fichajes WHERE id = ?', [id]))[0]
    if (!antes) throw new ErrorValidacion('Ese fichaje ya no existe.')
    const quien = useSessionStore.getState().usuario?.nombre ?? 'Sistema'
    await db.execute('UPDATE fichajes SET entrada = ?, salida = ?, horas_trabajadas = ?, editado_por = ? WHERE id = ?',
      [entrada, salida, salida ? horasEntre(entrada, salida) : null, quien, id])
    const emp = get().empleados.find(e => e.id === antes.empleado_id)
    await registrarActividad({
      modulo: 'Empleados', accion: 'Corrigió un fichaje', detalle: `${emp?.nombre ?? '#' + antes.empleado_id} · ${antes.fecha}`,
      entidadTipo: 'fichaje', entidadId: id, campoAnterior: { entrada: antes.entrada, salida: antes.salida }, campoNuevo: { entrada, salida },
    })
  },

  cargarHorasExtras: async (year, month) => {
    const db = await getDb()
    const prefix = `${year}-${String(month).padStart(2, '0')}`
    const rows = await db.select<any[]>(
      `SELECT * FROM horas_extras WHERE fecha LIKE ? ORDER BY fecha DESC`,
      [`${prefix}%`]
    )
    set({
      horasExtras: rows.map(r => ({
        id: r.id,
        empleadoId: r.empleado_id,
        fecha: r.fecha,
        horarioVigente: r.horario_vigente,
        horaSalidaReal: r.hora_salida_real,
        minutosExtra: r.minutos_extra,
        tipo: r.tipo,
        observacion: r.observacion ?? null,
        registradoPor: r.registrado_por,
      })),
    })
  },

  registrarHoraExtra: async (data) => {
    exigirEditar('empleados')
    const db = await getDb()
    await db.execute(
      `INSERT INTO horas_extras (empleado_id, fecha, horario_vigente, hora_salida_real, minutos_extra, tipo, observacion, registrado_por, creado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.empleadoId, data.fecha, data.horarioVigente, data.horaSalidaReal, data.minutosExtra, data.tipo, data.observacion, data.registradoPor, new Date().toISOString()]
    )
    const d = new Date(data.fecha)
    await get().cargarHorasExtras(d.getFullYear(), d.getMonth() + 1)
  },

  cargarAusencias: async (filtros) => {
    const db = await getDb()
    const where: string[] = []
    const params: any[] = []
    if (filtros.year && filtros.month) {
      where.push('fecha_inicio LIKE ?')
      params.push(`${filtros.year}-${String(filtros.month).padStart(2, '0')}%`)
    }
    if (filtros.empleadoId) {
      where.push('empleado_id = ?')
      params.push(filtros.empleadoId)
    }
    if (filtros.tipo) {
      where.push('tipo = ?')
      params.push(filtros.tipo)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const rows = await db.select<any[]>(
      `SELECT * FROM ausencias ${clause} ORDER BY fecha_inicio DESC`,
      params
    )
    set({
      ausencias: rows.map(r => ({
        id: r.id,
        empleadoId: r.empleado_id,
        tipo: r.tipo,
        fechaInicio: r.fecha_inicio,
        fechaFin: r.fecha_fin,
        horarioAfectado: r.horario_afectado,
        observacion: r.observacion,
        comprobante: r.comprobante ?? null,
      })),
    })
  },

  registrarAusencia: async (data) => {
    exigirEditar('empleados')
    const db = await getDb()
    await db.execute(
      `INSERT INTO ausencias (empleado_id, tipo, fecha_inicio, fecha_fin, horario_afectado, observacion, comprobante, creado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.empleadoId, data.tipo, data.fechaInicio, data.fechaFin, data.horarioAfectado, data.observacion, data.comprobante, new Date().toISOString()]
    )
    const d = new Date(data.fechaInicio)
    await get().cargarAusencias({ year: d.getFullYear(), month: d.getMonth() + 1 })
  },
}))
