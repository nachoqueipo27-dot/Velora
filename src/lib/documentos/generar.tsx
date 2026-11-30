import type { ReactElement } from 'react'
import { pdf } from '@react-pdf/renderer'
import { getDb } from '../../db'
import { useNegocioStore } from '../../store/negocioStore'
import { mapPresupuesto } from '../../store/presupuestosStore'
import { mapOT } from '../../store/otStore'
import { PDFPresupuesto } from '../pdf/documentos/PDFPresupuesto'
import { PDFOrdenTrabajo } from '../pdf/documentos/PDFOrdenTrabajo'
import { PDFRemito } from '../pdf/documentos/PDFRemito'
import { PDFRecibo } from '../pdf/documentos/PDFRecibo'
import { PDFTicket } from '../pdf/documentos/PDFTicket'
import { PDFDocumentoSuelto } from '../pdf/documentos/PDFDocumentoSuelto'
import type { DatosNegocio } from '../pdf/componentes/Encabezado'
import type { DisenoDocs } from './diseno'
import type { DatosRecibo } from './sueltos'
import { leerSuelto } from './sueltos'
import { NOMBRE_SUELTO, numeroDoc } from './emitidos'
import { nombreSeguro } from './archivos'
import type { TipoDoc } from './eventos'
import type { ItemPresupuesto } from '../../types/presupuestos'
import type { CobroCaja, FormaPago } from '../../types/caja'

// El PDF de cada documento (42b), con su generador real: lo usan la vista previa, imprimir en A4,
// guardar como PDF y mandar por WhatsApp.

export const negocioPDF = (): DatosNegocio => {
  const d = useNegocioStore.getState().datos
  return { nombre: d.nombreNegocio || 'Mi Negocio', direccion: d.direccion, telefono: d.telefono, logo: d.logo }
}

export interface DocArmado { elemento: ReactElement; archivo: string; titulo: string }

const ahoraTexto = () => new Date().toLocaleString('es-AR')

