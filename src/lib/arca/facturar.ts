import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { LARGO_DESCRIPCION_FISCAL, nombreConNota } from '../pos'
import { ticketConfig } from '../ticket/config'
import { negocioParaTicket } from '../ticket/logo'
import { imprimirBloques, type ResultadoImpresion } from '../ticket/imprimir'
import { ETIQUETA_FORMA } from '../../types/pos'
import { type ItemFiscal } from './armar'
import { factura, leerConexion, leerFacturacion, leerFiscal, prefijoQR, tipoPorDefecto, tiposHabilitados, type DatosFiscales, type Facturacion } from './config'
import { comprobanteDeVenta, encolar, leerComprobante, procesarCola, RECEPTOR_CF, type Comprobante, type Receptor } from './emitir'
import { urlQR } from './qr'
import { armarTicketFiscal } from './ticket'
import { esAlicuota, letraParaReceptor, tipoCbte, TIPOS_CBTE, type Alicuota } from './tipos'

// Facturar con ARCA (40): de una venta, de una devolución (nota de crédito) o de un cobro suelto.
// La venta ya está registrada; esto la deja en cola y la pide a ARCA enseguida (si no hay
// internet, sale sola después).

/** ¿Qué propone el cobro? El tipo por defecto, 'ticket' (Ticket de Velora) o 'preguntar'. */
export function propuestaAlCobrar(fiscal: DatosFiscales, f: Facturacion, formaPago: string): { tipo: number | 'ticket'; preguntar: boolean } {
  const tipo = tipoPorDefecto(fiscal, f)
  if (f.cuando === 'siempre') return { tipo, preguntar: false }
  if (f.cuando === 'pide') return { tipo: 'ticket', preguntar: true }
  if (f.cuando === 'medios') {
    const q = f.porMedio[formaPago] ?? 'preguntar'
    return q === 'ticket' ? { tipo: 'ticket', preguntar: false } : { tipo, preguntar: q === 'preguntar' }
  }
  return { tipo, preguntar: true }
}

/** Los tipos que se ofrecen al cobrar (facturas y recibos; las notas se hacen desde la devolución o la venta). */
export function tiposAlCobrar(fiscal: DatosFiscales, f: Facturacion): number[] {
  return tiposHabilitados(fiscal, f).filter(t => ['factura', 'recibo'].includes(tipoCbte(t)?.familia ?? ''))
}

/** Los ítems de una venta con su alícuota (la del producto o la de Configuración). */
export async function itemsDeVenta(ventaId: number, ivaDefecto: Alicuota): Promise<ItemFiscal[]> {
  const db = await getDb()
  const f = await db.select<{ nombre: string; nota: string | null; cantidad: number; subtotal: number; tipo_item: string; alicuota_iva: string | null; premio_ahorro: number | null }[]>(
    `SELECT i.nombre, i.nota, i.cantidad, i.subtotal, i.tipo_item, p.alicuota_iva, i.premio_ahorro FROM items_venta_pos i LEFT JOIN productos p ON p.id = i.producto_id AND i.producto_id > 0 WHERE i.venta_id = ? ORDER BY i.id`, [ventaId])
  // 42c: el premio de fidelidad es una bonificación de la línea (el importe ya va con el descuento).
  // 43: la nota de la línea va en la descripción; si no entra en el largo, se corta la nota.
  return f.map(x => ({ nombre: nombreConNota(x.premio_ahorro ? `${x.nombre} (bonificación ${formatearPesos(x.premio_ahorro, { sinCentavosSiCero: true })})` : x.nombre, x.nota, LARGO_DESCRIPCION_FISCAL), cantidad: x.cantidad, subtotal: x.subtotal, servicio: x.tipo_item === 'servicio', alicuota: esAlicuota(x.alicuota_iva) ? x.alicuota_iva : ivaDefecto }))
}

