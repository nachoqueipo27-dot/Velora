// 39e: la agenda nueva se ve siempre. Sin profesionales: la columna "Sin profesional" con las citas
// de antes (con su OT) y los turnos nuevos con solo un título; el cajero que cargaba citas sigue.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { usePermisosStore } from '../../src/lib/permisos'
import { useSessionStore } from '../../src/store/sessionStore'
import { SIN_PROFESIONAL, columnaDe, empleadoAlSoltar, useAgendaTurnos } from '../../src/store/agendaTurnosStore'
import { cargarTurno, crearTurno, gestionaAgenda, moverTurno } from '../../src/lib/agenda/turnos'
import { avisoEmpezarCerrado, cerrarAvisoEmpezar } from '../../src/lib/agenda/config'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
// Fuera de la app no hay carpeta de datos: el respaldo pre-actualización (al abrir la base maestra)
// falla y lo anota en la consola. En la app no pasa; acá no se muestra.
const errorOriginal = console.error
console.error = (...a: unknown[]) => { if (!String(a[0]).startsWith('Error en respaldo pre-actualización')) errorOriginal(...a) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
useSessionStore.setState({ usuario: { id: 1, nombre: 'Caja' } as any })
// Un cajero (no es el dueño ni tiene "Gestionar la agenda") al que el comercio le dio la Agenda
// para editar: el que hoy carga las citas.
useAuthGlobalStore.setState({ usuario: { nombre: 'Caja', dni: '2', rol: 'Cajero', esAdminGeneral: false, empleadoId: null } as any })
for (let i = 0; i < 50 && !usePermisosStore.getState().listo; i++) await new Promise(r => setTimeout(r, 10))
usePermisosStore.setState({ niveles: { ...usePermisosStore.getState().niveles, agenda: 'editar' }, listo: true })
const ya = new Date().toISOString()
const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)

// Un taller: un empleado que no atiende turnos, una OT y su cita de antes (sin servicios).
const tecnico = await id(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en) VALUES ('Raúl Técnico', 1, 'x', 1, ?, ?)`, [ya, ya])
const cli = await id(`INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en) VALUES ('Marta Díaz', '1155550000', 'General', ?, ?)`, [ya, ya])
const ot = await id(`INSERT INTO ordenes_trabajo (numero, cliente_id, producto_id, tipo_item, producto_nombre, estado, precio, total_final, creado_por, creado_en, actualizado_en)
  VALUES (12, ?, 0, 'servicio', 'Reparación de notebook', 'en_proceso', 0, 0, 'Caja', ?, ?)`, [cli, ya, ya])
const hoy = new Date(); hoy.setHours(12, 0, 0, 0)
const dia = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
const vieja = await id(`INSERT INTO citas (titulo, cliente_id, empleado_id, ot_id, fecha_inicio, fecha_fin, descripcion, color, creado_por, creado_en, actualizado_en)
  VALUES ('Entrega de la OT 0012', ?, ?, ?, ?, ?, 'Traer el cargador', '#4A7FA5', 'Caja', ?, ?)`, [cli, tecnico, ot, `${dia}T10:00:00`, `${dia}T10:30:00`, ya, ya])

ok(await gestionaAgenda(), 'sin profesionales, el cajero que cargaba citas puede gestionar la agenda')
const st = useAgendaTurnos.getState()
useAgendaTurnos.setState({ vista: 'dia', fecha: hoy })
await st.iniciar()
let s = useAgendaTurnos.getState()
ok(s.pros.length === 0 && s.columnas.length === 1 && s.columnas[0].id === SIN_PROFESIONAL && s.columnas[0].nombre === 'Sin profesional', 'la agenda nueva abre con una sola columna «Sin profesional»')
const tv = s.turnos.find(t => t.id === vieja)!
ok(!!tv && tv.esCita && tv.otId === ot && tv.descripcion === 'Traer el cargador' && tv.empleadoNombre === 'Raúl Técnico' && columnaDe(tv, s.pros) === SIN_PROFESIONAL,
  'la cita de antes se ve en «Sin profesional», con su OT, su nota y su empleado')
ok((s.jornadas[dia]?.get(SIN_PROFESIONAL)?.trabaja.length ?? 0) === 1, 'la columna tiene todo el horario de la agenda para cargar turnos')

// Un turno con solo un título y sin servicio (como las citas de antes), de 45 minutos.
const nuevo = await crearTurno({ clienteId: cli, servicioIds: [], titulo: 'Retiro del equipo', empleadoId: null, inicio: `${dia}T15:00:00`, duracionMin: 45 })
const tn = (await cargarTurno(nuevo))!
ok(tn.titulo === 'Retiro del equipo' && tn.fin === `${dia}T15:45:00` && tn.empleadoId === null && tn.esCita, 'se carga un turno solo con título, sin servicio ni profesional (15:00 a 15:45)')
// Moverlo dentro de la misma columna no le cambia el empleado; la cita de antes conserva el suyo.
ok(empleadoAlSoltar(tv, SIN_PROFESIONAL, []) === tecnico, 'al mover la cita de antes dentro de «Sin profesional», sigue con su empleado')
await moverTurno(tn, { inicio: `${dia}T16:00:00`, empleadoId: empleadoAlSoltar(tn, SIN_PROFESIONAL, []) })
ok((await cargarTurno(nuevo))!.inicio === `${dia}T16:00:00`, 'y se puede mover (el cajero sigue gestionando)')

// El aviso para empezar se cierra y no vuelve.
ok(!(await avisoEmpezarCerrado()), 'el aviso para empezar se muestra')
await cerrarAvisoEmpezar()
ok(await avisoEmpezarCerrado(), 'cerrado, no vuelve a aparecer')

// Alguien pasa a atender turnos: aparece su columna y "Sin profesional" queda mientras tenga turnos.
const lucia = await id(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en, atiende_turnos) VALUES ('Lucía Fernández', 1, 'x', 1, ?, ?, 1)`, [ya, ya])
ok(!(await gestionaAgenda()), 'con profesionales vuelve la regla del 39b: el cajero sin «Gestionar la agenda» no gestiona')
await useAgendaTurnos.getState().iniciar()
s = useAgendaTurnos.getState()
ok(s.columnas.map(c => c.id).join() === `${lucia},${SIN_PROFESIONAL}`, 'aparece la columna de Lucía y queda «Sin profesional» (tiene turnos ese día)')
useAgendaTurnos.setState({ fecha: new Date(hoy.getTime() + 7 * 86400000) })
await useAgendaTurnos.getState().recargar()
ok(useAgendaTurnos.getState().columnas.map(c => c.id).join() === String(lucia), 'un día sin turnos sin profesional, solo está la columna de Lucía')

db.cerrar()
console.log('✓ Agenda sin profesionales: todo bien')