export async function armarDocumento(tipo: TipoDoc, id: number, diseno?: DisenoDocs): Promise<DocArmado | null> {
  const db = await getDb()
  const negocio = negocioPDF()
  switch (tipo) {
    case 'factura': {
      const { leerComprobante } = await import('../arca/emitir')
      const { documentoComprobante, nombreArchivoComprobante } = await import('../arca/pdf')
      const { nombreComprobante } = await import('../arca/ticket')
      const c = await leerComprobante(id)
      if (!c) return null
      const { createElement } = await import('react')
      const { PDFFactura } = await import('../pdf/documentos/PDFFactura')
      const { leerFiscal } = await import('../arca/config')
      const { qrDe } = await import('../arca/facturar')
      const fiscal = await leerFiscal()
      const elemento = diseno ? createElement(PDFFactura, { c, fiscal, qr: await qrDe(c, fiscal), diseno }) : await documentoComprobante(c)
      return { elemento: elemento as ReactElement, archivo: nombreArchivoComprobante(c), titulo: nombreComprobante(c) }
    }
    case 'presupuesto': {
      const [r] = await db.select<any[]>('SELECT pr.*, c.nombre AS cliente_nombre FROM presupuestos pr LEFT JOIN clientes c ON c.id = pr.cliente_id WHERE pr.id = ?', [id])
      if (!r) return null
      const p = mapPresupuesto(r)
      const items = (await db.select<any[]>(`SELECT i.*, COALESCE(pr.unidad_medida, 'unidad') AS unidad_medida FROM items_presupuesto i LEFT JOIN productos pr ON pr.id = i.producto_id WHERE i.presupuesto_id = ? ORDER BY i.id`, [id]))
        .map(i => ({ id: i.id, presupuestoId: i.presupuesto_id, productoId: i.producto_id, tipoItem: i.tipo_item, nombre: i.nombre, cantidad: i.cantidad, unidadMedida: i.unidad_medida, precioUnitario: i.precio_unitario, descuentoItem: i.descuento_item ?? 0, subtotal: i.subtotal } as ItemPresupuesto))
      return { elemento: <PDFPresupuesto presupuesto={p} items={items} negocio={negocio} diseno={diseno} />, archivo: `Presupuesto-${numeroDoc(p.numero)}.pdf`, titulo: `Presupuesto ${numeroDoc(p.numero)}` }
    }
    case 'ot':
    case 'remito': {
      const [r] = await db.select<any[]>(`SELECT o.*, c.nombre AS cliente_nombre, e.nombre AS empleado_nombre FROM ordenes_trabajo o LEFT JOIN clientes c ON o.cliente_id = c.id
        LEFT JOIN empleados e ON o.empleado_id = e.id WHERE o.id = ?`, [id])
      if (!r) return null
      const ot = mapOT(r, [])
      return tipo === 'ot'
        ? { elemento: <PDFOrdenTrabajo ot={ot} negocio={negocio} fecha={ahoraTexto()} diseno={diseno} />, archivo: `OT-${numeroDoc(ot.numero)}.pdf`, titulo: `Orden de trabajo ${numeroDoc(ot.numero)}` }
        : { elemento: <PDFRemito ot={ot} negocio={negocio} fecha={new Date(r.actualizado_en).toLocaleString('es-AR')} diseno={diseno} />, archivo: `Remito-${numeroDoc(ot.numero)}.pdf`, titulo: `Remito ${numeroDoc(ot.numero)}` }
    }
    case 'recibo': {
      const [c] = await db.select<any[]>(`SELECT cc.*, cl.nombre AS cliente FROM cobros_caja cc LEFT JOIN cobros_deuda cd ON cd.cobro_caja_id = cc.id
        LEFT JOIN por_cobrar pc ON pc.id = cd.por_cobrar_id LEFT JOIN clientes cl ON cl.id = pc.cliente_id WHERE cc.id = ?`, [id])
      if (!c) return null
      const cobro: CobroCaja = { id: c.id, fecha: c.fecha, monto: c.monto, formaPago: c.forma_pago as FormaPago, concepto: c.concepto ?? null, otId: c.ot_id ?? null, ventaPosId: c.venta_pos_id ?? null, empleadoId: c.empleado_id ?? null }
      return { elemento: <PDFRecibo cobro={cobro} negocio={negocio} clienteNombre={c.cliente ?? undefined} diseno={diseno} />, archivo: `Recibo-${id}.pdf`, titulo: `Recibo ${id}` }
    }
    case 'ticket': {
      const { ventaParaTicket } = await import('../ticket/datos')
      const { bloquesDeVenta } = await import('../ticket/imprimir')
      const v = await ventaParaTicket(id)
      if (!v) return null
      const { bloques, cfg } = await bloquesDeVenta(v, { reimpresion: true })
      return { elemento: <PDFTicket bloques={bloques} ancho={cfg.ancho} />, archivo: `Ticket-${numeroDoc(v.numero)}.pdf`, titulo: `Ticket ${numeroDoc(v.numero)}` }
    }
    case 'suelto': {
      const s = await leerSuelto(id)
      if (!s) return null
      const nombre = `${NOMBRE_SUELTO[s.tipo] ?? 'Documento'} ${numeroDoc(s.numero)}`
      if (s.tipo === 'recibo') {
        const d = s.datos as DatosRecibo
        const cobro: CobroCaja = { id: s.id, fecha: s.fecha, monto: s.total, formaPago: (d.medio ?? 'Efectivo') as FormaPago, concepto: d.concepto || 'Pago', otId: null, ventaPosId: null, empleadoId: null }
        return { elemento: <PDFRecibo cobro={cobro} negocio={negocio} clienteNombre={s.clienteNombre ?? undefined} numero={numeroDoc(s.numero)} saldoAnterior={d.saldoAnterior} saldoActual={d.saldoActual} diseno={diseno} />, archivo: `${nombreSeguro(nombre)}.pdf`, titulo: nombre }
      }
      return { elemento: <PDFDocumentoSuelto doc={s} negocio={negocio} diseno={diseno} />, archivo: `${nombreSeguro(nombre)}.pdf`, titulo: nombre }
    }
    case 'consentimiento': {
      // El consentimiento firmado es un archivo de la ficha (adjunto): se abre ese. Sin archivo, no hay PDF.
      return null
    }
  }
}

export async function bytesDe(elemento: ReactElement): Promise<Uint8Array> {
  const blob = await pdf(elemento as never).toBlob()
  return new Uint8Array(await blob.arrayBuffer())
}

/** URL para ver el PDF en pantalla (hay que revocarla después). */
export async function urlDe(elemento: ReactElement): Promise<string> {
  const blob = await pdf(elemento as never).toBlob()
  return URL.createObjectURL(blob)
}
