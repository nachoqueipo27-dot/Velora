// Pedidos online (52): pasar un pedido a venta arma el carrito con el MISMO total que el pedido.
// Un pedido de ejemplo por canal (catálogo, WhatsApp, carta para llevar) y uno de mayorista con IVA
// aparte (redondeo). También: producto que ya no está (ítem libre), envío, promos como descuento,
// el cliente (por WhatsApp, por el mayorista o "crear"), lo ya pagado entra a la caja sin QR, el
// cupón queda usado y un pedido no se pasa dos veces.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { usePosStore } from '../../src/store/posStore'
import { carritoDePedido } from '../../src/lib/catalogo/pedidoVenta'
import { aplicarPedido } from '../../src/lib/catalogo/pedidos'
import type { PedidoOnline, ItemPedidoOnline } from '../../src/lib/catalogo/catalogoOnline'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Sofi', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Sofi' } as any })
const ya = new Date().toISOString()
const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)
const prod = async (nombre: string, precio: number, uid: string) => {
  const i = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, unidad_medida) VALUES (?, 'simple', ?, 0, 100, 1, ?, ?, 'unidad')`, [nombre, precio, ya, ya])
  await db.execute('UPDATE productos SET uid = ? WHERE id = ?', [uid, i])
  return i
}
const remera = await prod('Remera lisa', 1500000, 'p-remera')
await prod('Medias', 250000, 'p-medias')
await prod('Gorra', 800000, 'p-gorra')
await prod('Hamburguesa', 950000, 'p-hambur')
await prod('Papas fritas', 350000, 'p-papas')
await prod('Tornillo 6 mm', 12345, 'p-tornillo')
await useInventarioStore.getState().cargarProductos()
const S = () => usePosStore.getState()

const item = (producto_uid: string, nombre: string, cantidad: number, precio: number, extra: Partial<ItemPedidoOnline> = {}): ItemPedidoOnline =>
  ({ producto_uid, variante_uid: null, nombre, variante: null, cantidad, precio, total: precio * cantidad, promo: null, ...extra })
let n = 1000
const pedido = (x: Partial<PedidoOnline> & Pick<PedidoOnline, 'canal' | 'pedidos_online_items'>): PedidoOnline => {
  const subtotal = x.pedidos_online_items.reduce((t, i) => t + i.precio * i.cantidad, 0)
  const descuento = x.descuento ?? 0, envio = x.envio ?? 0, iva = x.iva ?? 0
  return {
    id: `ped-${++n}`, numero: n, estado: 'nuevo', cliente_nombre: 'Lucía Gómez', cliente_whatsapp: null, cliente_email: null, cliente_doc: null,
    entrega: 'retiro', zona: null, direccion: null, pago: 'al_retirar', pago_estado: 'pendiente', comprobante_path: null, cupon: null,
    subtotal, descuento, envio, iva, total: subtotal - descuento + envio + iva, promos: null, observaciones: null, reserva_hasta: null,
    mp_payment_id: null, venta_uid: null, motivo: null, creado_en: ya, actualizado_en: ya, cambio: 0, mayoristas: null, ...x,
  }
}

// ── 1. Catálogo: promo, cupón, envío, un producto que ya no está y pagado con Mercado Pago ─────
await id(`INSERT INTO cupones (codigo, porcentaje, vence, creado_en) VALUES ('BIENVENIDA', 10, '2099-12-31', ?)`, [ya])
const catalogo = pedido({
  canal: 'catalogo', entrega: 'envio', zona: 'Centro', envio: 250000, cupon: 'bienvenida',
  pedidos_online_items: [
    { ...item('p-remera', 'Remera lisa', 2, 1500000), total: 2250000, promo: '2da al 50%' },
    item('p-medias', 'Medias', 3, 250000),
    item('p-bufanda', 'Bufanda tejida', 1, 600000),
  ],
  descuento: 750000 + 360000, promos: [{ nombre: '2da al 50%', descuento: 750000 }],
  pago: 'mp', pago_estado: 'pagado', mp_payment_id: '987654321',
})
ok(catalogo.total === 3490000, 'pedido de catálogo de ejemplo: $ 34.900 (con envío, promo y cupón)')
const aviso = await aplicarPedido(catalogo)
ok(aviso?.titulo === `Pedido nuevo · #${catalogo.numero}`, 'al llegar avisa "Pedido nuevo · #N"')
const [guardado] = await db.select<any[]>('SELECT visto, cliente_id FROM pedidos_online WHERE id = ?', [catalogo.id])
ok(guardado.visto === 0 && guardado.cliente_id === null, 'queda sin ver y no crea clientes al recibirlo')
await S().cargarPedidoOnline(catalogo)
ok(S().calcularTotal() === catalogo.total, `catálogo: el total del carrito es el del pedido (${S().calcularTotal()})`)
ok(S().carrito.some(i => i.tipoItem === 'libre' && i.nombre === 'Bufanda tejida' && i.subtotal === 600000), 'el producto que ya no está va como ítem libre con su precio')
ok(S().carrito.some(i => i.tipoItem === 'libre' && i.nombre === 'Envío Centro' && i.subtotal === 250000), 'el envío va como "Envío Centro"')
ok(S().calcularDescuentoGlobal() === 1110000, 'promos y cupón van como un descuento de toda la venta')
ok(S().calcularACobrar() === 0 && S().pedido?.forma === 'qr', 'ya pagado con Mercado Pago: no queda nada por cobrar')
ok(!!S().pedido?.clienteNuevo, 'sin cliente que coincida: ofrece crearlo')
const v1 = await S().confirmarVenta({})
const [venta1] = await db.select<any[]>('SELECT pedido_online_id, total_final, forma_pago FROM ventas_pos WHERE id = ?', [v1!.id])
const cobros1 = await db.select<any[]>('SELECT forma_pago, monto, mp_payment_id, mp_verificado FROM cobros_caja WHERE venta_pos_id = ?', [v1!.id])
ok(venta1.pedido_online_id === catalogo.id && venta1.total_final === catalogo.total && venta1.forma_pago === 'qr', 'la venta guarda el pedido, su total y la forma (QR)')
ok(cobros1.length === 1 && cobros1[0].forma_pago === 'qr' && cobros1[0].monto === catalogo.total && cobros1[0].mp_payment_id === '987654321' && cobros1[0].mp_verificado === 1,
  'lo pagado por Mercado Pago entra a la caja como un cobro ya verificado, sin QR')
