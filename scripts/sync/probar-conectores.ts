// 42: conectores de Tiendanube y Mercado Libre SIN cuentas reales: las dos APIs y Supabase simulados
// (scripts/sync/simuladores) con el mismo código que corre en las Edge Functions.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { usePosStore } from '../../src/store/posStore'
import { ejecutar, instalarDisparadores, sqlSellar } from '../../src/sync/disparadores'
import { asegurarStockInicial, rehacerStock, sqlMovimientoStock } from '../../src/sync/stock'
import { configurarApiConectores } from '../../src/lib/conectores/api'
import { guardarConector, leerConector } from '../../src/lib/conectores/datos'
import { aceptarStockDistinto, confirmarVinculacion, leerYVincular, prepararConector, vincularManual } from '../../src/lib/conectores/vincular'
import { encolarTodo } from '../../src/lib/conectores/cola'
import { vueltaConectores } from '../../src/lib/conectores/procesar'
import { normalizarOrdenML, parecePack } from '../../supabase/functions/_shared/conectores-core'
import { TiendanubeSim } from './simuladores/tiendanube'
import { MercadoLibreSim } from './simuladores/mercadolibre'
import { crearServidor } from './simuladores/servidor'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })

const ahora = '2026-12-10T12:00:00.000Z'
const producto = async (nombre: string, o: { sku?: string; codigo?: string; stock: number; precio?: number; tipo?: string }) => {
  await db.execute(`INSERT INTO productos (nombre, tipo, precio, codigo_sku, stock, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)`, [nombre, o.tipo ?? 'simple', o.precio ?? 480000, o.sku ?? null, o.stock, ahora, ahora])
  const id = (await db.select<any[]>('SELECT MAX(id) AS id FROM productos'))[0].id as number
  if (o.codigo) await db.execute(`INSERT INTO productos_codigos (producto_id, codigo, tipo, creado_en) VALUES (?, ?, 'unidad', ?)`, [id, o.codigo, ahora])
  return id
}
const YERBA = await producto('Yerba mate 1 kg', { sku: 'YER-1', codigo: '7790070012340', stock: 55 })
const ACEITE = await producto('Aceite de girasol 1,5 L', { codigo: '7790002', stock: 12 })
const LECHE = await producto('Leche entera 1 L', { codigo: '7790080054321', stock: 42 })
const AZUCAR = await producto('Azúcar 1 kg', { sku: 'AZU-1', stock: 20, precio: 140000 })
const GALLETITAS = await producto('Galletitas de agua', { codigo: '7790040011223', stock: 30, precio: 90000 })
const COMBO = await producto('Combo desayuno', { sku: 'COMBO-1', stock: 0, tipo: 'conjunto', precio: 600000 })
await db.execute(`INSERT INTO conjunto_componentes (conjunto_id, componente_id, cantidad) VALUES (?, ?, 1), (?, ?, 2)`, [COMBO, YERBA, COMBO, GALLETITAS])
const stock = async (id: number) => (await db.select<any[]>('SELECT stock FROM productos WHERE id = ?', [id]))[0].stock as number
const venderEnElLocal = async (id: number, nombre: string, cantidad: number) => {
  usePosStore.setState({ carrito: [{ productoId: id, tipoItem: 'simple', nombre, precioUnitario: 480000, cantidad, descuentoItem: 0, subtotal: 480000 * cantidad, imagen: null, unidadMedida: 'unidad' } as any], formaPago: 'efectivo' })
  await usePosStore.getState().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: 480000 * cantidad }] })
}
const vuelta = async () => { await new Promise(r => setTimeout(r, 3)); return vueltaConectores() }

// ── Simuladores ──────────────────────────────────────────────────────────────
const tn = new TiendanubeSim()
tn.producto(1001, 'Yerba mate 1 kg', [{ id: 2001, sku: 'YER-1', stock: 55, price: '4800.00' }])
tn.producto(1002, 'Aceite de girasol 1,5 L', [{ id: 2002, barcode: '7790002', stock: 12 }])
tn.producto(1003, 'Remera estampada', [{ id: 2003, stock: 5, values: ['S'] }, { id: 2004, stock: 3, values: ['M'] }])
tn.producto(1004, 'Leche entera 1 L', [{ id: 2005, barcode: '7790080054321', stock: 45 }])
const ml = new MercadoLibreSim()
ml.item('MLA1', { titulo: 'Azúcar 1 kg', sku: 'AZU-1', stock: 20, precio: 1400 })
ml.item('MLA2', { titulo: 'Galletitas de agua x12', gtin: '7790040011223', stock: 2 })
ml.item('MLA3', { titulo: 'Azúcar 1 kg Full', sku: 'AZU-1', stock: 100, full: true })
ml.item('MLA4', { titulo: 'Combo desayuno', sku: 'COMBO-1', stock: 15, precio: 6000 })
ml.item('MLA5', { titulo: 'Cinta aisladora negra', stock: 4, estado: 'paused' })
const srv = crearServidor(tn, ml)
configurarApiConectores(srv.llamar)

