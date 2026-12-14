import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { ejecutarScript, entero, enteroONull, fechaSql, textoSql } from '../finanzas/sql'
import { repartir, type ItemFiscal } from '../arca/armar'
import { esAlicuota, type Alicuota } from '../arca/tipos'
import { conceptoConsumo, type ParteTicket } from '../ticket/contenido'
import type { PagoCarta, RondaCarta } from './salon'

// Comprobantes por pago de la mesa (56). La mesa sigue siendo UNA venta (el stock y la caja no
// cambian); lo nuevo son sus partes: un ticket y una factura opcional por cada pago.
//  - Las partes salen de los pagos de la carta que quedaron pagados (Mercado Pago y en la mesa) y
//    de lo cobrado en el punto de venta, que es una parte de caja ("Resto de la mesa").
//  - La parte de caja se puede dividir después, solo para los comprobantes: en N iguales (el último
//    lleva la diferencia del redondeo) o por montos que sumen lo mismo.
//  - Entre todas las facturas de las partes no se factura más que el total de la venta, y no se
//    mezcla con una factura de la venta entera.
// Lo puro (armar, dividir, ítems de la factura, controles) lo prueba scripts/sync/probar-comprobantes-mesa.ts.

export type OrigenParte = 'mp' | 'mesa' | 'caja'
export type ModoParte = 'todo' | 'iguales' | 'lo_suyo' | 'monto'

export interface PlatoParte { nombre: string; cantidad: number; precio: number; importe: number; productoId: number | null }

export interface ParteNueva {
  origen: OrigenParte
  /** El pago de Supabase (null en la de caja). */
  pagoId: string | null
  nombre: string
  modo: ModoParte
  partes: number | null
  /** Centavos, sin la propina. */
  monto: number
  propina: number
  medio: string | null
  /** Sus platos, solo en lo_suyo. */
  items: PlatoParte[] | null
}

export interface ParteVenta extends ParteNueva {
  id: number
  ventaId: number
  mesa: string | null
  comprobanteId: number | null
  ticketImpresoEn: string | null
  creadoEn: string
}

export const TEXTO_ORIGEN: Record<OrigenParte, string> = { mp: 'Mercado Pago', mesa: 'En la mesa', caja: 'En la caja' }
const MODOS: ModoParte[] = ['todo', 'iguales', 'lo_suyo', 'monto']
const centavos = (n: unknown) => Math.max(0, Math.round(Number(n) || 0))

// ── Lo puro ──────────────────────────────────────────────────────────────────

/**
 * Las partes que vienen de la carta: los pagos con Mercado Pago ya acreditados y los "pago en la
 * mesa" (pagados, o pendientes que quedan pagados al confirmar la venta), en el orden en que se
 * hicieron. En lo_suyo, con los platos de ese comensal. `productos`: uid → id de Velora.
 */
export function partesDeCarta(rondas: RondaCarta[], pagos: PagoCarta[], productos: Map<string, number>): ParteNueva[] {
  const sirven = pagos
    .filter(p => (p.estado === 'pagado' && (p.medio === 'mp' || p.medio === 'mesa')) || (p.estado === 'pendiente' && p.medio === 'mesa'))
    .filter(p => centavos(p.monto) > 0)
    .sort((a, b) => (a.pagado_en ?? a.creado_en).localeCompare(b.pagado_en ?? b.creado_en))
  return sirven.map(p => {
    const modo: ModoParte = MODOS.includes(p.modo as ModoParte) ? (p.modo as ModoParte) : 'monto'
    let items: PlatoParte[] | null = null
    if (modo === 'lo_suyo' && p.comensal_id != null) {
      items = rondas.filter(r => r.estado !== 'rechazada').flatMap(r => r.mesa_items ?? [])
        .filter(i => i.comensal_id != null && String(i.comensal_id) === String(p.comensal_id) && Number(i.cantidad) > 0)
        .map(i => {
          const cantidad = Math.max(0, Math.round(Number(i.cantidad) || 0)), precio = centavos(i.precio)
          return { nombre: i.nombre, cantidad, precio, importe: precio * cantidad, productoId: (i.producto_uid && productos.get(i.producto_uid)) || null }
        })
      if (!items.length) items = null
    }
    return {
      origen: p.medio, pagoId: p.id, nombre: p.nombre?.trim() || 'Un comensal', modo, partes: modo === 'iguales' ? p.partes ?? null : null,
      monto: centavos(p.monto), propina: centavos(p.propina), medio: p.medio === 'mp' ? 'Mercado Pago' : null, items,
    }
  })
}

