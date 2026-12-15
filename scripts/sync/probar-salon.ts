// El salón en vivo (55), con un `traer` de ejemplo:
//  - el estado de cada mesa: libre, abierta ("4 · Juan"), pidió la cuenta, llama ("Llama: hielo"),
//    pagada online (falta la venta) y por limpiar (y "Mesa limpia" la deja libre);
//  - las demoras con los minutos de la configuración;
//  - el carrito de "Cobrar la mesa": sin rondas rechazadas ni platos en 0, el mismo plato junto en una
//    línea, el que ya no está como ítem libre, lo pagado con Mercado Pago descontado sin la propina;
//  - la venta: carta_sesion_id, el cobro de Mercado Pago ya verificado, la propina aparte (Finanzas:
//    Propinas; en la caja: totalPropinas, fuera de los ingresos), no se cobra dos veces y avisa a
//    Supabase (pago en la mesa pagado y mesa_cerrar);
//  - el texto de la comanda de cada sector.
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { useInventarioStore } from '../../src/store/inventarioStore'
import { usePosStore } from '../../src/store/posStore'
import { useCajaStore } from '../../src/store/cajaStore'
import { simularLicencia } from '../../src/lib/licencia'
import { guardarPlanoLocal, leerPlano, mesasAbiertas } from '../../src/lib/gastronomia/plano'
import {
  aplicarTraer, cuentaDeSesion, datosComanda, demoradas, filasFeed, infoMesa, leerFoto, marcarLimpia, textoSectores, turnoAhora,
  type AvisoCarta, type ItemRonda, type PagoCarta, type RespuestaTraer, type RondaCarta, type SesionCarta,
} from '../../src/lib/gastronomia/salon'
import { armarCarritoMesa } from '../../src/lib/gastronomia/mesaVenta'
import { lineasComanda, sectoresDe } from '../../src/lib/gastronomia/comandas'
import type { ProductoParaPedido } from '../../src/lib/catalogo/pedidoVenta'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Sofi', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Sofi' } as any })

// Supabase simulado: anota cada llamada a carta-pc.
simularLicencia({} as any)
const llamadas: string[] = []
;(globalThis as any).fetch = async (url: string, init?: { body?: string }) => {
  const c = JSON.parse(init?.body ?? '{}')
  llamadas.push(`${String(url).split('/').pop()}:${c.accion}${c.id ? `(${c.id})` : ''}${c.venta_uid ? '+venta' : ''}`)
  return { json: async () => ({ ok: true, cerrada: true, cursor_nuevo: 0, hay_mas: false }) }
}

// ── El plano: un salón con 7 mesas ───────────────────────────────────────────
const mesa = (n: number) => ({ uid: `mesa-${n}`, salonUid: 'sal-1', numero: String(n), personas: 4, forma: 'cuadrada' as const, x: n * 8, y: 4, w: 6, h: 6, rot: 0, nombre: null, qr: null, qrUrl: null })
await guardarPlanoLocal({ salones: [{ uid: 'sal-1', nombre: 'Salón', orden: 0, ancho: 82, alto: 48, lugares: [] }], mesas: [1, 2, 3, 4, 5, 6, 7].map(mesa) })
const plano = await leerPlano()
ok(plano.mesas.length === 7 && plano.salones[0].nombre === 'Salón', 'plano de ejemplo: el Salón con 7 mesas')