ok(parecePack('Galletitas de agua x12') && parecePack('Kit mate completo') && !parecePack('Yerba mate 1 kg'), 'packs y combos se reconocen por el título')

// ── 1. Vinculación por SKU y por código; lo no vinculado va a revisar; nada se publica antes de confirmar
srv.conectar('tiendanube')
ok(await prepararConector('tiendanube') && (await leerConector('tiendanube')).estado === 'vinculando', 'después de autorizar, Tiendanube queda «vinculando»')
await guardarConector('tiendanube', { stockSeguridad: 2 })
const avances: number[] = []
const rTN = await leerYVincular('tiendanube', a => avances.push(a.leidos))
const v = async (conector: string, externo: string, variante = '') => (await db.select<any[]>('SELECT * FROM vinculos_online WHERE conector = ? AND externo = ? AND variante = ?', [conector, externo, variante]))[0]
ok(rTN.leidos === 5 && avances.length >= 1, `1. se leyeron las 5 variantes de Tiendanube (${rTN.leidos})`)
ok((await v('tiendanube', '1001', '2001')).estado === 'vinculado' && (await v('tiendanube', '1001', '2001')).como === 'sku' && (await v('tiendanube', '1001', '2001')).producto_id === YERBA, '1. Yerba se vinculó por SKU')
ok((await v('tiendanube', '1002', '2002')).estado === 'vinculado' && (await v('tiendanube', '1002', '2002')).como === 'codigo', '1. Aceite se vinculó por código de barras')
ok((await v('tiendanube', '1003', '2003')).estado === 'revisar' && (await v('tiendanube', '1003', '2003')).motivo === 'sin_codigo', '1. la remera sin código va a «Para revisar»')
ok((await v('tiendanube', '1004', '2005')).motivo === 'stock_distinto' && rTN.stockDistinto === 1, '1. la leche con otro stock online (45 vs 42) va a revisar')
await venderEnElLocal(YERBA, 'Yerba mate 1 kg', 1)
await vuelta()
ok(tn.cambios().length === 0, '1. NADA se publica antes de confirmar (aunque se venda en el local)')
await aceptarStockDistinto('tiendanube')
await confirmarVinculacion('tiendanube')
ok((await leerConector('tiendanube')).estado === 'activo', '1. «Confirmar y empezar a sincronizar» lo deja activo')
let r = await vuelta()
ok(tn.variante(2001).stock === 52 && tn.variante(2002).stock === 10 && tn.variante(2005).stock === 40, `1. al confirmar se publica el stock de Velora menos 2 de seguridad (yerba 54−2=52: ${tn.variante(2001).stock})`)
ok(tn.variante(2003).stock === 5, '1. lo que está para revisar no se toca')

// ── 2. Venta en el local: stock nuevo con seguridad; a 0 se pausa y al reponer se reactiva
tn.llamadas = []
await venderEnElLocal(YERBA, 'Yerba mate 1 kg', 3)
r = await vuelta()
ok(tn.variante(2001).stock === 49 && r.cola?.publicados === 1, `2. venta de 3 yerbas en el local → online 51−2 = 49 (${tn.variante(2001).stock})`)
await venderEnElLocal(ACEITE, 'Aceite de girasol 1,5 L', 11)
await vuelta()
ok(tn.variante(2002).stock === 0 && tn.productos.find(p => p.id === 1002).published === false, '2. el aceite queda en 1 (menos 2 de seguridad = 0): el producto se pausa')
ok((await v('tiendanube', '1002', '2002')).pausado === 1, '2. queda marcado como pausado por Velora')
await ejecutar(db as any, ['BEGIN;', ...sqlMovimientoStock({ productoId: ACEITE, tipo: 'entrada', cantidad: 10, motivo: 'Ingreso #0001', ahora: new Date().toISOString() }, { suma: 10 }), 'COMMIT;'])
await vuelta()
ok(tn.variante(2002).stock === 9 && tn.productos.find(p => p.id === 1002).published === true, '2. al reponer 10: online 9 y el producto se reactiva')

