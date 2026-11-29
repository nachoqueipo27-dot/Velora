// Agenda de turnos (39b): servicios, profesionales, huecos, sobreturnos, recursos, señas, cobro
// en el POS, cancelaciones, citas de antes, comercio sin profesionales y multi-local.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { usePermisosStore } from '../../src/lib/permisos'
import { useSessionStore } from '../../src/store/sessionStore'
import { usePosStore } from '../../src/store/posStore'
import { guardarServicio, listarServicios, montoSena } from '../../src/lib/agenda/servicios'
import { crearBloqueo, guardarProfesional, guardarRecurso, hayProfesionales, jornadas, listarBloqueos, listarProfesionales, listarRecursosAgenda } from '../../src/lib/agenda/profesionales'
import { cambiarEstado, cargarTurno, cargarTurnos, conflictosDe, contextoDelDia, crearTurno, local, moverTurno, planDe } from '../../src/lib/agenda/turnos'
import { primerosHuecos, puedenHacer } from '../../src/lib/agenda/huecos'
import { cancelarTurno, crearSena, marcarNoVino, pagarSena } from '../../src/lib/agenda/senas'
import { comisionesDelPeriodo } from '../../src/lib/agenda/comisiones'
import { nivelesDeFabrica } from '../../src/lib/autorizacion'
import { saldoDeCliente } from '../../src/lib/saldoClientes'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const $ = (c: number) => (c / 100).toLocaleString('es-AR')

const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
const todos = Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar']))
usePermisosStore.setState({ niveles: todos as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })
const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)
const ahoraIso = new Date().toISOString()

// ── 10 (antes de cargar nada). Un comercio sin profesionales ve la agenda igual que hoy ──
ok(!(await hayProfesionales()), 'sin profesionales: la agenda se ve como siempre (citas, sin columnas)')

// ── 9. Las citas viejas (de antes de la migración) siguen bien, con su OT ──
const cliente = await id(`INSERT INTO clientes (nombre, telefono, email, direccion, categoria, notas, creado_en, actualizado_en) VALUES ('Romina Sosa', '1152454256', '', '', 'General', '', ?, ?)`, [ahoraIso, ahoraIso])
const ot = await id(`INSERT INTO ordenes_trabajo (numero, cliente_id, descripcion, estado, creado_en, actualizado_en) VALUES (7, ?, 'Notebook', 'abierta', ?, ?)`, [cliente, ahoraIso, ahoraIso]).catch(() => 0)
await db.execute(`INSERT INTO citas (titulo, cliente_id, ot_id, fecha_inicio, fecha_fin, descripcion, color, creado_por, creado_en, actualizado_en)
  VALUES ('Retiro de notebook', ?, ?, '2026-11-20T10:00:00', '2026-11-20T10:30:00', 'Trae el cargador', '#4A7FA5', 'Lucía', ?, ?)`, [cliente, ot || null, ahoraIso, ahoraIso])
const vieja = (await cargarTurnos('2026-11-20', '2026-11-20'))[0]
ok(!!vieja && vieja.esCita && vieja.estado === 'reservado' && vieja.titulo === 'Retiro de notebook' && vieja.servicios.length === 0, 'la cita de antes es un turno sin servicio, con su título y descripción')
ok(!ot || vieja.otId === ot, 'la cita vinculada a una OT sigue vinculada')

// ── 1. Servicios y profesionales ──
const tintura = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, unidad_medida, creado_en, actualizado_en) VALUES ('Tintura 6.1', 'simple', 0, 0, 500, 0, 'mililitro', ?, ?)`, [ahoraIso, ahoraIso]).catch(async () =>
  id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES ('Tintura 6.1', 'simple', 0, 0, 500, 0, ?, ?)`, [ahoraIso, ahoraIso]))