/**
 * Al confirmar la venta: las partes de la carta hasta el total de la venta y, con lo que falta (lo
 * cobrado en el punto de venta), la parte de caja. `medioCaja`: cómo se cobró en el punto de venta
 * (también es el medio de los "pago en la mesa", que se cobran ahí).
 */
export function completarPartes(deCarta: ParteNueva[], total: number, medioCaja: string | null): ParteNueva[] {
  let queda = Math.max(0, Math.round(total))
  const out: ParteNueva[] = []
  for (const p of deCarta) {
    const monto = Math.min(p.monto, queda)
    if (monto <= 0) continue
    queda -= monto
    out.push({ ...p, monto, medio: p.medio ?? medioCaja })
  }
  if (queda > 0 || !out.length) {
    out.push({ origen: 'caja', pagoId: null, nombre: out.length ? 'Resto de la mesa' : 'La mesa', modo: 'todo', partes: null, monto: queda, propina: 0, medio: medioCaja, items: null })
  }
  return out
}

/** N partes iguales (centavos): el último lleva la diferencia del redondeo. */
export function dividirIguales(monto: number, n: number): number[] {
  const cuantas = Math.floor(n)
  if (!Number.isInteger(cuantas) || cuantas < 2 || cuantas > 30) throw new Error('Se divide entre 2 y 30 partes.')
  const base = Math.floor(monto / cuantas)
  if (base <= 0) throw new Error('No alcanza para dividir en tantas partes.')
  return [...Array(cuantas - 1).fill(base), monto - base * (cuantas - 1)]
}

/** Por montos: tienen que sumar lo mismo que la parte, todos mayores a 0. */
export function validarMontos(monto: number, montos: number[]): string | null {
  if (montos.length < 2 || montos.length > 30) return 'Se divide entre 2 y 30 partes.'
  if (montos.some(m => !Number.isInteger(m) || m <= 0)) return 'Cada parte tiene que tener un monto.'
  const suma = montos.reduce((t, m) => t + m, 0)
  if (suma !== monto) return `Los montos suman ${formatearPesos(suma)} y la parte de caja es de ${formatearPesos(monto)}.`
  return null
}

/** "Resto de la mesa · 1 de 3": el nombre de cada parte al dividir. */
export const nombreDividida = (base: string, k: number, n: number) => `${base.replace(/ · \d+ de \d+$/, '')} · ${k} de ${n}`

/** "Parte de Martín" o, en las de caja, el nombre tal cual ("Resto de la mesa · 1 de 3"). */
export const tituloParte = (p: Pick<ParteNueva, 'origen' | 'nombre'>) => (p.origen === 'caja' ? p.nombre : `Parte de ${p.nombre}`)

/**
 * Los ítems de la factura de una parte (la propina nunca va):
 *  - lo_suyo: sus platos, cada uno con la alícuota de su producto (o la de Facturación);
 *  - el resto: "Consumo mesa 7" por el monto. Si los platos de la venta tienen alícuotas distintas,
 *    el monto se reparte entre ellas según lo que pesa cada una en la venta (un ítem por alícuota).
 */
export function itemsFiscalesDeParte(p: Pick<ParteNueva, 'modo' | 'items' | 'monto'>, o: {
  mesa: string | null
  /** Los ítems de la venta, con su alícuota (itemsDeVenta). */
  itemsVenta: ItemFiscal[]
  alicuotaDe: (productoId: number | null) => Alicuota
  ivaDefecto: Alicuota
}): ItemFiscal[] {
  if (p.modo === 'lo_suyo' && p.items?.length) {
    return p.items.map(i => ({ nombre: i.nombre, cantidad: i.cantidad, subtotal: i.importe, alicuota: o.alicuotaDe(i.productoId), servicio: false }))
  }
  const concepto = conceptoConsumo(o.mesa)
  const pesos = new Map<Alicuota, number>()
  for (const i of o.itemsVenta) if (i.subtotal > 0) pesos.set(i.alicuota, (pesos.get(i.alicuota) ?? 0) + i.subtotal)
  if (pesos.size <= 1) return [{ nombre: concepto, cantidad: 1, subtotal: p.monto, alicuota: [...pesos.keys()][0] ?? o.ivaDefecto, servicio: false }]
  const alicuotas = [...pesos.keys()]
  const montos = repartir(alicuotas.map(a => pesos.get(a)!), p.monto)
  return alicuotas.map((a, k) => ({ nombre: `${concepto} · ${a === 'exento' ? 'exento' : `IVA ${a.replace('.', ',')} %`}`, cantidad: 1, subtotal: montos[k], alicuota: a, servicio: false }))
    .filter(i => i.subtotal > 0)
}

