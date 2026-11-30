import { conCaja } from '../../numeracion'
import { Document, Page, Text, View } from '@react-pdf/renderer'
import { estilosPDF as s, C } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'
import type { CobroCaja } from '../../../types/caja'
import { format } from 'date-fns'
import { formatearPesos } from '../../dinero'
import type { DisenoDocs } from '../../documentos/diseno'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos
const FORMA_LABEL: Record<string, string> = {
  efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', qr: 'QR Mercado Pago', mercadopago: 'Mercado Pago', cheque: 'Cheque',
}

interface Props {
  cobro: CobroCaja
  negocio: DatosNegocio
  otNumero?: number
  clienteNombre?: string
  /** 42b: recibo suelto (Documentos → Documentos sueltos): su número y el saldo de la cuenta corriente. */
  numero?: string
  saldoAnterior?: number | null
  saldoActual?: number | null
  /** Vista previa del Diseño (sin guardar). */
  diseno?: DisenoDocs
}

export const PDFRecibo = ({ cobro, negocio, otNumero, clienteNombre, numero, saldoAnterior, saldoActual, diseno }: Props) => {
  const fecha = format(new Date(cobro.fecha), 'dd/MM/yyyy HH:mm')

  return (
    <Document>
      <Page size="A4" style={s.pagina}>
        <Encabezado negocio={negocio} titulo="RECIBO DE PAGO" numero={numero ? `N° ${numero}` : `#${String(cobro.id).padStart(3, '0')}`} conDiseno diseno={diseno} />

        {clienteNombre ? (
          <View style={s.seccion}>
            <Text style={s.labelSeccion}>Cliente</Text>
            <Text style={s.datoFuerte}>{clienteNombre}</Text>
          </View>
        ) : null}

        <View style={s.cajaResumen}>
          <View style={s.fila}>
            <Text style={[s.dato, { color: C.suave }]}>Concepto</Text>
            <Text style={s.dato}>{cobro.concepto || 'Pago'}</Text>
          </View>
          <View style={s.fila}>
            <Text style={[s.dato, { color: C.suave }]}>Forma de pago</Text>
            <Text style={s.dato}>{FORMA_LABEL[cobro.formaPago] ?? cobro.formaPago}</Text>
          </View>
          {otNumero != null ? (
            <View style={s.fila}>
              <Text style={[s.dato, { color: C.suave }]}>OT asociada</Text>
              <Text style={s.dato}>#{conCaja(otNumero, 3)}</Text>
            </View>
          ) : null}
          <View style={s.fila}>
            <Text style={[s.dato, { color: C.suave }]}>Fecha</Text>
            <Text style={s.dato}>{fecha}</Text>
          </View>
        </View>

        <View style={[s.seccion, { alignItems: 'center', marginTop: 16 }]}>
          <Text style={s.labelSeccion}>Total recibido</Text>
          <Text style={s.montoGrande}>{money(cobro.monto)}</Text>
        </View>

        {saldoAnterior != null && saldoActual != null ? (
          <View style={[s.fila, { backgroundColor: C.fondoAlt, padding: 10, borderRadius: 4 }]}>
            <Text style={s.dato}>Saldo anterior {money(saldoAnterior)}</Text>
            <Text style={s.datoFuerte}>Saldo actual {money(saldoActual)}</Text>
          </View>
        ) : null}

        <Text style={[s.dato, { textAlign: 'center', color: C.suave, marginTop: 16 }]}>
          Se recibió conforme el pago detallado.
        </Text>
        {numero ? <Text style={[s.dato, { textAlign: 'center', color: C.tenue, fontSize: 8, marginTop: 6 }]}>Documento no válido como factura.</Text> : null}

        <PiePagina negocio={negocio} fecha={fecha} doc="recibo" diseno={diseno} />
      </Page>
    </Document>
  )
}
