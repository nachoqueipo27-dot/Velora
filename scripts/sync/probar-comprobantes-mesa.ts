// Comprobantes por pago de la mesa (56), con la mesa 7 de ejemplo y tres pagos: Martín paga lo suyo
// con Mercado Pago (con propina), Laura paga $ 15.000 en la mesa y el resto se cobra en la caja,
// dividido en 2. Comprueba:
//  - las partes que se arman al confirmar la venta y sus montos sin la propina;
//  - la división de la caja (iguales: el último lleva el redondeo; por montos: tienen que sumar);
//  - los ítems de la factura de cada parte: los platos en lo_suyo (con la alícuota de cada producto) y
//    "Consumo mesa 7" en el resto, con el monto prorrateado entre las alícuotas de la venta;
//  - que no se facture más que el total y la exclusión con la factura de la venta entera;
//  - el texto del ticket de una parte;
//  - la condición frente al IVA del cliente mayorista (queda en el cliente local, con tipo 80);
//  - (57) las notas de crédito de una mesa facturada por partes: lo sugerido al anular, al devolver
//    una parte (proporcional, sin perder centavos), al devolver platos de quien pagó lo suyo y con una
//    factura ya acreditada en parte; y que repetir no duplica.
// Nunca llega a ARCA: el ARCA simulado está "sin internet", así que las facturas quedan en cola
// (se prueba hasta lo que se encola).
import { control } from './arcaSimulada'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { usePosStore } from '../../src/store/posStore'
import { simularLicencia } from '../../src/lib/licencia'
import { formatearPesos } from '../../src/lib/dinero'
import { guardarPlanoLocal } from '../../src/lib/gastronomia/plano'
import { aplicarTraer, type ItemRonda, type PagoCarta, type RondaCarta, type SesionCarta } from '../../src/lib/gastronomia/salon'
import {
  controlFacturaParte, dividirCaja, dividirIguales, facturadoPorPartes, facturarParte, hacerNotasDeMesa, itemsFiscalesDeParte, notasParaDevolucion, parteParaTicket,
  partesDeVenta, resumenNotas, validarMontos,
} from '../../src/lib/gastronomia/partes'
import { repartir } from '../../src/lib/arca/armar'
import { guardarConexion, guardarFacturacion, guardarFiscal, CONEXION_VACIA, FACTURACION_FABRICA } from '../../src/lib/arca/config'
import { RECEPTOR_CF, comprobanteDeVenta, leerComprobante } from '../../src/lib/arca/emitir'
import { facturarVenta, itemsDeVenta, receptorDeCliente } from '../../src/lib/arca/facturar'
import { sugerirComprobante } from '../../src/modules/punto-venta/comprobante'
import { ticketConfig } from '../../src/lib/ticket/config'
import { armarTicketParte } from '../../src/lib/ticket/contenido'
import type { Bloque } from '../../src/lib/ticket/escpos'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const falla = async (f: () => Promise<unknown>) => { try { await f(); return '' } catch (e) { return (e as Error).message } }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Sofi', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Sofi' } as any })

// Supabase simulado (carta-pc y catalogo-pc): todo bien.
simularLicencia({} as any)
;(globalThis as any).fetch = async () => ({ json: async () => ({ ok: true, cerrada: true, id: 'may-1', cursor_nuevo: 0, hay_mas: false }) })

// ── ARCA: responsable inscripto, punto de venta 3, sin internet (nada sale de la PC) ─────────────
await guardarFiscal({ cuit: '30715839209', razonSocial: 'Parrilla Don Juan SRL', fantasia: 'Don Juan', condicion: 'ri', iibb: '', inicioActividades: '', domicilio: 'Av. Santa Fe 2100' })
await guardarConexion({ ...CONEXION_VACIA, entorno: 'homologacion', ptoVta: 3, conectado: true })
await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'arca', cuando: 'siempre', ivaDefecto: '21' })
control.sinInternet = true

// ── El plano, los productos y la mesa 7 ─────────────────────────────────────
await guardarPlanoLocal({ salones: [{ uid: 'sal-1', nombre: 'Salón', orden: 0, ancho: 82, alto: 48, lugares: [] }],
  mesas: [7, 8, 9].map(n => ({ uid: `mesa-${n}`, salonUid: 'sal-1', numero: String(n), personas: 4, forma: 'cuadrada' as const, x: n * 8, y: 4, w: 6, h: 6, rot: 0, nombre: null, qr: null, qrUrl: null })) })