const [ped1] = await db.select<any[]>('SELECT venta_id FROM pedidos_online WHERE id = ?', [catalogo.id])
ok(ped1.venta_id === v1!.id, 'el pedido guarda su venta')
const [cup] = await db.select<any[]>("SELECT usado_venta_id FROM cupones WHERE codigo = 'BIENVENIDA'")
ok(cup.usado_venta_id === v1!.id, 'el cupón de Velora queda usado por esta venta')
let doble = ''
try { await S().cargarPedidoOnline(catalogo) } catch (e) { doble = (e as Error).message }
ok(doble.startsWith('Este pedido ya se pasó a venta'), 'el mismo pedido no se pasa dos veces')
doble = ''
try { await S().cargarPedidoOnline({ ...catalogo, id: 'ped-otra', venta_uid: 'venta-de-otra-caja' }) } catch (e) { doble = (e as Error).message }
ok(doble === 'Ya lo pasó a venta otra caja.', 'si lo pasó otra caja: "Ya lo pasó a venta otra caja"')
ok(S().pedido === null && S().carrito.length === 0, 'después de cobrar el carrito queda limpio')

// ── 2. WhatsApp: paga al retirar y el cliente se encuentra por su WhatsApp ─────────────────────
const romina = await id(`INSERT INTO clientes (nombre, telefono, creado_en, actualizado_en) VALUES ('Romina', '+54 9 11 5555-1234', ?, ?)`, [ya, ya])
const whatsapp = pedido({ canal: 'whatsapp', cliente_nombre: 'Romi', cliente_whatsapp: '5491155551234', pedidos_online_items: [item('p-gorra', 'Gorra', 1, 800000)] })
await S().cargarPedidoOnline(whatsapp)
ok(S().calcularTotal() === whatsapp.total && S().calcularACobrar() === whatsapp.total, 'WhatsApp: mismo total y se cobra entero (paga al retirar)')
ok(S().cliente?.id === romina && !S().pedido?.clienteNuevo, 'el cliente se encuentra por su WhatsApp')
S().quitarPedido()
ok(S().carrito.length === 0 && S().pedido === null, 'quitar el pedido vacía la venta')

