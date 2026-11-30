// Facturación de ARCA · reportes y controles (40b), contra el ARCA simulado.
import { control } from './arcaSimulada'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { useAlcanceStore } from '../../src/lib/alcance'
import { guardarConexion, guardarFacturacion, guardarFiscal, CONEXION_VACIA, FACTURACION_FABRICA } from '../../src/lib/arca/config'
import { fechaParaEmitir, leerComprobante, procesarCola, tomarPuntoVenta, encolar, RECEPTOR_CF } from '../../src/lib/arca/emitir'
import { facturarVenta, notaManual, notaDeCreditoDeDevolucion } from '../../src/lib/arca/facturar'
import { comprobantesDelPeriodo, controlNumeracion, cobradoVsFacturado, doceMeses, ivaPorAlicuota, numerosDe, paraRevisar, porTipo, proyectar, vendidoSinFactura } from '../../src/lib/arca/reporte'
import { libroIvaVentas, LARGO_ALICUOTA, LARGO_CBTE, CAMPOS_CBTE, CAMPOS_ALICUOTA } from '../../src/lib/arca/libroIva'
import { cruzar, leerMisComprobantes } from '../../src/lib/arca/cruce'
import { leerLibro } from '../../src/lib/excel/leer'
import { buscarEnPadron, leerConstancia } from '../../src/lib/arca/padron'
import { topeVigente } from '../../src/lib/arca/monotributo'
import { fechaArca } from '../../src/lib/arca/armar'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })
await useAlcanceStore.getState().cargar()
const ahora = new Date()
const hoy = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`
const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)
const venta = async (total: number, items: { n: string; t: number; iva?: string }[], forma = 'efectivo', fecha = new Date().toISOString()) => {
  const v = await id(`INSERT INTO ventas_pos (numero, subtotal, descuento, total_final, forma_pago, fecha, creado_en) VALUES (?, ?, 0, ?, ?, ?, ?)`, [Math.floor(Math.random() * 1e6), total, total, forma, fecha, fecha])
  for (const it of items) {
    const p = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, alicuota_iva) VALUES (?, 'simple', ?, 0, 10, 0, ?, ?, ?)`, [it.n, it.t, fecha, fecha, it.iva ?? null])
    await db.execute(`INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal) VALUES (?, ?, 'simple', ?, 1, ?, ?)`, [v, p, it.n, it.t, it.t])
  }
  await db.execute(`INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, venta_pos_id, creado_en) VALUES (?, ?, ?, 'Venta', ?, ?)`, [fecha, total, forma, v, fecha])
  return v
}
const periodo = { desde: `${hoy.slice(0, 8)}01`, hasta: hoy, ptoVta: null, familia: null }

// ── Responsable inscripto ───────────────────────────────────────────────────
await guardarFiscal({ cuit: '30715839209', razonSocial: 'Estudio Gómez SRL', fantasia: '', condicion: 'ri', iibb: '', inicioActividades: '', domicilio: 'Santa Fe 2100' })
await guardarConexion({ ...CONEXION_VACIA, entorno: 'homologacion', ptoVta: 3, conectado: true })
await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'arca', cuando: 'siempre' })
await tomarPuntoVenta(3, 'la Caja 1')

const receptorA = { docTipo: 80, docNro: '20123456786', condicionIva: 1, nombre: 'Lucía SA', domicilio: 'Corrientes 1234' }
const v1 = await venta(121000, [{ n: 'Servicio', t: 121000, iva: '21' }], 'tarjeta')
const fB = await facturarVenta(v1, 6)
const v2 = await venta(16032, [{ n: 'Yerba', t: 12999, iva: '21' }, { n: 'Pan', t: 3033, iva: '10.5' }], 'qr')
const fA = await facturarVenta(v2, 1, receptorA)
const v3 = await venta(55250, [{ n: 'Libro', t: 55250, iva: 'exento' }], 'efectivo')
await facturarVenta(v3, 6)
// Nota de crédito manual por ítems de la Factura A (el Pan) y nota de débito por un monto.
const nc = await notaManual(fA.id, 'nc', { concepto: '', items: [{ indice: 1, cantidad: 1 }] })
const nd = await notaManual(fB.id, 'nd', { concepto: 'Recargo por mora', monto: 12100 })
ok(nc.estado === 'autorizado' && nc.tipoCbte === 3 && nc.impTotal === 3033 && nc.asociadoId === fA.id && nd.tipoCbte === 7 && nd.impTotal === 12100,
  `notas manuales: crédito A por el ítem Pan (${nc.impTotal}) y débito B por un monto (${nd.impTotal}), asociadas`)