/** Factura una venta del POS. Devuelve el comprobante (autorizado o en cola). */
export async function facturarVenta(ventaId: number, tipo: number, receptor: Receptor = RECEPTOR_CF): Promise<Comprobante> {
  const [conexion, fact] = await Promise.all([leerConexion(), leerFacturacion()])
  if (!factura(conexion, fact)) throw new Error('Esta PC no está conectada con ARCA (Configuración → Facturación).')
  const ya = await comprobanteDeVenta(ventaId)
  if (ya && ya.estado !== 'rechazado') throw new Error('Esa venta ya tiene su factura.')
  const db = await getDb()
  // 56: una mesa facturada por partes no se factura entera (sería facturar dos veces lo mismo).
  const [partes] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM venta_partes p JOIN comprobantes_arca c ON c.id = p.comprobante_id
    WHERE p.venta_id = ? AND c.estado <> 'descartado'`, [ventaId])
  if (partes?.n) throw new Error('Esta mesa ya se facturó por partes: las facturas se hacen en Comprobantes de la mesa.')
  const [v] = await db.select<{ total_final: number; sena_aplicada: number | null; cita_id: number | null }[]>('SELECT total_final, sena_aplicada, cita_id FROM ventas_pos WHERE id = ?', [ventaId])
  if (!v) throw new Error('No se encontró la venta.')
  // Si la seña del turno ya se facturó al cobrarla, la venta factura solo el saldo.
  let total = v.total_final
  if (fact.senas === 'sena' && v.sena_aplicada) {
    const [s] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM comprobantes_arca c JOIN senas_turno s ON s.cobro_caja_id = c.cobro_caja_id WHERE s.venta_pos_id = ? AND c.estado = 'autorizado'`, [ventaId])
    if (s?.n) total -= v.sena_aplicada
  }
  if (total <= 0) throw new Error('No queda nada para facturar en esta venta.')
  const items = await itemsDeVenta(ventaId, fact.ivaDefecto)
  const id = await encolar({ tipo, receptor, items, total, origen: { ventaPosId: ventaId, citaId: v.cita_id } })
  await procesarCola().catch(() => null)
  return (await leerComprobante(id))!
}

/** Factura un cobro suelto (una seña, el cobro de una OT, un cobro de cuenta corriente). */
export async function facturarCobro(o: { cobroCajaId: number; concepto: string; monto: number; tipo?: number; receptor?: Receptor; servicio?: boolean; otId?: number | null; citaId?: number | null }): Promise<Comprobante> {
  const [fiscal, conexion, fact] = await Promise.all([leerFiscal(), leerConexion(), leerFacturacion()])
  if (!factura(conexion, fact)) throw new Error('Esta PC no está conectada con ARCA.')
  const tipo = o.tipo ?? tipoPorDefecto(fiscal, fact)
  const id = await encolar({
    tipo, receptor: o.receptor ?? RECEPTOR_CF, total: o.monto,
    items: [{ nombre: o.concepto, cantidad: 1, subtotal: o.monto, alicuota: fact.ivaDefecto, servicio: !!o.servicio }],
    origen: { cobroCajaId: o.cobroCajaId, otId: o.otId ?? null, citaId: o.citaId ?? null },
  })
  await procesarCola().catch(() => null)
  return (await leerComprobante(id))!
}

/** La nota de crédito que anula o corrige una factura: misma letra que la factura. */
export const tipoNotaCredito = (tipoFactura: number) => {
  const l = tipoCbte(tipoFactura)?.letra
  return TIPOS_CBTE.find(t => t.familia === 'nc' && t.letra === l)?.codigo ?? (l === 'M' ? 53 : 13)
}

/**
 * Nota de crédito por una devolución de una venta facturada (por lo devuelto). null si la venta
 * no tenía factura autorizada.
 */
export async function notaDeCreditoDeDevolucion(ventaId: number, devolucionId: number, montoDevuelto: number): Promise<Comprobante | null> {
  const fac = await comprobanteDeVenta(ventaId)
  if (!fac || fac.estado !== 'autorizado' || montoDevuelto <= 0) return null
  const db = await getDb()
  const items = await db.select<{ nombre: string; cantidad_devuelta: number; subtotal_devuelto: number; producto_id: number }[]>(
    'SELECT nombre, cantidad_devuelta, subtotal_devuelto, producto_id FROM items_devolucion WHERE devolucion_id = ?', [devolucionId])
  // Cada ítem devuelto con la alícuota con que se facturó.
  const aliDe = (nombre: string) => fac.items.find(i => i.nombre === nombre)?.alicuota ?? fac.items[0]?.alicuota ?? '21'
  const lista: ItemFiscal[] = items.length
    ? items.map(i => ({ nombre: i.nombre, cantidad: i.cantidad_devuelta, subtotal: i.subtotal_devuelto, alicuota: aliDe(i.nombre) as Alicuota, servicio: fac.items.find(x => x.nombre === i.nombre)?.servicio ?? false }))
    : [{ nombre: 'Devolución', cantidad: 1, subtotal: montoDevuelto, alicuota: (fac.items[0]?.alicuota ?? '21') as Alicuota, servicio: false }]
  const receptor: Receptor = { docTipo: fac.docTipo, docNro: fac.docNro, condicionIva: fac.condicionIvaReceptor, nombre: fac.receptorNombre, domicilio: fac.receptorDomicilio }
  const id = await encolar({ tipo: tipoNotaCredito(fac.tipoCbte), receptor, items: lista, total: Math.min(montoDevuelto, fac.impTotal), origen: { ventaPosId: ventaId, devolucionId }, asociadoId: fac.id })
  await procesarCola().catch(() => null)
  return leerComprobante(id)
}