await guardarRecurso({ nombre: 'Equipo láser', tipo: 'Equipo', local: null, activo: true })
const laser = (await listarRecursosAgenda())[0].id
const base = { categoriaId: null, activo: true, color: 'azul', recursoId: null, recursoDesdeMin: null, recursoMin: null, senaTipo: 'no' as const, senaValor: 0, partes: [], insumos: [], profesionales: [] }
const corte = await guardarServicio({ ...base, nombre: 'Corte', precio: 1200000, duracionMin: 30, preparacionMin: 0 })
const color = await guardarServicio({ ...base, nombre: 'Color', precio: 2600000, duracionMin: 90, preparacionMin: 10, color: 'terracota', senaTipo: 'pct', senaValor: 30, insumos: [{ productoId: tintura, cantidad: 60 }] })
const combo = await guardarServicio({ ...base, nombre: 'Corte + color', precio: 3400000, duracionMin: null, preparacionMin: 10, partes: [color, corte] })
const depi = await guardarServicio({ ...base, nombre: 'Depilación láser', precio: 3000000, duracionMin: 60, preparacionMin: 0, recursoId: laser })
const servicios = await listarServicios()
const sCombo = servicios.find(s => s.id === combo)!
ok(servicios.length === 4 && sCombo.duracion === 120, `3 servicios (corte 30 min, color 90 + 10 de limpieza, «Corte + color» suma ${sCombo.duracion} min) y la depilación`)
ok(!(await db.select<any[]>(`SELECT 1 FROM productos WHERE tipo = 'servicio' AND (stock_minimo > 0)`)).length, 'los servicios no llevan stock ni alertas')

const rolId = (await db.select<{ id: number }[]>('SELECT id FROM roles ORDER BY id LIMIT 1'))[0]?.id ?? 1
const emp = async (nombre: string) => id(`INSERT INTO empleados (nombre, rol_id, password, activo, tipo_horario, creado_en, actualizado_en) VALUES (?, ?, 'x', 1, 'fijo', ?, ?)`, [nombre, rolId, ahoraIso, ahoraIso])
const lucia = await emp('Lucía Fernández'), martin = await emp('Martín Ruiz'), sofia = await emp('Sofía Herrera')
for (let d = 1; d <= 6; d++) {
  await db.execute(`INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable) VALUES (?, ?, '09:00', '19:00', 1)`, [lucia, d])
  await db.execute(`INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable) VALUES (?, ?, '14:00', '20:00', 1)`, [martin, d])
  await db.execute(`INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable) VALUES (?, ?, '10:00', '18:00', 1)`, [sofia, d])
}
const descansos = [1, 2, 3, 4, 5, 6].map(d => ({ diaSemana: d, desde: '13:00', hasta: '14:00' }))
await guardarProfesional(lucia, 'Lucía', { atiende: true, color: 'terracota', orden: 1, comisionPct: 40, locales: null, descansos,
  servicios: [{ servicioId: corte, comisionTipo: 'general', comisionValor: 0 }, { servicioId: color, comisionTipo: 'pct', comisionValor: 50 }, { servicioId: combo, comisionTipo: 'general', comisionValor: 0 }] })
await guardarProfesional(martin, 'Martín', { atiende: true, color: 'azul', orden: 2, comisionPct: 30, locales: null, descansos: [],
  servicios: [{ servicioId: corte, comisionTipo: 'fijo', comisionValor: 300000 }] })
await guardarProfesional(sofia, 'Sofía', { atiende: true, color: 'verde', orden: 3, comisionPct: 35, locales: null, descansos: [], servicios: [{ servicioId: depi, comisionTipo: 'general', comisionValor: 0 }] })
const pros = await listarProfesionales()
ok(pros.length === 3 && await hayProfesionales(), '2 profesionales con horarios distintos (Lucía 9 a 19 con descanso, Martín 14 a 20) y Sofía con el láser')

// ── 2. Primeros huecos para color con "Cualquiera" ──
// Un martes que viene: Lucía tiene un turno de 9:00 a 10:30.
const martes = new Date(); martes.setDate(martes.getDate() + ((9 - martes.getDay()) % 7 || 7)); martes.setHours(0, 0, 0, 0)
const fm = local(martes).slice(0, 10)
const t0 = await crearTurno({ clienteId: cliente, servicioIds: [color], empleadoId: lucia, inicio: `${fm}T09:00:00` })
const planColor = planDe(servicios.filter(s => s.id === color))
const candidatos = puedenHacer(pros, [color])
ok(candidatos.length === 1 && candidatos[0].id === lucia && !candidatos.some(p => p.id === martin), 'para color solo puede Lucía: Martín aparece deshabilitado («no hace color»)')
const huecos = await primerosHuecos({ plan: planColor, pros: candidatos, desde: martes, cantidad: 5, dias: 1, franja: 15 })
const hs = huecos.map(h => h.inicio.slice(11, 16))
ok(hs[0] === '10:40', `el primero respeta la limpieza: 9:00 + 90 min + 10 de limpieza → ${hs[0]}`)
void t0
// Con 5 por día (no solo el primero de cada uno), los del martes: ninguno pisa el descanso de 13 a 14.
const todosMartes: string[] = []
for (let m = 10 * 60 + 40; m <= 19 * 60; m += 15) {
  const ini = `${fm}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`
  const ctx = await contextoDelDia(fm, [lucia])
  if (!conflictosDe({ inicio: ini, duracionMin: 90, preparacionMin: 10, empleadoId: lucia, recursoId: null, recurso: null }, ctx.turnos, ctx.jornadas.get(lucia)).length) todosMartes.push(ini.slice(11, 16))
}
ok(!todosMartes.some(h => h > '11:30' && h < '14:00') && todosMartes.some(h => h >= '14:00') && !todosMartes.some(h => h > '17:30'),
  `el color (90 min) no se da si pisa el descanso de 13 a 14 ni pasa las 19: ${todosMartes.slice(0, 4).join(', ')}…`)

