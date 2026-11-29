// 39d: arreglos de turnos y paquetes.
//  1. Los turnos viajan a todas las PCs; cada una ve los de su local (el dueño, o una PC de
//     "Casa", elige "Todos los locales"). Con 3 PCs simuladas: Centro, Norte y Casa.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { prepararMaster } from '../../src/db/master'
import { configurarSync, sincronizar } from '../../src/sync/motor'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { usePermisosStore } from '../../src/lib/permisos'
import { useSessionStore } from '../../src/store/sessionStore'
import { useAlcanceStore } from '../../src/lib/alcance'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { cargarTurnos, crearTurno, moverTurno, cargarTurno } from '../../src/lib/agenda/turnos'
import { localParaTurnoNuevo, localVisto } from '../../src/lib/agenda/localTurnos'
import { reporteTurnos } from '../../src/lib/agenda/reporteTurnos'
import { guardarPaquete, listarPaquetes, paquetesDeCliente, procesarVencimientos, sesionesPendientes } from '../../src/lib/agenda/paquetes'
import { usePosStore } from '../../src/store/posStore'
import { aplicarMigraciones } from '../../src/db/migraciones'
import { fotosDeCliente, leerFichaCliente } from '../../src/lib/clientes/fichaTurnos'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
type Base = ReturnType<typeof abrirBase>
const usar = (b: Base) => { ;(globalThis as any).__baseVelora = b }
const dueno = () => useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
const cajero = () => useAuthGlobalStore.setState({ usuario: { nombre: 'Caja Centro', dni: '2', rol: 'cajero', esAdminGeneral: false, empleadoId: null } as any })

const todos = Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar']))
usePermisosStore.setState({ niveles: todos as any, listo: true })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })
dueno()

const locales = '[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"},{"id":"casa","nombre":"Casa"}]'
const cajas = '[{"equipo":"caja-c","nro_caja":1,"local_id":"centro"},{"equipo":"caja-n","nro_caja":2,"local_id":"norte"},{"equipo":"caja-h","nro_caja":3,"local_id":"casa"}]'
const C = abrirBase(':memory:'), N = abrirBase(':memory:'), H = abrirBase(':memory:')
const pcs: [Base, string, string, number][] = [[C, 'caja-c', 'centro', 1], [N, 'caja-n', 'norte', 2], [H, 'caja-h', 'casa', 3]]
for (const [b, e, l, n] of pcs) {
  usar(b)
  await prepararBase(b as any)
  await b.execute(`UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, nro_caja = ?, inicializado = 1, cajas = ?, locales = ? WHERE id = 1`, [e, l, n, cajas, locales])
  await instalarDisparadores(b)
}
const equipoDe = (b: Base) => pcs.find(p => p[0] === b)!
/** Lo que anotó `origen` para subir, a las demás (como haría el servidor). */
async function viajar(origen: Base, destinos: Base[]) {
  const [, equipo, local] = equipoDe(origen)
  const salida = await origen.select<{ tabla: string; id_local: number }[]>('SELECT DISTINCT tabla, id_local FROM _sync_salida ORDER BY id')
  const filas = []
  for (const s of salida) { const f = await serializar(origen, s.tabla, s.id_local); if (f) filas.push({ ...f, equipo, local_id: local }) }
  await origen.execute('DELETE FROM _sync_salida')
  for (const d of destinos) {
    const r = await aplicarLote(d, null, filas, null)
    if (r.errores.length) { console.error(r.errores); process.exit(1) }
  }
}
const ya = new Date().toISOString()
const DIA = '2026-12-07' // lunes

