// Agenda de turnos 39c: ficha del cliente (números, etiquetas, nota técnica, fotos), avisos nuevos,
// paquetes de sesiones, reporte de turnos y multi-local.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { usePermisosStore } from '../../src/lib/permisos'
import { useSessionStore } from '../../src/store/sessionStore'
import { ESQUEMA } from '../../src/sync/esquema'
import { calcularNumeros, etiquetasDe, guardarFichaTecnica, guardarNotaTecnica, historialFichaTecnica, leerFichaCliente, notaParaPrecargar, faltaConsentimiento, diasAlCumple } from '../../src/lib/clientes/fichaTurnos'
import { nivelesDeFabrica } from '../../src/lib/autorizacion'
import { usePosStore } from '../../src/store/posStore'
import { aplicarFaltaPaquete, guardarPaquete, listarPaquetes, paquetesDeCliente, procesarVencimientos, sesionesPendientes } from '../../src/lib/agenda/paquetes'
import { datosDe } from '../../src/modules/inventario/paquetes/ModalPaquete'
import { cargarTurno } from '../../src/lib/agenda/turnos'
import { saldoDeCliente } from '../../src/lib/saldoClientes'
import { useNegocioStore, DATOS_NEGOCIO_VACIOS } from '../../src/store/negocioStore'
import { guardarConfigAvisos, leerConfigAvisos } from '../../src/lib/whatsapp/plantillas'
import { calcularPendientes } from '../../src/lib/whatsapp/bandeja'
import { textoMensaje, textoParaEnviar } from '../../src/lib/whatsapp/mensajes'
import { registrarAviso } from '../../src/lib/whatsapp/registro'
import { reporteTurnos } from '../../src/lib/agenda/reporteTurnos'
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
const ya = new Date().toISOString()
// "Hoy" fijo para que los números se puedan calcular a mano.
const HOY = new Date('2026-11-29T12:00:00')

