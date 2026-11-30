import { Document, Page, Text, View } from '@react-pdf/renderer'
import { estilosPDF as s } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'

// Una tabla simple en A4 (42b): los cierres de caja del mes para el contador.

export const PDFTabla = ({ negocio, titulo, subtitulo, columnas, filas }: {
  negocio: DatosNegocio; titulo: string; subtitulo?: string; columnas: { titulo: string; ancho: number; derecha?: boolean }[]; filas: string[][]
}) => {
  const hoy = new Date().toLocaleDateString('es-AR')
  return (
    <Document>
      <Page size="A4" orientation="landscape" style={s.pagina}>
        <Encabezado negocio={negocio} titulo={titulo} numero={subtitulo} />
        <View style={s.tablaHeader}>
          {columnas.map(c => <Text key={c.titulo} style={[s.tablaHeaderTexto, { flex: c.ancho, textAlign: c.derecha ? 'right' : 'left' }]}>{c.titulo}</Text>)}
        </View>
        {filas.map((f, i) => (
          <View key={i} style={i % 2 === 1 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila} wrap={false}>
            {f.map((v, k) => <Text key={k} style={{ flex: columnas[k]?.ancho ?? 1, fontSize: 8.5, textAlign: columnas[k]?.derecha ? 'right' : 'left' }}>{v}</Text>)}
          </View>
        ))}
        {filas.length === 0 ? <Text style={[s.dato, { marginTop: 12 }]}>Sin datos en el período.</Text> : null}
        <PiePagina negocio={negocio} fecha={hoy} />
      </Page>
    </Document>
  )
}