// Lo compartido (catálogo, profesionales y un cliente), cargado en el Centro.
usar(C)
// Los roles de fábrica (se adoptan por nombre en las otras PCs).
await C.execute(`INSERT INTO _sync_salida (tabla, id_local, op) SELECT 'roles', rowid, 'guardar' FROM roles`)
const ins = async (sql: string, p: unknown[] = []) => Number((await C.execute(sql, p)).lastInsertId)
const ana = await ins(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en, atiende_turnos, locales_agenda) VALUES ('Ana Ruiz', 1, 'x', 1, ?, ?, 1, '["centro"]')`, [ya, ya])
const beto = await ins(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en, atiende_turnos, locales_agenda) VALUES ('Beto Paz', 1, 'x', 1, ?, ?, 1, '["norte"]')`, [ya, ya])
for (const e of [ana, beto]) for (let d = 1; d <= 6; d++) await C.execute(`INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable) VALUES (?, ?, '09:00', '13:00', 1)`, [e, d])
const corte = await ins(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en, duracion_min) VALUES ('Corte', 'servicio', 1000000, ?, ?, 60)`, [ya, ya])
for (const e of [ana, beto]) await C.execute('INSERT INTO servicio_profesionales (servicio_id, empleado_id) VALUES (?, ?)', [corte, e])
const pedro = await ins(`INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en) VALUES ('Pedro Gómez', '1155552222', 'General', ?, ?)`, [ya, ya])
await viajar(C, [N, H])
const idEn = async (b: Base, tabla: string, cond: string) => (await b.select<{ id: number }[]>(`SELECT id FROM ${tabla} WHERE ${cond}`))[0].id

// Un turno en el Centro (con Ana) y dos en el Norte (con Beto), cada uno dado en su local.
await crearTurno({ clienteId: pedro, servicioIds: [corte], empleadoId: ana, inicio: `${DIA}T09:00:00` })
await viajar(C, [N, H])
usar(N)
const pedroN = await idEn(N, 'clientes', "nombre = 'Pedro Gómez'"), corteN = await idEn(N, 'productos', "nombre = 'Corte'"), betoN = await idEn(N, 'empleados', "nombre = 'Beto Paz'")
const tNorte = await crearTurno({ clienteId: pedroN, servicioIds: [corteN], empleadoId: betoN, inicio: `${DIA}T10:00:00` })
await crearTurno({ clienteId: pedroN, servicioIds: [corteN], empleadoId: betoN, inicio: `${DIA}T11:00:00` })
ok((await cargarTurno(tNorte))!.localOrigen === 'norte', 'el turno dado en el Norte queda del Local Norte')
await viajar(N, [C, H])

// Casa (el dueño): con "Todos los locales" ve los 3; con el Norte, los 2 del Norte.
usar(H)
useAlcanceStore.getState().elegir('agenda', { tipo: 'todos' })
ok(await localVisto('agenda') === null, 'en Casa, el dueño elige «Todos los locales»')
const enCasa = await cargarTurnos(DIA, DIA, await localVisto('agenda'))
ok(enCasa.length === 3 && enCasa.some(t => t.inicio === `${DIA}T10:00:00` && t.localOrigen === 'norte'), `en Casa, con «Todos los locales», aparece el turno del Norte (${enCasa.length} turnos)`)
useAlcanceStore.getState().elegir('agenda', { tipo: 'local', localId: 'norte' })
ok((await cargarTurnos(DIA, DIA, await localVisto('agenda'))).length === 2, 'con el selector en «Local Norte», solo los 2 del Norte')
// Una PC de Casa con «Todos los locales» no sabe dónde va un turno nuevo: pide elegir.
useAlcanceStore.getState().elegir('agenda', { tipo: 'todos' })
let sinLocal = ''
try { await localParaTurnoNuevo() } catch (e) { sinLocal = e instanceof Error ? e.message : '' }
ok(sinLocal.includes('Elegí'), 'en Casa con «Todos los locales», un turno nuevo pide elegir el local')

// Centro (un cajero): ve solo los del Centro, aunque pida el Norte, y no puede dar ni mover turnos del Norte.
usar(C)
cajero()
useAlcanceStore.getState().elegir('agenda', { tipo: 'local', localId: 'norte' })
ok(await localVisto('agenda') === 'centro', 'un cajero del Centro pide el Norte y la consulta igual es del Centro')
const enCentro = await cargarTurnos(DIA, DIA, await localVisto('agenda'))
ok(enCentro.length === 1 && enCentro[0].inicio === `${DIA}T09:00:00`, 'en el Centro no aparece el turno del Norte (llegó, pero no se ve)')
let noCrea = ''
try { await crearTurno({ clienteId: pedro, servicioIds: [corte], empleadoId: ana, inicio: `${DIA}T12:00:00`, local: 'norte' }) } catch (e) { noCrea = e instanceof Error ? e.message : '' }
ok(noCrea === 'Solo podés dar turnos en tu local.', `un cajero del Centro no puede crear turnos en el Norte («${noCrea}»)`)
const tNorteEnC = (await cargarTurnos(DIA, DIA)).find(t => t.inicio === `${DIA}T10:00:00`)!
let noMueve = ''
try { await moverTurno(tNorteEnC, { inicio: `${DIA}T12:00:00`, empleadoId: tNorteEnC.empleadoId }) } catch (e) { noMueve = e instanceof Error ? e.message : '' }
ok(noMueve.startsWith('Este turno es de Local Norte'), `ni moverlo: «${noMueve}»`)
// El dueño sí, con el selector en el Norte.
dueno()
useAlcanceStore.getState().elegir('agenda', { tipo: 'local', localId: 'norte' })
ok(await localParaTurnoNuevo() === 'norte', 'el dueño con el selector en el Norte carga el turno en el Norte')

// Reporte de turnos con "Todos los locales": suma los dos.
usar(H)
const r = (local: string | null) => reporteTurnos({ desde: DIA, hasta: DIA, local }, new Date('2026-12-08T12:00:00'))
const [rt, rc, rn] = [await r(null), await r('centro'), await r('norte')]
ok(rc.kpis.agendados.valor === 1 && rn.kpis.agendados.valor === 2 && rt.kpis.agendados.valor === 3, `reporte: Centro 1 + Norte 2 = Todos 3 (${rc.kpis.agendados.valor} + ${rn.kpis.agendados.valor} = ${rt.kpis.agendados.valor})`)
// Ocupación: Centro 60 de 240 min (Ana) = 25 %; Norte 120 de 240 (Beto) = 50 %; Todos 180 de 480 = 38 %.
ok(rc.kpis.ocupacion.valor === 25 && rn.kpis.ocupacion.valor === 50 && rt.kpis.ocupacion.valor === 38, `ocupación: Centro 25 %, Norte 50 %, Todos 180 ÷ 480 = 38 % → ${rc.kpis.ocupacion.valor} / ${rn.kpis.ocupacion.valor} / ${rt.kpis.ocupacion.valor}`)

// Ficha del cliente: el historial de todos los locales, con el local en cada fila.
const pedroH = await idEn(H, 'clientes', "nombre = 'Pedro Gómez'")
const f = await leerFichaCliente(pedroH, new Date('2026-12-01T12:00:00'))
ok(f.historial.length === 3 && f.historial.filter(h => h.local === 'Local Norte').length === 2 && f.historial.filter(h => h.local === 'Local Centro').length === 1,
  'la ficha muestra los turnos de los dos locales, con el local en cada fila')

// Fotos: en el Centro se guarda una foto de Pedro; a Casa llega solo el registro.
usar(C)
const adj = await ins(`INSERT INTO adjuntos (entidad, entidad_id, ruta, nombre, tipo, creado_en, etiqueta) VALUES ('cliente', ?, 'adjuntos/clientes/1/fotos/a.jpg', 'a.jpg', 'imagen', ?, 'antes')`, [pedro, ya])
await C.execute(`INSERT INTO fotos_cliente (cliente_id, adjunto_id, etiqueta, creado_en, local_origen) VALUES (?, ?, 'antes', ?, 'centro')`, [pedro, adj, ya])
await viajar(C, [H])
usar(H)
const fotosH = await fotosDeCliente(pedroH)
ok((await H.select<any[]>('SELECT COUNT(*) AS n FROM adjuntos'))[0].n === 0 && fotosH.length === 1 && fotosH[0].guardadaEn === 'Local Centro' && fotosH[0].etiqueta === 'antes',
  'la foto no viaja: en Casa se ve «Foto guardada en Local Centro»')
usar(C)
const fotosC = await fotosDeCliente(pedro)
ok(fotosC.length === 1 && fotosC[0].guardadaEn === null && fotosC[0].ruta.endsWith('a.jpg'), 'en el Centro la foto está (con su archivo) y no se repite')

// Una caja del Centro que ya sincronizaba con 39c: los turnos del Norte no se habían aplicado.
// Después de actualizar (migración: rebajar = 'turnos') los vuelve a bajar una vez, solo esas tablas.
const X = abrirBase(':memory:'), M = abrirBase(':memory:')
usar(X)
await prepararBase(X as any)
;(globalThis as any).__baseMaster = M
await prepararMaster(M as any)
await X.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-x', local_id = 'centro', nro_caja = 4, inicializado = 1, cajas = ?, locales = ?, rebajar = 'turnos' WHERE id = 1`, [cajas, locales])
await instalarDisparadores(X)
const catalogo = []
for (const t of ['roles', 'empleados', 'horarios_fijos', 'productos', 'servicio_profesionales', 'clientes']) {
  for (const r of await C.select<{ r: number }[]>(`SELECT rowid AS r FROM ${t}`)) { const fl = await serializar(C, t, r.r); if (fl) catalogo.push({ ...fl, equipo: 'caja-c', local_id: 'centro' }) }
}
await aplicarLote(X, null, catalogo, null)
const delServidor = []
for (const t of ['citas', 'cita_servicios']) {
  for (const r of await N.select<{ r: number }[]>(`SELECT rowid AS r FROM ${t}`)) { const fl = await serializar(N, t, r.r); if (fl) delServidor.push({ ...fl, equipo: 'caja-n', local_id: 'norte' }) }
}
// Un cambio viejo de otra tabla que también viene del principio: no se vuelve a aplicar.
const pedroViejo = catalogo.find(fl => fl.tabla === 'clientes')!
delServidor.push({ ...pedroViejo, datos: { ...pedroViejo.datos, nombre: 'Pedro (viejo)' }, equipo: 'caja-n', local_id: 'norte' })
const pedidos: number[] = []
configurarSync({
  db: async () => X as any, master: async () => M as any,
  llamar: async (_f, cuerpo) => {
    const cursor = Number(cuerpo.cursor) || 0
    pedidos.push(cursor)
    return cursor === 0 && !(cuerpo.subir as unknown[])?.length && pedidos.length > 1
      ? { ok: true, filas: delServidor, cursor_nuevo: 99, hay_mas: false }
      : { ok: true, filas: [], cursor_nuevo: cursor, hay_mas: false }
  },
  backup: async () => true, alDesvincular: async () => {}, alCambiarPlan: async () => {},
})
await sincronizar()
const enX = await X.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM citas WHERE local_origen = 'norte'`)
ok(enX[0].n === 2 && (await X.select<any[]>(`SELECT rebajar FROM _sync_estado WHERE id = 1`))[0].rebajar === null,
  `al actualizar, la caja del Centro vuelve a bajar una vez los turnos del Norte (${enX[0].n}) y no lo vuelve a hacer`)
ok((await X.select<any[]>(`SELECT nombre FROM clientes`))[0].nombre === 'Pedro Gómez', 'lo demás que vuelve a llegar no se toca (solo las tablas de turnos)')
ok((await X.select<any[]>(`SELECT COUNT(*) AS n FROM cita_servicios`))[0].n === 3, 'con sus servicios')

console.log('Turnos de todos los locales: ok')

// ── 2. Vencimientos de paquetes sin duplicados ──────────────────────────────
// El Centro y el Norte tienen los mismos 3 paquetes vencidos (3 sesiones, usada 1). Los dos procesan
// el vencimiento sin conexión y después sincronizan: tiene que quedar una sola fila de cada cosa.
usar(C)
const nuevoPc = async (nombre: string, regla: string) => {
  const pid = await ins(`INSERT INTO paquetes_cliente (cliente_id, nombre, precio, sesiones, valor_sesion, forma_pago, regla_falta, al_vencer, comprado_en, vence_en, estado)
    VALUES (?, ?, 6000000, 3, 2000000, 'todo', 'descontar', ?, '2026-05-01T10:00:00', '2026-11-28', 'activo')`, [pedro, nombre, regla])
  await C.execute(`INSERT INTO paquetes_cliente_lineas (paquete_cliente_id, servicio_id, nombre, cantidad) VALUES (?, ?, 'Corte', 3)`, [pid, corte])
  await C.execute(`INSERT INTO paquetes_sesiones (paquete_cliente_id, servicio_id, fecha, valor, motivo, creado_en) VALUES (?, ?, '2026-06-01T10:00:00', 2000000, 'usada', ?)`, [pid, corte, ya])
  return pid
}
await nuevoPc('Vence perder', 'perder'); await nuevoPc('Vence saldo', 'saldo'); await nuevoPc('Vence extender', 'extender')
await viajar(C, [N])
const HOY = new Date('2026-11-29T12:00:00')
for (const b of [C, N]) { usar(b); await procesarVencimientos(HOY, true) }
await viajar(C, [N]); await viajar(N, [C])
for (const [b, nombre] of [[C, 'Centro'], [N, 'Norte']] as const) {
  const q = async (sql: string) => (await b.select<{ n: number }[]>(sql))[0].n
  const vencidas = await q(`SELECT COUNT(*) AS n FROM paquetes_sesiones s JOIN paquetes_cliente pc ON pc.id = s.paquete_cliente_id WHERE s.motivo = 'vencida' AND pc.nombre = 'Vence perder'`)
  const vencSaldo = await q(`SELECT COUNT(*) AS n FROM paquetes_sesiones s JOIN paquetes_cliente pc ON pc.id = s.paquete_cliente_id WHERE s.motivo = 'vencida' AND pc.nombre = 'Vence saldo'`)
  const saldos = await b.select<{ monto: number }[]>(`SELECT monto FROM saldo_clientes WHERE origen = 'paquete'`)
  const ext = (await b.select<{ vence_en: string; extendido: number; estado: string }[]>(`SELECT vence_en, extendido, estado FROM paquetes_cliente WHERE nombre = 'Vence extender'`))
  ok(vencidas === 2 && vencSaldo === 2, `${nombre}: las 2 sesiones vencidas de cada paquete quedan una sola vez (no 4) → ${vencidas} y ${vencSaldo}`)
  ok(saldos.length === 1 && saldos[0].monto === 4000000, `${nombre}: un solo saldo a favor de $ 40.000 (2 × $ 20.000) → ${saldos.length} fila`)
  ok(ext.length === 1 && ext[0].vence_en === '2026-12-28' && ext[0].extendido === 1 && ext[0].estado === 'activo', `${nombre}: la extensión de 1 mes, una sola vez (vence el 28/12)`)
}
// Vuelve a vencer el extendido en las dos PCs (ya sincronizadas): se pierde, también una sola vez.
for (const b of [C, N]) { usar(b); await procesarVencimientos(new Date('2027-01-05T12:00:00'), true) }
await viajar(C, [N]); await viajar(N, [C])
for (const b of [C, N]) {
  const n = (await b.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM paquetes_sesiones s JOIN paquetes_cliente pc ON pc.id = s.paquete_cliente_id WHERE s.motivo = 'vencida' AND pc.nombre = 'Vence extender'`))[0].n
  ok(n === 2, `vencido otra vez (ya extendido): 2 sesiones vencidas, sin duplicar → ${n}`)
}
console.log('Vencimientos sin duplicados: ok')

