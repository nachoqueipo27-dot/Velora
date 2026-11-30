// 42c: Fidelidad — sellos, premios, comisiones, niveles, vencimientos, ritmo y estados, multi-local,
// importación del historial desde Excel y facturación de un premio. Datos inventados.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { CONFIG_FIDELIDAD_FABRICA, guardarConfigFidelidad } from '../../src/lib/fidelidad/config'
import { calcularMetricas, estadoDe, recalcularMetricas, metricasDe, ritmoDe, sumarDias, visitasDe } from '../../src/lib/fidelidad/metricas'
import { CONFIG_FABRICA, guardarPrograma, sellosIniciales, type DatosPrograma } from '../../src/lib/fidelidad/programas'
import { asignarPremios, comisionConPremio, datosFidelidad, ofertasDe, sqlAjusteManual, sqlFidelidadDeVenta, sqlNiveles, sqlVencimientos, type PremioEnLinea } from '../../src/lib/fidelidad/cobro'
import { procesoDiarioFidelidad } from '../../src/lib/fidelidad/procesos'
import { comisionesDelPeriodo } from '../../src/lib/agenda/comisiones'
import { usePosStore } from '../../src/store/posStore'
import { useDevolucionesStore } from '../../src/store/devolucionesStore'
import { ejecutarScript } from '../../src/lib/finanzas/sql'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { usarSimulacion } from '../../src/lib/arca/servicio'
import { guardarConexion, guardarFacturacion, guardarFiscal, CONEXION_VACIA, FACTURACION_FABRICA } from '../../src/lib/arca/config'
import { tomarPuntoVenta } from '../../src/lib/arca/emitir'
import { facturarVenta } from '../../src/lib/arca/facturar'
import { texto } from '../../src/lib/arca/xml'
import type { ItemCarrito } from '../../src/types/pos'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })

const HOY = '2026-11-30'
const ahora = '2026-11-30T15:00:00.000Z'

// ── 5. Ritmo y estados ─────────────────────────────────────────────────────────
{
  const r = ritmoDe(['2026-01-01', '2026-01-31', '2026-03-02', '2026-04-01', '2026-05-01'])
  ok(r.ritmo === 30 && r.desvio === 0, `5. ritmo = mediana de los días entre visitas (${r.ritmo}, desvío ${r.desvio})`)
  const r2 = ritmoDe(['2026-01-01', '2026-01-21', '2026-02-20', '2026-03-02'])
  ok(r2.ritmo === 20 && (r2.desvio ?? 0) > 0, `5. con saltos distintos: mediana 20 y un desvío (${r2.desvio})`)
  const muchas = Array.from({ length: 20 }, (_, i) => sumarDias('2025-01-01', i * (i < 8 ? 60 : 10)))
  ok(ritmoDe(muchas).ritmo === 10, '5. solo cuentan las últimas 12 visitas')
  ok(ritmoDe(['2026-01-01']).ritmo === null && ritmoDe(['2026-01-01', '2026-01-01']).ritmo === null, '5. con una sola visita (o el mismo día dos veces) no hay ritmo')
  const c = CONFIG_FIDELIDAD_FABRICA
  ok(estadoDe({ visitas: 2, ultima: '2026-11-20', ritmo: 30 }, HOY, c) === 'nueva', '5. 2 visitas: nueva')
  ok(estadoDe({ visitas: 5, ultima: '2026-11-10', ritmo: 30 }, HOY, c) === 'frecuente', '5. 5 visitas, viene a su ritmo: frecuente')
  ok(estadoDe({ visitas: 5, ultima: sumarDias(HOY, -45), ritmo: 30 }, HOY, c) === 'frecuente', '5. atrasada justo la mitad de su ritmo: todavía frecuente')
  ok(estadoDe({ visitas: 5, ultima: sumarDias(HOY, -46), ritmo: 30 }, HOY, c) === 'riesgo', '5. atrasada más de la mitad de su ritmo: en riesgo')
  ok(estadoDe({ visitas: 5, ultima: sumarDias(HOY, -91), ritmo: 30 }, HOY, c) === 'perdida', '5. más de 3 veces su ritmo sin venir: perdida')
  ok(estadoDe({ visitas: 5, ultima: sumarDias(HOY, -61), ritmo: 30 }, HOY, { ...c, riesgo: 'ritmo' }) === 'riesgo' && estadoDe({ visitas: 5, ultima: sumarDias(HOY, -59), ritmo: 30 }, HOY, { ...c, riesgo: 'ritmo' }) === 'frecuente', '5. «Su ritmo completo» como tolerancia')
  ok(estadoDe({ visitas: 3, ultima: sumarDias(HOY, -100), ritmo: 30 }, HOY, { ...c, perdida: '6m' }) === 'riesgo', '5. «6 meses sin venir»: a los 100 días sigue en riesgo')
  ok(estadoDe({ visitas: 4, ultima: '2026-11-01', ritmo: 30 }, HOY, { ...c, frecuenteDesde: 5 }) === 'nueva', '5. «Frecuente desde 5 visitas»')
  ok(estadoDe({ visitas: 1, ultima: sumarDias(HOY, -200), ritmo: null }, HOY, c) === 'perdida', '5. una visita hace más de 6 meses: perdida')
  ok(sellosIniciales(7, 6, null) === 0 && sellosIniciales(6, 6, null) === 6 && sellosIniciales(9, 6, null) === 2 && sellosIniciales(9, 6, 3) === 3, '5. sellos iniciales: lo que sobra de la tarjeta (o lo hecho desde el último premio)')
}