// ── 1. Ficha: 6 turnos (uno No vino, uno cancelado) y 2 compras sueltas ─────
const lucia = await id(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en, atiende_turnos) VALUES ('Lucía Fernández', 1, 'x', 1, ?, ?, 1)`, [ya, ya])
const romina = await id(`INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en, fecha_nacimiento) VALUES ('Romina Sosa', '1152454256', 'General', '2025-03-10T10:00:00Z', ?, '1990-12-03')`, [ya])
const turno = (inicio: string, estado: string) => id(`INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, color, creado_por, creado_en, actualizado_en, estado, precio)
  VALUES ('Color', ?, ?, ?, ?, 'terracota', 'Lucía', ?, ?, ?, 0)`, [romina, lucia, inicio, inicio.replace('T10', 'T11').replace('T15', 'T16'), ya, ya, estado])
const venta = async (fecha: string, total: number, citaId: number | null, nombre: string) => {
  const v = await id(`INSERT INTO ventas_pos (numero, subtotal, total_final, forma_pago, fecha, creado_en, cliente_id, cita_id) VALUES (?, ?, ?, 'efectivo', ?, ?, ?, ?)`,
    [Math.floor(Math.random() * 1e6), total, total, fecha, fecha, romina, citaId])
  await db.execute(`INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal) VALUES (?, 0, 'servicio', ?, 1, ?, ?)`, [v, nombre, total, total])
  if (citaId) await db.execute('UPDATE citas SET venta_pos_id = ? WHERE id = ?', [v, citaId])
  return v
}
const t1 = await turno('2026-08-01T10:00:00', 'cobrado'); await venta('2026-08-01T11:00:00', 3000000, t1, 'Color')
const t2 = await turno('2026-09-05T10:00:00', 'cobrado'); await venta('2026-09-05T11:00:00', 2600000, t2, 'Color')
await turno('2026-10-03T15:00:00', 'no_vino')
await turno('2026-10-10T15:00:00', 'cancelado')
const t5 = await turno('2026-11-07T15:00:00', 'cobrado'); await venta('2026-11-07T16:00:00', 3400000, t5, 'Color + corte')
await turno('2026-12-12T15:00:00', 'reservado')
await venta('2026-09-20T12:00:00', 980000, null, 'Shampoo matizador')
await venta('2026-11-07T16:30:00', 500000, null, 'Acondicionador') // el mismo día del turno: no suma otra visita
const f = await leerFichaCliente(romina, HOY)
const n = f.numeros
// A mano: días con visita = 01/08, 05/09, 20/09 y 07/11 → 4 visitas.
ok(n.visitas === 4, `visitas: 4 días distintos (3 turnos a los que fue + 1 compra suelta; la otra compra fue el día de un turno) → ${n.visitas}`)
// Gastó: 30.000 + 26.000 + 34.000 + 9.800 + 5.000 = 104.800. Ticket: 104.800 ÷ 4 = 26.200.
ok(n.gastado === 10480000 && n.ticketPromedio === 2620000, `gastó $ 104.800 y ticket promedio $ 26.200 → $ ${$(n.gastado)} / $ ${$(n.ticketPromedio)}`)
// Cada cuánto: del 01/08 al 07/11 son 98 días en 3 intervalos → 33 días.
ok(n.cadaDias === 33, `viene cada 33 días (98 días ÷ 3) → ${n.cadaDias}`)
ok(n.ultimaVisita === '2026-11-07', 'última visita: 07/11/2026')
// Faltas: de los turnos que ya pasaron sin los cancelados (4) faltó a 1; canceló 1.
ok(n.faltas === 1 && n.turnosPasados === 4 && n.cancelados === 1, `faltó 1 de 4 y canceló 1 → ${n.faltas} de ${n.turnosPasados}, ${n.cancelados}`)
ok(f.etiquetas.includes('frecuente') && f.etiquetas.includes('cumple') && !f.etiquetas.includes('nuevo') && !f.etiquetas.includes('riesgo'),
  `etiquetas: frecuente (4 visitas en 6 meses) y cumpleaños cerca (3/12, en 4 días) → ${f.etiquetas.join(', ')}`)
ok(diasAlCumple('1990-12-03', HOY) === 4, 'el cumpleaños cae en 4 días')
ok(f.preferido.profesional === 'Lucía', `prefiere a Lucía → ${f.preferido.profesional}`)
ok(f.proximo?.inicio === '2026-12-12T15:00:00', 'el próximo turno es el del 12/12')
ok(f.historial.filter(h => h.tipo === 'falta').length === 1 && f.historial.filter(h => h.tipo === 'cancelado').length === 1 && f.historial.filter(h => h.estado === 'Compra').length === 2,
  'historial unificado: 1 falta, 1 cancelación y las 2 compras sueltas')
// Etiquetas sueltas: nuevo (1 visita) y en riesgo (sin volver hace más del doble de lo que tarda).
const uno = calcularNumeros([], [{ id: 1, numero: 1, fecha: '2026-11-01T10:00:00', total: 100, citaId: null, productos: [], formaPago: 'efectivo' }], HOY)
ok(etiquetasDe(uno, ['2026-11-01'], null, HOY).join() === 'nuevo', 'un cliente con 1 visita es «nuevo»')
const viejo = calcularNumeros([], ['2026-03-01', '2026-03-15', '2026-03-29'].map((d, i) => ({ id: i, numero: i, fecha: `${d}T10:00:00`, total: 100, citaId: null, productos: [], formaPago: 'efectivo' })), HOY)
ok(etiquetasDe(viejo, ['2026-03-01', '2026-03-15', '2026-03-29'], null, HOY).includes('riesgo'), 'viene cada 14 días y no vuelve hace 8 meses: «en riesgo»')

// Nota técnica del turno y ficha técnica con historial.
await guardarFichaTecnica(romina, { formula: '6.1 + 7.1 (1:1) · 20 vol · 35 min', tipo: 'Fino', tenerEnCuenta: 'Cuero cabelludo sensible', leGusta: 'Capas largas' })
await guardarFichaTecnica(romina, { formula: '6.1 + 7.1 (1:1) · 20 vol · 30 min', tipo: 'Fino', tenerEnCuenta: 'Cuero cabelludo sensible', leGusta: 'Capas largas' })
ok((await guardarFichaTecnica(romina, { formula: '6.1 + 7.1 (1:1) · 20 vol · 30 min', tipo: 'Fino', tenerEnCuenta: 'Cuero cabelludo sensible', leGusta: 'Capas largas' })) === false, 'sin cambios no se guarda otra versión')
const hist = await historialFichaTecnica(romina)
ok(hist.length === 2 && hist[0].formula.endsWith('30 min') && hist[0].por === 'Ignacio', 'la ficha técnica guarda cada cambio con quién y cuándo (2 versiones)')
ok((await notaParaPrecargar(romina, t5)) === hist[0].formula, 'sin notas anteriores, la nota técnica se precarga con la fórmula de la ficha')
await guardarNotaTecnica(t5, '6.1 + 7.1, 30 min. Quiere más claro.')
ok((await db.select<any[]>('SELECT nota_tecnica FROM citas WHERE id = ?', [t5]))[0].nota_tecnica === '6.1 + 7.1, 30 min. Quiere más claro.', 'la nota técnica queda guardada en el turno')
ok((await notaParaPrecargar(romina, t2)).startsWith('6.1 + 7.1, 30 min'), 'el próximo turno precarga la última nota técnica')

// Consentimiento: un servicio que lo pide avisa si el cliente no tiene uno.
const laser = await id(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en, duracion_min, requiere_consentimiento) VALUES ('Depilación láser', 'servicio', 3000000, ?, ?, 60, 1)`, [ya, ya])
ok((await faltaConsentimiento(romina, [laser])).join() === 'Depilación láser', 'el láser pide consentimiento y Romina no tiene: avisa')
await db.execute(`INSERT INTO consentimientos (cliente_id, fecha, creado_por, creado_en) VALUES (?, '2026-09-02', 'Lucía', ?)`, [romina, ya])
ok((await faltaConsentimiento(romina, [laser])).length === 0, 'con el consentimiento cargado ya no avisa')