let pasa = false
try { await notaManual(fA.id, 'nc', { concepto: 'x', monto: 16000 }) } catch { pasa = true }
ok(pasa, 'una nota de crédito que pasa lo que queda sin acreditar no se deja')
// Ventas sin factura: una transferencia y un efectivo.
const vSin = await venta(20000, [{ n: 'Peine', t: 20000 }], 'transferencia')
await venta(30000, [{ n: 'Cepillo', t: 30000 }], 'efectivo')

const cs = await comprobantesDelPeriodo(periodo)
const n = numerosDe(cs)
const suma = cs.reduce((t, c) => t + (c.tipoCbte === 3 || c.tipoCbte === 8 ? -c.impTotal : c.impTotal), 0)
ok(n.facturado === suma && n.facturado === 121000 + 16032 + 55250 - 3033 + 12100, `total facturado = suma de los comprobantes menos las notas de crédito (${n.facturado})`)
const iva = ivaPorAlicuota(cs)
const ivaSuma = cs.reduce((t, c) => t + (c.tipoCbte === 3 ? -1 : 1) * c.impIva, 0)
ok(iva.total.iva === ivaSuma && iva.total.enA + iva.total.enB === n.facturado, `IVA por alícuota cierra: IVA ${iva.total.iva}, A ${iva.total.enA} + B ${iva.total.enB} = facturado`)
ok(iva.filas.find(r => r.alicuota === 'exento')?.neto === 55250 && n.ivaDebito === ivaSuma, 'exento aparte y el débito fiscal = el IVA del período')
const sf = await vendidoSinFactura(periodo)
ok(sf.monto === 50000 && sf.ventas === 2, `vendido sin factura: ${sf.monto} en ${sf.ventas} ventas (${sf.pct} %)`)
const medios = await cobradoVsFacturado(periodo)
ok(medios.find(m => m.medio === 'tarjeta')!.pct === 100 && medios.find(m => m.medio === 'transferencia')!.pct === 0 && medios.find(m => m.medio === 'efectivo')!.facturado === 55250, 'cobrado vs. facturado por medio de pago')

// ── Control de numeración: un salto forzado se detecta ──────────────────────
ok(controlNumeracion(cs).length === 0, 'sin saltos ni repetidos con lo emitido')
const conSalto = [...cs, { ...cs.find(c => c.tipoCbte === 6)!, numero: 9 }]
const p = controlNumeracion(conSalto)
ok(p.length === 1 && /faltan del 3 al 8/.test(p[0].texto), `salto forzado: «${p[0]?.texto}»`)
ok(controlNumeracion([...cs, { ...cs[0] }]).some(x => /repetido/.test(x.texto)), 'un número repetido se detecta')
ok(porTipo(cs).find(t => t.tipo === 6)!.desde === 1 && porTipo(cs).find(t => t.tipo === 6)!.hasta === 2, 'por tipo: rango de numeración desde–hasta')

// ── Para revisar: "Facturarlas" emite en lote y la alerta desaparece ────────
let rev = await paraRevisar(periodo)
ok(rev.electronicasSinFactura.ids.length === 1 && rev.electronicasSinFactura.ids[0] === vSin, 'alerta: 1 transferencia sin factura')
for (const vid of rev.electronicasSinFactura.ids) await facturarVenta(vid, 6, RECEPTOR_CF)
rev = await paraRevisar(periodo)
ok(rev.electronicasSinFactura.ids.length === 0, '«Facturarlas» la emitió y la alerta desaparece')
const dev = await id(`INSERT INTO devoluciones (numero, tipo, venta_pos_id, motivo, observacion, total_devuelto, procesado_por, fecha, creado_en) VALUES (9, 'venta', ?, 'Falla', '', 121000, 'I', ?, ?)`, [v1, new Date().toISOString(), new Date().toISOString()])
rev = await paraRevisar(periodo)
ok(rev.devolucionesSinNC.length === 1, 'alerta: una devolución de venta facturada sin nota de crédito')
await notaDeCreditoDeDevolucion(v1, dev, 121000)
ok((await paraRevisar(periodo)).devolucionesSinNC.length === 0, '«Hacer las notas»: la alerta desaparece')
await db.execute(`INSERT INTO clientes (nombre, telefono, email, direccion, categoria, notas, creado_en, actualizado_en, documento, tipo_doc, condicion_iva) VALUES ('Consumidor raro', '', '', '', 'General', '', ?, ?, '20123456786', 80, 5)`, [hoy, hoy])
ok((await paraRevisar(periodo)).facturaAMal.length === 1, 'alerta: Factura A a un cliente que no es inscripto ni monotributista')