// ── 3. El paquete usa el precio que se pagó de verdad ───────────────────────
// Una PC sola: «Plan piel» (6 láser de $ 30.000 + 2 faciales de $ 22.000, 15 % → $ 190.400) vendido
// con un 10 % de descuento general: se cobra $ 171.360 y cada sesión vale 171.360 ÷ 8 = $ 21.420.
const P = abrirBase(':memory:')
usar(P)
await prepararBase(P as any)
const pid = async (sql: string, p: unknown[] = []) => Number((await P.execute(sql, p)).lastInsertId)
const lucia = await pid(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en, atiende_turnos, comision_pct) VALUES ('Lucía Fernández', 1, 'x', 1, ?, ?, 1, 40)`, [ya, ya])
const laser = await pid(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en, duracion_min) VALUES ('Depilación láser', 'servicio', 3000000, ?, ?, 60)`, [ya, ya])
const facial = await pid(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en, duracion_min) VALUES ('Limpieza facial', 'servicio', 2200000, ?, ?, 60)`, [ya, ya])
await P.execute('INSERT INTO servicio_profesionales (servicio_id, empleado_id) VALUES (?, ?), (?, ?)', [laser, lucia, facial, lucia])
const romina = await pid(`INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en) VALUES ('Romina Sosa', '1152454256', 'General', ?, ?)`, [ya, ya])
const plan = await guardarPaquete({ nombre: 'Plan piel', lineas: [{ servicioId: laser, cantidad: 6 }, { servicioId: facial, cantidad: 2 }], modoPrecio: 'pct', descuentoPct: 15, precioFijo: 0,
  formaPago: 'todo', venceMeses: 6, frecuenciaSemanas: 4, reglaFalta: 'descontar', compartible: false, alVencer: 'saldo', locales: null, activo: true })
const defPlan = (await listarPaquetes()).find(x => x.id === plan)!
const $p = (c: number) => (c / 100).toLocaleString('es-AR')
ok(defPlan.precio === 19040000, `el paquete vale $ ${$p(defPlan.precio)}`)
await usePosStore.getState().setCliente({ id: romina, nombre: 'Romina Sosa' })
await usePosStore.getState().agregarProducto(defPlan.productoId, 'paquete')
usePosStore.getState().setDescuentoGlobal(10, 'porcentaje')
ok(usePosStore.getState().calcularTotal() === 17136000, 'con el 10 % general se cobra $ 171.360')
await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: 17136000 }] })
const comprado = (await paquetesDeCliente(romina))[0]
ok(comprado.valorSesion === 2142000 && (await P.select<any[]>('SELECT precio FROM paquetes_cliente'))[0].precio === 17136000,
  `queda el precio cobrado ($ 171.360) y cada sesión vale 190.400 × 0,9 ÷ 8 = $ ${$p(comprado.valorSesion)}`)
// En el turno usa una sesión: la comisión del 40 % es sobre $ 21.420 = $ 8.568.
const tl = await pid(`INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, color, creado_por, creado_en, actualizado_en, estado, precio)
  VALUES ('Depilación láser', ?, ?, '2026-11-29T10:00:00', '2026-11-29T11:00:00', 'rosa', 'Lucía', ?, ?, 'en_atencion', 3000000)`, [romina, lucia, ya, ya])
await P.execute(`INSERT INTO cita_servicios (cita_id, servicio_id, empleado_id, nombre, duracion_min, precio) VALUES (?, ?, ?, 'Depilación láser', 60, 3000000)`, [tl, laser, lucia])
await usePosStore.getState().cargarTurno((await cargarTurno(tl))!)
ok(usePosStore.getState().carrito[0].sesion?.valorSesion === 2142000 && usePosStore.getState().calcularACobrar() === 0, 'en el turno usa la sesión de $ 21.420 y se cobra $ 0')
const vSes = await usePosStore.getState().confirmarVenta({ pagos: [] })
const itemSesion = (await P.select<any[]>('SELECT comision FROM items_venta_pos WHERE venta_id = ?', [vSes!.id]))[0]
ok(itemSesion.comision === 856800, `comisión del 40 % sobre $ 21.420 = $ ${$p(itemSesion.comision)}`)
const pendP = await sesionesPendientes()
ok(pendP.sesiones === 7 && pendP.monto === 7 * 2142000, `Finanzas: 7 sesiones pendientes × $ 21.420 = $ ${$p(pendP.monto)}`)

// Mitad y mitad con descuento: lo que queda a cuenta es la mitad de lo cobrado de verdad.
const abono = await guardarPaquete({ nombre: 'Abono facial', lineas: [{ servicioId: facial, cantidad: 4 }], modoPrecio: 'pct', descuentoPct: 0, precioFijo: 0,
  formaPago: 'mitad', venceMeses: 3, frecuenciaSemanas: 2, reglaFalta: 'descontar', compartible: false, alVencer: 'perder', locales: null, activo: true })
await usePosStore.getState().setCliente({ id: romina, nombre: 'Romina Sosa' })
await usePosStore.getState().agregarProducto((await listarPaquetes()).find(x => x.id === abono)!.productoId, 'paquete')
usePosStore.getState().setDescuentoGlobal(10, 'porcentaje')
const sM = usePosStore.getState()
// 88.000 × 0,9 = 79.200: 39.600 ahora y 39.600 a la cuenta corriente.
ok(sM.calcularTotal() === 7920000 && sM.calcularDiferido() === 3960000 && sM.calcularACobrar() === 3960000, 'mitad y mitad con 10 %: $ 79.200 → $ 39.600 ahora y $ 39.600 a cuenta')
const vM = await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: 3960000 }] })
const deudaM = (await P.select<any[]>(`SELECT monto FROM por_cobrar WHERE origen = 'venta' AND origen_id = ?`, [vM!.id]))[0]
ok(deudaM.monto === 3960000, 'la cuenta corriente queda con $ 39.600 (cobrado + a cuenta = $ 79.200)')

// Los paquetes ya vendidos: se recalculan solo los de una venta con descuento registrado.
const ventaVieja = async (descuento: number) => {
  const vid = await pid(`INSERT INTO ventas_pos (numero, subtotal, descuento, total_final, forma_pago, fecha, creado_en, cliente_id) VALUES (?, 19040000, ?, ?, 'efectivo', ?, ?, ?)`,
    [Math.floor(Math.random() * 1e6), descuento, 19040000 - descuento, ya, ya, romina])
  await P.execute(`INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal) VALUES (?, ?, 'paquete', 'Plan piel', 1, 19040000, 19040000)`, [vid, defPlan.productoId])
  await P.execute(`INSERT INTO paquetes_cliente (cliente_id, paquete_id, producto_id, nombre, precio, sesiones, valor_sesion, forma_pago, regla_falta, al_vencer, comprado_en, estado, venta_pos_id)
    VALUES (?, ?, ?, 'Plan piel viejo', 19040000, 8, 2380000, 'todo', 'descontar', 'perder', ?, 'activo', ?)`, [romina, plan, defPlan.productoId, ya, vid])
  return vid
}
const conDesc = await ventaVieja(1904000), sinDesc = await ventaVieja(0)
await P.execute(`DELETE FROM _migraciones WHERE id = '2026_12_paquetes_precio'`)
await aplicarMigraciones(P as any, false)
const viejo = async (vid: number) => (await P.select<any[]>('SELECT precio, valor_sesion FROM paquetes_cliente WHERE venta_pos_id = ?', [vid]))[0]
ok((await viejo(conDesc)).precio === 17136000 && (await viejo(conDesc)).valor_sesion === 2142000, 'el vendido con 10 % de descuento se recalcula: $ 171.360 y $ 21.420 por sesión')
ok((await viejo(sinDesc)).precio === 19040000 && (await viejo(sinDesc)).valor_sesion === 2380000, 'el vendido sin descuento queda como estaba')
const nota = (await P.select<any[]>(`SELECT detalle FROM historial_actividad WHERE accion = 'Recalculó el precio de los paquetes vendidos con descuento'`))[0]?.detalle ?? ''
// Los dos vendidos por el POS con descuento ya tienen el precio cobrado: recalcularlos da lo mismo.
ok(nota.includes('recalculados (vendidos en una venta con descuento): 3 de 4') && (await P.select<any[]>(`SELECT precio FROM paquetes_cliente WHERE nombre = 'Plan piel'`))[0].precio === 17136000,
  `queda anotado cuántos fueron: «${nota}»`)
console.log('Precio cobrado de los paquetes: ok')
