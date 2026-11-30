// Punto de venta nuevo (42e): lo que hace la venta sigue igual con la pantalla nueva. Por kg con el
// peso escrito, etiqueta de balanza, pack, aviso de agregado con Deshacer y línea abierta, descuento
// de línea, nota, sin vendedor, varios medios, presupuesto (no cobra) y el comprobante sugerido:
// Factura B a consumidor final y Factura A a un responsable inscripto, contra el ARCA simulado.
import './arcaSimulada'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { usePosStore } from '../../src/store/posStore'
import { porCantidad } from '../../src/lib/dinero'
import { guardarConexion, guardarFacturacion, guardarFiscal, useArca, CONEXION_VACIA, FACTURACION_FABRICA } from '../../src/lib/arca/config'
import { tomarPuntoVenta } from '../../src/lib/arca/emitir'
import { facturarVenta, itemsDeVenta, letraParaReceptor, propuestaAlCobrar, receptorDeCliente, tiposAlCobrar } from '../../src/lib/arca/facturar'
import { RECEPTOR_CF } from '../../src/lib/arca/emitir'
import { tipoCbte } from '../../src/lib/arca/tipos'
import { sugerirComprobante } from '../../src/modules/punto-venta/comprobante'
import { LARGO_DESCRIPCION_FISCAL, nombreConNota } from '../../src/lib/pos'
import { useReporteVentasStore } from '../../src/store/reporteVentasStore'
import { PESO_INICIAL, teclaPeso, kgDe, type EstadoPeso } from '../../src/modules/punto-venta/tecladoPeso'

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
const prod = (nombre: string, precio: number, unidad = 'unidad') => id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, unidad_medida) VALUES (?, 'simple', ?, 0, 100, 1, ?, ?, ?)`, [nombre, precio, ya, ya, unidad])
const carre = await prod('Carré con hueso', 990000, 'kilogramo')
const queso = await prod('Queso cremoso', 1250000, 'kilogramo')
const gaseosa = await prod('Gaseosa cola 1,5 L', 300000)
const yerba = await prod('Yerba mate 1 kg', 480000)
await useInventarioStore.getState().cargarProductos()
const P = (i: number) => useInventarioStore.getState().productos.find(p => p.id === i)!
const S = () => usePosStore.getState()
const item = (i: number) => S().carrito.find(x => x.productoId === i)!
const micro = () => new Promise(r => setTimeout(r, 0))

// ── Agregar ─────────────────────────────────────────────────────────────────
S().sumarProducto(P(carre), 0.95)          // ventana "Cuánto pesa": 0,950 kg
await micro()
ok(item(carre).cantidad === 0.95 && item(carre).subtotal === porCantidad(990000, 0.95), 'por kg con el peso escrito: 0,950 kg × $ 9.900 = $ 9.405')
ok(S().ultimoAgregado?.texto === 'Carré con hueso · 0,95 kg' && S().abierto === carre, 'aviso "Agregado: Carré con hueso · 0,95 kg" y la línea queda abierta')
S().sumarEtiqueta(P(queso), 0.512, 640000) // etiqueta de balanza con precio
await micro()
ok(item(queso).cantidad === 0.512 && item(queso).subtotal === 640000, 'etiqueta de balanza: entra con su peso y su importe')
await S().agregarProducto(gaseosa, 'simple')
ok(S().abierto === gaseosa, 'la última agregada queda abierta (una sola a la vez)')
S().sumarProducto(P(gaseosa), 6)           // pack de 6
await micro()
ok(item(gaseosa).cantidad === 7, 'un pack suma sus unidades')
S().deshacerAgregado()
ok(item(gaseosa).cantidad === 1 && S().ultimoAgregado === null, 'Deshacer saca lo último que se agregó')

// ── "Cuánto pesa" y el lector (43) ──────────────────────────────────────────
// Teclas con su momento (ms). Devuelve el texto, si se agregó (y con qué kg) y si se cerró.
const teclear = (teclas: [string, number][]) => {
  let e: EstadoPeso = PESO_INICIAL, agregado: number | null = null, cerrada = false
  for (const [k, t] of teclas) { const r = teclaPeso(e, k, t); e = r.estado; if (r.accion === 'agregar') agregado = kgDe(e.texto); if (r.accion === 'cerrar') cerrada = true }
  return { e, agregado, cerrada }
}
const persona = teclear([['1', 1000], [',', 1300], ['2', 1550], ['5', 1800], ['Enter', 2200]])
ok(persona.agregado === 1.25 && !persona.e.rafaga, 'a mano: 1,25 kg y Enter agrega 1,25 kg')
// El lector manda 13 dígitos a ~5 ms y Enter: con la ventana abierta no entra ningún peso.
const codigo = '2001234012508'
const lector = teclear([...[...codigo].map((c, i) => [c, 5000 + i * 5] as [string, number]), ['Enter', 5000 + codigo.length * 5 + 10]])
ok(lector.agregado === null && lector.e.rafaga && lector.e.texto === '', 'escáner con "Cuánto pesa" abierta: se descartan los dígitos (también el 1º) y el Enter no agrega')
const mezcla = teclear([['0', 100], ['5', 400], ...[...codigo].map((c, i) => [c, 9000 + i * 4] as [string, number]), ['Enter', 9100]])
ok(mezcla.agregado === null && mezcla.e.texto === '', '…aunque ya hubiera un peso a medio escribir (no queda nada armado con el código)')
ok(teclear([['Escape', 10]]).cerrada, 'Esc cierra')

// ── Línea: descuento y nota ─────────────────────────────────────────────────
S().actualizarDescuentoItem(gaseosa, 5)
ok(item(gaseosa).subtotal === 285000, 'descuento rápido 5 %: $ 3.000 → $ 2.850')
S().setPctAutorizado(15); S().setPctAutorizado(10)
ok(S().pctAutorizado === 15, 'el % autorizado con PIN queda en el mayor (al cobrar no se vuelve a pedir)')
S().setNotaItem(gaseosa, 'bien fría')
const unidades = S().carrito.reduce((t, i) => t + (i.unidadMedida === 'kilogramo' ? 1 : i.cantidad), 0)
ok(unidades === 3, 'subtotal: los de kg cuentan como 1 (3 productos)')

// ── Cobrar: sin vendedor y con varios medios ────────────────────────────────
S().setSinVendedor(true)
S().setVariosMedios(true)
ok(S().calcularPromoMedio() === null, 'con varios medios no hay promo de un medio de pago')
const total = S().calcularACobrar()
const v = await S().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: total - 500000 }, { forma: 'tarjeta', monto: 500000 }] })
const [venta] = await db.select<any[]>('SELECT empleado_id, empleado_nombre FROM ventas_pos WHERE id = ?', [v!.id])
const cobros = await db.select<any[]>('SELECT forma_pago, monto, empleado_id FROM cobros_caja WHERE venta_pos_id = ? ORDER BY id', [v!.id])
ok(venta.empleado_id === null && venta.empleado_nombre === null, 'sin vendedor: la venta queda sin vendedor')
ok(cobros.length === 2 && cobros[1].forma_pago === 'tarjeta' && cobros[0].empleado_id === 1, 'varios medios: un cobro por medio, a nombre de quien atiende')
const [linea] = await db.select<any[]>("SELECT nombre, nota FROM items_venta_pos WHERE venta_id = ? AND producto_id = ?", [v!.id, gaseosa])
ok(linea.nombre === 'Gaseosa cola 1,5 L' && linea.nota === 'bien fría', 'la nota de la línea va en su columna; el nombre queda el del producto (43)')
ok((await itemsDeVenta(v!.id, '21')).some(i => i.nombre === 'Gaseosa cola 1,5 L — bien fría'), 'en el comprobante la descripción lleva la nota: "Gaseosa cola 1,5 L — bien fría"')
const larga = nombreConNota('Gaseosa cola 1,5 L', 'x'.repeat(300), LARGO_DESCRIPCION_FISCAL)
ok(larga.length <= LARGO_DESCRIPCION_FISCAL && larga.startsWith('Gaseosa cola 1,5 L — x') && larga.endsWith('…'), `una nota muy larga se corta en el comprobante (${larga.length} de ${LARGO_DESCRIPCION_FISCAL} caracteres; el nombre entero)`)
await S().agregarProducto(gaseosa, 'simple')
await S().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: S().calcularACobrar() }] })
await useReporteVentasStore.getState().cargarReporte(ya.slice(0, 10), ya.slice(0, 10), 0)
const gaseosasTop = useReporteVentasStore.getState().topPorCantidad.filter(t => t.productoNombre.startsWith('Gaseosa'))
ok(gaseosasTop.length === 1 && gaseosasTop[0].cantidad === 2, 'el ranking de Reportes junta la gaseosa con nota y la sin nota (2 unidades, un solo renglón)')
S().setSinVendedor(false); S().setVariosMedios(false)

// ── Presupuesto: no cobra ───────────────────────────────────────────────────
const cli = await id(`INSERT INTO clientes (nombre, creado_en, actualizado_en) VALUES ('Romina', ?, ?)`, [ya, ya])
await S().agregarProducto(yerba, 'simple')
let err = ''
try { await S().guardarComoPresupuesto() } catch (e) { err = String(e) }
ok(/Elegí el cliente/.test(err), 'presupuesto sin cliente: lo pide')
await S().setCliente({ id: cli, nombre: 'Romina' })
const ventasAntes = (await db.select<any[]>('SELECT COUNT(*) AS n FROM ventas_pos'))[0].n
const pres = await S().guardarComoPresupuesto()
const [pr] = await db.select<any[]>('SELECT cliente_id, total_final FROM presupuestos WHERE id = ?', [pres])
const ventasDespues = (await db.select<any[]>('SELECT COUNT(*) AS n FROM ventas_pos'))[0].n
ok(pr.cliente_id === cli && pr.total_final === 480000 && ventasDespues === ventasAntes && S().carrito.length === 0, 'Presupuesto: queda guardado con los productos, no cobra y la venta queda vacía')
await S().setCliente(null)

// ── Comprobante: Factura B y Factura A con el ARCA simulado ─────────────────
await guardarFiscal({ cuit: '30715839209', razonSocial: 'Carnicería Sur SRL', fantasia: '', condicion: 'ri', iibb: '', inicioActividades: '', domicilio: 'Santa Fe 2100' })
await guardarConexion({ ...CONEXION_VACIA, entorno: 'homologacion', ptoVta: 3, conectado: true })
await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'arca', cuando: 'siempre' })
await tomarPuntoVenta(3, 'la Caja 1')
await useArca.getState().cargar()
const { fiscal, facturacion } = useArca.getState()
const facturas = tiposAlCobrar(fiscal, facturacion).filter(t => tipoCbte(t)?.familia === 'factura').map(t => ({ codigo: t, letra: tipoCbte(t)!.letra }))
const sugerir = (letraCliente: string | null) => sugerirComprobante({ arca: true, propuesta: propuestaAlCobrar(fiscal, facturacion, 'efectivo').tipo, facturas, letraCliente })
ok(sugerirComprobante({ arca: false, propuesta: 6, facturas, letraCliente: 'A' }) === 'ticket', 'sin ARCA: Ticket')
const paraCF = sugerir(null)
ok(paraCF === 6, 'consumidor final: sugiere Factura B')
const ri = await id(`INSERT INTO clientes (nombre, documento, tipo_doc, condicion_iva, direccion, creado_en, actualizado_en) VALUES ('Frigorífico Norte SA', '30715839209', 80, 1, 'Corrientes 1234', ?, ?)`, [ya, ya])
const receptorRI = (await receptorDeCliente(ri))!
const paraRI = sugerir(letraParaReceptor(fiscal.condicion, receptorRI.condicionIva))
ok(paraRI === 1, 'responsable inscripto: sugiere Factura A')
await S().agregarProducto(yerba, 'simple')
const vB = await S().confirmarVenta({ pagos: [{ forma: 'efectivo', monto: S().calcularACobrar() }] })
const fB = await facturarVenta(vB!.id, paraCF as number, RECEPTOR_CF)
ok(fB.estado === 'autorizado' && fB.tipoCbte === 6 && !!fB.cae, 'Factura B a consumidor final: autorizada con CAE')
await S().setCliente({ id: ri, nombre: 'Frigorífico Norte SA' })
await S().agregarProducto(yerba, 'simple')
const vA = await S().confirmarVenta({ pagos: [{ forma: 'transferencia', monto: S().calcularACobrar() }] })
const fA = await facturarVenta(vA!.id, paraRI as number, receptorRI)
ok(fA.estado === 'autorizado' && fA.tipoCbte === 1 && fA.docNro === '30715839209', 'Factura A al responsable inscripto: autorizada, con su CUIT')
console.log('\nPunto de venta nuevo: todo OK')