// Permiso "Ver fichas y fotos": de fábrica el encargado y el técnico sí; el cajero no.
ok(nivelesDeFabrica({ nombre: 'Encargado', esAdmin: false }).ver_fichas === 'puede' && nivelesDeFabrica({ nombre: 'Técnico', esAdmin: false }).ver_fichas === 'puede'
  && nivelesDeFabrica({ nombre: 'Cajero', esAdmin: false }).ver_fichas === 'no_puede', 'ver fichas y fotos: encargado y técnico de fábrica, cajero no')

// 2. Fotos: viven en adjuntos (solo en esta PC, entran en el backup con la carpeta adjuntos/).
ok(ESQUEMA.adjuntos.alcance === 'local_solo', 'las fotos (adjuntos) no viajan a las otras PCs')
ok(ESQUEMA.fichas_tecnicas.alcance === 'licencia' && ESQUEMA.consentimientos.alcance === 'licencia', 'la ficha técnica y la fecha del consentimiento sí viajan')

console.log('Ficha del cliente: ok')

// ── 3 a 6. Paquetes de sesiones ─────────────────────────────────────────────
await db.execute('UPDATE empleados SET comision_pct = 40 WHERE id = ?', [lucia])
const facial = await id(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en, duracion_min) VALUES ('Limpieza facial', 'servicio', 2200000, ?, ?, 60)`, [ya, ya])
await db.execute(`UPDATE productos SET precio = 3000000 WHERE id = ?`, [laser])
await db.execute('INSERT INTO servicio_profesionales (servicio_id, empleado_id, comision_tipo, comision_valor) VALUES (?, ?, ?, 0), (?, ?, ?, 0)', [laser, lucia, 'general', facial, lucia, 'general'])
const pq = await guardarPaquete({ nombre: 'Plan piel', lineas: [{ servicioId: laser, cantidad: 6 }, { servicioId: facial, cantidad: 2 }], modoPrecio: 'pct', descuentoPct: 15, precioFijo: 0,
  formaPago: 'todo', venceMeses: 6, frecuenciaSemanas: 4, reglaFalta: 'descontar', compartible: false, alVencer: 'perder', locales: null, activo: true })
const def = (await listarPaquetes()).find(p => p.id === pq)!
// A mano: suelto 6 × 30.000 + 2 × 22.000 = 224.000; con 15 %: 190.400; 8 sesiones → 23.800 cada una.
ok(def.suelto === 22400000 && def.precio === 19040000 && def.sesiones === 8 && def.valorSesion === 2380000,
  `paquete combinado: suelto $ ${$(def.suelto)}, con 15 % $ ${$(def.precio)}, 8 sesiones de $ ${$(def.valorSesion)}`)
const pos = usePosStore.getState()
await pos.setCliente({ id: romina, nombre: 'Romina Sosa' })
await pos.agregarProducto(def.productoId, 'paquete')
let sinCliente = ''
const v1 = await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: 19040000 }] })
const pcs = await paquetesDeCliente(romina)
ok(pcs.length === 1 && pcs[0].sesiones === 8 && pcs[0].lineas.map(l => `${l.nombre}:${l.cantidad}`).join() === 'Depilación láser:6,Limpieza facial:2' && pcs[0].venceEn !== null,
  'al venderlo se crean las sesiones del cliente (6 de láser y 2 de facial) con su vencimiento')
ok((await db.select<any[]>('SELECT COUNT(*) AS n FROM movimientos_stock WHERE producto_id = ?', [def.productoId]))[0].n === 0, 'el paquete no mueve stock')
// Sin cliente no se vende.
await usePosStore.getState().setCliente(null)
await usePosStore.getState().agregarProducto(def.productoId, 'paquete')
try { await usePosStore.getState().confirmarVenta() } catch (e) { sinCliente = e instanceof Error ? e.message : '' }
ok(sinCliente.includes('cliente'), 'sin cliente elegido no se vende un paquete (queda a su nombre)')
usePosStore.getState().limpiarCarrito()

// En el turno usa una sesión: el láser va a $ 0 y la comisión sale sobre el valor de la sesión.
const tl = await id(`INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, color, creado_por, creado_en, actualizado_en, estado, precio, local_origen)
  VALUES ('Depilación láser', ?, ?, '2026-11-29T23:00:00', '2026-11-29T23:59:00', 'rosa', 'Lucía', ?, ?, 'en_atencion', 3000000, NULL)`, [romina, lucia, ya, ya])
await db.execute(`INSERT INTO cita_servicios (cita_id, servicio_id, empleado_id, nombre, duracion_min, precio) VALUES (?, ?, ?, 'Depilación láser', 60, 3000000)`, [tl, laser, lucia])
await usePosStore.getState().cargarTurno((await cargarTurno(tl))!)
const it = usePosStore.getState().carrito[0]
ok(!!it.sesion?.usar && it.sesion.restan === 6 && usePosStore.getState().calcularACobrar() === 0, `«Usa una sesión de su paquete: le quedan 6» y el cobro es $ 0`)
const v2 = await usePosStore.getState().confirmarVenta({ pagos: [] })
const ses = await db.select<any[]>('SELECT * FROM paquetes_sesiones WHERE cita_id = ?', [tl])
const item = (await db.select<any[]>('SELECT subtotal, comision FROM items_venta_pos WHERE venta_id = ?', [v2!.id]))[0]
ok(ses.length === 1 && ses[0].motivo === 'usada' && ses[0].valor === 2380000, 'se registra la sesión usada, con su valor')
// 40 % de 23.800 = 9.520.
ok(item.subtotal === 0 && item.comision === 952000, `comisión sobre el valor por sesión: 40 % de $ 23.800 = $ ${$(item.comision)}`)
ok((await paquetesDeCliente(romina))[0].usadas === 1, 'le quedan 7 sesiones')
void v1

// 4. Mitad y mitad: la segunda mitad queda en la cuenta corriente.
const pm = await guardarPaquete({ nombre: 'Abono facial', lineas: [{ servicioId: facial, cantidad: 4 }], modoPrecio: 'pct', descuentoPct: 0, precioFijo: 0,
  formaPago: 'mitad', venceMeses: 3, frecuenciaSemanas: 2, reglaFalta: 'preguntar', compartible: false, alVencer: 'saldo', locales: null, activo: true })
const dm = (await listarPaquetes()).find(p => p.id === pm)!
await usePosStore.getState().setCliente({ id: romina, nombre: 'Romina Sosa' })
await usePosStore.getState().agregarProducto(dm.productoId, 'paquete')
const pm1 = usePosStore.getState()
ok(pm1.calcularTotal() === 8800000 && pm1.calcularDiferido() === 4400000 && pm1.calcularACobrar() === 4400000, `mitad y mitad: total $ 88.000, se cobra $ ${$(pm1.calcularACobrar())} y $ ${$(pm1.calcularDiferido())} a la cuenta corriente`)
const vm = await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: 4400000 }] })
const deuda = (await db.select<any[]>(`SELECT monto, estado, vencimiento FROM por_cobrar WHERE origen = 'venta' AND origen_id = ?`, [vm!.id]))
ok(deuda.length === 1 && deuda[0].monto === 4400000 && deuda[0].estado === 'pendiente', 'la segunda mitad ($ 44.000) queda en la cuenta corriente del cliente')

// 5. Editar un paquete vendido: quien lo compró conserva sus condiciones.
await guardarPaquete({ ...datosDe(def), descuentoPct: 30, lineas: [{ servicioId: laser, cantidad: 10 }] }, pq)
const despues = (await paquetesDeCliente(romina)).find(p => p.nombre === 'Plan piel')!
const def2 = (await listarPaquetes()).find(p => p.id === pq)!
ok(def2.sesiones === 10 && def2.precio === 21000000 && despues.sesiones === 8 && despues.valorSesion === 2380000,
  `el paquete ahora es de 10 sesiones a $ ${$(def2.precio)}, pero Romina sigue con sus 8 de $ 23.800`)

// Falta sin avisar con "Preguntar cada vez".
const tf = await id(`INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, color, creado_por, creado_en, actualizado_en, estado, precio) VALUES ('Facial', ?, ?, '2026-11-29T09:00:00', '2026-11-29T10:00:00', 'verde', 'Lucía', ?, ?, 'no_vino', 2200000)`, [romina, lucia, ya, ya])
const turnoF = { id: tf, clienteId: romina, empleadoId: lucia, inicio: '2026-11-29T09:00:00', servicios: [{ servicioId: facial }] }
// La sesión sale del paquete que vence antes: el «Abono facial» (Preguntar cada vez).
const antesP = (await paquetesDeCliente(romina)).find(p => p.nombre === 'Abono facial')!.usadas
const r1 = await aplicarFaltaPaquete(turnoF)
ok(r1.pregunta && r1.descontadas === 0, 'faltó con «Preguntar cada vez»: primero pregunta')
await aplicarFaltaPaquete(turnoF, true)
ok((await paquetesDeCliente(romina)).find(p => p.nombre === 'Abono facial')!.usadas === antesP + 1, 'si dicen que sí, se descuenta la sesión')
// Sin el abono, sale del «Plan piel» (Se descuenta la sesión): se descuenta sin preguntar.
await db.execute('UPDATE paquetes_cliente SET estado = ? WHERE nombre = ?', ['terminado', 'Abono facial'])
const antesPiel = (await paquetesDeCliente(romina)).find(p => p.nombre === 'Plan piel')!.usadas
const r2 = await aplicarFaltaPaquete(turnoF)
ok(!r2.pregunta && r2.descontadas === 1 && (await paquetesDeCliente(romina)).find(p => p.nombre === 'Plan piel')!.usadas === antesPiel + 1, 'con «Se descuenta la sesión» la falta descuenta la sesión')
await db.execute('UPDATE paquetes_cliente SET estado = ? WHERE nombre = ?', ['activo', 'Abono facial'])

// 6. Vencimiento simulado con las 3 reglas.
const nuevoPc = async (nombre: string, regla: string, vence: string) => {
  const pid = await id(`INSERT INTO paquetes_cliente (cliente_id, nombre, precio, sesiones, valor_sesion, forma_pago, regla_falta, al_vencer, comprado_en, vence_en, estado)
    VALUES (?, ?, 6000000, 3, 2000000, 'todo', 'descontar', ?, '2026-05-01T10:00:00', ?, 'activo')`, [romina, nombre, regla, vence])
  await db.execute(`INSERT INTO paquetes_cliente_lineas (paquete_cliente_id, servicio_id, nombre, cantidad) VALUES (?, ?, 'Limpieza facial', 3)`, [pid, facial])
  await db.execute(`INSERT INTO paquetes_sesiones (paquete_cliente_id, servicio_id, fecha, valor, motivo, creado_en) VALUES (?, ?, '2026-06-01T10:00:00', 2000000, 'usada', ?)`, [pid, facial, ya])
  return pid
}
const perder = await nuevoPc('Vence perder', 'perder', '2026-11-28')
const saldo = await nuevoPc('Vence saldo', 'saldo', '2026-11-28')
const extender = await nuevoPc('Vence extender', 'extender', '2026-11-28')
const saldoAntes = await saldoDeCliente(romina)
await procesarVencimientos(HOY, true)
const est = async (pid: number) => (await db.select<any[]>('SELECT estado, vence_en, extendido, (SELECT COUNT(*) FROM paquetes_sesiones s WHERE s.paquete_cliente_id = pc.id AND motivo = \'vencida\') AS vencidas FROM paquetes_cliente pc WHERE id = ?', [pid]))[0]
ok((await est(perder)).estado === 'vencido' && (await est(perder)).vencidas === 2, 'regla «se pierden»: queda vencido y las 2 sesiones que quedaban, como vencidas')
ok((await est(saldo)).estado === 'vencido' && (await saldoDeCliente(romina)) - saldoAntes === 4000000, `regla «saldo a favor»: 2 sesiones × $ 20.000 = $ ${$((await saldoDeCliente(romina)) - saldoAntes)} a favor`)
const ext = await est(extender)
ok(ext.estado === 'activo' && ext.vence_en === '2026-12-28' && ext.extendido === 1 && ext.vencidas === 0, 'regla «extender 1 mes»: ahora vence el 28/12 (una sola vez)')
await procesarVencimientos(new Date('2027-01-05T12:00:00'), true)
ok((await est(extender)).estado === 'vencido', 'vencido de nuevo, ya extendido: se pierden')
const pend = await sesionesPendientes()
ok(pend.sesiones > 0 && pend.monto > 0, `Finanzas: sesiones vendidas pendientes de usar → ${pend.sesiones} ($ ${$(pend.monto)})`)

console.log('Paquetes: ok')

// ── 7. Avisos nuevos: aparecen en la bandeja y no se repiten ────────────────
useNegocioStore.setState({ datos: { ...DATOS_NEGOCIO_VACIOS, nombreNegocio: 'Estudio Sol' } })
const cfgA = await leerConfigAvisos()
await guardarConfigAvisos({ ...cfgA, activos: { ...cfgA.activos, cumpleanos: true }, cuponCumplePct: 10 })
for (let d = 0; d < 7; d++) await db.execute(`INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable) VALUES (?, ?, '09:00', '20:00', 1)`, [lucia, d])
const ahoraB = new Date()
const enDias = (n: number, h = '10:00') => { const d = new Date(ahoraB); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${h}:00` }
const de = (lista: Awaited<ReturnType<typeof calcularPendientes>>, tipo: string) => lista.filter(m => m.tipo === tipo)
// Turno nuevo para dentro de 5 días.
const tn = await id(`INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, color, creado_por, creado_en, actualizado_en, estado, precio)
  VALUES ('Color', ?, ?, ?, ?, 'terracota', 'Lucía', ?, ?, 'reservado', 2600000)`, [romina, lucia, enDias(5, '15:00'), enDias(5, '16:30'), new Date().toISOString(), new Date().toISOString()])