// ── Libro IVA Digital: longitudes por campo ─────────────────────────────────
const todos = await comprobantesDelPeriodo(periodo)
const libro = libroIvaVentas(todos)
const lc = libro.comprobantes.split('\r\n').filter(Boolean), la = libro.alicuotas.split('\r\n').filter(Boolean)
ok(CAMPOS_CBTE.reduce((t, [, l]) => t + l, 0) === LARGO_CBTE && CAMPOS_ALICUOTA.reduce((t, [, l]) => t + l, 0) === LARGO_ALICUOTA, 'la especificación suma 266 y 62 posiciones')
ok(lc.length === libro.cantidad && lc.every(l => l.length === 266) && la.every(l => l.length === 62), `Libro IVA: ${lc.length} renglones de 266 y ${la.length} de 62`)
const renA = lc.find(l => l.slice(8, 11) === '001')!
ok(renA.slice(0, 8) === fA.fecha && renA.slice(11, 16) === '00003' && renA.slice(56, 58) === '80' && renA.slice(58, 78) === '00000000020123456786' && renA.slice(108, 123) === '000000000016032' && renA.slice(241, 242) === '2',
  'el renglón de la Factura A: fecha, tipo 001, punto de venta, CUIT, total 160,32 y 2 alícuotas')
const alA = la.filter(l => l.slice(0, 3) === '001')
ok(alA.length === 2 && alA.some(l => l.slice(43, 47) === '0005') && alA.some(l => l.slice(43, 47) === '0004'), 'las alícuotas de la Factura A: 21 % (0005) y 10,5 % (0004)')
ok(lc.some(l => l.slice(8, 11) === '006' && l.slice(242, 243) === 'E'), 'el comprobante exento va con código de operación E y alícuota 0 %')

// ── Cruce con Mis Comprobantes ──────────────────────────────────────────────
const csv = `Mis Comprobantes Emitidos - CUIT 30715839209\r\nFecha,Tipo,Punto de Venta,Número Desde,Número Hasta,Cód. Autorización,Tipo Doc. Receptor,Nro. Doc. Receptor,Denominación Receptor,Tipo Cambio,Moneda,Imp. Neto Gravado,Imp. Neto No Gravado,Imp. Op. Exentas,IVA,Imp. Total\r\n`
  + `${hoy},6 - Factura B,3,1,1,1,99,0,,1,$,1000,0,0,210,"1.210,00"\r\n`
  + `${hoy},1 - Factura A,3,1,1,1,80,20123456786,Lucía SA,1,$,132.71,0,0,27.61,"160,32"\r\n`
  + `${hoy},11 - Factura C,1,57,57,1,99,0,,1,$,500,0,0,0,"500,00"\r\n`
const enArca = leerMisComprobantes(leerLibro('mis.csv', new TextEncoder().encode(csv)).tabla(leerLibro('mis.csv', new TextEncoder().encode(csv)).hojas[0]))
const cr = cruzar(enArca, todos.filter(c => c.ptoVta === 3))
ok(enArca.length === 3 && cr.coinciden === 2 && cr.soloEnArca.length === 1 && cr.soloEnArca[0].numero === 57 && cr.soloEnVelora.length > 0,
  `cruce: ${cr.coinciden} coinciden, ${cr.soloEnArca.length} solo en ARCA (una C hecha en la página), ${cr.soloEnVelora.length} solo en Velora`)

// ── Fecha de la venta en la cola ────────────────────────────────────────────
const hace3 = new Date(Date.now() - 3 * 86400000)
const vVieja = await venta(10000, [{ n: 'Cinta', t: 10000 }], 'efectivo', hace3.toISOString())
control.sinInternet = true
const enCola = await facturarVenta(vVieja, 6)
control.sinInternet = false
ok(enCola.estado === 'pendiente', 'una venta de hace 3 días quedó en cola')
const c0 = (await leerComprobante(enCola.id))!
const f3 = await fechaParaEmitir(c0, { entorno: 'homologacion', cuit: '30715839209' }, 0)
ok(f3 === fechaArca(hace3), `sin comprobantes anteriores en ese tipo, sale con la fecha de la venta (${f3})`)
ok(await fechaParaEmitir(c0, { entorno: 'homologacion', cuit: '30715839209' }, 3) === fechaArca(), 'si el último comprobante es de hoy, sale con la de hoy (no puede ir para atrás)')
const vMuyVieja = await venta(10000, [{ n: 'Cinta', t: 10000 }], 'efectivo', new Date(Date.now() - 9 * 86400000).toISOString())
control.sinInternet = true
const enCola2 = await facturarVenta(vMuyVieja, 6)
control.sinInternet = false
ok(await fechaParaEmitir((await leerComprobante(enCola2.id))!, { entorno: 'homologacion', cuit: '30715839209' }, 0) === fechaArca(), 'una venta de productos de hace 9 días (más de 5) sale con la de hoy')
await procesarCola()