/** Receptor con los datos del cliente de la venta (si los tiene). */
export async function receptorDeCliente(clienteId: number | null): Promise<Receptor | null> {
  if (!clienteId) return null
  const db = await getDb()
  const [c] = await db.select<{ nombre: string; documento: string | null; tipo_doc: number | null; condicion_iva: number | null; direccion: string | null }[]>(
    'SELECT nombre, documento, tipo_doc, condicion_iva, direccion FROM clientes WHERE id = ?', [clienteId])
  if (!c?.documento?.trim()) return null
  const nro = c.documento.replace(/\D/g, '')
  return { docTipo: c.tipo_doc ?? (nro.length === 11 ? 80 : 96), docNro: nro, condicionIva: c.condicion_iva ?? 5, nombre: c.nombre, domicilio: c.direccion }
}

/** La letra que corresponde al cliente (A a inscriptos y monotributistas, B al resto; C si el comercio es monotributista). */
export { letraParaReceptor }

// ── Imprimir ─────────────────────────────────────────────────────────────────

export async function qrDe(c: Comprobante, fiscal?: DatosFiscales): Promise<string | null> {
  if (c.estado !== 'autorizado' || !c.cae || !c.numero) return null
  const f = fiscal ?? await leerFiscal()
  return urlQR(await prefijoQR(), { fecha: c.fecha, cuit: f.cuit, ptoVta: c.ptoVta, tipoCmp: c.tipoCbte, nroCmp: c.numero, importe: c.impTotal, tipoDocRec: c.docTipo, nroDocRec: c.docNro, cae: c.cae })
}

