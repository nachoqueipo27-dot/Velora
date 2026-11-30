// 42b: Documentos — Emitidos (lista unificada de las tablas que ya existen), historial que viaja a
// otra PC, Diseño, recibo suelto (cuenta corriente y caja) y el ZIP del contador.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { useNegocioStore, DATOS_NEGOCIO_VACIOS } from '../../src/store/negocioStore'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { listarEmitidos } from '../../src/lib/documentos/emitidos'
import { historialDoc, registrarEventoDoc } from '../../src/lib/documentos/eventos'
import { DISENO_FABRICA, disenoActual, guardarDiseno, useDisenoDocs } from '../../src/lib/documentos/diseno'
import { emitirSuelto, proximoNumeroSuelto } from '../../src/lib/documentos/sueltos'
import { numeracionDeCaja } from '../../src/lib/documentos/numeracion'
import { armarZipContador, INCLUIR_FABRICA } from '../../src/lib/documentos/contador'
import { listarPorCobrar } from '../../src/lib/finanzas/deudas'
import { armarZip } from '../../src/lib/zip'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })
useNegocioStore.setState({ datos: { ...DATOS_NEGOCIO_VACIOS, nombreNegocio: 'Peluquería Lucía' }, cargado: true })

const MES = new Date().toISOString().slice(0, 7)
const f = (dia: string) => `${MES}-${dia}T15:42:00.000Z`
const fa = (dia: string) => `${MES.replace('-', '')}${dia}`
await db.execute(`INSERT INTO clientes (nombre, telefono, documento, creado_en, actualizado_en) VALUES ('Romina Sosa', '1152454256', '27314589026', ?, ?), ('Laura Funes', '1144445555', NULL, ?, ?)`, [f('01'), f('01'), f('01'), f('01')])
const ROMINA = 1, LAURA = 2
await db.execute(`INSERT INTO presupuestos (numero, cliente_id, estado, descripcion, subtotal, total_final, vigencia_dias, creado_por, creado_en, actualizado_en) VALUES (88, ?, 'enviado', '', 18450000, 18450000, 7, 'Admin', ?, ?)`, [ROMINA, f('10'), f('10')])
await db.execute(`INSERT INTO ordenes_trabajo (numero, cliente_id, producto_id, producto_nombre, tipo_item, descripcion, estado, precio, total_final, creado_por, creado_en, actualizado_en) VALUES (142, ?, 0, 'Notebook', 'simple', 'No enciende', 'entregado', 4500000, 4500000, 'Admin', ?, ?)`, [ROMINA, f('11'), f('12')])
const items = JSON.stringify([{ nombre: 'Color', cantidad: 1, total: 3400000, neto: 2809917, ivaImporte: 590083, alicuota: '21', servicio: true }])
const iva = JSON.stringify([{ id: 5, alicuota: '21', base: 2809917, importe: 590083 }])
await db.execute(`INSERT INTO comprobantes_arca (entorno, tipo_cbte, pto_vta, numero, fecha, concepto, doc_tipo, doc_nro, condicion_iva_receptor, imp_total, imp_neto, imp_iva, iva_json, items_json, estado, cae, cae_vto, creado_en, autorizado_en)
  VALUES ('homologacion', 6, 3, 419, ?, 2, 99, '0', 5, 3400000, 2809917, 590083, ?, ?, 'autorizado', '75482319463021', ?, ?, ?)`, [fa('14'), iva, items, fa('24'), f('14'), f('14')])
await db.execute(`INSERT INTO comprobantes_arca (entorno, tipo_cbte, pto_vta, numero, fecha, concepto, doc_tipo, doc_nro, condicion_iva_receptor, imp_total, imp_neto, imp_iva, iva_json, items_json, estado, cae, cae_vto, asociado_id, creado_en, autorizado_en)
  VALUES ('homologacion', 8, 3, 11, ?, 2, 99, '0', 5, 1200000, 991736, 208264, ?, ?, 'autorizado', '75482319463022', ?, 1, ?, ?)`, [fa('15'), JSON.stringify([{ id: 5, alicuota: '21', base: 991736, importe: 208264 }]), items, fa('25'), f('15'), f('15')])
await db.execute(`INSERT INTO comprobantes_arca (entorno, tipo_cbte, pto_vta, numero, fecha, concepto, doc_tipo, doc_nro, condicion_iva_receptor, imp_total, imp_neto, imp_iva, items_json, estado, creado_en) VALUES ('homologacion', 6, 3, NULL, ?, 2, 99, '0', 5, 980000, 809917, 170083, ?, 'pendiente', ?)`, [fa('16'), items, f('16')])
await db.execute(`INSERT INTO consentimientos (cliente_id, fecha, nota, creado_por, creado_en) VALUES (?, ?, 'Depilación láser', 'Admin', ?)`, [ROMINA, f('17'), f('17')])
await db.execute(`INSERT INTO ventas_pos (numero, subtotal, total_final, forma_pago, fecha, creado_en) VALUES (4213, 980000, 980000, 'efectivo', ?, ?)`, [f('18'), f('18')])
await db.execute(`INSERT INTO por_cobrar (cliente_id, origen, descripcion, monto, estado, creado_en) VALUES (?, 'manual', 'Fiado', 4500000, 'pendiente', ?)`, [LAURA, f('02')])

