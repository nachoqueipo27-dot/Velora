import { Document, Page, Text, View } from '@react-pdf/renderer'
import { formatearPesos } from '../../dinero'
import { estilosPDF as s, C } from '../estilos'
import { formatoCuit } from '../../arca/cuit'
import { tipoCbte } from '../../arca/tipos'
import type { FilaIva, FilaMedio, FilaTipo, Problema, Proyeccion, MesFacturado } from '../../arca/reporte'

// PDF para el contador (40b): todo lo de Reportes → Facturación ARCA, con el período arriba.

export interface DatosPDFArca {
  razonSocial: string; cuit: string; condicion: string; periodo: string; alcance: string | null
  kpis: { t: string; v: string; d: string }[]
  iva: { filas: FilaIva[]; total: FilaIva } | null
  tipos: FilaTipo[]; problemas: Problema[]; medios: FilaMedio[]
  mono: { meses: MesFacturado[]; proy: Proyeccion; categoria: string } | null
  fecha: string
}

const $ = (c: number) => formatearPesos(c)
const pct = (a: string) => (a === 'exento' ? 'Exento / no gravado' : `${a.replace('.', ',')} %`)
const Fila = ({ celdas, anchos, negrita, alt }: { celdas: string[]; anchos: number[]; negrita?: boolean; alt?: boolean }) => (
  <View style={alt ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
    {celdas.map((c, i) => <Text key={i} style={{ width: `${anchos[i]}%`, textAlign: i === 0 ? 'left' : 'right', fontFamily: negrita ? 'Helvetica-Bold' : undefined }}>{c}</Text>)}
  </View>
)

export const PDFReporteArca = ({ d }: { d: DatosPDFArca }) => (
  <Document>
    <Page size="A4" style={s.pagina}>
      <Text style={{ fontSize: 15, fontFamily: 'Helvetica-Bold' }}>Facturación ARCA · {d.periodo}</Text>
      <Text style={{ marginTop: 3, color: C.suave }}>{d.razonSocial} · CUIT {formatoCuit(d.cuit)} · {d.condicion}{d.alcance ? ` · ${d.alcance}` : ''}</Text>

      <View style={[s.seccion, { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap' }]}>
        {d.kpis.map(k => (
          <View key={k.t} style={{ width: '25%', paddingRight: 6, marginBottom: 8 }}>
            <Text style={{ fontSize: 7, color: C.tenue }}>{k.t.toUpperCase()}</Text>
            <Text style={{ fontSize: 11, fontFamily: 'Helvetica-Bold', marginTop: 2 }}>{k.v}</Text>
            <Text style={{ fontSize: 7, color: C.suave }}>{k.d}</Text>
          </View>
        ))}
      </View>

      {d.mono && (
        <View style={[s.seccion, { marginTop: 6 }]}>
          <Text style={s.labelSeccion}>Monotributo · facturado en los últimos 12 meses · categoría {d.mono.categoria || 'sin elegir'}</Text>
          {d.mono.meses.map((m, i) => <Fila key={m.mes} alt={i % 2 === 1} anchos={[50, 50]} celdas={[`${m.etiqueta} ${m.mes.slice(0, 4)}`, $(m.total)]} />)}
          <Fila negrita anchos={[50, 50]} celdas={['Acumulado 12 meses', `${$(d.mono.proy.acumulado)} · ${d.mono.proy.pct} % del tope`]} />
          <Fila anchos={[50, 50]} celdas={['Tope de la categoría', d.mono.proy.tope ? $(d.mono.proy.tope) : 'Sin cargar']} />
          <Fila anchos={[50, 50]} celdas={['Te queda para facturar', $(d.mono.proy.queda)]} />
          <Fila anchos={[50, 50]} celdas={['Proyección (ritmo de los últimos 3 meses)', d.mono.proy.llegaEn === 'ya' ? 'Ya pasó el tope' : d.mono.proy.llegaEn ?? 'No llega en 24 meses']} />
        </View>
      )}

      {d.iva && (
        <View style={[s.seccion, { marginTop: 10 }]}>
          <Text style={s.labelSeccion}>IVA ventas por alícuota (débito fiscal) · las notas de crédito restan</Text>
          <Fila negrita anchos={[28, 18, 18, 18, 18]} celdas={['Alícuota', 'Neto gravado', 'IVA', 'Facturas A', 'Facturas B']} />
          {d.iva.filas.map((r, i) => <Fila key={r.alicuota} alt={i % 2 === 1} anchos={[28, 18, 18, 18, 18]} celdas={[pct(r.alicuota), $(r.neto), r.alicuota === 'exento' ? '—' : $(r.iva), $(r.enA), $(r.enB)]} />)}
          <Fila negrita anchos={[28, 18, 18, 18, 18]} celdas={['Total', $(d.iva.total.neto), $(d.iva.total.iva), $(d.iva.total.enA), $(d.iva.total.enB)]} />
        </View>
      )}

      <View style={[s.seccion, { marginTop: 10 }]}>
        <Text style={s.labelSeccion}>Comprobantes emitidos</Text>
        <Fila negrita anchos={[34, 12, 34, 20]} celdas={['Tipo', 'Cant.', 'Numeración', 'Total']} />
        {d.tipos.map((t, i) => <Fila key={`${t.ptoVta}-${t.tipo}`} alt={i % 2 === 1} anchos={[34, 12, 34, 20]}
          celdas={[tipoCbte(t.tipo)?.nombre ?? String(t.tipo), String(t.cantidad), `${String(t.ptoVta).padStart(4, '0')}-${String(t.desde).padStart(8, '0')} a ${t.hasta}`, `${tipoCbte(t.tipo)?.familia === 'nc' ? '− ' : ''}${$(t.total)}`]} />)}
        <Text style={{ marginTop: 4, color: d.problemas.length ? C.error : C.success }}>{d.problemas.length ? d.problemas.map(p => p.texto).join(' ') : 'Numeración completa: sin saltos ni números repetidos.'}</Text>
      </View>

      <View style={[s.seccion, { marginTop: 10 }]}>
        <Text style={s.labelSeccion}>Cobrado vs. facturado, por medio de pago</Text>
        <Fila negrita anchos={[40, 22, 22, 16]} celdas={['Medio', 'Cobrado', 'Facturado', '%']} />
        {d.medios.map((m, i) => <Fila key={m.medio} alt={i % 2 === 1} anchos={[40, 22, 22, 16]} celdas={[m.nombre, $(m.cobrado), $(m.facturado), `${m.pct} %`]} />)}
      </View>
      <Text style={{ marginTop: 14, fontSize: 7, color: C.tenue }}>Generado el {d.fecha}</Text>
    </Page>
  </Document>
)