// ── 3. Arrastrar un turno sobre otro pide sobreturno con autorización ──
const t1 = await crearTurno({ clienteId: cliente, servicioIds: [corte], empleadoId: martin, inicio: `${fm}T15:00:00` })
const t2 = await crearTurno({ clienteId: cliente, servicioIds: [corte], empleadoId: martin, inicio: `${fm}T16:00:00` })
const ctx3 = await contextoDelDia(fm, [martin])
const tt2 = (await cargarTurno(t2))!
const choque = conflictosDe({ inicio: `${fm}T15:15:00`, duracionMin: 30, preparacionMin: 0, empleadoId: martin, recursoId: null, recurso: null, excluir: t2 }, ctx3.turnos, ctx3.jornadas.get(martin))
ok(choque.length === 1 && choque[0].tipo === 'turno', `llevar el de las 16 a las 15:15 choca: «${choque[0]?.texto}»`)
ok(nivelesDeFabrica({ nombre: 'Cajero', esAdmin: false }).sobreturno === 'autorizacion' && nivelesDeFabrica({ nombre: 'Encargado', esAdmin: false }).sobreturno === 'puede',
  'el sobreturno pide autorización (cajero) con el diálogo de siempre; el encargado puede')
await moverTurno(tt2, { inicio: `${fm}T15:15:00`, empleadoId: martin, sobreturno: true })
ok((await cargarTurno(t2))!.sobreturno && (await cargarTurno(t2))!.inicio === `${fm}T15:15:00`, 'confirmado como sobreturno: queda marcado')
const fuera = conflictosDe({ inicio: `${fm}T10:00:00`, duracionMin: 30, preparacionMin: 0, empleadoId: martin, recursoId: null, recurso: null }, ctx3.turnos, ctx3.jornadas.get(martin))
ok(fuera.some(c => c.tipo === 'horario'), 'fuera del horario de Martín (entra a las 14) también se marca')
ok(nivelesDeFabrica({ nombre: 'Cajero', esAdmin: false }).gestionar_agenda === 'no_puede', '«Gestionar la agenda»: de fábrica solo encargado y dueño')
void t1

// ── 4. El recurso "Equipo láser" no se puede superponer ──
const planDepi = planDe(servicios.filter(s => s.id === depi))
await crearTurno({ clienteId: cliente, servicioIds: [depi], empleadoId: sofia, inicio: `${fm}T14:30:00` })
await db.execute(`INSERT INTO empleados (nombre, rol_id, password, activo, tipo_horario, creado_en, actualizado_en, atiende_turnos) VALUES ('Vale', ?, 'x', 1, 'fijo', ?, ?, 1)`, [rolId, ahoraIso, ahoraIso])
const vale = (await db.select<{ id: number }[]>(`SELECT id FROM empleados WHERE nombre = 'Vale'`))[0].id
const ctx4 = await contextoDelDia(fm, [vale])
const pisaLaser = conflictosDe({ inicio: `${fm}T15:00:00`, duracionMin: 60, preparacionMin: 0, empleadoId: vale, recursoId: laser, recurso: planDepi.recurso }, ctx4.turnos, undefined)
ok(pisaLaser.some(c => c.tipo === 'recurso'), `otra profesional a las 15:00 con el láser: «${pisaLaser.find(c => c.tipo === 'recurso')?.texto}»`)
ok(!conflictosDe({ inicio: `${fm}T15:30:00`, duracionMin: 60, preparacionMin: 0, empleadoId: vale, recursoId: laser, recurso: planDepi.recurso }, ctx4.turnos, undefined).some(c => c.tipo === 'recurso'), 'a las 15:30 (cuando se libera) sí se puede')