// ── Padrón ──────────────────────────────────────────────────────────────────
const d = await buscarEnPadron('20-12345678-6')
ok(d.razonSocial === 'LUCIA FERNANDEZ SA' && d.condicionIva === 1 && /CORRIENTES 1234/.test(d.domicilio), `padrón: ${d.razonSocial} · ${d.condicionTexto} · ${d.domicilio}`)
const mono = leerConstancia('<personaReturn><datosMonotributo><x/></datosMonotributo><datosGenerales><apellido>PEREZ</apellido><nombre>JUAN</nombre></datosGenerales></personaReturn>', '20111111112')
ok(mono.condicionIva === 6 && mono.razonSocial === 'PEREZ JUAN', 'padrón: un monotributista queda como Responsable Monotributo')

// ── Monotributo: topes de la tabla y proyección a mano ─────────────────────
const topes = [{ categoria: 'D', tope: 5000000000, vigenteDesde: '2026-08-01' }, { categoria: 'D', tope: 4000000000, vigenteDesde: '2026-02-01' }, { categoria: 'E', tope: 6000000000, vigenteDesde: '2026-08-01' }]
ok(topeVigente(topes, 'D', '2026-11-29')?.tope === 5000000000 && topeVigente(topes, 'D', '2026-05-01')?.tope === 4000000000, 'tope vigente: el de vigente_desde más reciente que ya empezó')
// 12 meses: 9 de $ 3.000.000 y los últimos 3 de $ 4.000.000 → acumulado $ 39.000.000; tope $ 50.000.000.
const meses = Array.from({ length: 12 }, (_, i) => ({ mes: `2026${String(i + 1).padStart(2, '0')}`, etiqueta: '', total: (i >= 9 ? 4000000 : 3000000) * 100 }))
const pr = proyectar(meses, 5000000000, new Date(2026, 11, 1))
// Ritmo $ 4.000.000/mes; cada mes suma 4 M y saca un mes de 3 M: +1 M por mes → 40, 41, … 50 (no pasa), 51 al mes 12 → noviembre 2027… a mano:
// A mano: ene 40, feb 41 … sep 48; desde oct saca meses de 4 M y queda en 48 → con tope 50 no llega.
ok(pr.acumulado === 3900000000 && pr.ritmo === 400000000 && pr.pct === 78 && pr.queda === 1100000000 && pr.llegaEn === null, `monotributo: acumulado 39 M, 78 % del tope, quedan 11 M; al ritmo de 4 M no llega (${pr.llegaEn})`)
const pr2 = proyectar(meses, 4500000000, new Date(2026, 11, 1))
ok(pr2.llegaEn === 'Julio 2027', `con tope de 45 M (a mano: ene 40, feb 41, mar 42, abr 43, may 44, jun 45, jul 46 > 45) llega en julio 2027 → ${pr2.llegaEn}`)
void doceMeses

// ── Multi-local: el filtro por local y por punto de venta ──────────────────
await db.execute(`UPDATE comprobantes_arca SET local_id = 'norte' WHERE id = ?`, [fB.id])
await db.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-a', local_id = 'centro', locales = '[{"id":"centro","nombre":"Centro"},{"id":"norte","nombre":"Norte"}]', cajas = '[{"equipo":"caja-a","nro_caja":1,"local_id":"centro"}]' WHERE id = 1`)
await db.execute(`UPDATE comprobantes_arca SET local_id = 'centro' WHERE local_id = 'local' OR local_id IS NULL`)
await useAlcanceStore.getState().cargar()
useAlcanceStore.getState().elegir('reportes', { tipo: 'local', localId: 'norte' })
const soloNorte = await comprobantesDelPeriodo(periodo)
useAlcanceStore.getState().elegir('reportes', { tipo: 'local', localId: 'centro' })
const soloCentro = await comprobantesDelPeriodo(periodo)
ok(soloNorte.length === 1 && soloNorte[0].id === fB.id && !soloCentro.some(c => c.id === fB.id), `filtro por local: Norte ${soloNorte.length}, Centro ${soloCentro.length}`)
useAlcanceStore.getState().elegir('reportes', { tipo: 'todos' })
await encolar({ tipo: 6, receptor: RECEPTOR_CF, items: [{ nombre: 'X', cantidad: 1, subtotal: 100, alicuota: '21', servicio: false }], total: 100, origen: {} }).catch(() => 0)
const porPv = await comprobantesDelPeriodo({ ...periodo, ptoVta: 4 })
ok(porPv.length === 0 && (await comprobantesDelPeriodo({ ...periodo, ptoVta: 3 })).length > 0, 'filtro por punto de venta')

db.cerrar()
console.log('✓ Facturación de ARCA · reportes: todo bien')