const ya = new Date().toISOString()
const prod = async (nombre: string, precio: number, uid: string, alicuota: string | null) => {
  const r = await db.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, unidad_medida, alicuota_iva) VALUES (?, 'simple', ?, 0, 100, 1, ?, ?, 'unidad', ?)`, [nombre, precio, ya, ya, alicuota])
  await db.execute('UPDATE productos SET uid = ? WHERE id = ?', [uid, Number(r.lastInsertId)])
  return Number(r.lastInsertId)
}
await prod('Bife de chorizo', 2420000, 'p-bife', null) // la de Facturación: 21 %
await prod('Ensalada mixta', 1200000, 'p-ensalada', '10.5')
await prod('Cerveza tirada', 550000, 'p-cerveza', '21')
await useInventarioStore.getState().cargarProductos()

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const sesion = (id: string, n: number): SesionCarta => ({
  id, mesa_id: `m${n}`, estado: 'cuenta', abierta_por: 'qr', personas: 4, mozo_uid: null, mozo: 'Juan Pérez', observaciones: null, venta_uid: null,
  abierta_en: hace(90), cerrada_en: null, mesas: { uid: `mesa-${n}`, numero: String(n), salon_uid: 'sal-1' },
  mesa_comensales: [{ id: 11, nombre: 'Martín' }, { id: 12, nombre: 'Laura' }, { id: 13, nombre: 'Ana' }, { id: 14, nombre: 'Pedro' }],
})
let nItem = 0
const plato = (comensal: number, uid: string, nombre: string, cantidad: number, precio: number): ItemRonda => ({
  id: ++nItem, comensal_id: comensal, producto_uid: uid, nombre, opciones: [], observacion: null, sector: 'cocina', cantidad, pedida: null, precio, total: precio * cantidad,
})
const ronda = (id: string, sesion_id: string, items: ItemRonda[], estado: RondaCarta['estado'] = 'servida'): RondaCarta => ({
  id, sesion_id, numero: 1, estado, observaciones: null, mensaje: null, motivo: null, enviada_en: hace(60), confirmada_en: hace(58), servida_en: hace(40), mesa_items: items,
})
const pago = (id: string, sesion_id: string, medio: PagoCarta['medio'], estado: PagoCarta['estado'], modo: string, monto: number, propina: number, comensal: number | null, nombre: string | null, min: number): PagoCarta => ({
  id, sesion_id, comensal_id: comensal, nombre, modo, partes: null, monto, propina, total: monto + propina, medio, estado,
  mp_payment_id: medio === 'mp' ? `mp-${id}` : null, creado_en: hace(min), pagado_en: estado === 'pagado' ? hace(min - 1) : null,
})
await aplicarTraer({
  cursor_nuevo: 10, hay_mas: false,
  sesiones: [sesion('s7', 7), sesion('s8', 8)],
  rondas: [
    ronda('r7a', 's7', [
      plato(11, 'p-bife', 'Bife de chorizo', 1, 2420000), plato(11, 'p-ensalada', 'Ensalada mixta', 1, 1200000),
      plato(12, 'p-cerveza', 'Cerveza tirada', 1, 550000), plato(13, 'p-bife', 'Bife de chorizo', 1, 2420000), plato(14, 'p-cerveza', 'Cerveza tirada', 2, 550000),
    ]),
    ronda('r7b', 's7', [plato(11, 'p-bife', 'Bife de chorizo', 3, 2420000)], 'rechazada'),
    ronda('r8a', 's8', [plato(11, 'p-bife', 'Bife de chorizo', 1, 2420000), plato(12, 'p-cerveza', 'Cerveza tirada', 2, 550000)]),
  ],
  avisos: [],
  pagos: [
    pago('p1', 's7', 'mp', 'pagado', 'lo_suyo', 3620000, 362000, 11, 'Martín', 20),
    pago('p2', 's7', 'mesa', 'pendiente', 'monto', 1500000, 0, 12, 'Laura', 10),
    pago('p3', 's7', 'mp', 'cancelado', 'todo', 9999900, 0, 13, 'Ana', 15),
    pago('p4', 's8', 'mp', 'pagado', 'iguales', 1760000, 0, 11, 'Martín', 5),
  ],
})
const TOTAL = 2420000 + 1200000 + 550000 + 2420000 + 1100000 // 76.900

// ── 1. El punto de venta: la mesa con pagos separados va con Ticket ──────────
const S = () => usePosStore.getState()
await S().cargarMesaCarta('s7')
ok(S().calcularTotal() === TOTAL, `el total de la mesa 7 (${formatearPesos(TOTAL)})`)
const deCarta = S().mesa!.partes
ok(deCarta.length === 2 && deCarta[0].origen === 'mp' && deCarta[0].modo === 'lo_suyo' && deCarta[1].origen === 'mesa', 'de la carta salen 2 partes: Martín (Mercado Pago, lo suyo) y Laura (en la mesa); el pago cancelado no')
ok(deCarta[0].items?.length === 2 && deCarta[0].items.every(i => i.productoId) && !deCarta[0].items.some(i => i.cantidad === 3), 'lo suyo de Martín: sus 2 platos, con su producto (sin la ronda rechazada)')
const facturas = [{ codigo: 1, letra: 'A' }, { codigo: 6, letra: 'B' }]
ok(sugerirComprobante({ arca: true, propuesta: 6, facturas, letraCliente: null, mesaSeparada: true }) === 'ticket', 'una mesa con pagos separados viene en Ticket')
ok(sugerirComprobante({ arca: true, propuesta: 6, facturas, letraCliente: null }) === 6, 'una venta común sigue con la factura de Facturación')

// ── 2. Confirmar la venta: las partes y sus montos sin la propina ───────────
const v = (await S().confirmarVenta({}))!
const [cuenta] = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM ventas_pos')
ok(cuenta.n === 1 && v.totalFinal === TOTAL, 'la mesa sigue siendo una sola venta')
let partes = await partesDeVenta(v.id)
ok(partes.length === 3, `3 partes: ${partes.map(p => `${p.nombre} ${formatearPesos(p.monto)}`).join(' · ')}`)
const [martin, laura, resto] = partes
ok(martin.origen === 'mp' && martin.nombre === 'Martín' && martin.monto === 3620000 && martin.propina === 362000 && martin.pagoId === 'p1' && martin.medio === 'Mercado Pago',
  'Martín: Mercado Pago, $ 36.200 sin la propina ($ 3.620 aparte)')
ok(laura.origen === 'mesa' && laura.monto === 1500000 && laura.medio === 'Efectivo' && laura.modo === 'monto', 'Laura: en la mesa, $ 15.000 (se cobró en el punto de venta, en efectivo)')
ok(resto.origen === 'caja' && resto.nombre === 'Resto de la mesa' && resto.monto === TOTAL - 3620000 - 1500000 && resto.pagoId === null, `el resto, en la caja: ${formatearPesos(resto.monto)}`)
ok(partes.reduce((t, p) => t + p.monto, 0) === TOTAL && partes.every(p => p.mesa === 'Mesa 7 · Salón'), 'las partes suman el total de la venta (las propinas no)')

// ── 3. Dividir la caja ──────────────────────────────────────────────────────
ok(dividirIguales(1000, 3).join() === '333,333,334', 'en iguales, el último lleva la diferencia del redondeo (333, 333, 334)')
ok(validarMontos(1000, [400, 500]) !== null && validarMontos(1000, [400, 600]) === null, 'por montos, tienen que sumar el total de la parte')
ok((await falla(() => dividirCaja(v.id, { modo: 'monto', montos: [100, 200] }))).startsWith('Los montos suman'), 'por montos que no suman, no divide')
await dividirCaja(v.id, { modo: 'iguales', n: 3 })
ok((await partesDeVenta(v.id)).filter(p => p.origen === 'caja').length === 3, 'dividida en 3…')
await dividirCaja(v.id, { modo: 'iguales', n: 2 })
partes = await partesDeVenta(v.id)
const caja = partes.filter(p => p.origen === 'caja')
ok(caja.length === 2 && caja[0].nombre === 'Resto de la mesa · 1 de 2' && caja[1].nombre === 'Resto de la mesa · 2 de 2' && caja.every(p => p.partes === 2 && p.modo === 'iguales'),
  '…y otra vez en 2: "Resto de la mesa · 1 de 2" y "2 de 2"')
ok(caja[0].monto + caja[1].monto === resto.monto && caja[1].monto - caja[0].monto <= 1, `cada una ${formatearPesos(caja[0].monto)}; la plata no cambia`)
const [cobros] = await db.select<{ s: number }[]>('SELECT SUM(monto) AS s FROM cobros_caja WHERE venta_pos_id = ?', [v.id])
ok(cobros.s === TOTAL, 'la caja no cambió: los cobros de la venta siguen sumando el total')

// ── 4. Los ítems de cada factura ────────────────────────────────────────────
const itemsVenta = await itemsDeVenta(v.id, '21')
const aliDe = (id: number | null) => (id === 2 ? '10.5' : '21') as '21' | '10.5'
const deMartin = itemsFiscalesDeParte(martin, { mesa: martin.mesa, itemsVenta, alicuotaDe: aliDe, ivaDefecto: '21' })
ok(deMartin.length === 2 && deMartin[0].nombre === 'Bife de chorizo' && deMartin[0].alicuota === '21' && deMartin[1].nombre === 'Ensalada mixta' && deMartin[1].alicuota === '10.5',
  'lo suyo: sus platos, cada uno con la alícuota de su producto (bife 21 %, ensalada 10,5 %)')
const deLaura = itemsFiscalesDeParte(laura, { mesa: laura.mesa, itemsVenta, alicuotaDe: aliDe, ivaDefecto: '21' })
const peso21 = 2420000 * 2 + 550000 * 3, peso105 = 1200000
const esperado = repartir([peso21, peso105], 1500000)
ok(deLaura.length === 2 && deLaura.every(i => i.nombre.startsWith('Consumo mesa 7')) && deLaura[0].alicuota === '21' && deLaura[1].alicuota === '10.5',
  `el resto: "Consumo mesa 7", una línea por alícuota (${deLaura.map(i => i.nombre).join(' / ')})`)
ok(deLaura[0].subtotal === esperado[0] && deLaura[1].subtotal === esperado[1] && deLaura[0].subtotal + deLaura[1].subtotal === 1500000,
  `prorrateado según lo que pesa cada alícuota en la venta: ${formatearPesos(deLaura[0].subtotal)} al 21 % y ${formatearPesos(deLaura[1].subtotal)} al 10,5 %`)
const unaSola = itemsFiscalesDeParte(laura, { mesa: laura.mesa, itemsVenta: itemsVenta.filter(i => i.alicuota === '21'), alicuotaDe: aliDe, ivaDefecto: '21' })
ok(unaSola.length === 1 && unaSola[0].nombre === 'Consumo mesa 7' && unaSola[0].subtotal === 1500000 && unaSola[0].alicuota === '21', 'con una sola alícuota: un ítem "Consumo mesa 7" por el monto')

// Facturar: queda en cola (sin internet), asociada a la venta y a su parte, sin la propina.
const fm = await facturarParte(martin.id, 6, RECEPTOR_CF)
ok(fm.estado === 'pendiente' && fm.impTotal === 3620000 && fm.ventaPosId === v.id && fm.items.length === 2 && fm.iva.length === 2,
  `la factura de Martín: ${formatearPesos(fm.impTotal)} (sin la propina), en cola, con la venta y el IVA al 21 % y al 10,5 %`)
ok((await partesDeVenta(v.id)).find(p => p.id === martin.id)?.comprobanteId === fm.id, 'la parte guarda su factura (comprobante_id)')
const fl = await facturarParte(laura.id, 6, { docTipo: 96, docNro: '30123456', condicionIva: 5, nombre: 'Laura Gómez', domicilio: null })
ok(fl.impTotal === 1500000 && fl.items.every(i => i.nombre.startsWith('Consumo mesa 7')) && fl.docNro === '30123456', 'la de Laura: "Consumo mesa 7" por $ 15.000, con su DNI')
ok((await facturarParte(caja[0].id, 6, RECEPTOR_CF)).impTotal === caja[0].monto, 'la mitad de la caja, a consumidor final')

// ── 5. Los controles ────────────────────────────────────────────────────────
ok(await comprobanteDeVenta(v.id) === null, 'las facturas de las partes no son "la factura de la venta" (el ticket de la venta sigue siendo el de Velora)')
ok((await falla(() => facturarParte(martin.id, 6, RECEPTOR_CF))) === 'Esa parte ya tiene su factura.', 'una parte no se factura dos veces')
ok((await falla(() => facturarVenta(v.id, 6))).startsWith('Esta mesa ya se facturó por partes'), 'con facturas de partes, la venta entera no se factura')
ok((await falla(() => dividirCaja(v.id, { modo: 'iguales', n: 3 }))) === 'La parte de caja ya tiene factura: no se puede volver a dividir.', 'con una factura en la caja, ya no se divide')
const est = await facturadoPorPartes(v.id)
ok(est.facturado === 3620000 + 1500000 + caja[0].monto && est.total === TOTAL && est.cantidad === 3, `facturado por partes: ${formatearPesos(est.facturado)} de ${formatearPesos(est.total)}`)
// Si una parte se pasa (por ejemplo, con los montos cambiados a mano), no se emite.
await db.execute('UPDATE venta_partes SET monto = ? WHERE id = ?', [caja[1].monto + 100, caja[1].id])
const pasa = await falla(() => facturarParte(caja[1].id, 6, RECEPTOR_CF))
ok(pasa === `Ya se facturó ${formatearPesos(est.facturado)} de ${formatearPesos(TOTAL)} de esta mesa.`, `si se pasa del total, no se emite: «${pasa}»`)
await db.execute('UPDATE venta_partes SET monto = ? WHERE id = ?', [caja[1].monto, caja[1].id])
const [cola] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM comprobantes_arca WHERE venta_pos_id = ?`, [v.id])
ok(cola.n === 3, 'la que se pasaba no quedó en cola')
ok(controlFacturaParte({ total: 1000, facturado: 0, monto: 500, facturaTotal: true }) === 'La mesa ya tiene factura por el total.', 'con factura por el total, las partes solo imprimen tickets')
ok((await facturarParte(caja[1].id, 6, RECEPTOR_CF)).impTotal === caja[1].monto && (await facturadoPorPartes(v.id)).facturado === TOTAL, 'la última parte completa el total: facturado $ 76.900 de $ 76.900')