/** null si la parte se puede facturar; si no, por qué. */
export function controlFacturaParte(o: { total: number; facturado: number; monto: number; facturaTotal: boolean }): string | null {
  if (o.facturaTotal) return 'La mesa ya tiene factura por el total.'
  if (o.monto <= 0) return 'Esta parte no tiene monto para facturar.'
  if (o.facturado + o.monto > o.total) return `Ya se facturó ${formatearPesos(o.facturado)} de ${formatearPesos(o.total)} de esta mesa.`
  return null
}

// ── Notas de crédito de la mesa (57) ───────────────────────────────────────────
// Al devolver o anular una mesa facturada por partes, una nota de crédito por cada factura
// autorizada. Velora sugiere el monto de cada una; el cajero lo puede cambiar y nada se emite
// sin que apriete el botón.

/** Un plato devuelto (para ver si es todo de una parte que pagó lo suyo). */
export interface PlatoDevuelto { productoId: number; nombre: string; cantidad: number }

/** Lo que necesita la sugerencia de cada parte. */
export interface ParteParaNota {
  monto: number
  modo: ModoParte
  items: PlatoParte[] | null
  /** Su factura vigente: autorizada (lleva nota), en cola o ninguna (solo ticket). */
  factura: 'autorizada' | 'en_cola' | null
  /** Lo facturado (la factura autorizada) y lo que ya se acreditó con notas de crédito. */
  facturado: number
  acreditado: number
}

export interface SugerenciaNotas {
  /** Una por parte, en el mismo orden: el monto sugerido (0 en las que no llevan nota). */
  montos: number[]
  /** Se devuelve todo (se anula la venta o lo devuelto llega al total). */
  todo: boolean
  /** Lo de la devolución que no estaba facturado (partes solo con ticket): no lleva nota. */
  sinFactura: number
  /** Lo de la devolución que corresponde a facturas todavía en cola de ARCA. */
  enCola: number
  /** Lo que tendrían que sumar las notas (para el aviso de "no coincide"). */
  aAcreditar: number
}

const mismoPlato = (i: PlatoParte, d: PlatoDevuelto) => (d.productoId > 0 && i.productoId ? i.productoId === d.productoId : i.nombre === d.nombre)

/** ¿Los platos devueltos son todos de esta parte (lo_suyo)? Por producto (o nombre) y sin pasar sus cantidades. */
export function sonTodosSuyos(p: Pick<ParteParaNota, 'modo' | 'items'>, platos: PlatoDevuelto[]): boolean {
  if (p.modo !== 'lo_suyo' || !p.items?.length || !platos.length) return false
  return platos.every(d => d.cantidad > 0 && p.items!.filter(i => mismoPlato(i, d)).reduce((t, i) => t + i.cantidad, 0) >= d.cantidad)
}

/**
 * El monto sugerido para la nota de crédito de cada parte:
 *  - se devuelve todo: cada factura, por lo que le queda sin acreditar;
 *  - devolución de platos que son todos de UNA parte que pagó lo suyo (con factura): entero a esa;
 *  - si no, lo devuelto se reparte según lo que pesa cada parte en la venta (con el mismo repartir
 *    de ARCA, sin perder centavos): lo de las facturas va a sus notas; lo de las partes solo con
 *    ticket se informa aparte, sin nota.
 * Ninguna sugerencia pasa de lo que le queda por acreditar a su factura.
 */