export async function bloquesFiscales(c: Comprobante, opciones: { reimpresion?: boolean } = {}) {
  const fiscal = await leerFiscal()
  const cfg = await ticketConfig()
  const neg = await negocioParaTicket(cfg.ancho)
  let formaPago: string | null = null
  let hora: string | undefined
  if (c.ventaPosId) {
    const db = await getDb()
    const [v] = await db.select<{ forma_pago: string; fecha: string }[]>('SELECT forma_pago, fecha FROM ventas_pos WHERE id = ?', [c.ventaPosId])
    if (v) { formaPago = ETIQUETA_FORMA[v.forma_pago] ?? v.forma_pago; const d = new Date(v.fecha); hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
  }
  return armarTicketFiscal(c, fiscal, { logo: neg.logo, logoUrl: neg.logoUrl, formaPago, hora, qr: await qrDe(c, fiscal), reimpresion: opciones.reimpresion })
}

export async function imprimirComprobante(c: Comprobante, opciones: { reimpresion?: boolean } = {}): Promise<ResultadoImpresion> {
  const r = await imprimirBloques(await bloquesFiscales(c, opciones), `comprobante-${c.ptoVta}-${c.numero ?? 'pendiente'}`)
  // 42b: el historial del comprobante (Documentos → Emitidos).
  if (r.ok) void import('../documentos/eventos').then(m => m.registrarEventoDoc('factura', c.id, opciones.reimpresion ? 'reimpreso' : 'impreso', 'En la ticketera'))
  return r
}

/**
 * Cobros que no pasan por el punto de venta (OT, cuenta corriente, seña): se facturan según
 * Configuración → Facturación ("siempre" o por medio de pago, sin preguntar; "preguntar", con
 * una confirmación). Un cobro de cuenta corriente va con recibo. Nunca frena el cobro.
 */
export async function facturarSiCorresponde(o: { cobroCajaId: number; concepto: string; monto: number; formaPago: string; clienteId?: number | null; servicio?: boolean; recibo?: boolean; otId?: number | null; citaId?: number | null }): Promise<Comprobante | null> {
  try {
    const [fiscal, conexion, fact] = await Promise.all([leerFiscal(), leerConexion(), leerFacturacion()])
    if (!factura(conexion, fact) || o.monto <= 0) return null
    const p = propuestaAlCobrar(fiscal, fact, o.formaPago)
    if (p.tipo === 'ticket') return null
    if (p.preguntar && !window.confirm(`¿Emitir ${o.recibo ? 'recibo' : 'factura'} de ARCA por ${(o.monto / 100).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' })}?`)) return null
    const receptor = (await receptorDeCliente(o.clienteId ?? null)) ?? RECEPTOR_CF
    const letra = letraParaReceptor(fiscal.condicion, receptor.condicionIva)
    const familia = o.recibo ? 'recibo' : 'factura'
    const tipo = TIPOS_CBTE.find(t => t.familia === familia && t.letra === letra)?.codigo ?? (p.tipo as number)
    return await facturarCobro({ cobroCajaId: o.cobroCajaId, concepto: o.concepto, monto: o.monto, tipo, receptor, servicio: o.servicio, otId: o.otId, citaId: o.citaId })
  } catch (e) {
    console.error('arca: facturar el cobro', e)
    return null
  }
}

/** La nota de débito de una factura: misma letra. */
export const tipoNotaDebito = (tipoFactura: number) => {
  const l = tipoCbte(tipoFactura)?.letra
  return TIPOS_CBTE.find(t => t.familia === 'nd' && t.letra === l)?.codigo ?? 12
}

/** Lo que ya se acreditó de una factura con notas de crédito (sin las descartadas). */
export async function acreditadoDe(facturaId: number): Promise<number> {
  const db = await getDb()
  const [r] = await db.select<{ s: number }[]>(`SELECT COALESCE(SUM(c.imp_total), 0) AS s FROM comprobantes_arca c WHERE c.asociado_id = ? AND c.estado <> 'descartado'
    AND c.tipo_cbte IN (${TIPOS_CBTE.filter(t => t.familia === 'nc').map(t => t.codigo).join(', ')})`, [facturaId])
  return r?.s ?? 0
}

/**
 * 40b: nota de crédito o de débito manual de un comprobante autorizado, por un monto (un solo ítem
 * con el concepto) o por ítems de la factura (con la cantidad de cada uno). La crédito no puede
 * pasar lo que queda sin acreditar.
 */
export async function notaManual(facturaId: number, clase: 'nc' | 'nd', o: { concepto: string; monto?: number; items?: { indice: number; cantidad: number }[] }): Promise<Comprobante> {
  const fac = await leerComprobante(facturaId)
  if (!fac || fac.estado !== 'autorizado') throw new Error('La nota va asociada a un comprobante autorizado por ARCA.')
  if (!['factura', 'recibo', 'nd'].includes(tipoCbte(fac.tipoCbte)?.familia ?? '')) throw new Error('Las notas se hacen sobre una factura.')
  let items: ItemFiscal[]
  if (o.items?.length) {
    items = o.items.filter(x => x.cantidad > 0).map(x => {
      const i = fac.items[x.indice]
      if (!i) throw new Error('Ese ítem no está en la factura.')
      const cant = Math.min(x.cantidad, i.cantidad)
      return { nombre: i.nombre, cantidad: cant, subtotal: Math.round((i.total * cant) / i.cantidad), alicuota: i.alicuota, servicio: i.servicio }
    })
  } else {
    if (!o.monto || o.monto <= 0) throw new Error('Poné el monto de la nota.')
    items = [{ nombre: o.concepto.trim() || (clase === 'nc' ? 'Bonificación' : 'Recargo'), cantidad: 1, subtotal: o.monto, alicuota: (fac.items[0]?.alicuota ?? '21') as Alicuota, servicio: fac.concepto !== 1 }]
  }
  const total = items.reduce((t, i) => t + i.subtotal, 0)
  if (total <= 0) throw new Error('La nota tiene que tener un importe.')
  if (clase === 'nc' && total > fac.impTotal - await acreditadoDe(facturaId)) throw new Error('La nota de crédito pasa lo que queda sin acreditar de la factura.')
  const receptor: Receptor = { docTipo: fac.docTipo, docNro: fac.docNro, condicionIva: fac.condicionIvaReceptor, nombre: fac.receptorNombre, domicilio: fac.receptorDomicilio }
  const id = await encolar({
    tipo: clase === 'nc' ? tipoNotaCredito(fac.tipoCbte) : tipoNotaDebito(fac.tipoCbte), receptor, items, total,
    origen: { ventaPosId: fac.ventaPosId, otId: fac.otId, cobroCajaId: fac.cobroCajaId }, asociadoId: fac.id,
  })
  await procesarCola().catch(() => null)
  return (await leerComprobante(id))!
}
