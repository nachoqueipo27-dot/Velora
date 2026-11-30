// 42c: Fidelidad — sellos, premios, comisiones, niveles, vencimientos, ritmo y estados, multi-local,
// importación del historial desde Excel y facturación de un premio. Datos inventados.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { CONFIG_FIDELIDAD_FABRICA, guardarConfigFidelidad } from '../../src/lib/fidelidad/config'
import { calcularMetricas, estadoDe, recalcularMetricas, metricasDe, ritmoDe, sumarDias, visitasDe } from '../../src/lib/fidelidad/metricas'
import { sellosIniciales } from '../../src/lib/fidelidad/programas'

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

console.log('\nFidelidad: todo bien.')