export function sugerirNotas(partes: ParteParaNota[], o: { total: number; devuelto: number; todo?: boolean; platos?: PlatoDevuelto[] }): SugerenciaNotas {
  const saldo = (p: ParteParaNota) => (p.factura === 'autorizada' ? Math.max(0, p.facturado - p.acreditado) : 0)
  const devuelto = Math.max(0, Math.round(o.devuelto))
  const todo = !!o.todo || (o.total > 0 && devuelto >= o.total)
  if (todo) {
    const montos = partes.map(saldo)
    const sinFactura = partes.filter(p => !p.factura).reduce((t, p) => t + p.monto, 0)
    const enCola = partes.filter(p => p.factura === 'en_cola').reduce((t, p) => t + p.monto, 0)
    return { montos, todo, sinFactura, enCola, aAcreditar: montos.reduce((t, m) => t + m, 0) }
  }
  const suyas = o.platos?.length ? partes.map((p, k) => (p.factura === 'autorizada' && sonTodosSuyos(p, o.platos!) ? k : -1)).filter(k => k >= 0) : []
  if (suyas.length === 1) {
    const k = suyas[0]
    return { montos: partes.map((p, i) => (i === k ? Math.min(devuelto, saldo(p)) : 0)), todo, sinFactura: 0, enCola: 0, aAcreditar: devuelto }
  }
  const reparto = repartir(partes.map(p => p.monto), devuelto)
  const sinFactura = partes.reduce((t, p, k) => t + (p.factura ? 0 : reparto[k]), 0)
  const enCola = partes.reduce((t, p, k) => t + (p.factura === 'en_cola' ? reparto[k] : 0), 0)
  return {
    montos: partes.map((p, k) => (p.factura === 'autorizada' ? Math.min(reparto[k], saldo(p)) : 0)),
    todo, sinFactura, enCola, aAcreditar: devuelto - sinFactura - enCola,
  }
}

/** "Devolución mesa 7": el concepto de las notas (como "Consumo mesa 7" en las facturas). */
export const conceptoDevolucion = (mesa: string | null) => conceptoConsumo(mesa).replace(/^Consumo/, 'Devolución')

/** Lo que va en el ticket de una parte. */
export const parteParaTicket = (p: ParteVenta, v: { numero: number; fecha: string; total: number }): ParteTicket => ({
  numeroVenta: v.numero, fecha: v.fecha, mesa: p.mesa, titulo: tituloParte(p), modo: p.modo, partes: p.partes,
  platos: p.items, monto: p.monto, propina: p.propina, totalMesa: v.total, medio: p.medio,
})

/** Las sentencias que guardan las partes de una venta (van en el script de la venta). */
export function sqlGuardarPartes(ventaIdSql: string, mesa: string | null, partes: ParteNueva[], ahora: string): string[] {
  return partes.map(p => `INSERT INTO venta_partes (venta_id, origen, pago_id, nombre, modo, partes, monto, propina, medio, mesa, items, creado_en)
    VALUES (${ventaIdSql}, ${textoSql(p.origen)}, ${textoSql(p.pagoId)}, ${textoSql(p.nombre)}, ${textoSql(p.modo)}, ${enteroONull(p.partes, 'partes')},
            ${entero(p.monto, 'monto')}, ${entero(p.propina, 'propina')}, ${textoSql(p.medio)}, ${textoSql(mesa)},
            ${textoSql(p.items ? JSON.stringify(p.items) : null)}, ${fechaSql(ahora)});`)
}

// ── Con la base ──────────────────────────────────────────────────────────────

const mapParte = (r: any): ParteVenta => ({
  id: r.id, ventaId: r.venta_id, origen: r.origen, pagoId: r.pago_id ?? null, nombre: r.nombre, modo: r.modo, partes: r.partes ?? null,
  monto: r.monto, propina: r.propina ?? 0, medio: r.medio ?? null, mesa: r.mesa ?? null,
  items: (() => { try { return r.items ? JSON.parse(r.items) : null } catch { return null } })(),
  comprobanteId: r.comprobante_id ?? null, ticketImpresoEn: r.ticket_impreso_en ?? null, creadoEn: r.creado_en,
})

export async function partesDeVenta(ventaId: number): Promise<ParteVenta[]> {
  const db = await getDb()
  return (await db.select<any[]>('SELECT * FROM venta_partes WHERE venta_id = ? ORDER BY id', [ventaId])).map(mapParte)
}