// ── 3. 10 ventas seguidas del mismo producto: se publica una vez con el valor final
tn.llamadas = []
for (let i = 0; i < 10; i++) await venderEnElLocal(YERBA, 'Yerba mate 1 kg', 1)
ok((await db.select<any[]>('SELECT COUNT(*) AS n FROM conectores_cola WHERE producto_id = ?', [YERBA]))[0].n === 1, '3. diez ventas dejan una sola fila en la cola')
await vuelta()
const putsYerba = tn.cambios().filter(l => l.ruta === '/products/1001/variants/2001')
ok(putsYerba.length === 1 && putsYerba[0].cuerpo.stock === 39, `3. se publicó una sola vez, con el valor final (41−2 = 39): ${putsYerba.map(p => p.cuerpo.stock).join(', ')}`)

// ── 4. Orden pagada de Tiendanube y de Mercado Libre: venta, stock y comisiones; la misma orden dos veces, una venta
tn.orden({ id: 5001, number: 1043, payment_status: 'paid', cliente: 'Lucía Fernández', envioVendedor: '1500.00', items: [{ product_id: 1001, variant_id: 2001, quantity: 2, price: '4800.00', name: 'Yerba mate 1 kg' }] })
await srv.llegaOrden('tiendanube', '5001')
const antes = await stock(YERBA)
r = await vuelta()
const vo = (await db.select<any[]>(`SELECT * FROM ventas_online WHERE conector = 'tiendanube' AND externo = '5001'`))[0]
const vp = (await db.select<any[]>('SELECT * FROM ventas_pos WHERE id = ?', [vo?.venta_pos_id]))[0]
ok(vo?.estado === 'registrada' && vp?.canal === 'tiendanube' && vp?.forma_pago === 'tiendanube' && vp?.total_final === 960000, '4. la orden #1043 de Tiendanube es una venta de $ 9.600 con canal y medio Tiendanube')
ok(await stock(YERBA) === antes - 2, '4. bajó 2 el stock de la yerba en el local')
ok((await db.select<any[]>(`SELECT COUNT(*) AS n FROM gastos_operativos WHERE categoria = 'Envíos online' AND monto = 150000`))[0].n === 1, '4. el envío a cargo del vendedor ($ 1.500) va a Finanzas como gasto')
ok((await db.select<any[]>(`SELECT COUNT(*) AS n FROM clientes WHERE nombre = 'Lucía Fernández' AND documento = '30111222'`))[0].n === 1 && vp.cliente_id, '4. el cliente de la orden se crea con su documento')
ok(tn.variante(2001).stock === 37, `4. y online queda el stock nuevo (39−2 = 37): ${tn.variante(2001).stock}`)
await srv.llegaOrden('tiendanube', '5001')
await vuelta()
ok((await db.select<any[]>(`SELECT COUNT(*) AS n FROM ventas_pos WHERE canal = 'tiendanube'`))[0].n === 1 && await stock(YERBA) === antes - 2, '4. la misma orden dos veces: una sola venta (idempotente)')

