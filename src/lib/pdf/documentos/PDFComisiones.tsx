import { Document, Page, Text, View } from '@react-pdf/renderer'
import { format } from 'date-fns'
import { alcanceParaEncabezado } from '../../alcance'
import { formatearPesos } from '../../dinero'
import { estilosPDF as s, C } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'
import { totalesPorProfesional, type FilaComision } from '../../agenda/comisiones'

// Reportes → Recursos humanos → Comisiones (39b): por profesional y servicio, en PDF.

export const PDFComisiones = ({ negocio, desde, hasta, filas, fecha }: { negocio: DatosNegocio; desde: string; hasta: string; filas: FilaComision[]; fecha: string }) => {
  const totales = totalesPorProfesional(filas)
  const total = totales.reduce((a, t) => a + t.comision, 0)
  return (
    <Document>
      <Page size="A4" style={s.pagina}>
        <Encabezado alcance={alcanceParaEncabezado('reportes')} negocio={negocio} titulo="COMISIONES DE PROFESIONALES"
          numero={`${format(new Date(`${desde}T12:00:00`), 'dd/MM/yyyy')} — ${format(new Date(`${hasta}T12:00:00`), 'dd/MM/yyyy')}`} />
        <View style={s.totalesBox}>
          {totales.map(t => (
            <View key={t.empleadoId} style={s.filaTotal}>
              <Text style={s.totalLabel}>{t.profesional} · {t.servicios.toLocaleString('es-AR')} servicios · {formatearPesos(t.vendido)} cobrado</Text>
              <Text style={s.totalValor}>{formatearPesos(t.comision)}</Text>
            </View>
          ))}
          <View style={[s.filaTotal, { marginTop: 4 }]}>
            <Text style={s.totalFinalLabel}>Total de comisiones</Text>
            <Text style={s.totalFinalValor}>{formatearPesos(total)}</Text>
          </View>
        </View>
        <View style={[s.seccion, { marginTop: 12 }]}>
          <Text style={s.labelSeccion}>Por profesional y servicio</Text>
          <View style={s.tablaHeader}>
            <Text style={[s.colNombre, s.tablaHeaderTexto]}>Profesional · servicio</Text>
            <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Cant.</Text>
            <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Cobrado</Text>
            <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Comisión</Text>
          </View>
          {filas.map((f, i) => (
            <View key={`${f.empleadoId}-${f.servicioId}`} style={i % 2 === 1 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
              <Text style={s.colNombre}>{f.profesional} · {f.servicio}</Text>
              <Text style={s.colCantidad}>{f.cantidad.toLocaleString('es-AR')}</Text>
              <Text style={s.colPrecio}>{formatearPesos(f.vendido)}</Text>
              <Text style={s.colPrecio}>{formatearPesos(f.comision)}</Text>
            </View>
          ))}
          {filas.length === 0 && <Text style={[s.dato, { color: C.tenue, marginTop: 4 }]}>Sin servicios cobrados con profesional en el período</Text>}
        </View>
        <PiePagina negocio={negocio} fecha={fecha} />
      </Page>
    </Document>
  )
}
