import { Document, Page, Text, View } from '@react-pdf/renderer'
import { format } from 'date-fns'
import { estilosPDF as s, C } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'
import { formatearPesos } from '../../dinero'
import { numeroDoc } from '../../documentos/emitidos'
import type { DisenoDocs } from '../../documentos/diseno'
import type { DatosGarantia, DatosPedido, DatosRecepcion, DatosRemito, Suelto } from '../../documentos/sueltos'

// Documentos sueltos (42b): remito sin OT, constancia de garantía, nota de pedido y constancia de
// recepción. El mismo estilo que los demás (encabezado y pie con el Diseño). El recibo usa PDFRecibo.

const TITULO: Record<string, string> = { remito: 'REMITO', garantia: 'CONSTANCIA DE GARANTÍA', pedido: 'NOTA DE PEDIDO', recepcion: 'CONSTANCIA DE RECEPCIÓN' }
const fechaCorta = (iso: string) => { try { return format(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso), 'dd/MM/yyyy') } catch { return iso } }

const Dato = ({ k, v }: { k: string; v: string }) => (
  <View style={s.fila}><Text style={[s.dato, { color: C.suave }]}>{k}</Text><Text style={[s.dato, { maxWidth: 330, textAlign: 'right' }]}>{v || '—'}</Text></View>
)

const Firma = ({ texto }: { texto: string }) => (
  <View style={s.firmaBox}><View style={s.firmaLinea} /><Text style={s.firmaLabel}>{texto}</Text></View>
)

export const PDFDocumentoSuelto = ({ doc, negocio, diseno }: { doc: Suelto; negocio: DatosNegocio; diseno?: DisenoDocs }) => {
  const fecha = format(new Date(doc.fecha), 'dd/MM/yyyy HH:mm')
  return (
    <Document>
      <Page size="A4" style={s.pagina}>
        <Encabezado negocio={negocio} titulo={TITULO[doc.tipo] ?? 'DOCUMENTO'} numero={`N° ${numeroDoc(doc.numero)}`} conDiseno diseno={diseno} />
        <View style={s.seccion}>
          <Text style={s.labelSeccion}>Cliente</Text>
          <Text style={s.datoFuerte}>{doc.clienteNombre || '—'}</Text>
          {doc.clienteTelefono ? <Text style={[s.dato, { color: C.suave }]}>{doc.clienteTelefono}</Text> : null}
          <Text style={[s.dato, { color: C.suave }]}>Fecha: {fecha}</Text>
        </View>

        {(doc.tipo === 'remito' || doc.tipo === 'pedido') && (() => {
          const d = doc.datos as DatosRemito | DatosPedido
          const conPrecio = doc.tipo === 'pedido'
          return (
            <>
              <View style={s.tablaHeader}>
                <Text style={[s.colNombre, s.tablaHeaderTexto]}>Detalle</Text>
                <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Cant.</Text>
                {conPrecio ? <Text style={[s.colSubtotal, s.tablaHeaderTexto]}>Importe</Text> : null}
              </View>
              {(d.items ?? []).map((it, i) => (
                <View key={i} style={i % 2 === 1 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
                  <Text style={s.colNombre}>{it.descripcion}</Text>
                  <Text style={s.colCantidad}>{it.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })}</Text>
                  {conPrecio ? <Text style={s.colSubtotal}>{formatearPesos(Math.round((it.precio ?? 0) * it.cantidad))}</Text> : null}
                </View>
              ))}
              {conPrecio ? (
                <View style={s.totalesBox}>
                  <View style={s.filaTotal}><Text style={s.totalLabel}>Total</Text><Text style={s.totalValor}>{formatearPesos(doc.total)}</Text></View>
                  <View style={s.filaTotal}><Text style={s.totalLabel}>Seña</Text><Text style={s.totalValor}>{formatearPesos((d as DatosPedido).sena ?? 0)}</Text></View>
                  <View style={[s.filaTotal, { marginTop: 4 }]}><Text style={s.totalFinalLabel}>Saldo</Text><Text style={s.totalFinalValor}>{formatearPesos(Math.max(0, doc.total - ((d as DatosPedido).sena ?? 0)))}</Text></View>
                </View>
              ) : null}
              {conPrecio && (d as DatosPedido).entrega ? <Text style={[s.dato, { marginTop: 12 }]}>Fecha de entrega: {fechaCorta((d as DatosPedido).entrega)}</Text> : null}
              {d.observacion ? <Text style={[s.dato, { marginTop: 10, color: C.suave }]}>{d.observacion}</Text> : null}
              {doc.tipo === 'remito' ? (
                <View style={[s.cajaResumen, { marginTop: 20 }]}>
                  <Text style={s.dato}>Recibí de conformidad lo detallado en el presente remito.</Text>
                  <Firma texto="Firma y aclaración de quien recibe" />
                </View>
              ) : null}
            </>
          )
        })()}

        {doc.tipo === 'garantia' && (() => {
          const d = doc.datos as DatosGarantia
          return (
            <View style={s.cajaResumen}>
              <Dato k="Producto" v={d.producto} />
              <Dato k="Número de serie" v={d.serie} />
              <Dato k="Cubre hasta" v={d.hasta ? fechaCorta(d.hasta) : ''} />
              {d.condiciones ? <Text style={[s.dato, { marginTop: 10, color: C.suave }]}>{d.condiciones}</Text> : null}
            </View>
          )
        })()}

        {doc.tipo === 'recepcion' && (() => {
          const d = doc.datos as DatosRecepcion
          return (
            <>
              <View style={s.cajaResumen}>
                <Dato k="Equipo" v={d.equipo} />
                <Dato k="Estado en que se recibe" v={d.estado} />
                <Dato k="Accesorios" v={d.accesorios} />
                <Dato k="Falla que informa el cliente" v={d.falla} />
              </View>
              <Text style={[s.dato, { color: C.suave }]}>El cliente deja el equipo para revisar en el estado detallado.</Text>
              <Firma texto="Firma y aclaración del cliente" />
            </>
          )
        })()}

        <PiePagina negocio={negocio} fecha={fecha} doc="suelto" diseno={diseno} sinFirma={doc.tipo === 'remito' || doc.tipo === 'recepcion'} />
      </Page>
    </Document>
  )
}