// Mercado Libre: conectar, vincular (los packs a revisar), pack de 2 órdenes = 1 venta con comisión y envío.
srv.conectar('mercadolibre')
await prepararConector('mercadolibre')
const rML = await leerYVincular('mercadolibre')
ok(rML.leidos === 5 && rML.pausados === 1, `4. Mercado Libre: 5 publicaciones leídas (1 pausada): ${rML.leidos}`)
const mla2 = await v('mercadolibre', 'MLA2')
ok(mla2.estado === 'revisar' && mla2.motivo === 'pack', '4. «Galletitas de agua x12» va a revisar como pack')
ok((await v('mercadolibre', 'MLA4')).estado === 'vinculado' && (await v('mercadolibre', 'MLA4')).producto_id === COMBO, '4. el combo se vinculó a su conjunto de Velora')
await vincularManual(mla2.id, GALLETITAS, 12)
await confirmarVinculacion('mercadolibre')
await vuelta()
ok(ml.items.get('MLA2').available_quantity === 2 && ml.items.get('MLA4').available_quantity === 15, `4. pack x12 publica 30/12 = 2; el combo publica lo que alcanzan sus componentes (min(37, 30/2) = 15): ${ml.items.get('MLA4').available_quantity}`)
ml.orden({ id: 7001, pack: 9001, status: 'paid', envio: 41, costoEnvio: 2500, items: [{ item: 'MLA1', cantidad: 2, precio: 1400, fee: 182, titulo: 'Azúcar 1 kg' }] })
ml.orden({ id: 7002, pack: 9001, status: 'paid', items: [{ item: 'MLA2', cantidad: 1, precio: 9900, fee: 1287, titulo: 'Galletitas de agua x12' }] })
const azAntes = await stock(AZUCAR), galAntes = await stock(GALLETITAS)
await srv.llegaOrden('mercadolibre', '7001')
await vuelta()
const voML = (await db.select<any[]>(`SELECT * FROM ventas_online WHERE conector = 'mercadolibre'`))
ok(voML.length === 1 && voML[0].externo === 'pack-9001', '4. las 2 órdenes del carrito (pack 9001) son UNA venta')
const itemsML = await db.select<any[]>('SELECT * FROM items_venta_pos WHERE venta_id = ?', [voML[0].venta_pos_id])
ok(itemsML.length === 2 && await stock(AZUCAR) === azAntes - 2 && await stock(GALLETITAS) === galAntes - 12, '4. descuenta 2 azúcar y 12 galletitas (el pack de 12)')
const movML = (await db.select<any[]>(`SELECT m.comision FROM movimientos_fin m JOIN cobros_caja c ON c.id = m.origen_id AND m.origen = 'cobro' WHERE c.venta_pos_id = ?`, [voML[0].venta_pos_id]))[0]
ok(movML?.comision === 182 * 2 * 100 + 1287 * 100, `4. la comisión de Mercado Libre (sale_fee × cantidad) va a Finanzas con el cobro: ${movML?.comision}`)
ok((await db.select<any[]>(`SELECT COUNT(*) AS n FROM gastos_operativos WHERE monto = 250000 AND descripcion LIKE '%Mercado Libre #9001%'`))[0].n === 1, '4. el envío de Mercado Libre va como gasto de esa venta')
await srv.llegaOrden('mercadolibre', '7002')
await vuelta()
ok((await db.select<any[]>(`SELECT COUNT(*) AS n FROM ventas_pos WHERE canal = 'mercadolibre'`))[0].n === 1, '4. la otra orden del pack no genera otra venta')

// ── 5. Orden cancelada: devolución y reposición
tn.ordenes.get('5001').status = 'cancelled'
const antesCancel = await stock(YERBA)
await srv.llegaOrden('tiendanube', '5001')
await vuelta()
const voCan = (await db.select<any[]>(`SELECT * FROM ventas_online WHERE conector = 'tiendanube' AND externo = '5001'`))[0]
ok(voCan.estado === 'cancelada' && voCan.devolucion_id, '5. la orden cancelada queda con su devolución')
ok(await stock(YERBA) === antesCancel + 2, '5. el stock de la yerba vuelve al local')
ok((await db.select<any[]>(`SELECT COUNT(*) AS n FROM cobros_caja WHERE devolucion_id = ? AND monto = -960000 AND forma_pago = 'tiendanube'`, [voCan.devolucion_id]))[0].n === 1, '5. y el reintegro sale por Tiendanube')
await srv.llegaOrden('tiendanube', '5001')
await vuelta()
ok((await db.select<any[]>('SELECT COUNT(*) AS n FROM devoluciones'))[0].n === 1, '5. cancelada dos veces: una sola devolución')

// ── 6. Token de Mercado Libre vencido: se renueva solo (y dos pedidos a la vez no se pisan)
ml.vencerToken()
srv.estado.cuentas.get('mercadolibre')!.vence = Date.now() - 1000
const [t1, t2] = await Promise.all([srv.tokenML(), srv.tokenML()])
ok(t1 === ml.access && t2 === ml.access && ml.renovaciones === 1, `6. el access token vencido se renovó solo, una vez (los dos pedidos usan el nuevo): ${ml.renovaciones}`)
await ejecutar(db as any, ['BEGIN;', ...sqlMovimientoStock({ productoId: AZUCAR, tipo: 'salida', cantidad: 1, motivo: 'Ajuste', ahora: new Date().toISOString() }, { resta: 1 }), 'COMMIT;'])
ml.llamadas = []
await vuelta()
ok(ml.items.get('MLA1').available_quantity === 17, `6. con el token nuevo se publica (azúcar 17): ${ml.items.get('MLA1').available_quantity}`)

