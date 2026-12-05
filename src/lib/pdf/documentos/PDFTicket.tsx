import { Document, Image, Page, Rect, Svg, Text, View } from '@react-pdf/renderer'
import { code128 } from '../../barras'
import { COLUMNAS, PUNTOS, columnasDe, filaEnRenglones, matrizQr, partir, type Ancho, type Bloque } from '../../ticket/escpos'
import { C } from '../estilos'

// Ticket en PDF al ancho del papel (plan B: "Imprimir con la ventana de Windows"), con los mismos
// bloques y renglones que la impresora. Courier: cada columna mide 1,5 mm como en la térmica.

const MM = 2.8346 // puntos PDF por mm
const COL_MM = 1.5
const FUENTE_PT = (COL_MM / 0.6) * MM
const RENGLON_PT = FUENTE_PT * 1.4

function alto(bloques: Bloque[], ancho: Ancho): number {
  let h = 0
  for (const b of bloques) {
    switch (b.tipo) {
      case 'texto': h += partir(b.texto, columnasDe(ancho, b)).length * RENGLON_PT * (b.grande ? 2 : 1); break
      case 'fila': h += filaEnRenglones(b.izq, b.der, b.grande ? COLUMNAS[ancho] / 2 : COLUMNAS[ancho]).length * RENGLON_PT * (b.grande ? 2 : 1); break
      case 'separador': h += 4 * MM; break
      case 'espacio': h += 2 * MM; break
      case 'barras': h += 10 * MM; break
      case 'qr': h += (b.mm + 3) * MM; break
      case 'imagen': h += (b.raster.alto / 8 + 2) * MM; break
      case 'recuadro': h += alto(b.bloques, ancho) + 4 * MM; break
      case 'corte': h += 6 * MM; break
    }
  }
  return h
}

const Lineas = ({ bloques, ancho }: { bloques: Bloque[]; ancho: Ancho }) => (
  <>
    {bloques.map((b, i) => {
      const estilo = (x: { negrita?: boolean; grande?: boolean; gris?: boolean; alinear?: string }) => ({
        fontFamily: x.negrita ? 'Courier-Bold' : 'Courier', fontSize: FUENTE_PT * (x.grande ? 2 : 1), lineHeight: 1.4,
        color: x.gris ? C.suave : C.texto, textAlign: (x.alinear === 'centro' ? 'center' : x.alinear === 'der' ? 'right' : 'left') as 'center' | 'right' | 'left',
      })
      switch (b.tipo) {
        case 'texto': return <Text key={i} style={estilo(b)}>{partir(b.texto, columnasDe(ancho, b)).join('\n')}</Text>
        case 'fila': return <Text key={i} style={estilo(b)}>{filaEnRenglones(b.izq, b.der, b.grande ? COLUMNAS[ancho] / 2 : COLUMNAS[ancho], b.sangria).join('\n')}</Text>
        case 'separador': return <View key={i} style={{ borderTopWidth: 0.6, borderTopColor: C.tenue, borderStyle: 'dashed', marginVertical: 1.5 * MM }} />
        case 'espacio': return <View key={i} style={{ height: 2 * MM }} />
        case 'barras': {
          const m = code128(b.datos)
          const modulo = m.length * 2 + 40 > PUNTOS[ancho] ? 1 : 2
          const w = (m.length * modulo / 8) * MM
          return (
            <View key={i} style={{ alignItems: 'center', marginVertical: MM }}>
              <Svg width={w} height={7.5 * MM} viewBox={`0 0 ${m.length} 10`}>
                {[...m].map((x, j) => (x === '1' ? <Rect key={j} x={j} y={0} width={1} height={10} fill={C.texto} /> : null))}
              </Svg>
            </View>
          )
        }
        case 'qr': {
          const q = matrizQr(b.datos)
          const n = q.length + 8
          return (
            <View key={i} style={{ alignItems: 'center', marginVertical: MM }}>
              <Svg width={b.mm * MM} height={b.mm * MM} viewBox={`0 0 ${n} ${n}`}>
                {q.flatMap((fila, y) => fila.map((on, x) => (on ? <Rect key={`${x}-${y}`} x={x + 4} y={y + 4} width={1} height={1} fill={C.texto} /> : null)))}
              </Svg>
            </View>
          )
        }
        case 'imagen':
          return b.url ? <View key={i} style={{ alignItems: 'center', marginVertical: MM }}><Image src={b.url} style={{ width: (b.raster.ancho / 8) * MM, height: (b.raster.alto / 8) * MM, objectFit: 'contain' }} /></View> : null
        case 'recuadro':
          return <View key={i} style={{ borderWidth: 0.8, borderColor: C.texto, borderStyle: 'dashed', padding: 1.5 * MM, marginVertical: MM }}><Lineas bloques={b.bloques} ancho={ancho} /></View>
        case 'corte': return <View key={i} style={{ borderTopWidth: 1, borderTopColor: C.tenue, borderStyle: 'dotted', marginVertical: 3 * MM }} />
      }
    })}
  </>
)

/**
 * 4.0.4: el ticket en una hoja (A4, carta…) con la ventana de Windows: la misma imagen que se manda
 * directo a la impresora, en su lugar y tamaño. Imprimilo en «Tamaño real» para que quede donde se eligió.
 */
export const PDFTicketHoja = ({ imagen, hoja, caja }: { imagen: string; hoja: { ancho: number; alto: number }; caja: { x: number; y: number; ancho: number; alto: number } }) => (
  <Document title="Ticket">
    <Page size={[hoja.ancho * MM, hoja.alto * MM]} style={{ backgroundColor: C.papel }}>
      <Image src={imagen} style={{ position: 'absolute', left: caja.x * MM, top: caja.y * MM, width: caja.ancho * MM, height: caja.alto * MM }} />
    </Page>
  </Document>
)

export const PDFTicket = ({ bloques, ancho }: { bloques: Bloque[]; ancho: Ancho }) => {
  const margen = ((ancho - COLUMNAS[ancho] * COL_MM) / 2) * MM
  return (
    <Document title="Ticket">
      <Page size={[ancho * MM, alto(bloques, ancho) + 14 * MM]} style={{ paddingHorizontal: margen, paddingTop: 4 * MM, paddingBottom: 6 * MM, backgroundColor: C.papel }}>
        <Lineas bloques={bloques} ancho={ancho} />
      </Page>
    </Document>
  )
}