// ── 5. Seña de cada tipo ──
const efectivoId = (await db.select<{ id: number }[]>(`SELECT id FROM cuentas WHERE tipo = 'efectivo' LIMIT 1`))[0]?.id
const mpCuenta = (await db.select<{ id: number }[]>(`SELECT id FROM cuentas WHERE tipo = 'mercadopago' AND activa = 1 ORDER BY orden, id LIMIT 1`))[0]?.id ?? 0
const tSena = async (hora: string, forma: 'efectivo' | 'transferencia' | 'qr' | 'link' | 'tarjeta', mp?: any, referencia?: string) => {
  const tid = await crearTurno({ clienteId: cliente, servicioIds: [color], empleadoId: lucia, inicio: `${fm}T${hora}:00` })
  const t = (await cargarTurno(tid))!
  const sid = await crearSena(t, montoSena('pct', 30, t.precio), forma)
  await pagarSena(sid, t, { forma, mp, referencia })
  return { t: (await cargarTurno(tid))!, sid }
}
const movDe = async (sid: number) => (await db.select<any[]>(
  `SELECT m.categoria, m.cuenta_id, m.monto, m.comision, c.forma_pago FROM senas_turno s JOIN cobros_caja c ON c.id = s.cobro_caja_id JOIN movimientos_fin m ON m.origen = 'cobro' AND m.origen_id = c.id WHERE s.id = ?`, [sid]))[0]
const e1 = await tSena('15:00', 'efectivo')
const m1 = await movDe(e1.sid)
ok(e1.t.sena?.estado === 'pagada' && m1?.categoria === 'Señas' && m1.cuenta_id === efectivoId && m1.monto === 780000, `en efectivo: entra a la caja (${$(m1?.monto)}) y va a «Señas» de la caja`)
const e2 = await tSena('16:40', 'transferencia', { paymentId: '111', verificado: true, comision: 0 })
const m2 = await movDe(e2.sid)
ok(m2?.categoria === 'Señas' && m2.forma_pago === 'transferencia' && (!mpCuenta || m2.cuenta_id === mpCuenta), 'por transferencia verificada: «Señas» en la cuenta de Mercado Pago')
const e3 = await tSena('17:15', 'qr', { orderId: 'ORD-1', verificado: true, comision: 4836 })
const m3 = await movDe(e3.sid)
ok(m3?.forma_pago === 'qr' && m3.comision === 4836, 'con QR (simulado): la comisión real de Mercado Pago, como en los cobros')
const e4 = await tSena('10:40', 'link', { paymentId: '222', verificado: true, comision: 5200 })
ok(e4.t.sena?.forma === 'link' && (await movDe(e4.sid))?.forma_pago === 'qr', 'con link (pago simulado): entra como Mercado Pago, con su comisión')
const e5 = await tSena('18:00', 'tarjeta', null, '004213')
ok(e5.t.sena?.referencia === '004213', 'con tarjeta: queda el número de cupón')
let doble = false
try { await pagarSena(e1.sid, e1.t, { forma: 'efectivo' }) } catch { doble = true }
ok(doble, 'una seña pagada no se puede registrar dos veces')

// ── 6. Turno con seña de $ 10.200 → Llegó → Cobrar ──
const hoy = local(new Date()).slice(0, 10)
const t6id = await crearTurno({ clienteId: cliente, servicioIds: [combo], empleadoId: lucia, inicio: `${hoy}T23:00:00` })
let t6 = (await cargarTurno(t6id))!
const s6 = await crearSena(t6, 1020000, 'efectivo')
await pagarSena(s6, t6, { forma: 'efectivo' })
t6 = (await cargarTurno(t6id))!
await cambiarEstado(t6, 'llego')
t6 = (await cargarTurno(t6id))!
ok(t6.estado === 'llego' && !!t6.llegadaEn, '«Llegó» guarda la hora de llegada')
const stockAntes = (await db.select<{ stock: number }[]>('SELECT stock FROM productos WHERE id = ?', [tintura]))[0].stock
await usePosStore.getState().cargarTurno(t6)
const pos = usePosStore.getState()
ok(pos.carrito.length === 1 && pos.calcularTotal() === 3400000 && pos.calcularSena() === 1020000 && pos.calcularACobrar() === 2380000,
  `el POS descuenta la seña: ${$(pos.calcularTotal())} − ${$(pos.calcularSena())} = ${$(pos.calcularACobrar())}`)
