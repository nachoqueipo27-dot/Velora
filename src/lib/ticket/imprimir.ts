import { createElement } from 'react'
import { generarYAbrirPDF } from '../pdf/generarPDF'
import { PDFTicket, PDFTicketHoja } from '../pdf/documentos/PDFTicket'
import { HOJAS, cajaEnHoja, dibujarTicket, imprimirEnHoja } from './hoja'
import { leerDiasDevolucion } from '../plazoDevolucion'
import { aEscPos, bytesAbrirCajon, type Bloque } from './escpos'
import { ticketConfig, type TicketConfig } from './config'
import { armarTicketCambio, armarTicketCierre, armarTicketOT, armarTicketVenta, ventaDeEjemplo, type CierreTicket, type ExtrasTicket, type VentaTicket, bloquesFidelidad } from './contenido'
import { lineasTicketFidelidad } from '../fidelidad/clienta'
import { negocioParaTicket } from './logo'
import { ventaParaTicket } from './datos'
import { imprimirBytes, mensajeDeError } from './impresora'

// Imprimir tickets (desde 2.8.0): directo a la térmica (ESC/POS) o, con el plan B, como PDF al
// ancho del papel abierto con el visor de Windows. Nunca lanza: devuelve ok o el motivo.

export type ResultadoImpresion = { ok: true } | { ok: false; mensaje: string }

async function enviar(bloques: Bloque[], cfg: TicketConfig, opciones: { cajon?: boolean; nombre?: string } = {}): Promise<ResultadoImpresion> {
  try {
    // 4.0.4: en una hoja común (sin cajón: el cajón va enchufado a la térmica).
    if (cfg.hoja !== 'rollo') {
      const hoja = cfg.hoja
      if (cfg.modo === 'ventana') {
        const lienzo = dibujarTicket(bloques, cfg.ancho)
        const ok = await generarYAbrirPDF(createElement(PDFTicketHoja, { imagen: lienzo.toDataURL('image/png'), hoja: HOJAS[hoja], caja: cajaEnHoja(lienzo, cfg) }) as never, `${opciones.nombre ?? 'ticket'}-${Date.now()}.pdf`)
        return ok ? { ok: true } : { ok: false, mensaje: 'No se pudo abrir el ticket en PDF.' }
      }
      if (!cfg.impresora) return { ok: false, mensaje: 'Todavía no elegiste la impresora: andá a Configuración → Ticket.' }
      await imprimirEnHoja(bloques, { ...cfg, impresora: cfg.impresora, hoja })
      return { ok: true }
    }
    if (cfg.modo === 'ventana') {
      const ok = await generarYAbrirPDF(createElement(PDFTicket, { bloques, ancho: cfg.ancho }) as never, `${opciones.nombre ?? 'ticket'}-${Date.now()}.pdf`)
      return ok ? { ok: true } : { ok: false, mensaje: 'No se pudo abrir el ticket en PDF.' }
    }
    if (!cfg.impresora) return { ok: false, mensaje: 'Todavía no elegiste la impresora: andá a Configuración → Ticket.' }
    await imprimirBytes(cfg.impresora, aEscPos(bloques, { ancho: cfg.ancho, pagina: cfg.pagina, qrNativo: cfg.qrNativo, cajon: opciones.cajon }))
    return { ok: true }
  } catch (e) {
    return { ok: false, mensaje: mensajeDeError(e) }
  }
}

async function extras(reimpresion: boolean): Promise<ExtrasTicket> {
  let plazo = 30
  try { plazo = await leerDiasDevolucion() } catch { /* el de siempre */ }
  return { reimpresion, plazoCambioDias: plazo }
}

/** Los bloques del ticket de una venta (para imprimir o mostrar). */
export async function bloquesDeVenta(v: VentaTicket, opciones: { reimpresion?: boolean; conCambio?: boolean } = {}): Promise<{ bloques: Bloque[]; cfg: TicketConfig }> {
  const cfg = await ticketConfig()
  const neg = await negocioParaTicket(cfg.ancho)
  const ex = await extras(!!opciones.reimpresion)
  // 42c: la tarjeta de fidelidad de la clienta (como quedó después de esta venta).
  if (v.cliente?.id) { try { ex.fidelidad = await lineasTicketFidelidad(v.cliente.id) } catch (e) { console.error('fidelidad en el ticket', e) } }
  const bloques = armarTicketVenta(v, cfg, neg, ex)
  if (opciones.conCambio) bloques.push({ tipo: 'corte' }, ...armarTicketCambio(v, cfg, neg, ex))
  return { bloques, cfg }
}

/**
 * Ticket de una venta del POS. Al cobrar (no en la reimpresión) agrega el ticket de cambio si
 * está en "siempre" y abre el cajón si se cobró en efectivo y está activado.
 */
