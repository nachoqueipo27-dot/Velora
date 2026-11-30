import type { ReactElement } from 'react'
import { PDFPresupuesto } from '../pdf/documentos/PDFPresupuesto'
import { PDFRemito } from '../pdf/documentos/PDFRemito'
import { PDFRecibo } from '../pdf/documentos/PDFRecibo'
import { PDFOrdenTrabajo } from '../pdf/documentos/PDFOrdenTrabajo'
import { PDFDocumentoSuelto } from '../pdf/documentos/PDFDocumentoSuelto'
import { negocioPDF } from './generar'
import type { DisenoDocs, DocDiseno } from './diseno'
import type { Presupuesto, ItemPresupuesto } from '../../types/presupuestos'
import type { OrdenTrabajo } from '../../types/ordenesTrabajo'
import type { CobroCaja } from '../../types/caja'

// Datos de ejemplo para la vista previa del Diseño y "Imprimir una prueba" (los del viejo Editor de
// PDFs). Montos en centavos.

const hoy = () => new Date().toISOString()

const PRES: Presupuesto = {
  id: 0, numero: 89, clienteId: 0, clienteNombre: 'Romina Sosa', estado: 'enviado', descripcion: '',
  descuento: 0, tipoDescuento: 'porcentaje', subtotal: 3800000, totalFinal: 3800000, motivoRechazo: null, vigenciaDias: 7,
  fechaVigencia: hoy(), otId: null, creadoPor: 'Admin', creadoEn: hoy(), actualizadoEn: hoy(), vencido: false,
}
const ITEMS: ItemPresupuesto[] = [
  { id: 1, presupuestoId: 0, productoId: 1, tipoItem: 'simple', nombre: 'Color', cantidad: 1, unidadMedida: 'unidad', precioUnitario: 2600000, descuentoItem: 0, subtotal: 2600000 },
  { id: 2, presupuestoId: 0, productoId: 2, tipoItem: 'simple', nombre: 'Corte', cantidad: 1, unidadMedida: 'unidad', precioUnitario: 1200000, descuentoItem: 0, subtotal: 1200000 },
]
const OT: OrdenTrabajo = {
  id: 0, numero: 143, clienteId: 0, clienteNombre: 'Pedro Gaitán', empleadoId: null, empleadoNombre: 'María López',
  productoId: 1, tipoItem: 'simple', productoNombre: 'Notebook 14"', descripcion: 'No enciende', estado: 'entregado',
  descuento: 0, tipoDescuento: 'porcentaje', precio: 4500000, totalFinal: 4500000, motivoCancelacion: null, notas: null,
  presupuestoId: null, esRecurrente: false, frecuencia: null, proximaFecha: null, garantiaDias: 30, garantiaVence: hoy(),
  creadoPor: 'Admin', creadoEn: hoy(), actualizadoEn: hoy(), etiquetas: [], diasSinMovimiento: 0, fechaEntrega: null, cobradaEn: null,
}
const COBRO: CobroCaja = { id: 58, fecha: hoy(), monto: 2000000, formaPago: 'efectivo', concepto: 'Pago a cuenta de cuenta corriente', otId: null, ventaPosId: null, empleadoId: null }

export async function ejemploDe(doc: DocDiseno, diseno: DisenoDocs): Promise<ReactElement> {
  const negocio = negocioPDF()
  const fecha = new Date().toLocaleString('es-AR')
  switch (doc) {
    case 'presupuesto': return <PDFPresupuesto presupuesto={{ ...PRES, vigenciaDias: diseno.validezDias }} items={ITEMS} negocio={negocio} diseno={diseno} />
    case 'remito': return <PDFRemito ot={OT} negocio={negocio} fecha={fecha} diseno={diseno} />
    case 'recibo': return <PDFRecibo cobro={COBRO} negocio={negocio} clienteNombre="Laura Funes" numero="0001-00000058" saldoAnterior={4500000} saldoActual={2500000} diseno={diseno} />
    case 'ot': return <PDFOrdenTrabajo ot={OT} negocio={negocio} fecha={fecha} diseno={diseno} />
    case 'suelto': return <PDFDocumentoSuelto negocio={negocio} diseno={diseno} doc={{ id: 0, tipo: 'garantia', numero: 12, clienteId: null, clienteNombre: 'Pedro Gaitán', clienteTelefono: null, total: 0, fecha: hoy(), anulado: false,
      datos: { producto: 'Notebook 14"', serie: 'SN-48213', hasta: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10), condiciones: 'Cubre fallas de fabricación. No cubre golpes ni líquidos.' } }} />
    case 'factura': {
      // La factura de ejemplo: la última autorizada (si hay); si no, un presupuesto como muestra del pie.
      const { ultimosComprobantes } = await import('../arca/emitir')
      const [c] = await ultimosComprobantes(1).catch(() => [])
      if (c) {
        const { PDFFactura } = await import('../pdf/documentos/PDFFactura')
        const { leerFiscal } = await import('../arca/config')
        const { qrDe } = await import('../arca/facturar')
        const fiscal = await leerFiscal()
        return <PDFFactura c={c} fiscal={fiscal} qr={await qrDe(c, fiscal)} diseno={diseno} />
      }
      return <PDFPresupuesto presupuesto={PRES} items={ITEMS} negocio={negocio} diseno={diseno} />
    }
  }
}