const venta = await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: 2380000 }] })
t6 = (await cargarTurno(t6id))!
const stockDespues = (await db.select<{ stock: number }[]>('SELECT stock FROM productos WHERE id = ?', [tintura]))[0].stock
const item = (await db.select<any[]>('SELECT empleado_id, comision FROM items_venta_pos WHERE venta_id = ?', [venta!.id]))[0]
const v = (await db.select<any[]>('SELECT sena_aplicada, total_final FROM ventas_pos WHERE id = ?', [venta!.id]))[0]
ok(t6.estado === 'cobrado' && t6.ventaPosId === venta!.id && t6.sena?.estado === 'aplicada' && v.sena_aplicada === 1020000, 'el turno queda Cobrado, con su venta y la seña aplicada')
ok(Math.abs(stockAntes - stockDespues - 60) < 0.001, `se descuentan los insumos del color (tintura 60 ml: ${stockAntes} → ${stockDespues})`)
ok(item.empleado_id === lucia && item.comision === 1360000, `se registra la comisión de Lucía (40 % general de ${$(3400000)} = ${$(item.comision)})`)
const mov6 = await db.select<any[]>(`SELECT m.monto FROM movimientos_fin m JOIN cobros_caja c ON c.id = m.origen_id AND m.origen = 'cobro' WHERE c.venta_pos_id = ?`, [venta!.id])
ok(mov6.length === 1 && mov6[0].monto === 2380000, 'en la caja entra solo el saldo (la seña ya estaba)')
const com = await comisionesDelPeriodo(hoy, hoy)
ok(com.some(c => c.empleadoId === lucia && c.comision === 1360000), 'aparece en «Comisiones del período» y en el reporte')

// ── 7. Cancelar con seña: devolverla, dejarla como saldo a favor y retenerla ──
const cajaAntes = (await db.select<{ s: number }[]>(`SELECT COALESCE(SUM(monto), 0) AS s FROM cobros_caja WHERE forma_pago = 'efectivo'`))[0].s
await cancelarTurno(e1.t, 'Avisó que no puede venir', 'devolver', 'efectivo')
const cajaDesp = (await db.select<{ s: number }[]>(`SELECT COALESCE(SUM(monto), 0) AS s FROM cobros_caja WHERE forma_pago = 'efectivo'`))[0].s
const c1 = (await cargarTurno(e1.t.id))!
ok(c1.estado === 'cancelado' && c1.sena?.estado === 'devuelta' && cajaAntes - cajaDesp === 780000, `devolverla en efectivo: sale de la caja (${$(cajaAntes - cajaDesp)}) y el turno queda cancelado con motivo`)
ok((await db.select<any[]>(`SELECT 1 FROM movimientos_fin WHERE categoria = 'Señas devueltas' AND tipo = 'egreso' AND monto = 780000`)).length === 1, 'en Finanzas queda como «Señas devueltas»')
const saldoAntes = await saldoDeCliente(cliente)
await cancelarTurno(e5.t, 'Se enfermó', 'saldo')
ok((await saldoDeCliente(cliente)) - saldoAntes === 780000 && (await cargarTurno(e5.t.id))!.sena?.estado === 'saldo', 'dejarla como saldo a favor del cliente')
await cancelarTurno(e3.t, 'Avisó tarde', 'retener')
ok((await cargarTurno(e3.t.id))!.sena?.estado === 'retenida', 'retenerla (queda cobrada)')
await marcarNoVino(e2.t)
ok((await cargarTurno(e2.t.id))!.estado === 'no_vino' && (await cargarTurno(e2.t.id))!.sena?.estado === 'retenida', 'si no vino, por defecto la seña se retiene')

// Bloqueos y jornadas: el bloqueo de Martín se ve como no disponible.
await crearBloqueo({ empleadoId: martin, recursoId: null, inicio: `${fm}T17:00:00`, fin: `${fm}T18:00:00`, motivo: 'Trámite' })
const js = await jornadas([martin], fm, await listarBloqueos(fm, fm), { desde: 8 * 60, hasta: 21 * 60 })
ok(js.get(martin)!.no.some(n => n.tipo === 'bloqueo' && n.texto === 'Trámite') && js.get(martin)!.no.some(n => n.tipo === 'fuera' && n.texto === 'Entra a las 14:00'), 'el bloqueo «Trámite» y «Entra a las 14:00» se ven rayados')