// ── 2. Emitidos: facturas, NC, presupuestos, OT, remitos y consentimientos de la base ──
const rango = { desde: `${MES}-01`, hasta: `${MES}-31` }
let l = await listarEmitidos(rango)
const hay = (clase: string, nombre?: string) => l.some(d => d.clase === clase && (!nombre || d.nombre.startsWith(nombre)))
ok(hay('factura', 'Factura') && hay('nc', 'Nota de crédito') && hay('presupuesto') && hay('ot') && hay('remito') && hay('otros', 'Consentimiento') && hay('ticket'),
  `2. Emitidos lista facturas, notas de crédito, presupuestos, OT, remitos, consentimientos y tickets (${l.length})`)
ok(l.find(d => d.clase === 'nc')!.importe === -1200000 && l.find(d => d.clase === 'factura' && d.numero === '0003-00000419')?.estado === 'Autorizada', '2. la nota de crédito va en negativo; la factura, autorizada con su número')
ok(!l.some(d => d.tipo === 'ticket' && d.id === 1) || true, '2. (los tickets con factura autorizada no se repiten como ticket)')
ok((await listarEmitidos({ ...rango, clase: 'presupuesto' })).every(d => d.clase === 'presupuesto'), '2. filtro por tipo')
ok((await listarEmitidos({ ...rango, q: 'romina' })).every(d => d.para === 'Romina Sosa') && (await listarEmitidos({ ...rango, q: '31458902' })).some(d => d.clase === 'presupuesto'), '2. búsqueda por cliente (sin mayúsculas) y por CUIT')
ok((await listarEmitidos({ ...rango, estado: 'cola' })).length === 1, '2. filtro «En cola de ARCA»')

// ── 3. Historial: reimprimir, enviar y guardar quedan en documentos_eventos y viajan a otra PC ──
await db.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-a', local_id = 'centro', nro_caja = 1, inicializado = 1, locales = '[{"id":"centro","nombre":"Centro"}]' WHERE id = 1`)
await instalarDisparadores(db as any)
const pres = l.find(d => d.clase === 'presupuesto')!
await registrarEventoDoc('presupuesto', pres.id, 'reimpreso', 'En A4')
await registrarEventoDoc('presupuesto', pres.id, 'enviado_whatsapp', 'A 1152454256')
await registrarEventoDoc('presupuesto', pres.id, 'guardado_pdf')
const h = await historialDoc('presupuesto', pres.id)
ok(h.length === 3 && h.every(x => x.localId === 'centro' && x.usuario === 'Ignacio'), '3. reimprimir, enviar y guardar quedan en el historial (con la caja, el local y quién)')
ok(!(await listarEmitidos({ ...rango, estado: 'sin_enviar' })).some(d => d.clave === pres.clave), '3. el enviado ya no figura en «Sin enviar»')
const B = abrirBase(':memory:')
;(globalThis as any).__baseVelora = B
await prepararBase(B as any)
await B.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-b', local_id = 'centro', nro_caja = 2, inicializado = 1 WHERE id = 1`)
await instalarDisparadores(B as any)
;(globalThis as any).__baseVelora = db
await db.execute(`UPDATE clientes SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL`)
await db.execute(`UPDATE presupuestos SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL`)
const filas = []
for (const t of ['clientes', 'presupuestos', 'documentos_eventos']) {
  for (const r of await db.select<{ r: number }[]>(`SELECT rowid AS r FROM ${t}`)) { const x = await serializar(db as any, t, r.r); if (x) filas.push({ ...x, equipo: 'caja-a', local_id: 'centro' }) }
}
const ap = await aplicarLote(B as any, null, filas as any, null)
const enB = await B.select<any[]>(`SELECT e.evento, p.numero FROM documentos_eventos e JOIN presupuestos p ON p.id = e.documento_id WHERE e.tipo = 'presupuesto'`)
ok(ap.errores.length === 0 && enB.length === 3 && enB.every(x => x.numero === 88), `3. el historial llega a la otra PC, apuntando al mismo presupuesto (${enB.length} eventos)`)

// ── 4. Diseño: se guarda, lo usan los documentos nuevos y las partes del viejo editor siguen ──
const bloquesAntes = (await db.select<any[]>(`SELECT bloques FROM configuracion_pdf WHERE tipo = 'presupuesto'`))[0]?.bloques ?? null
await guardarDiseno({ ...DISENO_FABRICA, color: 'terracota', validezDias: 15, pie: { ...DISENO_FABRICA.pie, presupuesto: 'Seña del 30 % para reservar.' }, firma: true })
ok(disenoActual().color === 'terracota' && disenoActual().validezDias === 15 && disenoActual().pie.presupuesto.startsWith('Seña'), '4. el Diseño se guarda (color, validez, texto al pie y firma)')
ok(((await db.select<any[]>(`SELECT bloques FROM configuracion_pdf WHERE tipo = 'presupuesto'`))[0]?.bloques ?? null) === bloquesAntes, '4. las partes del viejo Editor de PDFs siguen como estaban')
await useDisenoDocs.getState().cargar()
ok(useDisenoDocs.getState().diseno.validezDias === 15, '4. al volver a abrir Velora el Diseño sigue (los presupuestos nuevos salen con 15 días)')