// ── Datos: clientas, servicios, una profesional, ventas y turnos en 2 locales ──
await db.execute(`INSERT INTO clientes (nombre, telefono, creado_en, actualizado_en) VALUES ('Carla Ruiz', '1155550001', ?, ?), ('Mariana López', '1155550002', ?, ?), ('Agustina Mora', '1155550003', ?, ?)`, [ahora, ahora, ahora, ahora, ahora, ahora])
const CARLA = 1, MARIANA = 2, AGUSTINA = 3
await db.execute(`INSERT INTO productos (nombre, tipo, precio, creado_en, actualizado_en) VALUES ('Corte', 'servicio', 1200000, ?, ?), ('Color', 'servicio', 3400000, ?, ?), ('Shampoo', 'simple', 800000, ?, ?)`, [ahora, ahora, ahora, ahora, ahora, ahora])
const CORTE = 1, COLOR = 2
await db.execute(`INSERT INTO empleados (nombre, rol_id, password, activo, creado_en, actualizado_en) VALUES ('Lucía', 1, 'x', 1, ?, ?)`, [ahora, ahora])
const [{ id: LUCIA }] = await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM empleados')

let nroVenta = 1
/** Venta con un servicio, en hora de la tarde (UTC −3: mismo día local). */
async function venta(cliente: number, dia: string, servicio: number, total: number, local = 'centro') {
  await db.execute(`INSERT INTO ventas_pos (numero, subtotal, total_final, forma_pago, fecha, creado_en, cliente_id, local_id) VALUES (?, ?, ?, 'efectivo', ?, ?, ?, ?)`, [nroVenta++, total, total, `${dia}T18:00:00.000Z`, `${dia}T18:00:00.000Z`, cliente, local])
  const [{ id }] = await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM ventas_pos')
  await db.execute(`INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal, empleado_id) VALUES (?, ?, 'servicio', 'x', 1, ?, ?, ?)`, [id, servicio, total, total, LUCIA])
  return id
}

// Carla: viene cada 30 días, en los dos locales; un día tuvo turno y venta (una sola visita).
for (let i = 0; i < 6; i++) await venta(CARLA, sumarDias('2026-06-15', i * 30), CORTE, 1200000, i % 2 ? 'norte' : 'centro')
await db.execute(`INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en, estado, local_origen) VALUES ('Corte', ?, ?, ?, 'x', ?, ?, 'cobrado', 'norte')`, [CARLA, sumarDias('2026-06-15', 150) + 'T10:00', sumarDias('2026-06-15', 150) + 'T10:30', ahora, ahora])
// Mariana: 1 venta de color y 2 visitas importadas; un turno cancelado no cuenta.
await venta(MARIANA, '2026-11-20', COLOR, 3400000)
await db.execute(`INSERT INTO visitas_importadas (cliente_id, fecha, servicio, profesional, importe, creado_en) VALUES (?, '2026-09-20', 'Color', 'Sofi', 3000000, ?), (?, '2026-10-20', 'Corte', 'Sofi', 1000000, ?)`, [MARIANA, ahora, MARIANA, ahora])
await db.execute(`INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en, estado) VALUES ('Corte', ?, '2026-11-25T10:00', '2026-11-25T10:30', 'x', ?, ?, 'cancelado')`, [MARIANA, ahora, ahora])
// Agustina: una sola visita (turno atendido, todavía sin cobrar).
await db.execute(`INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en, estado) VALUES ('Corte', ?, '2026-11-27T10:00', '2026-11-27T10:30', 'x', ?, ?, 'en_atencion')`, [AGUSTINA, ahora, ahora])

{
  const m = await calcularMetricas(null, HOY)
  const carla = m.find(x => x.clienteId === CARLA)!
  ok(carla.visitas === 6 && carla.ritmo === 30 && carla.estado === 'frecuente', `5/6. Carla: visitas de los 2 locales suman (6, ritmo ${carla.ritmo}, ${carla.estado})`)
  ok(carla.proxima === sumarDias(carla.ultima!, 30) && carla.gastado === 6 * 1200000 && carla.profesional === 'Lucía', '5. próxima visita = última + ritmo; total gastado; profesional preferida')
  const mar = m.find(x => x.clienteId === MARIANA)!
  ok(mar.visitas === 3 && mar.importadas === 2 && mar.gastado === 3400000 + 4000000 && mar.estado === 'frecuente', `5. Mariana: 1 venta + 2 importadas (el turno cancelado no cuenta) → ${mar.visitas}, ${mar.estado}`)
  const agus = m.find(x => x.clienteId === AGUSTINA)!
  ok(agus.visitas === 1 && agus.estado === 'nueva' && agus.ritmo === null, '5. Agustina: turno atendido = 1 visita, nueva')
  await guardarConfigFidelidad({ ...CONFIG_FIDELIDAD_FABRICA, frecuenteDesde: 4 })
  await recalcularMetricas(null, HOY)
  ok((await metricasDe(MARIANA))?.estado === 'nueva' && (await metricasDe(CARLA))?.estado === 'frecuente', '5. la configuración cambia el estado (frecuente desde 4)')
  await guardarConfigFidelidad(CONFIG_FIDELIDAD_FABRICA)
  await recalcularMetricas(null, sumarDias(HOY, 60))
  ok((await metricasDe(CARLA))?.estado === 'riesgo', '5. dos meses después, Carla está en riesgo')
  await recalcularMetricas(null, HOY)
  ok((await visitasDe(MARIANA)).filter(v => v.importada).length === 2, '5. la ficha sabe cuáles visitas son importadas')
}