// Mesa 8 con factura por el total elegida en el punto de venta: las partes quedan solo con ticket.
S().limpiarCarrito()
await S().cargarMesaCarta('s8')
const v8 = (await S().confirmarVenta({}))!
const p8 = await partesDeVenta(v8.id)
ok(p8.length === 2 && p8[0].origen === 'mp' && p8[0].modo === 'iguales' && p8[1].nombre === 'Resto de la mesa', 'mesa 8: Martín pagó su parte con Mercado Pago y el resto en la caja')
const total8 = await facturarVenta(v8.id, 6)
ok(total8.impTotal === v8.totalFinal && (await comprobanteDeVenta(v8.id))?.id === total8.id, 'la factura por el total de la mesa 8 (en cola)')
ok((await falla(() => facturarParte(p8[0].id, 6, RECEPTOR_CF))) === 'La mesa ya tiene factura por el total.', 'y "Hacer factura" de una parte no se puede: «La mesa ya tiene factura por el total.»')

// ── 6. El ticket de una parte ───────────────────────────────────────────────
const cfg = await ticketConfig()
const neg = { nombre: 'Don Juan', direccion: 'Av. Santa Fe 2100', telefono: '', linkResenas: '', logo: null, logoUrl: null }
const texto = (b: Bloque[]) => b.map(x => (x.tipo === 'texto' ? x.texto : x.tipo === 'fila' ? `${x.izq} | ${x.der}` : x.tipo === 'separador' ? '---' : '')).filter(Boolean)
const venta = { numero: v.numero, fecha: v.fecha, total: TOTAL }
const tm = texto(armarTicketParte(parteParaTicket(martin, venta), cfg, neg, {}))
ok(tm.includes('Mesa 7 · Salón') && tm.some(l => /^\d\d\/\d\d\/\d{4} \d\d:\d\d · VENTA #0001$/.test(l)), 'ticket: "Mesa 7 · Salón", la fecha y la hora')
ok(tm.includes('Parte de Martín') && tm.includes('1 Bife de chorizo | $ 24.200') && tm.includes('1 Ensalada mixta | $ 12.000'), 'ticket de Martín: "Parte de Martín" y sus platos')
ok(tm.includes('SUBTOTAL | $ 36.200') && tm.includes('PROPINA | $ 3.620') && tm.includes('(no está en la factura)'), 'el subtotal y la propina aparte, "(no está en la factura)"')
ok(tm.includes('TOTAL PAGADO | $ 39.820') && tm.includes('PAGADO CON | MERCADO PAGO') && tm.includes('DOCUMENTO NO VÁLIDO COMO FACTURA'), 'el total pagado, el medio y al pie "No válido como factura"')
const p2 = (await partesDeVenta(v.id)).filter(p => p.origen === 'caja')[0]
const tc = texto(armarTicketParte(parteParaTicket(p2, venta), cfg, neg, {}))
ok(tc.includes('Resto de la mesa · 1 de 2') && tc.includes(`Consumo mesa 7 | ${formatearPesos(p2.monto, { sinCentavosSiCero: true })}`) && tc.includes('Total de la mesa $ 76.900 · dividido entre 2'),
  'ticket de la caja: "Resto de la mesa · 1 de 2", "Consumo mesa 7" y "Total de la mesa $ 76.900 · dividido entre 2"')
ok(!tc.includes('PROPINA') && tc.includes('PAGADO CON | EFECTIVO'), 'sin propina, pagado en efectivo')
const tl = texto(armarTicketParte(parteParaTicket(laura, venta), cfg, neg, {}))
ok(tl.includes('Parte de Laura') && tl.includes('Pagó $ 15.000 del total de $ 76.900'), 'ticket de Laura: "Pagó $ 15.000 del total de $ 76.900"')

// ── 7. El mayorista: su condición frente al IVA va al cliente local ─────────
const { guardarClienteComercial, condicionesDeClientes } = await import('../../src/lib/catalogo/catalogoOnline')
const datos = { razonSocial: 'Corralón Sur SRL', cuit: '30-71583920-9', rubro: 'Corralón', localidad: 'Lanús', contacto: 'Pedro', whatsapp: '', email: '', listaUid: null, minimoTipo: null, minimoValor: null }
ok((await falla(() => guardarClienteComercial({ ...datos, condicionIva: 0 }))) === 'Elegí la condición frente al IVA.', 'sin condición frente al IVA no se guarda')
await guardarClienteComercial({ ...datos, condicionIva: 1 })
const [cli] = await db.select<{ id: number; uid: string | null; tipo_doc: number; condicion_iva: number; documento: string }[]>(`SELECT id, uid, tipo_doc, condicion_iva, documento FROM clientes WHERE nombre = 'Corralón Sur SRL'`)
ok(cli?.tipo_doc === 80 && cli.condicion_iva === 1 && cli.documento === '30715839209', 'el cliente local queda con CUIT (tipo 80) y Responsable inscripto')
const rec = await receptorDeCliente(cli.id)
ok(rec?.condicionIva === 1 && rec.docTipo === 80, 'al pasar a venta un pedido suyo, el punto de venta lo ve inscripto (Factura A)')
await db.execute('UPDATE clientes SET condicion_iva = NULL WHERE id = ?', [cli.id])
if (cli.uid) ok((await condicionesDeClientes([cli.uid])).get(cli.uid) === null, 'uno cargado antes, sin el dato: "Falta la condición de IVA"')
await guardarClienteComercial({ ...datos, condicionIva: 6 }, 'may-1')
const [cli2] = await db.select<{ condicion_iva: number; n: number }[]>(`SELECT condicion_iva, (SELECT COUNT(*) FROM clientes WHERE nombre = 'Corralón Sur SRL') AS n FROM clientes WHERE id = ?`, [cli.id])
ok(cli2.condicion_iva === 6 && cli2.n === 1, 'al completarla (Editar), se guarda en el mismo cliente: Monotributo')

// ── 8. Notas de crédito de la mesa (57) ─────────────────────────────────────
// Mesa 9: Martín paga lo suyo con Mercado Pago, Laura $ 15.000 en la mesa y el resto en la caja,
// dividido en 2. Se facturan Martín, Laura y la primera mitad de la caja; la otra mitad, solo ticket.
await aplicarTraer({
  cursor_nuevo: 20, hay_mas: false,
  sesiones: [sesion('s9', 9)],
  rondas: [ronda('r9a', 's9', [
    plato(11, 'p-bife', 'Bife de chorizo', 1, 2420000), plato(11, 'p-ensalada', 'Ensalada mixta', 1, 1200000),
    plato(12, 'p-cerveza', 'Cerveza tirada', 1, 550000), plato(13, 'p-bife', 'Bife de chorizo', 1, 2420000), plato(14, 'p-cerveza', 'Cerveza tirada', 2, 550000),
  ])],
  avisos: [],
  pagos: [pago('p9a', 's9', 'mp', 'pagado', 'lo_suyo', 3620000, 0, 11, 'Martín', 20), pago('p9b', 's9', 'mesa', 'pendiente', 'monto', 1500000, 0, 12, 'Laura', 10)],
})
S().limpiarCarrito()
await S().cargarMesaCarta('s9')
const v9 = (await S().confirmarVenta({}))!
await dividirCaja(v9.id, { modo: 'iguales', n: 2 })
const [m9, l9, c9a, c9b] = await partesDeVenta(v9.id)
ok(v9.totalFinal === TOTAL && c9a.monto === 1285000 && c9b.monto === 1285000 && m9.modo === 'lo_suyo', 'mesa 9: Martín (lo suyo), Laura y la caja en 2 mitades de $ 12.850')
const f9 = [await facturarParte(m9.id, 6, RECEPTOR_CF), await facturarParte(l9.id, 6, RECEPTOR_CF), await facturarParte(c9a.id, 6, RECEPTOR_CF)]
ok(f9.every(f => f.estado === 'pendiente'), '3 facturas de partes, en cola (sin internet)')
const sinAutorizar = await notasParaDevolucion(v9.id, TOTAL)
ok(sinAutorizar.filas.length === 0 && sinAutorizar.facturasEnCola === 3, 'mientras están en cola no hay notas para hacer (se avisa que siguen en cola)')
// Como si ARCA las hubiera autorizado (el ARCA simulado no se toca: las notas tienen que quedar en cola).
for (const [k, f] of f9.entries()) await db.execute(`UPDATE comprobantes_arca SET estado = 'autorizado', numero = ?, cae = ?, autorizado_en = ? WHERE id = ?`, [k + 1, `7000000000000${k}`, ya, f.id])

// Anular todo: una nota por factura, por su saldo; lo de la parte solo con ticket no lleva nota.
const anular = await notasParaDevolucion(v9.id, TOTAL)
ok(anular.todo && anular.filas.length === 3 && anular.filas.map(f => f.sugerido).join() === '3620000,1500000,1285000',
  `anular: una nota por factura, por lo que le queda (${anular.filas.map(f => formatearPesos(f.sugerido)).join(' · ')})`)
ok(anular.sinFactura === 1285000 && anular.aAcreditar === TOTAL - 1285000 && anular.concepto === 'Devolución mesa 9', `"${formatearPesos(anular.sinFactura)} de la devolución no estaba facturado" y el concepto "Devolución mesa 9"`)
const conTodo = await notasParaDevolucion(v9.id, 0, { todo: true })
ok(conTodo.todo && conTodo.devuelto === TOTAL && conTodo.filas.map(f => f.sugerido).join() === '3620000,1500000,1285000', 'desde Comprobantes de la mesa ("se devuelve todo"): lo mismo')

// Devolver la mitad: el reparto proporcional según lo que pesa cada parte, sin perder centavos.
const mitad = TOTAL / 2
const media = await notasParaDevolucion(v9.id, mitad)
const esp = repartir([3620000, 1500000, 1285000, 1285000], mitad)
ok(!media.todo && media.filas.map(f => f.sugerido).join() === esp.slice(0, 3).join() && media.sinFactura === esp[3],
  `la mitad (${formatearPesos(mitad)}): ${media.filas.map(f => formatearPesos(f.sugerido)).join(' · ')} y ${formatearPesos(media.sinFactura)} sin factura`)
const raro = await notasParaDevolucion(v9.id, 1234567)
ok(raro.filas.reduce((t, f) => t + f.sugerido, 0) + raro.sinFactura === 1234567 && raro.aAcreditar === 1234567 - raro.sinFactura, 'con $ 12.345,67 no se pierde ningún centavo')

// Platos de quien pagó lo suyo: todo a su factura.
const ensalada = await notasParaDevolucion(v9.id, 1200000, { platos: [{ productoId: 2, nombre: 'Ensalada mixta', cantidad: 1 }] })
ok(ensalada.filas.map(f => f.sugerido).join() === '1200000,0,0' && ensalada.sinFactura === 0, 'devuelven la ensalada de Martín (pagó lo suyo): los $ 12.000 van enteros a su factura')
const cervezas = await notasParaDevolucion(v9.id, 1100000, { platos: [{ productoId: 3, nombre: 'Cerveza tirada', cantidad: 2 }] })
ok(cervezas.filas[0].sugerido === repartir([3620000, 1500000, 1285000, 1285000], 1100000)[0], 'las cervezas no son de Martín: se reparte proporcional')
const dosBifes = await notasParaDevolucion(v9.id, 4840000, { platos: [{ productoId: 1, nombre: 'Bife de chorizo', cantidad: 2 }] })
ok(dosBifes.filas[1].sugerido > 0, 'dos bifes (Martín tenía uno): no son todos suyos, se reparte')

// Una factura ya acreditada en parte: la sugerencia no pasa su saldo.
const primera = await hacerNotasDeMesa([{ facturaId: f9[0].id, monto: 1000000 }], anular.concepto)
ok(primera.enCola === 1 && primera.hechas.join() === String(f9[0].id) && resumenNotas(primera) === '1 nota de crédito en cola', `una nota de $ 10.000 a la factura de Martín: «${resumenNotas(primera)}»`)
const [nc1] = await db.select<{ tipo_cbte: number; asociado_id: number; imp_total: number; items_json: string }[]>('SELECT tipo_cbte, asociado_id, imp_total, items_json FROM comprobantes_arca WHERE asociado_id = ?', [f9[0].id])
ok(nc1.tipo_cbte === 8 && nc1.imp_total === 1000000 && JSON.parse(nc1.items_json)[0].nombre === 'Devolución mesa 9', 'es una Nota de crédito B asociada a su factura, "Devolución mesa 9"')
const acreditada = await notasParaDevolucion(v9.id, TOTAL)
ok(acreditada.filas[0].acreditado === 1000000 && acreditada.filas[0].saldo === 2620000 && acreditada.filas[0].sugerido === 2620000, 'anular después: a Martín le quedan $ 26.200 ("ya acreditado $ 10.000")')
const suyosTodos = await notasParaDevolucion(v9.id, 3620000, { platos: [{ productoId: 1, nombre: 'Bife de chorizo', cantidad: 1 }, { productoId: 2, nombre: 'Ensalada mixta', cantidad: 1 }] })
ok(suyosTodos.filas[0].sugerido === 2620000 && suyosTodos.aAcreditar === 3620000, 'devuelve todo lo de Martín ($ 36.200): la sugerencia no pasa su saldo ($ 26.200) y se avisa que no coincide')

// Hacer todas: una detrás de otra, en cola; repetir no duplica.
const todas = await hacerNotasDeMesa(acreditada.filas.map(f => ({ facturaId: f.factura.id, monto: f.sugerido })), acreditada.concepto)
ok(todas.enCola === 3 && !todas.errores.length && resumenNotas(todas) === '3 notas de crédito en cola', `las 3 notas: «${resumenNotas(todas)}»`)
const otraVez = await hacerNotasDeMesa(acreditada.filas.map(f => ({ facturaId: f.factura.id, monto: f.sugerido })), acreditada.concepto)
ok(otraVez.hechas.length === 0 && resumenNotas(otraVez) === 'No había notas para hacer.', 'si se repite, no se hace ninguna: ya no les queda saldo')
const [ncs] = await db.select<{ n: number; s: number }[]>(`SELECT COUNT(*) AS n, SUM(imp_total) AS s FROM comprobantes_arca WHERE asociado_id IN (${f9.map(f => f.id).join(', ')})`)
ok(ncs.n === 4 && ncs.s === TOTAL - 1285000, `4 notas en total por ${formatearPesos(ncs.s)}: lo facturado, ni un centavo más`)
ok((await notasParaDevolucion(v9.id, TOTAL)).filas.every(f => f.saldo === 0 && f.sugerido === 0), 'y la mesa queda sin saldo para acreditar')
ok(resumenNotas({ autorizadas: [{}, {}, {}] as never, enCola: 1, rechazadas: 0, errores: [], hechas: [] }) === '3 notas de crédito autorizadas · 1 en cola', 'el resumen: "3 notas de crédito autorizadas · 1 en cola"')

const [f0] = await db.select<{ estado: string }[]>('SELECT estado FROM comprobantes_arca ORDER BY id LIMIT 1')
ok(f0.estado === 'pendiente' && !!(await leerComprobante(fm.id)), 'nada salió a ARCA: todas las facturas quedaron en cola')
console.log('\nprobar-comprobantes-mesa: todo bien')
