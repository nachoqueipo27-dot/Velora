import { formatearPesos } from '../dinero'
import { abrirWhatsApp, anotarEnFicha, linkSinNumero, linkWhatsApp } from '../whatsapp'
import { useNegocioStore } from '../../store/negocioStore'
import { ETIQUETA_FORMA } from '../../types/pos'
import { cantidadTicket, numeroVenta, type VentaTicket } from './contenido'

// Ticket digital (desde 2.8.0): el detalle de la venta en texto para mandarlo por WhatsApp.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })

export function textoTicket(v: VentaTicket, negocio: string): string {
  const d = new Date(v.fecha)
  const lineas = [
    `*${negocio || 'Tu compra'}*`,
    `Venta ${numeroVenta(v.numero)} · ${d.toLocaleDateString('es-AR')} ${d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`,
    '',
    ...v.items.map(i => `${cantidadTicket(i)} ${i.nombre} — ${$(i.subtotal)}`),
    '',
  ]
  if (v.descuento > 0) lineas.push(`Descuento: -${$(v.descuento)}`)
  lineas.push(`*Total: ${$(v.total)}*`)
  if (v.credito > 0) lineas.push(`Crédito de cambio: -${$(v.credito)}`)
  if (v.saldoUsado > 0) lineas.push(`Saldo a favor: -${$(v.saldoUsado)}`)
  lineas.push(`Pagado con ${(ETIQUETA_FORMA[v.formaPago] ?? v.formaPago).toLowerCase()}${v.cobrado > 0 ? `: ${$(v.cobrado)}` : ''}`)
  if (v.cuponNuevo) lineas.push('', `Tenés ${v.cuponNuevo.pct}% de descuento en tu próxima compra con el código ${v.cuponNuevo.codigo}.`)
  lineas.push('', 'Gracias por tu compra. Documento no válido como factura.')
  return lineas.join('\n')
}

/** Abre WhatsApp con el ticket; con el teléfono del cliente si lo tiene (si no, elegís el contacto). */
export async function enviarPorWhatsApp(v: VentaTicket): Promise<void> {
  const texto = textoTicket(v, useNegocioStore.getState().datos.nombreNegocio)
  const conTel = linkWhatsApp(v.cliente?.telefono, texto)
  await abrirWhatsApp(conTel ?? linkSinNumero(texto))
  await anotarEnFicha(v.cliente?.id, `Ticket de la venta ${numeroVenta(v.numero)}`)
}