// ── Premios: tarjeta de 6 cortes (el 7.º gratis, comisión la mitad, no se suma) y niveles ──
const hoyReal = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
await db.execute('UPDATE empleados SET comision_pct = 40 WHERE id = ?', [LUCIA])
const comun = { premioProductoId: null, estado: 'activo' as const, locales: null, venceMeses: null, contarHistorial: false, mostrarTicket: true, avisar: true }
const TARJETA = await guardarPrograma(null, { ...comun, nombre: 'Corte 7.º gratis', tipo: 'sellos', servicioId: CORTE, config: { ...CONFIG_FABRICA.sellos, sellos: 6 }, comisionModo: 'mitad', comisionValor: 0, acumulable: false } as DatosPrograma, 'Ignacio')
const NIVELES = await guardarPrograma(null, { ...comun, nombre: 'Niveles', tipo: 'niveles', servicioId: null, config: { niveles: [{ nombre: 'Plata', visitas: 3, pct: 5 }, { nombre: 'Oro', visitas: 6, pct: 10 }], aplica: 'servicios' }, comisionModo: 'completa', comisionValor: 0, acumulable: true } as DatosPrograma, 'Ignacio')
await db.execute(`INSERT INTO clientes (nombre, telefono, creado_en, actualizado_en) VALUES ('Valeria Díaz', '1155550004', ?, ?), ('Sol Ferreyra', '1155550005', ?, ?)`, [ahora, ahora, ahora, ahora])
const VALERIA = 4, SOL = 5
const linea = (productoId: number, precio: number, nombre = 'Corte'): ItemCarrito => ({ productoId, tipoItem: 'servicio', nombre, precioUnitario: precio, cantidad: 1, descuentoItem: 0, subtotal: precio, imagen: null, unidadMedida: 'unidad', empleadoId: LUCIA })
async function armar(cliente: { id: number; nombre: string }, items: ItemCarrito[]) {
  usePosStore.setState({ carrito: [], cliente: null, fidelidad: null, turno: null })
  await usePosStore.getState().setCliente(cliente)
  usePosStore.setState({ carrito: items })
  usePosStore.getState().recalcularPromos()
  return usePosStore.getState()
}
const cobrar = async () => (await usePosStore.getState().confirmarVenta())!
const saldo = async (cliente: number, programa: number) => (await db.select<{ s: number }[]>('SELECT COALESCE(SUM(cantidad), 0) AS s FROM fidelidad_movimientos WHERE cliente_id = ? AND programa_id = ?', [cliente, programa]))[0].s
const val = { id: VALERIA, nombre: 'Valeria Díaz' }
const lc = (productoId: number, neto: number, nombre = 'Corte') => ({ productoId, tipoItem: 'servicio', nombre, neto })