// ── 3. Carta para llevar: opciones y observación como nota; el mismo plato dos veces ──────────
const carta = pedido({
  canal: 'carta_llevar', pago: 'transferencia', pago_estado: 'pagado', cliente_whatsapp: '5493415550000',
  pedidos_online_items: [
    item('p-hambur', 'Hamburguesa', 2, 950000, { opciones: [{ nombre: 'Sin cebolla' }], observacion: 'Bien cocida' }),
    item('p-papas', 'Papas fritas', 1, 350000),
    item('p-hambur', 'Hamburguesa', 1, 1000000, { opciones: [{ nombre: 'Con cheddar', precio: 50000 }] }),
  ],
})
await S().cargarPedidoOnline(carta)
ok(S().calcularTotal() === carta.total, `carta para llevar: mismo total (${S().calcularTotal()})`)
ok(S().carrito.some(i => i.nota === 'Sin cebolla · Bien cocida') && S().carrito.some(i => i.tipoItem === 'libre' && i.nota === 'Con cheddar'),
  'opciones y observación van como nota; el mismo plato con otras opciones va en otra línea')
ok(S().calcularACobrar() === 0 && S().pedido?.forma === 'transferencia', 'transferencia confirmada: no queda nada por cobrar')
const v3 = await S().confirmarVenta({})
const cobros3 = await db.select<any[]>('SELECT forma_pago, monto, mp_verificado FROM cobros_caja WHERE venta_pos_id = ?', [v3!.id])
ok(cobros3.length === 1 && cobros3[0].forma_pago === 'transferencia' && cobros3[0].monto === carta.total && cobros3[0].mp_verificado === null,
  'la transferencia entra a la caja como cobro de la venta')

// ── 4. Mayorista con IVA aparte (redondeo) ───────────────────────────────────────────────────
const ferreteria = await id(`INSERT INTO clientes (nombre, creado_en, actualizado_en) VALUES ('Ferretería El Clavo', ?, ?)`, [ya, ya])
await db.execute('UPDATE clientes SET uid = ? WHERE id = ?', ['c-clavo', ferreteria])
const items4 = [item('p-tornillo', 'Tornillo 6 mm', 37, 12345), item('p-remera', 'Remera lisa', 3, 1275000)]
const sub4 = items4.reduce((t, i) => t + i.precio * i.cantidad, 0)
const desc4 = Math.round(sub4 * 0.03)
const iva4 = Math.round((sub4 - desc4) * 21 / 100)
const mayorista = pedido({
  canal: 'mayorista', entrega: 'flete', pedidos_online_items: items4, descuento: desc4, iva: iva4,
  mayoristas: { razon_social: 'Ferretería El Clavo SRL', cuit: '30712345679', cliente_uid: 'c-clavo' },
})
await S().cargarPedidoOnline(mayorista)
ok(S().calcularTotal() === mayorista.total, `mayorista con IVA: mismo total con el IVA sumado (${S().calcularTotal()} = ${mayorista.total})`)
const precioRemera = S().carrito.find(i => i.productoId === remera)!.precioUnitario
ok(Math.abs(precioRemera - Math.round(1275000 * 1.21)) <= 1, 'los precios del mayorista se cargan con el IVA sumado')
ok(S().cliente?.id === ferreteria, 'el cliente es el del mayorista')
const armado = carritoDePedido(mayorista, new Map())
ok(armado.diferencia === 0 && armado.faltantes.length === 2, 'sin los productos en Velora también da el total (todo como ítems libres)')
S().quitarPedido()

// Varios redondeos: con IVA el total siempre coincide.
let distintos = 0
for (let k = 1; k <= 60; k++) {
  const its = [item('p-tornillo', 'Tornillo 6 mm', k, 12345 + k * 7), item('p-medias', 'Medias', (k % 5) + 1, 99999 + k), item('p-x', 'Arandela', 3 * k, 333)]
  const s = its.reduce((t, i) => t + i.precio * i.cantidad, 0)
  const d = Math.round(s * (k % 4) / 100)
  const p = pedido({ canal: 'mayorista', pedidos_online_items: its, descuento: d, iva: Math.round((s - d) * 21 / 100), envio: k % 3 ? 150000 : 0 })
  const a = carritoDePedido(p, new Map())
  if (a.diferencia !== 0) distintos++
}
ok(distintos === 0, 'mayorista: 60 pedidos con IVA y redondeos distintos dan el mismo total')

console.log('\nPedidos online: todo bien.')
process.exit(0)
