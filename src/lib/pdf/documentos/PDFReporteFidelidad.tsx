import { Document, Page, Text, View } from '@react-pdf/renderer'
import { format } from 'date-fns'
import { alcanceParaEncabezado } from '../../alcance'
import { formatearPesos } from '../../dinero'
import { estilosPDF as s, C } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'
import { nombreMes, type ReporteFidelidad } from '../../fidelidad/reporte'

// Reportes → Fidelidad (42c), en PDF con el estilo de los reportes.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)

const Lista = ({ titulo, filas, vacio }: { titulo: string; filas: [string, string][]; vacio: string }) => (
  <View style={[s.seccion, { flex: 1 }]}>
    <Text style={s.labelSeccion}>{titulo}</Text>
    {filas.length === 0 && <Text style={[s.dato, { color: C.tenue }]}>{vacio}</Text>}
    {filas.map(([a, b], i) => (
      <View key={i} style={[s.fila, { borderBottomWidth: 0.5, borderBottomColor: C.bordeTenue, paddingBottom: 2 }]}><Text style={s.dato}>{a}</Text><Text style={[s.dato, { color: C.suave }]}>{b}</Text></View>
    ))}
  </View>
)

export const PDFReporteFidelidad = ({ negocio, r, fecha }: { negocio: DatosNegocio; r: ReporteFidelidad; fecha: string }) => {
  const kpis: [string, string, string][] = [
    ['Clientas activas', String(r.activas), `${r.activas - r.activasAntes >= 0 ? '+' : '−'}${Math.abs(r.activas - r.activasAntes)} contra el período anterior`],
    ['Nuevas que vuelven', `${pct(r.nuevasVuelven, r.nuevas)} %`, 'vuelven en menos de 60 días'],
    ['Cada cuánto vienen', r.cadaCuanto ? `${r.cadaCuanto} días` : '—', 'promedio de las frecuentes'],
    ['Premios entregados', $(r.premios.ahorro), `${r.premios.canjes} canjes · ${pct(r.premios.ahorro, r.premios.vendido + r.premios.ahorro)} % de lo vendido`],
  ]
  return (
    <Document>
      <Page size="A4" style={s.pagina}>
        <Encabezado alcance={alcanceParaEncabezado('reportes')} negocio={negocio} titulo="REPORTE DE FIDELIDAD"
          numero={`${format(new Date(`${r.desde}T12:00:00`), 'dd/MM/yyyy')} — ${format(new Date(`${r.hasta}T12:00:00`), 'dd/MM/yyyy')}`} />
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
          {kpis.map(([t, v, d]) => (
            <View key={t} style={{ flex: 1, borderWidth: 0.5, borderColor: C.borde, borderRadius: 6, padding: 8 }}>
              <Text style={{ fontSize: 8, color: C.suave }}>{t}</Text>
              <Text style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>{v}</Text>
              <Text style={{ fontSize: 7.5, color: C.tenue, marginTop: 2 }}>{d}</Text>
            </View>
          ))}
        </View>
        <View style={s.seccion}>
          <Text style={s.labelSeccion}>Visitas por mes</Text>
          <View style={s.tablaHeader}>
            <Text style={[s.colNombre, s.tablaHeaderTexto]}>Mes</Text>
            <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Frecuentes</Text>
            <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Nuevas</Text>
            <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Total</Text>
          </View>
          {r.meses.map((m, i) => (
            <View key={m.mes} style={i % 2 === 1 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
              <Text style={s.colNombre}>{nombreMes(m.mes)} {m.mes.slice(0, 4)}</Text>
              <Text style={s.colPrecio}>{m.frecuentes}</Text>
              <Text style={s.colPrecio}>{m.nuevas}</Text>
              <Text style={s.colPrecio}>{m.frecuentes + m.nuevas}</Text>
            </View>
          ))}
        </View>
        <Lista titulo="Quién retiene mejor (nuevas que volvieron en 60 días)" vacio="Todavía no hay clientas nuevas para medir"
          filas={r.retencion.map(x => [x.profesional, `${pct(x.volvieron, x.nuevas)} % (${x.volvieron} de ${x.nuevas})`])} />
        <View style={{ flexDirection: 'row', gap: 14 }}>
          <Lista titulo="Mejores clientas" vacio="Sin visitas en el período" filas={r.mejores.map(t => [t.nombre, `${t.visitas} visitas`])} />
          <Lista titulo="Premios canjeados" vacio="Sin canjes en el período" filas={r.canjes.map(t => [t.nombre, `${t.canjes} · ${$(t.ahorro)}`])} />
          <Lista titulo="Servicios que más se repiten" vacio="Sin servicios en el período" filas={r.repiten.map(t => [t.servicio, t.cada ? `cada ${t.cada} días` : `${t.veces} veces`])} />
        </View>
        <PiePagina negocio={negocio} fecha={fecha} />
      </Page>
    </Document>
  )
}
