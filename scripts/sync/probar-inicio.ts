// Inicio nuevo (45): "Para atender" con 1 PC (stock bajo y una OT para hoy, sin selector ni "Mis cajas
// y locales"), multi-local (una caja que cerró con diferencia se ve en las dos tarjetas, también en la
// otra caja del local después de sincronizar) y los dos estados de Actualizaciones.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { puedeElegirAlcance, useAlcanceStore } from '../../src/lib/alcance'
import { armarAvisos, recolectar, tarjetasVisibles, SIN_DATOS, fechaLocal, type VeModulos } from '../../src/lib/paraAtender'
import { misCajasHoy } from '../../src/lib/inicioTarjetas'
import type { ListaDispositivos } from '../../src/lib/dispositivos'
import { _paraPruebas, hayNovedadSinVer, marcarNotasVistas, tarjetaActualizacion, useActualizacion } from '../../src/lib/actualizador'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
type Base = ReturnType<typeof abrirBase>
const usar = (b: Base) => { ;(globalThis as any).__baseVelora = b; useAlcanceStore.setState({ info: null, elegido: {} }) }
const TODO: VeModulos = { caja: true, agenda: true, inventario: true, proveedores: true, ot: true, presupuestos: true, finanzas: false, configuracion: true }
const ya = new Date().toISOString()
const hoy = fechaLocal()
const diaCaja = ya.slice(0, 10)

// ── 1. Con 1 PC ─────────────────────────────────────────────────────────────
const U = abrirBase(':memory:')
usar(U)
await prepararBase(U as any)
await useAlcanceStore.getState().cargar()
ok(!puedeElegirAlcance(), '1 PC: el selector de alcance no aparece')
ok((await misCajasHoy(async () => { throw new Error('con 1 PC no se pide la presencia') })) === null, '1 PC: no hay "Mis cajas y locales" (y no se pide la presencia)')
ok(armarAvisos(await recolectar(TODO), TODO).length === 0, 'sin nada pendiente: lista vacía ("Todo en orden")')

