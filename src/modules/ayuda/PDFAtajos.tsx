import { Document, Page, Text, View } from '@react-pdf/renderer'
import { C, FUENTE } from '../../lib/pdf/estilos'
import { generarYAbrirPDF } from '../../lib/pdf/generarPDF'
import { ATAJOS } from './contenido'

// "Imprimir esta hoja" de Atajos (42b): una hoja A4 para pegar al lado de la caja. Se abre el PDF
// con el visor de Windows, desde donde se imprime.

const HojaAtajos = () => (
  <Document title="Atajos de teclado de Velora">
    <Page size="A4" style={{ padding: 40, fontFamily: FUENTE, fontSize: 12, color: C.texto }}>
      <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 22 }}>Atajos de teclado</Text>
      <Text style={{ marginTop: 4, color: C.suave }}>Para hacer lo de todos los días sin tocar el mouse.</Text>
      {ATAJOS.map(g => (
        <View key={g.titulo} style={{ marginTop: 22 }}>
          <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 14, marginBottom: 6 }}>{g.titulo}</Text>
          {g.atajos.map(a => (
            <View key={a.teclas + a.texto} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderTopWidth: 0.5, borderColor: C.borde }}>
              <Text style={{ width: 80, fontFamily: 'Courier-Bold', fontSize: 12 }}>{a.teclas}</Text>
              <Text style={{ flex: 1 }}>{a.texto}</Text>
            </View>
          ))}
        </View>
      ))}
    </Page>
  </Document>
)

export const imprimirAtajos = () => generarYAbrirPDF(<HojaAtajos />, 'atajos-de-teclado.pdf')