// ── 1. Sellos: 6 cortes = 6 sellos; el 7.º gratis; la devolución resta; sin duplicados ──
{
  const ventas: number[] = []
  for (let i = 0; i < 6; i++) { await armar(val, [linea(CORTE, 1200000)]); ventas.push((await cobrar()).id) }
  ok(await saldo(VALERIA, TARJETA) === 6, '1. 6 cortes cobrados = 6 sellos')
  const [it] = await db.select<{ id: number }[]>('SELECT id FROM items_venta_pos WHERE venta_id = ?', [ventas[5]])
  await useDevolucionesStore.getState().crearDevolucion({ tipo: 'pos', otId: null, ventaPosId: ventas[5], clienteId: VALERIA, clienteNombre: 'Valeria Díaz', motivo: 'No le gustó', observacion: null, resolucion: 'saldo', formaDevolucion: null, fueraPlazoDias: null,
    items: [{ itemOrigenId: it.id, productoId: CORTE, nombre: 'Corte', cantidadOriginal: 1, cantidadDevuelta: 1, precioUnitario: 1200000, subtotalDevuelto: 1200000, vuelveStock: false, motivoSinStock: null }] })
  ok(await saldo(VALERIA, TARJETA) === 5, '1. la devolución de un corte resta su sello (5)')
  let pos = await armar(val, [linea(CORTE, 1200000)])
  ok(!ofertasDe(pos.fidelidad!.datos, [lc(CORTE, 1200000)]).find(o => o.programaId === TARJETA)!.listo, '1. con 5 sellos todavía no hay premio')
  await cobrar()
  ok(await saldo(VALERIA, TARJETA) === 6, '1. otro corte: 6 de 6')
  pos = await armar(val, [linea(CORTE, 1200000)])
  const oferta = ofertasDe(pos.fidelidad!.datos, [lc(CORTE, 1200000)]).find(o => o.programaId === TARJETA)!
  ok(oferta.listo && oferta.titulo === '¡Le toca el corte gratis!', `1. el 7.º se ofrece gratis («${oferta.titulo}»)`)
  usePosStore.getState().usarPremioFidelidad(TARJETA)
  pos = usePosStore.getState()
  ok(pos.calcularTotal() === 0 && pos.carrito[0].premio?.ahorro === 1200000, '1. «Usar el premio»: el corte va a $ 0 (bonificación de la línea)')
  usePosStore.getState().quitarPremioFidelidad(TARJETA)
  ok(usePosStore.getState().calcularTotal() === 1200000, '1. «Deshacer» lo saca')
  usePosStore.getState().usarPremioFidelidad(TARJETA)
  const gratis = await cobrar()
  ok(await saldo(VALERIA, TARJETA) === 0, '1. el gratis usa los 6 sellos y no suma sello')
  const [ig] = await db.select<{ id: number; premio_programa_id: number; premio_ahorro: number; comision: number; subtotal: number; uid: string }[]>('SELECT id, premio_programa_id, premio_ahorro, comision, subtotal, uid FROM items_venta_pos WHERE venta_id = ?', [gratis.id])
  ok(ig.premio_programa_id === TARJETA && ig.premio_ahorro === 1200000 && ig.subtotal === 0, '1. la línea queda con el premio y su bonificación')
  ok(ig.comision === 240000, `2. comisión de Lucía en el premio: la mitad del 40 % de $ 12.000 = $ 2.400 (${ig.comision / 100})`)
  // La misma venta registrada dos veces (otra vuelta o la sincronización): no duplica.
  const antes = (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM fidelidad_movimientos'))[0].n
  const { datos } = (await armar(val, [linea(CORTE, 1200000)])).fidelidad!
  await ejecutarScript(db, sqlFidelidadDeVenta({ ventaIdSql: String(gratis.id), clienteId: VALERIA, programas: datos.programas, local: null, usuario: 'x', ahora, subtotalVenta: 0, totalVenta: 0,
    lineas: [{ uid: ig.uid, productoId: CORTE, tipoItem: 'servicio', subtotal: 0, premio: { programaId: TARJETA, tipo: 'sellos', nombre: 'Corte 7.º gratis', modo: 'pct', valor: 100, consume: 6, ahorro: 1200000, comisionModo: 'mitad', comisionValor: 0 } }] }))
  ok((await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM fidelidad_movimientos'))[0].n === antes && await saldo(VALERIA, TARJETA) === 0, '1. la misma venta registrada dos veces no duplica sellos ni premios')
  usePosStore.setState({ carrito: [], cliente: null, fidelidad: null })
  // Si se anula la venta del gratis (devolución de toda la venta), el premio vuelve.
  await useDevolucionesStore.getState().crearDevolucion({ tipo: 'pos', otId: null, ventaPosId: gratis.id, clienteId: VALERIA, clienteNombre: 'Valeria Díaz', motivo: 'Anulada', observacion: null, resolucion: 'saldo', formaDevolucion: null, fueraPlazoDias: null,
    items: [{ itemOrigenId: ig.id, productoId: CORTE, nombre: 'Corte', cantidadOriginal: 1, cantidadDevuelta: 1, precioUnitario: 0, subtotalDevuelto: 0, vuelveStock: false, motivoSinStock: null }] })
  ok(await saldo(VALERIA, TARJETA) === 6, '1. si se anula la venta del gratis, el premio vuelve (6 de 6)')
  const cp = await comisionesDelPeriodo(sumarDias(hoyReal, -1), sumarDias(hoyReal, 1))
  ok(cp.some(f => f.empleadoId === LUCIA && f.enPremios === 240000), '2. el reporte de comisiones muestra aparte «En premios»')
}

// ── 2. Los 4 modos de comisión ──
{
  const p = (modo: PremioEnLinea['comisionModo'], valor = 0): PremioEnLinea => ({ programaId: 1, tipo: 'sellos', nombre: 'x', modo: 'pct', valor: 100, consume: 6, ahorro: 1200000, comisionModo: modo, comisionValor: valor })
  const normal = (base: number) => Math.round(base * 0.4)
  ok(comisionConPremio(p('completa'), 1200000, 1, normal) === 480000, '2. completa: como si lo hubiera cobrado (precio de lista)')
  ok(comisionConPremio(p('mitad'), 1200000, 1, normal) === 240000, '2. la mitad')
  ok(comisionConPremio(p('nada'), 1200000, 1, normal) === 0, '2. no cobra')
  ok(comisionConPremio(p('fijo', 300000), 1200000, 1, normal) === 300000, '2. monto fijo')
}

// ── 3. Niveles: suben y bajan; el % se aplica y no se suma con un premio no acumulable ──
{
  nroVenta = 900000
  for (let i = 1; i <= 6; i++) await venta(SOL, sumarDias(hoyReal, -i * 30), COLOR, 3400000)
  const r = await sqlNiveles([SOL], hoyReal)
  await ejecutarScript(db, r.sql)
  ok(r.subieron.some(x => x.clienteId === SOL && x.nivel === 'Oro') && await saldo(SOL, NIVELES) === 2, '3. con 6 visitas en 12 meses sube a Oro (queda el movimiento «nivel»)')
  let pos = await armar({ id: SOL, nombre: 'Sol Ferreyra' }, [linea(COLOR, 3400000, 'Color'), linea(CORTE, 1200000)])
  ok(pos.carrito.every(i => i.premio?.programaId === NIVELES && i.premio.valor === 10) && pos.calcularTotal() === 4600000 - 340000 - 120000, `3. el 10 % del nivel Oro se aplica solo en los servicios (${pos.calcularTotal() / 100})`)
  await ejecutarScript(db, [sqlAjusteManual({ programaId: TARJETA, clienteId: SOL, cantidad: 6, motivo: 'Tarjeta de papel', usuario: 'Ignacio', ahora })])
  pos = await armar({ id: SOL, nombre: 'Sol Ferreyra' }, [linea(COLOR, 3400000, 'Color'), linea(CORTE, 1200000)])
  usePosStore.getState().usarPremioFidelidad(TARJETA)
  pos = usePosStore.getState()
  const corte = pos.carrito.find(i => i.productoId === CORTE)!, color = pos.carrito.find(i => i.productoId === COLOR)!
  ok(corte.premio?.programaId === TARJETA && corte.subtotal === 0 && !color.premio && pos.calcularTotal() === 3400000, '3. al usar el gratis (no acumulable) el 10 % del nivel sale: va uno solo')
  const ofs = ofertasDe(pos.fidelidad!.datos, [lc(COLOR, 3400000, 'Color'), lc(CORTE, 1200000)])
  ok(ofs.find(o => o.programaId === TARJETA)!.valor === 1200000 && ofs.find(o => o.programaId === NIVELES)!.valor === 460000, '3. se sugiere el de más valor (gratis $ 12.000 contra $ 4.600 del nivel)')
  ok(asignarPremios(ofs, [NIVELES]).size === 2 && asignarPremios(ofs, [NIVELES, TARJETA]).size === 1, '3. asignar: el no acumulable va solo')
  usePosStore.setState({ carrito: [], cliente: null, fidelidad: null })
  const r2 = await sqlNiveles([SOL], sumarDias(hoyReal, 400))
  await ejecutarScript(db, r2.sql)
  ok(await saldo(SOL, NIVELES) === 0, '3. sin visitas en los últimos 12 meses baja (queda sin nivel)')
}

// ── 4. Vencimientos: el proceso diario es idempotente ──
{
  const VENCE = await guardarPrograma(null, { ...comun, venceMeses: 3, nombre: 'Color 5.º con 20 %', tipo: 'sellos', servicioId: COLOR, config: { ...CONFIG_FABRICA.sellos, sellos: 4 }, comisionModo: 'completa', comisionValor: 0, acumulable: true } as DatosPrograma, 'Ignacio')
  const hace5 = `${sumarDias(hoyReal, -150)}T15:00:00.000Z`
  await db.execute(`INSERT INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, fecha, creado_en) VALUES (?, ?, 'sello', 1, 'a1', ?, ?), (?, ?, 'sello', 1, 'a2', ?, ?)`, [VENCE, MARIANA, hace5, hace5, VENCE, MARIANA, hace5, hace5])
  await db.execute(`INSERT INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, fecha, creado_en) VALUES (?, ?, 'sello', 1, 'a3', ?, ?)`, [VENCE, CARLA, ahora, ahora])
  await ejecutarScript(db, await sqlVencimientos(hoyReal))
  await ejecutarScript(db, await sqlVencimientos(hoyReal))
  await procesoDiarioFidelidad(hoyReal, true)
  const n = (await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM fidelidad_movimientos WHERE tipo = 'vencimiento'`))[0].n
  ok(n === 1 && await saldo(MARIANA, VENCE) === 0 && await saldo(CARLA, VENCE) === 1, `4. vencen los 2 sellos de Mariana (5 meses sin sumar) una sola vez aunque corra 3 veces; los de Carla siguen (${n})`)
}

// ── 6. Multi-local: dos PCs suman sellos a la vez; un vencimiento repetido queda uno ──
{
  await db.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-a', local_id = 'centro', nro_caja = 1, inicializado = 1 WHERE id = 1`)
  for (const t of ['clientes', 'productos', 'fidelidad_programas', 'fidelidad_movimientos', 'items_venta_pos', 'ventas_pos']) await db.execute(`UPDATE ${t} SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL`)
  const B = abrirBase(':memory:')
  ;(globalThis as any).__baseVelora = B
  await prepararBase(B as any)
  await B.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-b', local_id = 'norte', nro_caja = 2, inicializado = 1 WHERE id = 1`)
  ;(globalThis as any).__baseVelora = db
  const pasar = async (de: any, a: any, tablas: string[], equipo: string, local: string, where = '1') => {
    const filas: any[] = []
    for (const t of tablas) for (const r of await de.select(`SELECT rowid AS r FROM ${t} WHERE ${where}`)) { const x = await serializar(de, t, r.r); if (x) filas.push({ ...x, equipo, local_id: local }) }
    return aplicarLote(a, null, filas, null)
  }
  const ap = await pasar(db, B, ['clientes', 'productos', 'fidelidad_programas', 'fidelidad_movimientos'], 'caja-a', 'centro')
  ok(ap.errores.length === 0, '6. los premios y los movimientos llegan a la otra PC')
  const enB = async (sql: string, p: unknown[] = []) => B.select<any[]>(sql, p)
  const valB = (await enB(`SELECT id FROM clientes WHERE nombre = 'Valeria Díaz'`))[0].id
  const tarB = (await enB(`SELECT id FROM fidelidad_programas WHERE nombre = 'Corte 7.º gratis'`))[0].id
  ok((await enB('SELECT SUM(cantidad) AS s FROM fidelidad_movimientos WHERE cliente_id = ? AND programa_id = ?', [valB, tarB]))[0].s === 6, '6. en la otra PC Valeria también tiene 6 de 6')
  const carB = (await enB(`SELECT id FROM clientes WHERE nombre = 'Carla Ruiz'`))[0].id
  await db.execute(`INSERT INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, fecha, creado_en, uid) VALUES (?, ?, 'sello', 1, 'linea-a', ?, ?, 'mov-a')`, [TARJETA, CARLA, ahora, ahora])
  await B.execute(`INSERT INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, fecha, creado_en, uid) VALUES (?, ?, 'sello', 1, 'linea-b', ?, ?, 'mov-b')`, [tarB, carB, ahora, ahora])
  await db.execute(`INSERT INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, fecha, creado_en, uid) VALUES (?, ?, 'vencimiento', -1, 'venc:x:2026-01-01', ?, ?, 'venc-a')`, [TARJETA, CARLA, ahora, ahora])
  await B.execute(`INSERT INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, fecha, creado_en, uid) VALUES (?, ?, 'vencimiento', -1, 'venc:x:2026-01-01', ?, ?, 'venc-b')`, [tarB, carB, ahora, ahora])
  await pasar(db, B, ['fidelidad_movimientos'], 'caja-a', 'centro', `uid IN ('mov-a', 'venc-a')`)
  await pasar(B, db, ['fidelidad_movimientos'], 'caja-b', 'norte', `uid IN ('mov-b', 'venc-b')`)
  const sA = await saldo(CARLA, TARJETA)
  const sB = (await enB('SELECT SUM(cantidad) AS s FROM fidelidad_movimientos WHERE cliente_id = ? AND programa_id = ?', [carB, tarB]))[0].s
  ok(sA === 1 && sB === 1, `6. dos PCs suman a la vez: el saldo es el mismo en las dos (2 sellos − 1 vencimiento = ${sA} y ${sB})`)
}

// ── 8. ARCA (simulador del 40): la línea del premio en $ 0 y un comprobante entero en $ 0 ──
{
  let ultimo = 0, cae = 76482913050000
  const sobre = (c: string) => `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`
  usarSimulacion(async (_url, accion, req) => {
    const m = accion.split('/').pop()!
    if (m === '' || /loginCms/.test(req)) {
      const ta = `<loginTicketResponse><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>T</token><sign>S</sign></credentials></loginTicketResponse>`
      return { status: 200, cuerpo: sobre(`<loginCmsResponse><loginCmsReturn>${ta.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn></loginCmsResponse>`) }
    }
    if (m === 'FEParamGetPtosVenta') return { status: 200, cuerpo: sobre('<FEParamGetPtosVentaResult><ResultGet><PtoVenta><Nro>3</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta></ResultGet></FEParamGetPtosVentaResult>') }
    if (m === 'FECompUltimoAutorizado') return { status: 200, cuerpo: sobre(`<FECompUltimoAutorizadoResult><PtoVta>3</PtoVta><CbteTipo>11</CbteTipo><CbteNro>${ultimo}</CbteNro></FECompUltimoAutorizadoResult>`) }
    if (m === 'FECAESolicitar') {
      const c = (n: string) => Math.round(Number(texto(req, n) ?? 0) * 100)
      const malo = c('ImpTotal') !== c('ImpNeto') + c('ImpIVA') + c('ImpOpEx') + c('ImpTotConc') || c('ImpTotal') <= 0
      if (malo) return { status: 200, cuerpo: sobre('<FECAESolicitarResult><FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>R</Resultado></FECAEDetResponse></FeDetResp><Errors><Err><Code>10048</Code><Msg>Importes mal</Msg></Err></Errors></FECAESolicitarResult>') }
      ultimo = Number(texto(req, 'CbteDesde'))
      return { status: 200, cuerpo: sobre(`<FECAESolicitarResult><FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CbteDesde>${ultimo}</CbteDesde><CAE>${++cae}</CAE><CAEFchVto>20991231</CAEFchVto></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`) }
    }
    return { status: 200, cuerpo: sobre(`<${m}Result><Errors><Err><Code>1</Code><Msg>no simulado</Msg></Err></Errors></${m}Result>`) }
  }, async () => 'CMS-FIRMADO')
  ;(globalThis as any).window = { confirm: () => true }
  // Con licencia de 1 PC (la sección 6 la había hecho una caja de multi-local).
  await db.execute(`UPDATE _sync_estado SET dispositivo_uid = 'local', local_id = 'local', nro_caja = NULL WHERE id = 1`)
  await guardarFiscal({ cuit: '20123456786', razonSocial: 'Fernández Lucía Andrea', fantasia: 'Peluquería Lucía', condicion: 'mono', iibb: '20123456786', inicioActividades: '2019-03-01', domicilio: 'Av. Corrientes 1234, CABA' })
  await guardarConexion({ ...CONEXION_VACIA, entorno: 'homologacion', ptoVta: 3, conectado: true })
  await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'arca', cuando: 'siempre' })
  await tomarPuntoVenta(3, 'la Caja 1')
  // Corte gratis (premio) + color cobrado.
  await armar({ id: SOL, nombre: 'Sol Ferreyra' }, [linea(COLOR, 3400000, 'Color'), linea(CORTE, 1200000)])
  usePosStore.getState().usarPremioFidelidad(TARJETA)
  const v1 = await cobrar()
  const f1 = await facturarVenta(v1.id, 11)
  const items = f1.items as { nombre: string; total: number }[]
  ok(f1.estado === 'autorizado' && f1.impTotal === 3400000 && items.some(i => i.total === 0 && /bonificación \$ 12\.000/.test(i.nombre)),
    `8. factura con la línea del premio en $ 0 como bonificación: CAE ${f1.cae}, total ${f1.impTotal / 100} (${items.map(i => i.nombre).join(' + ')})`)
  // Todo con premio: venta en $ 0, no se factura.
  await ejecutarScript(db, [sqlAjusteManual({ programaId: TARJETA, clienteId: VALERIA, cantidad: 6, motivo: 'Prueba', usuario: 'Ignacio', ahora })])
  await armar(val, [linea(CORTE, 1200000)])
  usePosStore.getState().usarPremioFidelidad(TARJETA)
  const v2 = await cobrar()
  let error = ''
  try { await facturarVenta(v2.id, 11) } catch (e) { error = (e as Error).message }
  ok(v2.totalFinal === 0 && /No queda nada para facturar/.test(error) && !(await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM comprobantes_arca WHERE venta_pos_id = ?', [v2.id]))[0].n,
    '8. un comprobante entero en $ 0 no se factura (no va a ARCA)')
}

// ── Avisos de fidelidad: solo a las que aceptan y como mucho uno por semana ──
{
  const { avisosFidelidad } = await import('../../src/lib/fidelidad/avisos')
  const { AVISOS_POR_DEFECTO } = await import('../../src/lib/whatsapp/plantillas')
  const r1 = await avisosFidelidad({ cfg: AVISOS_POR_DEFECTO, negocio: { negocio: 'Peluquería Lucía' }, soloClientas: [VALERIA, SOL], tipo: 'fid_extranamos' })
  ok(r1.mensajes.length === 2 && r1.mensajes.every(m => !/https?:/.test(m.valores.nombre ?? '')), '«Mandar aviso a estas 2»: arma los 2 avisos')
  await db.execute(`INSERT INTO avisos_whatsapp (tipo, ref_id, periodo, cliente_id, estado, responsable, fecha) VALUES ('fid_ritmo', ?, 'x', ?, 'enviado', 'Ignacio', ?)`, [VALERIA, VALERIA, new Date().toISOString()])
  await db.execute('UPDATE clientes SET acepta_avisos = 0 WHERE id = ?', [SOL])
  const r2 = await avisosFidelidad({ cfg: AVISOS_POR_DEFECTO, negocio: { negocio: 'Peluquería Lucía' }, soloClientas: [VALERIA, SOL], tipo: 'fid_extranamos' })
  ok(r2.mensajes.length === 0 && r2.recientes === 1 && r2.sinPermiso === 1, 'con un aviso de fidelidad esta semana no va otro; la que no acepta avisos queda afuera')
}

// ── 7. Importar el historial desde Excel ─────────────────────────────────────
{
  const { armarLibro, leerLibro } = await import('../../src/lib/excel/leer')
  const imp = await import('../../src/lib/fidelidad/importar')
  await db.execute('UPDATE fidelidad_programas SET contar_historial = 1 WHERE id = ?', [TARJETA])
  // Un Excel con columnas raras, fechas día/mes, teléfonos con formatos distintos, "Color + corte",
  // repetidas y canceladas (datos inventados).
  const filas: (string | number | null)[][] = []
  const meses = ['03', '04', '05', '06', '07', '08', '09', '10']
  meses.forEach((m, i) => filas.push([`1${i % 9}/${m}/2026`, i % 2 ? 'Romi Sosa' : 'Romina Sosa', i % 2 ? '11 5245 4256' : '1152454256', i === 3 ? 'Color + corte' : i % 3 ? 'CORTE' : 'corte', 'Lu', i === 5 ? 'pagó transf' : null, 12000]))
  filas.push(['20/10/2026', 'Romina Sosa', '1152454256', 'corte', 'Lu', 'cancelado', 12000])
  filas.push(['21/10/2026', 'Vale Diaz', '+54 9 11 5555-0004', 'brushing', 'Sofi', null, 6000])
  filas.push(['22/10/2026', 'camila ruiz', null, 'brush', 'Sofi', null, 6000])
  filas.push(['25/10/2026', 'Camila Ruiz', null, 'Brushing', 'Sofi', 'no vino', 6000])
  filas.push(['28/10/2026', 'Camila Ruiz', null, 'brushing', 'Sofi', null, 6000])
  filas.push([null, 'Sin fecha', null, 'corte', null, null, null])
  const bytes = armarLibro([{ nombre: 'Agenda', columnas: ['Fecha', 'Nombre', 'Cel', 'Trabajo', 'Quién', 'Obs', '$'].map(t => ({ titulo: t })), filas }])
  const libro = leerLibro('Turnos 2026.xlsx', bytes)
  const hoja = { archivo: 'Turnos 2026.xlsx', hoja: 'Agenda', tabla: libro.tabla('Agenda') }
  const cols = imp.adivinarColumnas(hoja.tabla)
  ok(cols.map(c => c.campo).join(',') === 'fecha,clienta,telefono,servicio,profesional,no,importe' && !cols[5].reconocida && cols[0].reconocida,
    `7. columnas raras reconocidas: ${cols.map(c => c.campo).join(', ')} (Obs: «Revisá esta»)`)
  ok(imp.leerFecha({ v: '03/01/2026', w: '03/01/2026' }) === '2026-01-03' && imp.leerFecha({ v: 45658, w: '1/1/25' }) === '2025-01-01' && imp.leerFecha({ v: '31/12/25', w: '31/12/25' }) === '2025-12-31', '7. fechas día/mes primero (y las de Excel como número)')
  const leidos = imp.leerRegistros(hoja, cols.map(c => c.campo))
  ok(leidos.registros.length === 11 && leidos.canceladas === 2 && leidos.sinDatos === 1, `7. «cancelado» y «no vino» no cuentan; la fila sin fecha se saltea (${leidos.registros.length} visitas, ${leidos.canceladas} canceladas)`)
  const a = await imp.analizar(leidos.registros)
  const romina = a.clientas.filter(c => c.telefono === '5491152454256')
  ok(romina.length === 1 && romina[0].visitas === 8 && a.unidasPorTelefono >= 1, '7. «Romina Sosa» y «Romi Sosa» con el mismo teléfono en otro formato: la misma clienta')
  ok(a.clientas.some(c => c.existenteId === VALERIA), '7. «Vale Diaz» con +54 9 11 5555-0004 se une sola con Valeria Díaz de Velora')
  const duda = a.dudas.find(d => /camila/i.test(d.nombreA) && /camila/i.test(d.nombreB))
  ok(!!duda && duda.sugerencia === 'unir', `7. «camila ruiz» y «Camila Ruiz»: ¿son la misma? (sugiere unir: ${duda?.por})`)
  const g = (k: string) => a.servicios.find(s => s.clave === k)
  ok(g('corte')?.sugerido === CORTE && g('color')?.sugerido === COLOR && g('corte')!.veces === 8, '7. «Color + corte» cuenta en los 2 servicios; corte/CORTE juntos → Corte')
  ok(!!g('brushing') && g('brushing')!.sugerido === null && a.grupoDe.get('brush') === 'brushing', '7. «brush» se junta con «brushing» (sin servicio en Velora: hay que elegir)')
  const dec = { servicios: { brushing: 'nuevo' as const }, dudas: {}, arranque: 'contar' as const }
  const res = await imp.resumir(leidos.registros, a, dec)
  ok(res.clientas === 3 && res.nuevas === 2 && res.completan === 1 && res.visitas === 11 && res.serviciosSinElegir === 0, `7. resumen: ${res.clientas} clientas (${res.nuevas} nuevas, ${res.completan} se completa), ${res.visitas} visitas`)
  const antes = async () => (await db.select<{ v: number; c: number; f: number }[]>('SELECT (SELECT COUNT(*) FROM ventas_pos) AS v, (SELECT COUNT(*) FROM cobros_caja) AS c, (SELECT COUNT(*) FROM comprobantes_arca) AS f'))[0]
  const caja0 = await antes()
  const telVal = (await db.select<{ telefono: string }[]>('SELECT telefono FROM clientes WHERE id = ?', [VALERIA]))[0].telefono
  const pasos: string[] = []
  const r = await imp.importar({ archivos: ['Turnos 2026.xlsx'], registros: leidos.registros, analisis: a, decisiones: dec, usuario: 'Ignacio', progreso: t => pasos.push(t) })
  const caja1 = await antes()
  ok(caja0.v === caja1.v && caja0.c === caja1.c && caja0.f === caja1.f, '7. nada entra en la caja, las ventas ni lo facturado')
  const rom = (await db.select<{ id: number }[]>(`SELECT id FROM clientes WHERE telefono = '1152454256'`))[0]
  ok(!!rom && (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM visitas_importadas WHERE cliente_id = ?', [rom.id]))[0].n === 9, '7. Romina queda con 9 servicios importados (8 visitas; «Color + corte» son 2)')
  ok(await saldo(rom.id, TARJETA) === 1, `7. sellos iniciales de Romina: 8 cortes con tarjeta de 6 → arranca con ${await saldo(rom.id, TARJETA)} (los 7 primeros fueron una tarjeta completa)`)
  ok((await db.select<{ telefono: string }[]>('SELECT telefono FROM clientes WHERE id = ?', [VALERIA]))[0].telefono === telVal, '7. la clienta que ya estaba se completa, no se pisa')
  ok(r.clientas === 3 && pasos.length >= 2 && !!(await db.select<{ id: number }[]>(`SELECT id FROM productos WHERE tipo = 'servicio' AND nombre = 'Brushing'`))[0], `7. importación hecha (${r.visitas} visitas, ${r.clientas} clientas, servicio «Brushing» creado; pasos: ${pasos.join(' → ')})`)
  // 10.000 filas en menos de 30 segundos.
  const muchas = Array.from({ length: 10000 }, (_, i) => ({ archivo: 'grande.csv', fila: i + 2, fecha: sumarDias('2025-01-01', i % 600), nombre: `Clienta ${i % 1500}`, telefono: `11${String(40000000 + (i % 1500)).padStart(8, '0')}`, telefonoTexto: null, servicio: i % 4 ? 'corte' : 'brushing', profesional: 'Lu', importe: 1200000 }))
  const t0 = Date.now()
  const an = await imp.analizar(muchas)
  const rg = await imp.importar({ archivos: ['grande.csv'], registros: muchas, analisis: an, decisiones: { servicios: {}, dudas: {}, arranque: 'cero' }, usuario: 'Ignacio' })
  const seg = (Date.now() - t0) / 1000
  ok(rg.visitas === 10000 && seg < 30, `7. 10.000 filas importadas en ${seg.toFixed(1)} s`)
  await imp.deshacerImportacion(rg.importacionId)
  // Deshacer la primera: se borran las visitas y las clientas que creó (sin nada después); Valeria queda.
  const d = await imp.deshacerImportacion(r.importacionId)
  ok((await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM visitas_importadas WHERE importacion_id IN (?, ?)', [r.importacionId, rg.importacionId]))[0].n === 0
    && !(await db.select<{ id: number }[]>(`SELECT id FROM clientes WHERE telefono = '1152454256'`))[0] && !!(await db.select<{ id: number }[]>('SELECT id FROM clientes WHERE id = ?', [VALERIA]))[0]
    && d.clientasBorradas === 2, `7. deshacer: se borran las visitas y las ${d.clientasBorradas} clientas creadas; las que ya estaban quedan`)
  let otraVez = ''
  try { await imp.deshacerImportacion(r.importacionId) } catch (e) { otraVez = (e as Error).message }
  ok(/ya se deshizo/.test(otraVez), '7. no se deshace dos veces')
}

console.log('\nFidelidad: todo bien.')
