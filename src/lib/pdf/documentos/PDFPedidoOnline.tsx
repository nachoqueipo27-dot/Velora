import { Document, Page, Text, View } from '@react-pdf/renderer'
import { C, FUENTE } from '../estilos'
import { formatearPesos } from '../../dinero'
import type { PedidoOnline } from '../../catalogo/catalogoOnline'
import { notaDeItem } from '../../catalogo/pedidoVenta'
import { ORIGEN, descuentoCupon, horaPedido, nombreCliente, textoEntrega, textoPago } from '../../catalogo/pedidos'

// Hoja para armar un pedido online (52): A4 con el cliente, la entrega, cada ítem con su casilla para
// tildar, las observaciones y los totales. Se imprime desde Ventas → Pedidos online → Imprimir.

const negrita = 'Helvetica-Bold'
const pesos = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })

export const PDFPedidoOnline = ({ pedido: p, negocio }: { pedido: PedidoOnline; negocio: string }) => (
  <Document title={`Pedido ${p.numero}`}>
    <Page size="A4" style={{ fontFamily: FUENTE, fontSize: 10, padding: 36, backgroundColor: C.papel, color: C.texto }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 14 }}>
        <View>
          <Text style={{ fontSize: 9, color: C.suave }}>{negocio} · {ORIGEN[p.canal]} · {horaPedido(p.creado_en)}</Text>
          <Text style={{ fontSize: 22, fontFamily: negrita, marginTop: 2 }}>Pedido #{p.numero}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 16, fontFamily: negrita }}>{pesos(p.total)}</Text>
          <Text style={{ fontSize: 9, color: C.suave }}>{textoPago(p)}</Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
        <View style={{ flex: 1, padding: 8, borderRadius: 4, backgroundColor: C.fondoAlt }}>
          <Text style={{ fontSize: 8, color: C.suave }}>CLIENTE</Text>
          <Text style={{ fontFamily: negrita, marginTop: 2 }}>{nombreCliente(p)}</Text>
          {p.mayoristas?.cuit && <Text>CUIT {p.mayoristas.cuit}</Text>}
          {p.cliente_whatsapp && <Text>WhatsApp {p.cliente_whatsapp}</Text>}
        </View>
        <View style={{ flex: 1, padding: 8, borderRadius: 4, backgroundColor: C.fondoAlt }}>
          <Text style={{ fontSize: 8, color: C.suave }}>ENTREGA</Text>
          <Text style={{ fontFamily: negrita, marginTop: 2 }}>{textoEntrega(p)}</Text>
          {p.direccion && <Text>{p.direccion}</Text>}
        </View>
      </View>

      <View style={{ borderWidth: 0.6, borderColor: C.borde, borderRadius: 4 }}>
        {(p.pedidos_online_items ?? []).map((i, k) => {
          const nota = notaDeItem(i)
          return (
            <View key={k} wrap={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 7, borderTopWidth: k ? 0.6 : 0, borderColor: C.borde }}>
              <View style={{ width: 11, height: 11, borderWidth: 0.8, borderColor: C.suave, borderRadius: 2 }} />
              <Text style={{ width: 34, fontFamily: negrita }}>{Number(i.cantidad).toLocaleString('es-AR')}×</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: negrita }}>{i.nombre}</Text>
                {(nota || i.promo) && <Text style={{ fontSize: 8.5, color: C.suave }}>{[nota, i.promo].filter(Boolean).join(' · ')}</Text>}
              </View>
              <Text style={{ width: 70, textAlign: 'right' }}>{pesos(i.total)}</Text>
            </View>
          )
        })}
      </View>

      {p.observaciones && <Text style={{ marginTop: 10, padding: 8, borderRadius: 4, backgroundColor: C.alertaSuave }}>Observaciones: {p.observaciones}</Text>}

      <View style={{ alignSelf: 'flex-end', width: 220, marginTop: 12, gap: 3 }}>
        <Fila t="Subtotal" v={pesos(p.subtotal)} />
        {(p.promos ?? []).map((x, k) => <Fila key={k} t={x.nombre} v={`− ${pesos(x.descuento)}`} />)}
        {p.cupon && <Fila t={`Cupón ${p.cupon}`} v={descuentoCupon(p) ? `− ${pesos(descuentoCupon(p))}` : 'Envío gratis'} />}
        {p.envio > 0 && <Fila t="Envío" v={pesos(p.envio)} />}
        {p.iva > 0 && <Fila t="IVA" v={pesos(p.iva)} />}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.6, borderColor: C.borde, paddingTop: 4 }}>
          <Text style={{ fontFamily: negrita }}>Total</Text><Text style={{ fontFamily: negrita }}>{pesos(p.total)}</Text>
        </View>
      </View>
    </Page>
  </Document>
)

const Fila = ({ t, v }: { t: string; v: string }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: C.suave }}>{t}</Text><Text>{v}</Text></View>
)