await db.execute(`INSERT INTO cita_servicios (cita_id, servicio_id, empleado_id, nombre, duracion_min, precio) VALUES (?, ?, ?, 'Color', 90, 2600000)`, [tn, laser, lucia])
// Cumpleaños hoy; "hace tiempo que no venís" (3 visitas cada 14 días, la última hace 40); paquete que vence en 10 días.
const md = enDias(0).slice(5, 10)
const cumple = await id(`INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en, fecha_nacimiento) VALUES ('Carla Gómez', '1155550000', 'General', ?, ?, ?)`, [ya, ya, `1992-${md}`])
const hugo = await id(`INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en) VALUES ('Hugo Benítez', '1155551111', 'General', ?, ?)`, [ya, ya])
for (const n of [-68, -54, -40]) await db.execute(`INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, color, creado_por, creado_en, actualizado_en, estado) VALUES ('Corte', ?, ?, ?, ?, 'azul', 'Lucía', ?, ?, 'cobrado')`, [hugo, lucia, enDias(n), enDias(n, '10:30'), ya, ya])
const pcv = await id(`INSERT INTO paquetes_cliente (cliente_id, nombre, precio, sesiones, valor_sesion, forma_pago, regla_falta, al_vencer, comprado_en, vence_en, estado)
  VALUES (?, 'Depilación láser · 6 sesiones', 15000000, 6, 2500000, 'todo', 'descontar', 'perder', ?, ?, 'activo')`, [cumple, ya, enDias(10).slice(0, 10)])