// ── 11. Multi-local: los turnos llegan a todas las PCs (39d); cada local ve los suyos ──
const A = db
const B = abrirBase(':memory:'); const C = abrirBase(':memory:')
for (const x of [B, C]) { ;(globalThis as any).__baseVelora = x; await prepararBase(x as any) }
const locales = `[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"}]`
const cajas = `[{"equipo":"caja-a","nro_caja":1,"local_id":"centro"},{"equipo":"caja-b","nro_caja":2,"local_id":"centro"},{"equipo":"caja-c","nro_caja":3,"local_id":"norte"}]`
for (const [x, e, l, n] of [[A, 'caja-a', 'centro', 1], [B, 'caja-b', 'centro', 2], [C, 'caja-c', 'norte', 3]] as const) {
  await x.execute(`UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, nro_caja = ?, inicializado = 1, cajas = ?, locales = ? WHERE id = 1`, [e, l, n, cajas, locales])
  await instalarDisparadores(x)
}
;(globalThis as any).__baseVelora = A
await A.execute(`UPDATE citas SET local_origen = 'centro'`)
await A.execute(`UPDATE cita_servicios SET local_origen = 'centro'`)
// Lo que A tiene, a B (Centro) y a C (Norte), como haría el servidor.
const viajar = async (destinos: (typeof db)[]) => {
  const salida = await A.select<{ tabla: string; id_local: number }[]>('SELECT tabla, id_local FROM _sync_salida ORDER BY id')
  const filas = []
  for (const s of salida) { const f = await serializar(A, s.tabla, s.id_local); if (f) filas.push({ ...f, equipo: 'caja-a', local_id: 'centro' }) }
  await A.execute('DELETE FROM _sync_salida')
  const r = []
  for (const d of destinos) r.push(await aplicarLote(d, null, filas, null))
  return r
}
for (const t of ['clientes', 'categorias', 'productos', 'roles', 'empleados', 'recursos_agenda', 'servicio_profesionales', 'horarios_fijos', 'agenda_descansos', 'citas', 'cita_servicios', 'ventas_pos', 'items_venta_pos', 'cobros_caja', 'senas_turno', 'movimientos_fin', 'cuentas']) {
  try { for (const r of await A.select<{ r: number }[]>(`SELECT rowid AS r FROM ${t}`)) await A.execute(`INSERT INTO _sync_salida (tabla, id_local, op) VALUES (?, ?, 'guardar')`, [t, r.r]) } catch { /* tabla sin sync */ }
}
await viajar([B, C])
// Un turno nuevo en A (Centro) con seña cobrada en A.
const tn = await crearTurno({ clienteId: cliente, servicioIds: [corte], empleadoId: martin, inicio: `${fm}T19:00:00` })
const tnT = (await cargarTurno(tn))!
const sn = await crearSena(tnT, 500000, 'efectivo')
await pagarSena(sn, tnT, { forma: 'efectivo' })
const [rB, rC] = await viajar([B, C])
;(globalThis as any).__baseVelora = B
const enB = await cargarTurnos(fm, fm)
const deA = enB.find(t => t.inicio === `${fm}T19:00:00`)
ok(rB.errores.length === 0 && !!deA && deA.servicios.length === 1, `el turno de A llega a B (mismo local) con su servicio (${enB.length} turnos ese día en B)`)
ok(deA?.sena?.estado === 'pagada' && deA.sena.monto === 500000, 'la seña cobrada en la caja A aparece pagada en la caja B')
;(globalThis as any).__baseVelora = C
const enC = await cargarTurnos(fm, fm, 'norte')
const todosEnC = await cargarTurnos(fm, fm)
ok(rC.errores.length === 0 && enC.length === 0 && todosEnC.some(t => t.inicio === `${fm}T19:00:00` && t.localOrigen === 'centro'),
  'el turno del Centro llega al Norte (39d), pero la agenda del Norte no lo muestra')
ok((await C.select<any[]>(`SELECT COUNT(*) AS n FROM cobros_caja WHERE monto = 500000`))[0].n === 1, 'pero el cobro de la seña sí llega (la plata la ve el dueño desde cualquier local)')
ok((await C.select<any[]>(`SELECT COUNT(*) AS n FROM _sync_pendientes_fk`))[0].n === 0, 'y en el Norte no queda nada esperando referencias')

db.cerrar(); B.cerrar(); C.cerrar()
console.log('✓ Agenda de turnos: todo bien')