// ── Un traer de ejemplo ──────────────────────────────────────────────────────
const ahora = Date.now()
const hace = (min: number) => new Date(ahora - min * 60_000).toISOString()
const ref = (n: number) => ({ uid: `mesa-${n}`, numero: String(n), salon_uid: 'sal-1' })
const sesion = (id: string, n: number, x: Partial<SesionCarta> = {}): SesionCarta => ({
  id, mesa_id: `m${n}`, estado: 'abierta', abierta_por: 'pc', personas: null, mozo_uid: null, mozo: null, observaciones: null, venta_uid: null,
  abierta_en: hace(60), cerrada_en: null, mesas: ref(n), mesa_comensales: [], ...x,
})
let nItem = 0
const plato = (producto_uid: string | null, nombre: string, cantidad: number, precio: number, x: Partial<ItemRonda> = {}): ItemRonda => ({
  id: ++nItem, comensal_id: null, producto_uid, nombre, opciones: [], observacion: null, sector: 'cocina', cantidad, pedida: null, precio, total: precio * cantidad, ...x,
})
const ronda = (id: string, sesion_id: string, numero: number, estado: RondaCarta['estado'], items: ItemRonda[], x: Partial<RondaCarta> = {}): RondaCarta => ({
  id, sesion_id, numero, estado, observaciones: null, mensaje: null, motivo: null, enviada_en: hace(10), confirmada_en: null, servida_en: null, mesa_items: items, ...x,
})
const aviso = (id: number, n: number, sesion_id: string | null, tipo: AvisoCarta['tipo'], x: Partial<AvisoCarta> = {}): AvisoCarta => ({
  id, mesa_id: `m${n}`, sesion_id, comensal_id: null, tipo, motivo: null, estado: 'nuevo', a_quien: null, creado_en: hace(1), mesas: ref(n), ...x,
})
const pago = (id: string, sesion_id: string, medio: PagoCarta['medio'], estado: PagoCarta['estado'], monto: number, propina = 0, x: Partial<PagoCarta> = {}): PagoCarta => ({
  id, sesion_id, comensal_id: null, nombre: null, modo: 'todo', partes: null, monto, propina, total: monto + propina, medio, estado,
  mp_payment_id: medio === 'mp' ? `mp-${id}` : null, creado_en: hace(5), pagado_en: estado === 'pagado' ? hace(4) : null, ...x,
})

const traer: RespuestaTraer = {
  cursor_nuevo: 50, hay_mas: false,
  sesiones: [
    sesion('s2', 2, { personas: 4, mozo: 'Juan Pérez' }),
    sesion('s3', 3, { estado: 'cuenta', personas: 2, mozo: 'Pedro' }),
    sesion('s4', 4, { mozo: 'Juan Pérez', abierta_por: 'qr', mesa_comensales: [{ id: 1, nombre: 'Ana' }, { id: 2, nombre: 'Leo' }] }),
    sesion('s5', 5, { estado: 'cerrada', cerrada_en: hace(3) }),
    sesion('s6', 6, { estado: 'cerrada', cerrada_en: hace(20) }),
    sesion('s7', 7, { mozo: 'Juan Pérez', personas: 3, mesa_comensales: [{ id: 11, nombre: 'Ignacio' }, { id: 12, nombre: 'Martín' }] }),
  ],
  rondas: [
    ronda('r7a', 's7', 1, 'en_cocina', [
      plato('p-bife', 'Bife de chorizo', 1, 2420000, { comensal_id: 11, opciones: [{ grupo: 'Punto', nombre: 'A punto' }, { grupo: 'Sacale', nombre: 'cebolla', sacar: true }], observacion: 'Cortado en tiras' }),
      plato('p-cerveza', 'Cerveza tirada', 2, 550000, { comensal_id: 12, sector: 'barra' }),
    ], { confirmada_en: hace(30), observaciones: 'Traigan todo junto' }),
    ronda('r7b', 's7', 2, 'enviada', [
      plato('p-bife', 'Bife de chorizo', 1, 2420000, { comensal_id: 12, opciones: [{ grupo: 'Punto', nombre: 'Jugoso' }] }),
      plato('p-panq', 'Panqueque', 0, 580000, { comensal_id: 11, pedida: 1 }),
      plato('p-flan', 'Flan casero', 1, 520000, { comensal_id: 11 }),
    ], { enviada_en: hace(9) }),
    ronda('r7c', 's7', 3, 'rechazada', [plato('p-cerveza', 'Cerveza tirada', 5, 550000, { sector: 'barra' })], { motivo: 'Se terminó', enviada_en: hace(2) }),
    ronda('r2a', 's2', 1, 'enviada', [plato('p-bife', 'Bife de chorizo', 1, 2420000)], { enviada_en: hace(3) }),
    ronda('r2b', 's2', 2, 'en_cocina', [plato('p-panq', 'Panqueque', 1, 580000)], { confirmada_en: hace(10) }),
  ],
  avisos: [
    aviso(1, 4, 's4', 'mozo', { motivo: 'Hielo' }),
    aviso(2, 3, 's3', 'cuenta'),
    aviso(3, 5, 's5', 'pagada'),
    aviso(4, 4, 's4', 'abrio', { estado: 'atendido' }),
  ],
  pagos: [
    pago('p7a', 's7', 'mp', 'pagado', 3000000, 300000, { nombre: 'Martín' }),
    pago('p7b', 's7', 'mesa', 'pendiente', 1000000, 0, { nombre: 'Laura' }),
    pago('p7c', 's7', 'mp', 'cancelado', 999999, 1000),
    pago('p5a', 's5', 'mp', 'pagado', 1500000, 150000),
  ],
}
const nov = await aplicarTraer(traer)
ok(nov.rondas.map(r => r.id).sort().join() === 'r2a,r7b' && nov.avisos.length === 3, 'traer: lo nuevo son las 2 rondas por confirmar y los 3 avisos sin atender')
ok((await aplicarTraer(traer)).rondas.length === 0, 'traer lo mismo otra vez no es nuevo (no vuelve a sonar)')
const foto = await leerFoto()
ok(foto.sesiones.length === 6 && foto.rondas.length === 5 && foto.pagos.length === 4, 'la copia local guarda sesiones, rondas, avisos y pagos')