export async function imprimirVenta(ventaId: number, opciones: { reimpresion?: boolean; conCambio?: boolean } = {}): Promise<ResultadoImpresion> {
  const v = await ventaParaTicket(ventaId).catch(() => null)
  if (!v) return { ok: false, mensaje: 'No se encontró esa venta.' }
  const cfg = await ticketConfig()
  // 40 (ARCA): con factura, sale el ticket fiscal (con CAE y QR, o "pendiente de autorización").
  const { comprobanteDeVenta } = await import('../arca/emitir')
  const fac = await comprobanteDeVenta(ventaId).catch(() => null)
  if (fac && fac.estado !== 'rechazado') {
    const { bloquesFiscales } = await import('../arca/facturar')
    const bloques = await bloquesFiscales(fac, { reimpresion: opciones.reimpresion })
    // 42c: la tarjeta de fidelidad de la clienta, también con factura.
    if (v.cliente?.id && !opciones.reimpresion) { try { bloques.push(...bloquesFidelidad(await lineasTicketFidelidad(v.cliente.id))) } catch (e) { console.error('fidelidad en el ticket', e) } }
    const conCambioF = opciones.conCambio ?? (!opciones.reimpresion && cfg.regalo === 'siempre')
    if (conCambioF) { const neg = await negocioParaTicket(cfg.ancho); bloques.push({ tipo: 'corte' }, ...armarTicketCambio(v, cfg, neg, await extras(false))) }
    const cajonF = !opciones.reimpresion && cfg.cajon && v.formaPago === 'efectivo' && v.cobrado > 0
    const rf = await enviar(bloques, cfg, { cajon: cajonF, nombre: `factura-${fac.ptoVta}-${fac.numero ?? 'pendiente'}` })
    if (rf.ok) void anotarDoc('factura', fac.id, opciones.reimpresion ? 'reimpreso' : 'impreso', 'En la ticketera')
    return rf
  }
  const conCambio = opciones.conCambio ?? (!opciones.reimpresion && cfg.regalo === 'siempre')
  const { bloques } = await bloquesDeVenta(v, { reimpresion: opciones.reimpresion, conCambio })
  const cajon = !opciones.reimpresion && cfg.cajon && v.formaPago === 'efectivo' && v.cobrado > 0
  const r = await enviar(bloques, cfg, { cajon, nombre: `venta-${v.numero}` })
  if (r.ok) void anotarDoc('ticket', ventaId, opciones.reimpresion ? 'reimpreso' : 'impreso', 'En la ticketera')
  return r
}

/** 42b: el historial del documento (Documentos → Emitidos). */
const anotarDoc = (...a: Parameters<typeof import('../documentos/eventos').registrarEventoDoc>) =>
  import('../documentos/eventos').then(m => m.registrarEventoDoc(...a)).catch(() => {})

/** Solo el ticket de cambio o regalo (copia sin precios). */
export async function imprimirTicketCambio(ventaId: number): Promise<ResultadoImpresion> {
  const v = await ventaParaTicket(ventaId).catch(() => null)
  if (!v) return { ok: false, mensaje: 'No se encontró esa venta.' }
  const cfg = await ticketConfig()
  const neg = await negocioParaTicket(cfg.ancho)
  return enviar(armarTicketCambio(v, cfg, neg, await extras(false)), cfg, { nombre: `cambio-${v.numero}` })
}

/** "Ver ticket en pantalla": el PDF del ticket con el visor (aunque la térmica no ande). */
export async function verTicketEnPantalla(ventaId: number): Promise<ResultadoImpresion> {
  const v = await ventaParaTicket(ventaId).catch(() => null)
  if (!v) return { ok: false, mensaje: 'No se encontró esa venta.' }
  const { bloques, cfg } = await bloquesDeVenta(v, {})
  return enviar(bloques, { ...cfg, modo: 'ventana' }, { nombre: `venta-${v.numero}` })
}

/** "Imprimir prueba" de Configuración → Ticket, con la venta de ejemplo y la configuración en pantalla. */
export async function imprimirPrueba(cfg: TicketConfig): Promise<ResultadoImpresion> {
  const neg = await negocioParaTicket(cfg.ancho)
  const v = ventaDeEjemplo(cfg)
  const bloques: Bloque[] = [
    { tipo: 'texto', texto: 'PRUEBA DE IMPRESIÓN', alinear: 'centro', negrita: true },
    { tipo: 'texto', texto: 'Acentos: á é í ó ú ü · Eñe: ñ Ñ · ¿¡', alinear: 'centro' },
    { tipo: 'espacio' },
    ...armarTicketVenta(v, cfg, neg, await extras(false)),
  ]
  if (cfg.regalo !== 'no') bloques.push({ tipo: 'corte' }, ...armarTicketCambio(v, cfg, neg, await extras(false)))
  return enviar(bloques, cfg, { nombre: 'prueba' })
}

/** "Abrir cajón" de prueba. */
export async function abrirCajon(cfg: TicketConfig): Promise<ResultadoImpresion> {
  if (!cfg.impresora) return { ok: false, mensaje: 'Primero elegí la impresora a la que está conectado el cajón.' }
  try { await imprimirBytes(cfg.impresora, bytesAbrirCajon()); return { ok: true } } catch (e) { return { ok: false, mensaje: mensajeDeError(e) } }
}

/** Ticket de cierre de caja (si está activado). */
export async function imprimirCierre(c: CierreTicket): Promise<ResultadoImpresion | null> {
  const cfg = await ticketConfig()
  if (!cfg.cierre) return null
  const neg = await negocioParaTicket(cfg.ancho)
  return enviar(armarTicketCierre(c, neg), cfg, { nombre: 'cierre' })
}

/** Imprimir bloques ya armados (ticket de una OT). */
export async function imprimirBloques(bloques: Bloque[], nombre: string): Promise<ResultadoImpresion> {
  return enviar(bloques, await ticketConfig(), { nombre })
}

/** Ticket del cobro de una OT (abre el cajón si se cobró en efectivo y está activado). */
export async function imprimirTicketOT(o: import('./contenido').OTTicket): Promise<ResultadoImpresion> {
  const cfg = await ticketConfig()
  const neg = await negocioParaTicket(cfg.ancho)
  const bloques = armarTicketOT(o, cfg, neg, await extras(false))
  return enviar(bloques, cfg, { cajon: cfg.cajon && o.formaPago === 'efectivo' && o.total - o.saldoUsado > 0, nombre: `ot-${o.numero}` })
}