// Lista de espera: Romina quiere un facial con cualquiera, hoy o mañana.
const esp = await id(`INSERT INTO lista_espera (cliente_id, nombre, telefono, servicio_id, estado, creado_en) VALUES (?, 'Romina Sosa', '1152454256', ?, 'esperando', ?)`, [romina, facial, ya])
let band = await calcularPendientes(ahoraB)
ok(de(band, 'turno_nuevo').some(m => m.refId === tn && m.valores.servicio === 'color' && m.valores.profesional === 'Lucía'), 'turno nuevo: aparece la confirmación (con el servicio y la profesional)')
const msgTn = de(band, 'turno_nuevo').find(m => m.refId === tn)!
ok(textoMensaje(msgTn, await leerConfigAvisos()).includes('para color con Lucía'), `texto: «${textoMensaje(msgTn, await leerConfigAvisos())}»`)
ok(de(band, 'cumpleanos').some(m => m.clienteId === cumple), 'cumpleaños: aparece Carla (cumple hoy)')
ok(de(band, 'te_extranamos').some(m => m.clienteId === hugo), 'hace tiempo que no venís: Hugo viene cada 14 días y no vuelve hace 40')
ok(!de(band, 'te_extranamos').some(m => m.clienteId === romina), 'Romina tiene turno: no se le dice que hace tiempo que no viene')
ok(de(band, 'paquete_vence').some(m => m.refId === pcv && m.valores.sesiones === '6 sesiones'), 'paquete por vencer: a Carla le quedan 6 y vence en 10 días')
ok(de(band, 'lugar_libre').some(m => m.refId === esp), 'hay un lugar libre: Romina está en la lista de espera y hay un hueco que le sirve')
// El cupón del cumpleaños se crea recién al mandarlo.
const mc = de(band, 'cumpleanos').find(m => m.clienteId === cumple)!
const cuponesAntes = (await db.select<any[]>('SELECT COUNT(*) AS n FROM cupones'))[0].n
const final = await textoParaEnviar(mc, textoMensaje(mc, await leerConfigAvisos()), 10)
ok(/VLR[A-Z0-9]{5} \(10 % de descuento/.test(final) && (await db.select<any[]>('SELECT COUNT(*) AS n FROM cupones'))[0].n === cuponesAntes + 1, `el cupón se crea al mandarlo: «${final}»`)
for (const m of [msgTn, mc, de(band, 'te_extranamos').find(x => x.clienteId === hugo)!, de(band, 'paquete_vence').find(x => x.refId === pcv)!, de(band, 'lugar_libre').find(x => x.refId === esp)!]) {
  await registrarAviso(m, 'enviado', 'x')
}
band = await calcularPendientes(ahoraB)
ok(!de(band, 'turno_nuevo').some(m => m.refId === tn) && !de(band, 'cumpleanos').length && !de(band, 'te_extranamos').some(m => m.clienteId === hugo)
  && !de(band, 'paquete_vence').some(m => m.refId === pcv), 'lo enviado no se repite')
const en30 = await calcularPendientes(new Date(ahoraB.getTime() + 30 * 86400000))
ok(!de(en30, 'te_extranamos').some(m => m.clienteId === hugo), '«Hace tiempo que no venís»: no vuelve antes de los 60 días')
await db.execute('UPDATE clientes SET acepta_avisos = 0 WHERE id = ?', [hugo])
ok(!de(await calcularPendientes(new Date(ahoraB.getTime() + 70 * 86400000)), 'te_extranamos').some(m => m.clienteId === hugo), 'con «Acepta avisos» desmarcado, nunca')

console.log('Avisos nuevos: ok')

// ── 9. Multi-local: los paquetes y las sesiones viajan; las fotos no ────────
await db.execute(`INSERT INTO adjuntos (entidad, entidad_id, ruta, nombre, tipo, creado_en, etiqueta) VALUES ('cliente', ?, 'adjuntos/clientes/1/fotos/x.jpg', 'x.jpg', 'imagen', ?, 'antes')`, [romina, ya])
await db.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-a', local_id = 'centro', nro_caja = 1, inicializado = 1, locales = '[{"id":"centro","nombre":"Centro"}]' WHERE id = 1`)
await instalarDisparadores(db)
const B = abrirBase(':memory:')
;(globalThis as any).__baseVelora = B
await prepararBase(B as any)
await B.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-b', local_id = 'centro', nro_caja = 2, inicializado = 1, locales = '[{"id":"centro","nombre":"Centro"}]' WHERE id = 1`)
await instalarDisparadores(B)
;(globalThis as any).__baseVelora = db
const filasSync = []
for (const t of ['clientes', 'empleados', 'productos', 'paquetes', 'paquete_lineas', 'paquetes_cliente', 'paquetes_cliente_lineas', 'paquetes_sesiones', 'fichas_tecnicas', 'consentimientos', 'adjuntos']) {
  for (const r of await db.select<{ r: number }[]>(`SELECT rowid AS r FROM ${t}`)) {
    const f = await serializar(db, t, r.r)
    if (f) filasSync.push({ ...f, equipo: 'caja-a', local_id: 'centro' })
  }
}
ok(!filasSync.some(f => f.tabla === 'adjuntos'), 'las fotos (adjuntos) no se mandan a las otras PCs')
const ap = await aplicarLote(B, null, filasSync, null)
ok(ap.errores.length === 0, `B recibe los paquetes sin errores (${ap.aplicadas} filas)`)
const enB = (await B.select<any[]>(`SELECT COUNT(*) AS n FROM paquetes_cliente`))[0].n
const sesB = (await B.select<any[]>(`SELECT COUNT(*) AS n FROM paquetes_sesiones`))[0].n
ok(enB === (await db.select<any[]>('SELECT COUNT(*) AS n FROM paquetes_cliente'))[0].n && sesB === (await db.select<any[]>('SELECT COUNT(*) AS n FROM paquetes_sesiones'))[0].n,
  `los paquetes (${enB}) y las sesiones (${sesB}) llegan a la otra PC`)
ok((await B.select<any[]>('SELECT COUNT(*) AS n FROM fichas_tecnicas'))[0].n === 2, 'la ficha técnica (con su historial) llega a la otra PC')
ok((await B.select<any[]>('SELECT COUNT(*) AS n FROM adjuntos'))[0].n === 0, 'las fotos quedan solo en la PC donde se sacaron')
const romB = (await B.select<any[]>(`SELECT id FROM clientes WHERE nombre = 'Romina Sosa'`))[0].id
;(globalThis as any).__baseVelora = B
const pB = await paquetesDeCliente(romB)
ok(pB.some(p => p.nombre === 'Plan piel' && p.usadas >= 2 && p.sesiones === 8), 'en B, Romina ve su «Plan piel» con las sesiones usadas')
;(globalThis as any).__baseVelora = db

// ── 8. Reporte de turnos con datos de prueba (calculado a mano) ─────────────
const R = abrirBase(':memory:')
;(globalThis as any).__baseVelora = R
await prepararBase(R as any)
const rid = async (sql: string, p: unknown[] = []) => Number((await R.execute(sql, p)).lastInsertId)
const ana = await rid(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en, atiende_turnos) VALUES ('Ana Ruiz', 1, 'x', 1, ?, ?, 1)`, [ya, ya])
for (let dia = 1; dia <= 6; dia++) await R.execute(`INSERT INTO horarios_fijos (empleado_id, dia_semana, entrada, salida, laborable) VALUES (?, ?, '09:00', '13:00', 1)`, [ana, dia])
const corte = await rid(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en, duracion_min) VALUES ('Corte', 'servicio', 1000000, ?, ?, 60)`, [ya, ya])
await R.execute('INSERT INTO servicio_profesionales (servicio_id, empleado_id) VALUES (?, ?)', [corte, ana])
const cli = await rid(`INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en) VALUES ('Pedro', '1155552222', 'General', ?, ?)`, [ya, ya])
const turnoR = async (ini: string, fin: string, estado: string, venta: number | null, precio = 1000000) => {
  const t = await rid(`INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, color, creado_por, creado_en, actualizado_en, estado, precio, cancelado_en)
    VALUES ('Corte', ?, ?, ?, ?, 'azul', 'Ana', '2026-10-30T10:00:00Z', ?, ?, ?, ?)`, [cli, ana, ini, fin, ya, estado, precio, estado === 'cancelado' ? '2026-11-02T10:00:00' : null])
  await R.execute(`INSERT INTO cita_servicios (cita_id, servicio_id, empleado_id, nombre, duracion_min, precio) VALUES (?, ?, ?, 'Corte', 60, ?)`, [t, corte, ana, precio])
  if (venta) {
    const v = await rid(`INSERT INTO ventas_pos (numero, subtotal, total_final, forma_pago, fecha, creado_en, cliente_id, cita_id) VALUES (?, ?, ?, 'efectivo', ?, ?, ?, ?)`, [t, venta, venta, fin, fin, cli, t])
    await R.execute('UPDATE citas SET venta_pos_id = ? WHERE id = ?', [v, t])
  }
  return t
}
await turnoR('2026-11-02T09:00:00', '2026-11-02T10:00:00', 'cobrado', 1000000)
await turnoR('2026-11-02T10:00:00', '2026-11-02T11:00:00', 'no_vino', null)
const t3 = await turnoR('2026-11-03T09:00:00', '2026-11-03T10:30:00', 'cobrado', 1500000, 1500000)
await R.execute(`INSERT INTO senas_turno (cita_id, cliente_id, monto, forma, estado, creado_en, pagada_en) VALUES (?, ?, 450000, 'efectivo', 'aplicada', ?, ?)`, [t3, cli, ya, ya])
await turnoR('2026-11-04T09:00:00', '2026-11-04T10:00:00', 'cancelado', null)
await turnoR('2026-11-05T11:00:00', '2026-11-05T12:00:00', 'cobrado', 1200000)
await turnoR('2026-11-07T09:00:00', '2026-11-07T11:00:00', 'cobrado', 2000000)
const rep = await reporteTurnos({ desde: '2026-11-02', hasta: '2026-11-07', agrupar: 'dia' }, new Date('2026-11-30T12:00:00'))
const kk = rep.kpis
ok(kk.agendados.valor === 6 && kk.vinieron.valor === 4 && kk.noVinieron.valor === 1 && kk.cancelaron.valor === 1, `6 agendados: 4 vinieron, 1 no vino, 1 canceló → ${kk.agendados.valor}/${kk.vinieron.valor}/${kk.noVinieron.valor}/${kk.cancelaron.valor}`)
// Ocupación: (60 + 90 + 60 + 120) min con turno ÷ (6 días × 240 min) = 330 ÷ 1440 = 22,9 % → 23 %.
ok(kk.ocupacion.valor === 23, `ocupación 330 ÷ 1440 min = 23 % → ${kk.ocupacion.valor} %`)
// Facturado 10.000 + 15.000 + 12.000 + 20.000 = 57.000; ticket 57.000 ÷ 4 = 14.250; perdido 10.000.
ok(kk.facturado.valor === 5700000 && kk.ticket.valor === 1425000 && kk.perdido.valor === 1000000, `facturado $ ${$(kk.facturado.valor)}, ticket $ ${$(kk.ticket.valor)}, perdido $ ${$(kk.perdido.valor)}`)
ok(kk.agendados.anterior === 0, 'el período anterior (27/10 al 1/11) no tiene turnos')
const lun = rep.asistencia[0]
ok(rep.asistencia.length === 5 && lun.etiqueta === 'lun 2' && lun.vinieron === 1 && lun.noVinieron === 1 && lun.total === 2, `asistencia por día: lunes 2 (1 vino, 1 no) · ${rep.asistencia.map(a => `${a.etiqueta}:${a.total}`).join(' ')}`)
ok(rep.peorDia?.etiqueta === 'lun 2', 'el día con más ausencias fue el lunes 2')
ok(rep.ausenciaConSena === 0 && rep.ausenciaSinSena === 25, `con seña faltó el 0 %, sin seña el 25 % (1 de 4) → ${rep.ausenciaConSena} / ${rep.ausenciaSinSena}`)
const lunes9 = rep.mapa.find(c => c.dia === 1 && c.hora === 9)
ok(lunes9?.pct === 100, 'en el mapa, el lunes de 9 a 10 está 100 % ocupado (el turno de 10 faltó y no ocupa)')
ok(rep.profesionales[0]?.turnos === 6 && rep.profesionales[0].ocupacion === 23 && rep.profesionales[0].facturado === 5700000, 'por profesional: Ana, 6 turnos, 23 % y $ 57.000')
ok(rep.plata.senasCobradas === 450000 && rep.plata.perdido === 1000000, 'plata: señas cobradas $ 4.500 y perdido por ausencias $ 10.000')
;(globalThis as any).__baseVelora = db

console.log('Reporte de turnos y multi-local: ok')