const cli = Number((await U.execute(`INSERT INTO clientes (nombre, creado_en, actualizado_en) VALUES ('Romina', ?, ?)`, [ya, ya])).lastInsertId)
const prod = Number((await U.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES ('Shampoo', 'simple', 100000, 0, 2, 5, ?, ?)`, [ya, ya])).lastInsertId)
await U.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en) VALUES ('Collar', 'simple', 100000, 0, 20, 5, ?, ?)`, [ya, ya])
const ot = Number((await U.execute(`INSERT INTO ordenes_trabajo (numero, cliente_id, producto_id, tipo_item, producto_nombre, estado, precio, total_final, creado_por, creado_en, actualizado_en, fecha_entrega)
  VALUES (118, ?, ?, 'simple', 'Arreglo', 'en_proceso', 100000, 100000, 'Ignacio', ?, ?, ?)`, [cli, prod, ya, ya, hoy])).lastInsertId)
const d1 = await recolectar(TODO)
ok(d1.stockBajo === 1, 'un producto con stock bajo (2 de mínimo 5); el que tiene 20 no')
ok(d1.otsEntreganHoy.cantidad === 1 && d1.otsEntreganHoy.primera?.numero === 118, 'una OT que se entrega hoy y sigue en curso')
let avisos = armarAvisos(d1, TODO)
const stock = avisos.find(a => a.etiqueta === 'STOCK'), otHoy = avisos.find(a => a.clave === 'ot-hoy')
ok(!!stock && stock.texto === '1 producto con stock bajo' && stock.accion === 'Armar pedido' && 'ir' in stock.destino && stock.destino.seccion === 'que-pedir', 'STOCK: "1 producto con stock bajo" → Armar pedido (Qué pedir)')
ok(!!otHoy && otHoy.texto === 'OT #118 se entrega hoy y sigue en curso' && 'ir' in otHoy.destino && otHoy.destino.id === ot, 'OT: "OT #118 se entrega hoy y sigue en curso" → abre la orden')
ok(avisos.indexOf(otHoy!) < avisos.indexOf(stock!), 'ordenadas por urgencia: la OT de hoy antes que el stock bajo')
ok(armarAvisos(d1, { ...TODO, inventario: false, ot: false }).length === 0, 'quien no ve Productos ni OT no recibe esos avisos')

// Más de 4: las 3 primeras y "y N más".
const muchos = armarAvisos({ ...SIN_DATOS, stockBajo: 9, turnosSinConfirmar: 2, otsListas: 1, recepcionesAbiertas: 1, presupuestosVencenSemana: 2, cierresConDiferencia: [{ caja: 'Caja 2', diferencia: -230000 }] }, TODO)
const t = tarjetasVisibles(muchos)
ok(muchos.length === 6 && t.tarjetas.length === 3 && t.resto === 3, 'con 6 avisos: 3 tarjetas y "y 3 más"')
ok(muchos[0].etiqueta === 'CAJA' && muchos[0].texto === 'Caja 2 cerró con diferencia de −$ 2.300', 'la caja con diferencia va primero, con el monto')
ok(muchos.map(a => a.etiqueta).join() === 'CAJA,TURNOS,OT,STOCK,RECEPCIÓN,PRESUPUESTOS', 'orden: CAJA, TURNOS, OT, STOCK, RECEPCIÓN, PRESUPUESTOS')
ok(muchos.find(a => a.etiqueta === 'TURNOS')!.accion === 'Avisar por WhatsApp', 'TURNOS → "Avisar por WhatsApp" (abre «Para avisar hoy»)')
ok(tarjetasVisibles(muchos.slice(0, 4)).resto === 0, 'con 4 justas, las 4 tarjetas sin "y N más"')

// ── 2. Multi-local: dos cajas del Centro y una de Norte ─────────────────────
const locales = '[{"id":"centro","nombre":"Local Centro"},{"id":"norte","nombre":"Local Norte"}]'
const cajas = '[{"equipo":"caja-1","nro_caja":1,"local_id":"centro"},{"equipo":"caja-2","nro_caja":2,"local_id":"centro"},{"equipo":"caja-n","nro_caja":3,"local_id":"norte"}]'
const C1 = abrirBase(':memory:'), C2 = abrirBase(':memory:')
const pcs: [Base, string, string, number][] = [[C1, 'caja-1', 'centro', 1], [C2, 'caja-2', 'centro', 2]]
for (const [b, e, l, n] of pcs) {
  usar(b)
  await prepararBase(b as any)
  await b.execute('UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, nro_caja = ?, inicializado = 1, cajas = ?, locales = ? WHERE id = 1', [e, l, n, cajas, locales])
  await instalarDisparadores(b)
}
async function viajar(origen: Base, destinos: Base[]) {
  const [, equipo, local] = pcs.find(p => p[0] === origen)!
  const salida = await origen.select<{ tabla: string; id_local: number }[]>('SELECT DISTINCT tabla, id_local FROM _sync_salida ORDER BY id')
  const filas = []
  for (const s of salida) { const f = await serializar(origen, s.tabla, s.id_local); if (f) filas.push({ ...f, equipo, local_id: local }) }
  await origen.execute('DELETE FROM _sync_salida')
  for (const d of destinos) { const r = await aplicarLote(d, null, filas, null); if (r.errores.length) { console.error(r.errores); process.exit(1) } }
}
usar(C1)
await C1.execute(`INSERT INTO aperturas_caja (fecha, empleado_nombre, fondo_inicial, abierta_en, dispositivo_uid, local_id) VALUES (?, 'Lucía Fernández', 2000000, ?, 'caja-1', 'centro')`, [diaCaja, ya])
await viajar(C1, [C2])
usar(C2)
await C2.execute(`INSERT INTO aperturas_caja (fecha, empleado_nombre, fondo_inicial, abierta_en, dispositivo_uid, local_id) VALUES (?, 'Tomás', 2000000, ?, 'caja-2', 'centro')`, [diaCaja, ya])
await C2.execute(`INSERT INTO cierres_caja (fecha, total_efectivo, cerrado_por, creado_en, efectivo_esperado, efectivo_contado, diferencia_efectivo, dispositivo_uid, local_id)
  VALUES (?, 5000000, 'Tomás', ?, 5000000, 4770000, -230000, 'caja-2', 'centro')`, [diaCaja, ya])
await viajar(C2, [C1])

const lista = (deC1EnLinea: boolean): ListaDispositivos => ({
  licencia: { clave_final: 'X', max_equipos: 4 }, locales: [], leido: ya,
  dispositivos: [
    { id: 1, id_equipo: 'caja-1', en_linea: deC1EnLinea, usuario_actual: 'Lucía Fernández', ultimo_contacto: ya } as any,
    { id: 2, id_equipo: 'caja-2', en_linea: true, usuario_actual: null, ultimo_contacto: ya } as any,
  ],
})
for (const [b, nombre] of [[C1, 'Caja 1'], [C2, 'Caja 2']] as const) {
  usar(b)
  const d = await recolectar(TODO)
  ok(d.cierresConDiferencia.length === 1 && d.cierresConDiferencia[0].caja === 'Caja 2' && d.cierresConDiferencia[0].diferencia === -230000,
    `${nombre}: «Para atender» ve que la Caja 2 cerró con −$ 2.300`)
  const m = await misCajasHoy(async () => lista(true))
  const c2 = m?.filas.find(f => f.equipo === 'caja-2'), c1 = m?.filas.find(f => f.equipo === 'caja-1')
  ok(!!m && m.filas.length === 2 && !m.filas.some(f => f.equipo === 'caja-n'), `${nombre}: «Mis cajas y locales» con las 2 cajas del Centro (Norte no: es otro local)`)
  ok(!!c2 && c2.estado === 'cerrada' && c2.conDiferencia && /^Cerrada a las \d+:\d\d · Diferencia −\$ 2\.300$/.test(c2.detalle), `${nombre}: Caja 2 · "Cerrada a las … · Diferencia −$ 2.300"`)
  ok(!!c1 && c1.estado === 'abierta' && c1.nombre === 'Caja 1 · Local Centro' && /^Abierta · Lucía · desde las /.test(c1.detalle), `${nombre}: Caja 1 · "Abierta · Lucía · desde las …"`)
  ok(m!.total.dispositivos === 2, `${nombre}: fila "Total de hoy" con 2 dispositivos`)
}
usar(C2)
const sinConexion = (await misCajasHoy(async () => lista(false)))!.filas.find(f => f.equipo === 'caja-1')!
ok(sinConexion.estado === 'sin_conexion' && sinConexion.detalle.startsWith('Sin conexión'), 'una caja abierta que no da señales: "Sin conexión"')

// ── 4. Actualizaciones: los dos estados del diseño ──────────────────────────
usar(U)
_paraPruebas.ponerDescargada({ version: '4.1.0', body: '', date: '', install: async () => {} } as any, {
  version: '4.1.0', fecha: null,
  notas: [{ tipo: 'Nuevo', titulo: 'Vinculá varias cajas o locales.' }, { tipo: 'Nuevo', titulo: 'Inicio con avisos.' }, { tipo: 'Mejora', titulo: 'El cierre muestra la diferencia.' }, { tipo: 'Arreglo', titulo: 'Una cuarta.' }],
})
useActualizacion.setState({ instalada: '4.0.4', notasVistas: '4.0.4' })
let tj = tarjetaActualizacion(useActualizacion.getState())
ok(tj.hayNueva && tj.chip === 'Nueva versión' && tj.titulo === 'Velora 4.1.0 está lista' && tj.sub === 'Tenés la 4.0.4 · se instala en 1 minuto, sin perder datos' && tj.lista,
  '«hay nueva»: chip "Nueva versión", "Velora 4.1.0 está lista" y se puede instalar')
ok(tj.cambiosTitulo === 'QUÉ TRAE LA 4.1.0', '   … con "QUÉ TRAE LA 4.1.0" (la tarjeta muestra hasta 3 novedades)')
ok(hayNovedadSinVer(useActualizacion.getState()), 'punto en "Inicio" del menú: hay una versión nueva sin ver')
await marcarNotasVistas()
ok(!hayNovedadSinVer(useActualizacion.getState()), '   … y se apaga al abrir el Inicio')
_paraPruebas.ponerAlDia('4.1.0', '2026-12-06T14:00:00Z')
tj = tarjetaActualizacion(useActualizacion.getState())
ok(!tj.hayNueva && tj.chip === 'Estás al día' && tj.titulo === 'Velora 4.1.0' && tj.sub === 'Instalada el 6 de diciembre' && !tj.lista && tj.cambiosTitulo === 'LO NUEVO DE ESTA VERSIÓN',
  '«al día»: "Estás al día", "Velora 4.1.0", "Instalada el 6 de diciembre" y lo nuevo de esta versión')
ok(!hayNovedadSinVer(useActualizacion.getState()), '   … las novedades de la 4.1.0 ya se vieron: sin punto')
console.log('\nInicio: todo OK')