// ── Estado de cada mesa ─────────────────────────────────────────────────────
const est = (n: number, f = foto) => infoMesa(mesa(n), f, ahora)
ok(est(1).estado === 'libre' && est(1).sub === '4p', 'mesa 1: libre (debajo, sus lugares)')
ok(est(2).estado === 'abierta' && est(2).sub === '4 · Juan', `mesa 2: abierta, "4 · Juan" (${est(2).sub})`)
ok(est(3).estado === 'cuenta' && est(3).sub === 'Pidió la cuenta', 'mesa 3: pidió la cuenta')
ok(est(4).estado === 'llama' && est(4).sub === 'Llama: hielo' && est(4).llamado?.id === 1, 'mesa 4: llama al mozo, "Llama: hielo"')
ok(est(5).estado === 'pagada' && est(5).sesion?.id === 's5', 'mesa 5: se pagó sola (cerrada con el aviso «pagada»): pagada online, falta la venta')
ok(est(6).estado === 'limpiar', 'mesa 6: se cerró hace 20 min y nadie la limpió: por limpiar')
await marcarLimpia('mesa-6')
ok(est(6, await leerFoto()).estado === 'libre', '«Mesa limpia» la deja libre')
ok(infoMesa(mesa(6), foto, ahora + 9 * 3_600_000).estado === 'libre', 'una mesa cerrada hace más de 8 horas ya no queda por limpiar')
const abiertas = await mesasAbiertas()
ok(abiertas.has('mesa-2') && abiertas.has('mesa-3') && !abiertas.has('mesa-5') && !abiertas.has('mesa-1'), 'el plano no deja sacar las mesas con gente (abiertas o con la cuenta pedida)')