// ── 7. Publicación Full: no se publica stock, pero se registra la venta
ok((await v('mercadolibre', 'MLA3')).es_full === 1 && (await v('mercadolibre', 'MLA3')).estado === 'vinculado', '7. la publicación Full queda vinculada como «solo registra ventas»')
ok(!ml.cambios().some(l => l.ruta.startsWith('/items/MLA3')) && ml.items.get('MLA3').available_quantity === 100, '7. el stock de la publicación Full no se toca')
ml.orden({ id: 7101, status: 'paid', items: [{ item: 'MLA3', cantidad: 4, precio: 1400, fee: 182, titulo: 'Azúcar 1 kg Full' }] })
const azFull = await stock(AZUCAR)
await srv.llegaOrden('mercadolibre', '7101')
await vuelta()
ok((await db.select<any[]>(`SELECT COUNT(*) AS n FROM ventas_online WHERE externo = '7101' AND estado = 'registrada'`))[0].n === 1 && await stock(AZUCAR) === azFull, '7. la venta Full se registra sin tocar el stock del local')

// ── 8. Sin internet: la cola se acumula y sale en orden al volver
srv.estado.sinInternet = true
tn.llamadas = []; ml.llamadas = []
await venderEnElLocal(LECHE, 'Leche entera 1 L', 2)
await new Promise(x => setTimeout(x, 5))
await venderEnElLocal(YERBA, 'Yerba mate 1 kg', 1)
r = await vuelta()
ok(r.sinConexion && tn.cambios().length === 0, '8. sin internet no sale nada')
ok((await db.select<any[]>('SELECT COUNT(*) AS n FROM conectores_cola'))[0].n >= 2, '8. la cola se acumula')
srv.estado.sinInternet = false
await vuelta()
const orden = tn.cambios().map(l => l.ruta)
ok(orden.indexOf('/products/1004/variants/2005') >= 0 && orden.indexOf('/products/1004/variants/2005') < orden.indexOf('/products/1001/variants/2001'), `8. al volver sale en orden (primero la leche, después la yerba): ${orden.join(' · ')}`)
ok((await db.select<any[]>('SELECT COUNT(*) AS n FROM conectores_cola'))[0].n === 0, '8. y la cola queda vacía')

// ── 9. Multi-local: solo procesa la PC elegida y publica el stock del local elegido
await ejecutar(db as any, ['BEGIN;', ...sqlSellar('A', 'centro'), 'COMMIT;'])
await instalarDisparadores(db as any)
const yerbaAntes = await stock(YERBA)
await asegurarStockInicial(db as any)
ok(await stock(YERBA) === yerbaAntes, '9. al pasar a multi-local el stock de la yerba queda igual')
await guardarConector('tiendanube', { pcProcesa: 'B' })
await guardarConector('mercadolibre', { pcProcesa: 'B' })
tn.llamadas = []
await venderEnElLocal(YERBA, 'Yerba mate 1 kg', 1)
await vuelta()
ok(tn.cambios().length === 0, '9. la caja A no publica: el conector lo procesa la B')
// Llega mercadería al Local Norte (desde otra caja) y el conector publica el stock del Norte.
const ahoraMov = new Date().toISOString()
await ejecutar(db as any, ['BEGIN;', 'UPDATE _sync_estado SET aplicando = 1;',
  `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, fecha, creado_en, delta, dispositivo_uid, local_id, uid) VALUES (${YERBA}, 'entrada', 25, 'Ingreso #0002', '${ahoraMov}', '${ahoraMov}', 25, 'C', 'norte', lower(hex(randomblob(16))));`,
  'UPDATE _sync_estado SET aplicando = 0;', 'COMMIT;'])
await rehacerStock(db as any, { todos: true })
await guardarConector('tiendanube', { pcProcesa: 'A', localesStock: ['norte'] })
await encolarTodo('tiendanube')
tn.llamadas = []
await vuelta()
ok(tn.variante(2001).stock === 23, `9. la caja A (elegida) publica el stock del Local Norte: 25 − 2 = 23 (${tn.variante(2001).stock})`)
await guardarConector('tiendanube', { localesStock: ['norte', 'centro'] })
await encolarTodo('tiendanube')
await vuelta()
const centro = (await db.select<any[]>(`SELECT cantidad FROM stock_locales WHERE producto_id = ? AND local_id = 'centro'`, [YERBA]))[0].cantidad as number
ok(centro === yerbaAntes - 1 && centro === await stock(YERBA), `9. el Centro tiene lo de antes menos la venta (${centro})`)
ok(tn.variante(2001).stock === 25 + centro - 2, `9. con dos locales publica la suma (25 + ${centro} − 2 = ${tn.variante(2001).stock})`)

// Normalización: orden de Mercado Libre reembolsada.
ok(normalizarOrdenML([{ id: 1, status: 'paid', order_items: [], payments: [{ status: 'refunded' }] }]).estado === 'devuelta', 'una orden de Mercado Libre reembolsada se toma como devuelta')

db.cerrar()
console.log('✓ Conectores (Tiendanube y Mercado Libre): todo bien')
