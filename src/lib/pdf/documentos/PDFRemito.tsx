import { conCaja } from '../../numeracion'
import { Document, Page, Text, View } from '@react-pdf/renderer'
import { estilosPDF as s, C } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'
import type { OrdenTrabajo } from '../../../types/ordenesTrabajo'
import { formatearPesos } from '../../dinero'
import type { DisenoDocs } from '../../documentos/diseno'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos

interface Props {
  ot: OrdenTrabajo
  negocio: DatosNegocio
  fecha: string
  /** 42b: vista previa del Diseño (sin guardar). */
  diseno?: DisenoDocs
}

export const PDFRemito = ({ ot, negocio, fecha, diseno }: Props) => (
  <Document>
    <Page size="A4" style={s.pagina}>
      <Encabezado negocio={negocio} titulo="REMITO DE ENTREGA" numero={`#${conCaja(ot.numero, 3)}`} conDiseno diseno={diseno} />

      <View style={s.seccion}>
        <Text style={s.labelSeccion}>Cliente</Text>
        <Text style={s.datoFuerte}>{ot.clienteNombre || 'Sin cliente'}</Text>
      </View>

      {/* Detalle del ítem entregado */}
      <View style={s.tablaHeader}>
        <Text style={[s.colNombre, s.tablaHeaderTexto]}>Producto entregado</Text>
        <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Cant.</Text>
        <Text style={[s.colSubtotal, s.tablaHeaderTexto]}>Valor</Text>
      </View>
      <View style={s.tablaFila}>
        <Text style={s.colNombre}>{ot.productoNombre}{ot.tipoItem === 'conjunto' ? '  (Conjunto)' : ''}</Text>
        <Text style={s.colCantidad}>1</Text>
        <Text style={s.colSubtotal}>{money(ot.totalFinal)}</Text>
      </View>

      <View style={[s.cajaResumen, { marginTop: 24 }]}>
        <Text style={s.dato}>
          Recibí de conformidad el/los producto/s detallados en el presente remito, en buen estado y a entera satisfacción.
        </Text>
        <View style={s.firmaBox}>
          <View style={s.firmaLinea} />
          <Text style={s.firmaLabel}>Firma y aclaración</Text>
        </View>
      </View>

      <Text style={[s.dato, { color: C.suave, marginTop: 16 }]}>Fecha y hora de entrega: {fecha}</Text>

      <PiePagina negocio={negocio} fecha={fecha} doc="remito" diseno={diseno} sinFirma />
    </Page>
  </Document>
)