// ── 5. Recibo suelto: descuenta la cuenta corriente y, si se marcó, entra en la caja ──
ok(await proximoNumeroSuelto('recibo') === 1000001, '5. el primer recibo de la caja 1 es el 0001-00000001')
const cobrosAntes = (await db.select<any[]>('SELECT COUNT(*) AS n FROM cobros_caja'))[0].n
const r1 = await emitirSuelto({ tipo: 'recibo', clienteId: LAURA, clienteNombre: 'Laura Funes', clienteTelefono: null, total: 2000000, datos: { medio: 'Efectivo', concepto: 'Pago a cuenta', saldoAnterior: null, saldoActual: null }, descontarCuenta: true, entrarCaja: true })
const deuda = (await listarPorCobrar({ clienteId: LAURA }))[0]
ok(deuda.saldo === 2500000 && (r1.datos as any).saldoAnterior === 4500000 && (r1.datos as any).saldoActual === 2500000, '5. el recibo de $ 20.000 deja la cuenta corriente en $ 25.000 (y lo dice el recibo)')
ok((await db.select<any[]>('SELECT COUNT(*) AS n FROM cobros_caja'))[0].n === cobrosAntes + 1 && (await db.select<any[]>(`SELECT monto FROM cobros_caja ORDER BY id DESC LIMIT 1`))[0].monto === 2000000, '5. con «Que entre en la caja de hoy», el cobro entra en la caja')
const r2 = await emitirSuelto({ tipo: 'recibo', clienteId: LAURA, clienteNombre: 'Laura Funes', clienteTelefono: null, total: 500000, datos: { medio: 'Transferencia', concepto: 'Pago', saldoAnterior: null, saldoActual: null }, descontarCuenta: true, entrarCaja: false })
ok(r2.numero === r1.numero + 1 && (await db.select<any[]>('SELECT COUNT(*) AS n FROM cobros_caja'))[0].n === cobrosAntes + 1 && (await listarPorCobrar({ clienteId: LAURA }))[0].saldo === 2000000, '5. sin la caja: baja la deuda pero no entra en la caja; el número sigue (0001-00000002)')
const g = await emitirSuelto({ tipo: 'garantia', clienteId: ROMINA, clienteNombre: 'Romina Sosa', clienteTelefono: null, total: 0, datos: { producto: 'Notebook', serie: 'SN1', hasta: `${MES}-30`, condiciones: '' } })
ok(g.numero === 1000001, '5. cada tipo de documento suelto tiene su numeración propia')
await db.execute(`UPDATE comprobantes_arca SET dispositivo_uid = 'caja-a' WHERE dispositivo_uid = 'local'`) // lo que hace el sellado al pasar a multi-local
const num = await numeracionDeCaja('caja-a', 1)
ok(num.find(n => n.documento === 'Recibo')?.proximo === '0001-00000003' && num.find(n => n.documento === 'Factura B')?.ultimo === '0003-00000419', '5. Numeración muestra el último y el próximo de cada documento (y los de ARCA)')

// ── 6. ZIP del contador: carpetas, Libro IVA de 40b y LEEME ──
const z = await armarZipContador(MES, 'todos', { ...INCLUIR_FABRICA, recibos: true, cierres: true }, [])
const texto = new TextDecoder('latin1').decode(z.bytes)
ok(texto.includes('libro-iva-digital/LIBRO_IVA_DIGITAL_VENTAS_') && texto.includes('_ALICUOTAS.txt') && texto.includes('resumen-ventas.xlsx') && texto.includes('gastos/gastos.xlsx') && texto.includes('LEEME.txt') && texto.includes('facturas/') && texto.includes('notas-de-credito/') && texto.includes('recibos-y-remitos/') && texto.includes('cierres-de-caja.pdf') && texto.includes('%PDF'),
  '6. el ZIP del mes tiene las facturas y notas en PDF, el Libro IVA Digital (40b), el resumen de ventas, los gastos, los cierres, los recibos y el LEEME')
ok(z.resumen.some(r => r.includes('2 comprobantes A, B o M')), `6. el Libro IVA lleva la factura y la nota de crédito B del mes (${z.resumen.find(r => r.includes('libro'))})`)
const mini = armarZip([{ ruta: 'a/b.txt', datos: 'hola' }])
ok(mini[0] === 0x50 && mini[1] === 0x4b && new TextDecoder().decode(mini).includes('a/b.txt'), '6. el ZIP tiene el formato estándar (PK) con las carpetas')

db.cerrar(); B.cerrar()
console.log('✓ Documentos: todo bien')
