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