// ── Demoras ─────────────────────────────────────────────────────────────────
// 58: los tiempos salen de Estaciones (confirmar, y el rojo de cada estación). Sin comandas, la ronda cuenta como Cocina.
const tiempos = (confirmar: number, cocina: number) => ({
  estaciones: [{ uid: 'cocina', nombre: 'Cocina', amarillo: cocina - 5, rojo: cocina }, { uid: 'barra', nombre: 'Barra', amarillo: 5, rojo: 10 }],
  tiempos: { confirmar: { amarillo: confirmar - 2, rojo: confirmar }, llevar: { amarillo: 3, rojo: 5 } },
})
const dem = demoradas(foto.rondas, tiempos(5, 25), foto.comandas, ahora)
ok(dem.get('r7b') === 9 && !dem.has('r2a'), 'por confirmar: la de hace 9 min está demorada (más de 5); la de hace 3, no')
ok(dem.get('r7a') === 30 && !dem.has('r2b'), 'en la cocina: la de hace 30 min está demorada (más de 25); la de hace 10, no')
ok(!dem.has('r7c'), 'una rechazada nunca está demorada')
ok(demoradas(foto.rondas, tiempos(10, 40), foto.comandas, ahora).size === 0, 'con más minutos en la configuración, ninguna')
const feed = filasFeed(foto, tiempos(5, 25), true, ahora)
ok(feed.filter(f => f.demora).length === 2 && feed[0].en >= feed[feed.length - 1].en, 'Lo último: 2 demoradas en rojo, lo más nuevo arriba')
ok(feed.some(f => f.mesa === '7' && f.texto === 'Envió la ronda 2 · 2 cosas (Martín y Ignacio)' && f.estado === 'Espera hace 9 min'), 'Lo último: «Mesa 7 · Envió la ronda 2 · 2 cosas (Martín y Ignacio)», sin lo que quedó en 0, «Espera hace 9 min»')

// ── La cuenta y el carrito de "Cobrar la mesa" ──────────────────────────────
const r7 = foto.rondas.filter(r => r.sesion_id === 's7')
const p7 = foto.pagos.filter(p => p.sesion_id === 's7')
const cuenta = cuentaDeSesion(r7, p7)
ok(cuenta.total === 2420000 * 2 + 550000 * 2 + 520000, `cuenta de la mesa 7: sin la ronda rechazada ni el panqueque en 0 (${cuenta.total})`)
ok(cuenta.pagado === 3000000 && cuenta.propinas === 300000 && cuenta.falta === cuenta.total - 3000000, 'lo pagado no cuenta la propina; lo cancelado no cuenta')
const productos = new Map<string, ProductoParaPedido>([
  ['p-bife', { id: 1, tipo: 'simple', nombre: 'Bife de chorizo', imagen: null, unidadMedida: 'unidad' }],
  ['p-cerveza', { id: 2, tipo: 'simple', nombre: 'Cerveza tirada', imagen: null, unidadMedida: 'unidad' }],
  ['p-panq', { id: 3, tipo: 'simple', nombre: 'Panqueque', imagen: null, unidadMedida: 'unidad' }],
])
const car = armarCarritoMesa(r7, p7, productos)
const bife = car.items.find(i => i.productoId === 1)
ok(car.items.length === 3 && !car.items.some(i => i.productoId === 3), 'el carrito: bife, cerveza y flan (sin el panqueque en 0 ni la ronda rechazada)')
ok(bife?.cantidad === 2 && bife.importeFijo === 4840000 && bife.nota === '1× A punto · SIN cebolla · Cortado en tiras / 1× Jugoso', `el bife de dos rondas va en una línea, con las notas de cada uno (${bife?.nota})`)
ok(car.items.find(i => i.productoId === 2)?.cantidad === 2, 'la cerveza: 2 (la ronda rechazada de 5 no cuenta)')
ok(car.items.some(i => i.tipoItem === 'libre' && i.nombre === 'Flan casero' && i.subtotal === 520000) && car.faltantes.join() === 'Flan casero', 'el flan ya no está en Velora: va como ítem libre, a su precio')
ok(car.total === cuenta.total && car.pagado === 3000000 && car.pagosMp[0].mpPaymentId === 'mp-p7a', 'lo pagado con Mercado Pago se descuenta, con su pago')
ok(car.propinas.length === 1 && car.propinas[0].monto === 300000 && car.enMesa.join() === 'p7b', 'la propina va aparte; el "pago en la mesa" pendiente se marca al cobrar')