export async function tienePartes(ventaId: number): Promise<boolean> {
  const db = await getDb()
  const [r] = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM venta_partes WHERE venta_id = ?', [ventaId])
  return (r?.n ?? 0) > 0
}

/** Lo facturado por partes (sin las descartadas) y el total de la venta. */
export async function facturadoPorPartes(ventaId: number): Promise<{ facturado: number; cantidad: number; total: number }> {
  const db = await getDb()
  const [f] = await db.select<{ s: number; n: number }[]>(`SELECT COALESCE(SUM(c.imp_total), 0) AS s, COUNT(c.id) AS n FROM venta_partes p
    JOIN comprobantes_arca c ON c.id = p.comprobante_id WHERE p.venta_id = ? AND c.estado <> 'descartado'`, [ventaId])
  const [v] = await db.select<{ total_final: number }[]>('SELECT total_final FROM ventas_pos WHERE id = ?', [ventaId])
  return { facturado: f?.s ?? 0, cantidad: f?.n ?? 0, total: v?.total_final ?? 0 }
}

/**
 * Divide la parte de caja (toda la que haya) en partes iguales o por montos, solo para los
 * comprobantes: la plata y la caja no cambian. No se puede si alguna parte de caja ya tiene factura.
 */
export async function dividirCaja(ventaId: number, d: { modo: 'iguales'; n: number } | { modo: 'monto'; montos: number[] }): Promise<void> {
  const db = await getDb()
  const caja = (await partesDeVenta(ventaId)).filter(p => p.origen === 'caja')
  if (!caja.length) throw new Error('Esta venta no tiene parte de caja.')
  const conFactura = caja.filter(p => p.comprobanteId).map(p => p.comprobanteId!)
  if (conFactura.length) {
    const [r] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM comprobantes_arca WHERE id IN (${conFactura.map(Number).join(', ')}) AND estado <> 'descartado'`)
    if (r?.n) throw new Error('La parte de caja ya tiene factura: no se puede volver a dividir.')
  }
  const monto = caja.reduce((t, p) => t + p.monto, 0)
  const montos = d.modo === 'iguales' ? dividirIguales(monto, d.n) : d.montos
  const err = validarMontos(monto, montos)
  if (err) throw new Error(err)
  const base = caja[0].nombre, ahora = new Date().toISOString()
  const nuevas: ParteNueva[] = montos.map((m, k) => ({
    origen: 'caja', pagoId: null, nombre: nombreDividida(base, k + 1, montos.length), modo: d.modo, partes: d.modo === 'iguales' ? montos.length : null,
    monto: m, propina: 0, medio: caja[0].medio, items: null,
  }))
  await ejecutarScript(db, [
    `DELETE FROM venta_partes WHERE venta_id = ${entero(ventaId, 'venta')} AND origen = 'caja';`,
    ...sqlGuardarPartes(String(entero(ventaId, 'venta')), caja[0].mesa, nuevas, ahora),
  ])
}

/** El ticket de Velora de una parte (el mismo formato e impresora que el de la venta). */
export async function imprimirTicketParte(parteId: number, opciones: { reimpresion?: boolean } = {}) {
  const db = await getDb()
  const [r] = await db.select<any[]>('SELECT * FROM venta_partes WHERE id = ?', [parteId])
  if (!r) return { ok: false as const, mensaje: 'No se encontró esa parte.' }
  const p = mapParte(r)
  const [v] = await db.select<{ numero: number; fecha: string; total_final: number }[]>('SELECT numero, fecha, total_final FROM ventas_pos WHERE id = ?', [p.ventaId])
  if (!v) return { ok: false as const, mensaje: 'No se encontró la venta.' }
  const [{ ticketConfig }, { negocioParaTicket }, { armarTicketParte }, { imprimirBloques }] = await Promise.all([
    import('../ticket/config'), import('../ticket/logo'), import('../ticket/contenido'), import('../ticket/imprimir')])
  const cfg = await ticketConfig()
  const neg = await negocioParaTicket(cfg.ancho)
  const bloques = armarTicketParte(parteParaTicket(p, { numero: v.numero, fecha: v.fecha, total: v.total_final }), cfg, neg, { reimpresion: opciones.reimpresion || !!p.ticketImpresoEn })
  const res = await imprimirBloques(bloques, `parte-${v.numero}-${p.id}`)
  if (res.ok && !p.ticketImpresoEn) await db.execute('UPDATE venta_partes SET ticket_impreso_en = ? WHERE id = ?', [new Date().toISOString(), p.id])
  return res
}

/** Un ticket por parte. Devuelve el primer error, si hubo. */
export async function imprimirTodosLosTickets(ventaId: number): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  for (const p of await partesDeVenta(ventaId)) {
    const r = await imprimirTicketParte(p.id)
    if (!r.ok) return r
  }
  return { ok: true }
}

/**
 * Factura de ARCA de una parte (solo su monto, sin la propina), asociada a la venta (ventaPosId) y
 * a la parte (comprobante_id). Si la anterior de esa parte la rechazó ARCA, se descarta y se hace otra.
 */
export async function facturarParte(parteId: number, tipo: number, receptor: import('../arca/emitir').Receptor) {
  const [{ comprobanteDeVenta, encolar, leerComprobante, procesarCola }, { itemsDeVenta }, { factura, leerConexion, leerFacturacion }] = await Promise.all([
    import('../arca/emitir'), import('../arca/facturar'), import('../arca/config')])
  const [conexion, fact] = await Promise.all([leerConexion(), leerFacturacion()])
  if (!factura(conexion, fact)) throw new Error('Esta PC no está conectada con ARCA (Configuración → Facturación).')
  const db = await getDb()
  const [r] = await db.select<any[]>('SELECT * FROM venta_partes WHERE id = ?', [parteId])
  if (!r) throw new Error('No se encontró esa parte.')
  const p = mapParte(r)
  if (p.comprobanteId) {
    const ya = await leerComprobante(p.comprobanteId)
    if (ya && ya.estado !== 'descartado' && ya.estado !== 'rechazado') throw new Error('Esa parte ya tiene su factura.')
    if (ya?.estado === 'rechazado') await db.execute(`UPDATE comprobantes_arca SET estado = 'descartado' WHERE id = ? AND estado = 'rechazado'`, [ya.id])
  }
  const est = await facturadoPorPartes(p.ventaId)
  const err = controlFacturaParte({ total: est.total, facturado: est.facturado, monto: p.monto, facturaTotal: !!(await comprobanteDeVenta(p.ventaId)) })
  if (err) throw new Error(err)
  const itemsVenta = await itemsDeVenta(p.ventaId, fact.ivaDefecto)
  const ids = [...new Set((p.items ?? []).map(i => i.productoId).filter((x): x is number => !!x))]
  const alis = ids.length ? await db.select<{ id: number; alicuota_iva: string | null }[]>(`SELECT id, alicuota_iva FROM productos WHERE id IN (${ids.map(Number).join(', ')})`) : []
  const items = itemsFiscalesDeParte(p, {
    mesa: p.mesa, itemsVenta, ivaDefecto: fact.ivaDefecto,
    alicuotaDe: id => { const a = alis.find(x => x.id === id)?.alicuota_iva; return esAlicuota(a) ? a : fact.ivaDefecto },
  })
  const id = await encolar({ tipo, receptor, items, total: p.monto, origen: { ventaPosId: p.ventaId } })
  await db.execute('UPDATE venta_partes SET comprobante_id = ? WHERE id = ?', [id, p.id])
  await procesarCola().catch(() => null)
  return (await leerComprobante(id))!
}

/** Una fila del bloque "Notas de crédito de la mesa": una factura autorizada de una parte. */
export interface NotaDeParte {
  parte: ParteVenta
  factura: import('../arca/emitir').Comprobante
  /** Lo que todavía se puede acreditar (lo facturado menos lo ya acreditado). */
  saldo: number
  acreditado: number
  sugerido: number
}

export interface NotasDeMesa extends Omit<SugerenciaNotas, 'montos'> {
  filas: NotaDeParte[]
  devuelto: number
  /** Cuántas facturas de partes siguen en cola (su nota se hace cuando ARCA las autorice). */
  facturasEnCola: number
  concepto: string
}

/**
 * Las notas de crédito para la devolución (o la anulación, con `todo`) de una mesa facturada por
 * partes: una fila por cada factura autorizada de una parte, con lo que le queda y el sugerido.
 */
export async function notasParaDevolucion(ventaId: number, montoDevuelto: number, o: { todo?: boolean; platos?: PlatoDevuelto[] } = {}): Promise<NotasDeMesa> {
  const [{ leerComprobante }, { acreditadoDe }] = await Promise.all([import('../arca/emitir'), import('../arca/facturar')])
  const partes = await partesDeVenta(ventaId)
  const { total } = await facturadoPorPartes(ventaId)
  const datos: { parte: ParteVenta; factura: import('../arca/emitir').Comprobante | null; nota: ParteParaNota }[] = []
  for (const p of partes) {
    const c = p.comprobanteId ? await leerComprobante(p.comprobanteId) : null
    const factura = c?.estado === 'autorizado' ? 'autorizada' as const : c?.estado === 'pendiente' ? 'en_cola' as const : null
    const acreditado = factura === 'autorizada' ? await acreditadoDe(c!.id) : 0
    datos.push({ parte: p, factura: factura ? c : null, nota: { monto: p.monto, modo: p.modo, items: p.items, factura, facturado: factura === 'autorizada' ? c!.impTotal : 0, acreditado } })
  }
  const s = sugerirNotas(datos.map(d => d.nota), { total, devuelto: montoDevuelto, todo: o.todo, platos: o.platos })
  const filas = datos.flatMap((d, k) => (d.nota.factura === 'autorizada'
    ? [{ parte: d.parte, factura: d.factura!, acreditado: d.nota.acreditado, saldo: Math.max(0, d.nota.facturado - d.nota.acreditado), sugerido: s.montos[k] }] : []))
  return {
    filas, todo: s.todo, sinFactura: s.sinFactura, enCola: s.enCola, aAcreditar: s.aAcreditar, devuelto: o.todo ? total : Math.max(0, Math.round(montoDevuelto)),
    facturasEnCola: datos.filter(d => d.nota.factura === 'en_cola').length, concepto: conceptoDevolucion(partes[0]?.mesa ?? null),
  }
}

export interface ResultadoNotas {
  autorizadas: import('../arca/emitir').Comprobante[]
  enCola: number
  rechazadas: number
  errores: string[]
  /** Las facturas a las que se les hizo la nota (autorizada, en cola o rechazada). */
  hechas: number[]
}

/**
 * Hace las notas de crédito de la mesa, una detrás de otra (solo las de monto mayor a 0). Antes de
 * cada una vuelve a mirar lo que le queda a la factura: si se repite, no se duplica (una nota ya
 * emitida, aunque esté en cola, baja lo que le queda).
 */
export async function hacerNotasDeMesa(notas: { facturaId: number; monto: number }[], concepto: string): Promise<ResultadoNotas> {
  const [{ leerComprobante }, { acreditadoDe, notaManual }] = await Promise.all([import('../arca/emitir'), import('../arca/facturar')])
  const r: ResultadoNotas = { autorizadas: [], enCola: 0, rechazadas: 0, errores: [], hechas: [] }
  for (const n of notas) {
    if (!(n.monto > 0)) continue
    try {
      const fac = await leerComprobante(n.facturaId)
      if (!fac || fac.estado !== 'autorizado') continue
      const monto = Math.min(Math.round(n.monto), fac.impTotal - await acreditadoDe(fac.id))
      if (monto <= 0) continue
      const nc = await notaManual(fac.id, 'nc', { concepto, monto })
      r.hechas.push(fac.id)
      if (nc.estado === 'autorizado') r.autorizadas.push(nc)
      else if (nc.estado === 'pendiente') r.enCola++
      else r.rechazadas++
    } catch (e) { r.errores.push(e instanceof Error ? e.message : String(e)) }
  }
  return r
}

/** "3 notas de crédito autorizadas · 1 en cola". */
export function resumenNotas(r: ResultadoNotas): string {
  const grupos = ([[r.autorizadas.length, 'autorizada', 'autorizadas'], [r.enCola, 'en cola', 'en cola'], [r.rechazadas, 'rechazada', 'rechazadas']] as const).filter(g => g[0] > 0)
  const textos = grupos.map(([n, uno, varios], k) => `${n} ${k === 0 ? (n === 1 ? 'nota de crédito ' : 'notas de crédito ') : ''}${n === 1 ? uno : varios}`)
  if (r.errores.length) textos.push(`${r.errores.length} sin hacer`)
  return textos.length ? textos.join(' · ') : 'No había notas para hacer.'
}