// ── La venta en el punto de venta ───────────────────────────────────────────
const ya = new Date().toISOString()
const prod = async (nombre: string, precio: number, uid: string) => {
  const r = await db.execute(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, unidad_medida) VALUES (?, 'simple', ?, 0, 100, 1, ?, ?, 'unidad')`, [nombre, precio, ya, ya])
  await db.execute('UPDATE productos SET uid = ? WHERE id = ?', [uid, Number(r.lastInsertId)])
}
await prod('Bife de chorizo', 2300000, 'p-bife')
await prod('Cerveza tirada', 500000, 'p-cerveza')
await prod('Panqueque', 580000, 'p-panq')
await useInventarioStore.getState().cargarProductos()
const S = () => usePosStore.getState()
await S().cargarMesaCarta('s7')
ok(S().mesa?.titulo === 'Mesa 7 · Salón' && S().cliente === null, 'la venta lleva "Mesa 7 · Salón" y sin cliente')
ok(S().calcularTotal() === cuenta.total, `el total del punto de venta es la cuenta de la mesa, a precio de la ronda (${S().calcularTotal()})`)
ok(S().calcularACobrar() === cuenta.total - 3000000, 'a cobrar: lo que falta después de lo pagado con Mercado Pago')
llamadas.length = 0
const v = await S().confirmarVenta({})
const [venta] = await db.select<any[]>('SELECT carta_sesion_id, total_final FROM ventas_pos WHERE id = ?', [v!.id])
ok(venta.carta_sesion_id === 's7' && venta.total_final === cuenta.total, 'la venta guarda su sesión de la carta (carta_sesion_id)')
const cobros = await db.select<any[]>('SELECT forma_pago, monto, mp_payment_id, mp_verificado, venta_pos_id, propina, concepto, id FROM cobros_caja ORDER BY id')
const mp = cobros.find(c => c.forma_pago === 'qr' && !c.propina)
const efectivo = cobros.find(c => c.forma_pago === 'efectivo')
const propina = cobros.find(c => c.propina === 1)
ok(mp?.monto === 3000000 && mp.mp_payment_id === 'mp-p7a' && mp.mp_verificado === 1 && mp.venta_pos_id === v!.id, 'lo pagado desde el celular entra a la caja con la venta, verificado, sin QR')
ok(efectivo?.monto === cuenta.total - 3000000, 'el resto se cobró en el punto de venta')
ok(propina?.monto === 300000 && propina.venta_pos_id === null && propina.concepto === 'Propina · Mesa 7 · Juan Pérez', `la propina es otro cobro, sin venta ("${propina?.concepto}")`)
const [mov] = await db.select<any[]>("SELECT categoria, monto FROM movimientos_fin WHERE origen = 'cobro' AND origen_id = ?", [propina!.id])
ok(mov?.categoria === 'Propinas' && mov.monto === 300000, 'en Finanzas, la propina va a la categoría Propinas')
await useCajaStore.getState().cargarCajaHoy()
const res = useCajaStore.getState().resumenHoy!
ok(res.totalPropinas === 300000 && res.totalIngresos === cuenta.total, 'en la caja: Propinas aparte, fuera de los ingresos (la venta, entera)')
ok(res.totalQr === 3300000, 'y dentro de Mercado Pago (la plata entró a la cuenta)')
await new Promise(r => setTimeout(r, 300))
ok(llamadas.includes('carta-pc:pago(p7b)') && llamadas.includes('carta-pc:mesa_cerrar+venta'), `avisa a Supabase: el pago en la mesa quedó pagado y la mesa se cerró con su venta (${llamadas.join(', ')})`)
ok(llamadas.indexOf('carta-pc:pago(p7b)') < llamadas.indexOf('carta-pc:mesa_cerrar+venta'), 'primero el pago en la mesa y después mesa_cerrar (que cancela lo pendiente)')
let doble = ''
try { await S().cargarMesaCarta('s7') } catch (e) { doble = (e as Error).message }
ok(doble.startsWith('Esta mesa ya se cobró (Venta #'), 'una mesa no se cobra dos veces')
await db.execute(`UPDATE carta_sesiones SET datos = json_set(datos, '$.venta_uid', 'otra') WHERE id = 's2'`)
doble = ''
try { await S().cargarMesaCarta('s2') } catch (e) { doble = (e as Error).message }
ok(doble === 'Esta mesa ya la cobró otra caja.', 'si la cobró otra caja, lo dice')

// Mesa pagada online: "Registrar venta" abre el punto de venta con todo pagado.
S().limpiarCarrito()
await db.execute(`INSERT INTO carta_rondas (id, sesion_id, estado, datos, enviada_en) VALUES ('r5a', 's5', 'servida', ?, ?)`,
  [JSON.stringify(ronda('r5a', 's5', 1, 'servida', [plato('p-bife', 'Bife de chorizo', 1, 1500000)])), hace(30)])
await S().cargarMesaCarta('s5')
ok(S().calcularTotal() === 1500000 && S().calcularACobrar() === 0, 'mesa pagada online: el punto de venta abre con todo pagado')
await S().confirmarVenta({})
ok(est(5, await leerFoto()).estado === 'limpiar', 'con la venta registrada, la mesa pagada queda por limpiar')

// ── La comanda ──────────────────────────────────────────────────────────────
const s7 = foto.sesiones.find(s => s.id === 's7')
const d = datosComanda(r7.find(r => r.id === 'r7a')!, s7, 'Salón')
ok(sectoresDe(d.platos).join() === 'cocina,barra' && textoSectores(r7.find(r => r.id === 'r7a')!) === 'Cocina (1) y Barra (2)', 'la ronda 1 sale en Cocina (1) y Barra (2)')
const cocina = lineasComanda(d, 'cocina')
ok(cocina[0] === 'COCINA' && cocina[1] === 'Mesa 7 · Salón · Ronda 1' && cocina[2].endsWith(' · Juan Pérez'), `comanda de cocina: "Mesa 7 · Salón · Ronda 1", la hora y el mozo (${cocina[2]})`)
ok(cocina.includes('1× Bife de chorizo') && cocina.includes('  A punto') && cocina.includes('  SIN cebolla') && cocina.includes('  «Cortado en tiras»'), 'cada plato con su cantidad, opciones ("SIN cebolla") y observación')
ok(cocina[cocina.length - 1] === 'Para toda la mesa: «Traigan todo junto»' && !cocina.some(l => l.includes('Cerveza')), 'la observación de la mesa al final; la cerveza no va en la cocina')
const barra = lineasComanda(d, 'barra')
ok(barra[0] === 'BARRA' && barra.includes('2× Cerveza tirada') && !barra.some(l => l.includes('Bife')), 'comanda de barra: solo lo de la barra')
const d2 = datosComanda(r7.find(r => r.id === 'r7b')!, s7, 'Salón', true)
ok(sectoresDe(d2.platos).join() === 'cocina' && !lineasComanda(d2, 'cocina').some(l => l.includes('Panqueque')) && lineasComanda(d2, 'cocina')[0] === 'COCINA · REIMPRESIÓN', 'lo que quedó en 0 no sale; la reimpresión lo dice')

// ── El turno de la cabecera ─────────────────────────────────────────────────
const turnos = [{ nombre: 'Mediodía', dias: [1, 2, 3, 4, 5], desde: '12:00', hasta: '16:00' }, { nombre: 'Noche', dias: [5, 6], desde: '20:00', hasta: '01:00' }]
ok(turnoAhora(turnos, new Date(2026, 11, 18, 21, 30))?.nombre === 'Noche', 'viernes 21:30: turno noche')
ok(turnoAhora(turnos, new Date(2026, 11, 19, 0, 30))?.nombre === 'Noche', 'sábado 00:30: sigue el turno noche del viernes (cruza la medianoche)')
ok(turnoAhora(turnos, new Date(2026, 11, 14, 18, 0)) === null, 'lunes 18:00: sin turno')

console.log('\nprobar-salon: todo bien')
