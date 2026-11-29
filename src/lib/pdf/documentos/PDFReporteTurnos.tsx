import { Document, Page, Text, View } from '@react-pdf/renderer'
import { format } from 'date-fns'
import { alcanceParaEncabezado } from '../../alcance'
import { formatearPesos } from '../../dinero'
import { estilosPDF as s, C } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'
import type { ReporteTurnos } from '../../agenda/reporteTurnos'

// Reportes → Turnos (39c) en PDF, con el período en el encabezado.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : '—')

const Fila = ({ a, b }: { a: string; b: string }) => (
  <View style={s.tablaFila}><Text style={s.colNombre}>{a}</Text><Text style={s.colPrecio}>{b}</Text></View>
)

export const PDFReporteTurnos = ({ negocio, r, filtro, fecha }: { negocio: DatosNegocio; r: ReporteTurnos; filtro: string; fecha: string }) => {
  const k = r.kpis
  return (
    <Document>
      <Page size="A4" style={s.pagina}>
        <Encabezado alcance={alcanceParaEncabezado('reportes')} negocio={negocio} titulo="REPORTE DE TURNOS"
          numero={`${format(new Date(`${r.desde}T12:00:00`), 'dd/MM/yyyy')} — ${format(new Date(`${r.hasta}T12:00:00`), 'dd/MM/yyyy')}`} />
        {filtro && <Text style={[s.dato, { color: C.suave, marginBottom: 8 }]}>{filtro}</Text>}
        <View style={s.seccion}>
          <Text style={s.labelSeccion}>Resumen</Text>
          <Fila a="Turnos agendados" b={String(k.agendados.valor)} />
          <Fila a="Vinieron" b={`${k.vinieron.valor} · ${pct(k.vinieron.valor, k.agendados.valor)}`} />
          <Fila a="No vinieron" b={`${k.noVinieron.valor} · ${pct(k.noVinieron.valor, k.agendados.valor)}`} />
          <Fila a="Cancelaron" b={`${k.cancelaron.valor} · ${pct(k.cancelaron.valor, k.agendados.valor)}`} />
          <Fila a="Ocupación" b={`${k.ocupacion.valor} %`} />
          <Fila a="Facturado por turnos" b={$(k.facturado.valor)} />
          <Fila a="Ticket promedio" b={$(k.ticket.valor)} />
          <Fila a="Se perdió por ausencias" b={$(k.perdido.valor)} />
        </View>
        <View style={s.seccion}>
          <Text style={s.labelSeccion}>Asistencia</Text>
          <View style={s.tablaHeader}>
            <Text style={[s.colNombre, s.tablaHeaderTexto]}>Día o semana</Text>
            <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Vinieron</Text>
            <Text style={[s.colCantidad, s.tablaHeaderTexto]}>No vinieron</Text>
            <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Cancelaron</Text>
          </View>
          {r.asistencia.map((a, i) => (
            <View key={i} style={i % 2 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
              <Text style={s.colNombre}>{a.etiqueta}</Text><Text style={s.colCantidad}>{a.vinieron}</Text><Text style={s.colCantidad}>{a.noVinieron}</Text><Text style={s.colCantidad}>{a.cancelaron}</Text>
            </View>
          ))}
        </View>
        <View style={s.seccion}>
          <Text style={s.labelSeccion}>Servicios más pedidos</Text>
          {r.servicios.slice(0, 10).map(x => <Fila key={`${x.id}-${x.nombre}`} a={`${x.nombre} · ${x.turnos} turnos`} b={$(x.facturado)} />)}
        </View>
        <View style={s.seccion}>
          <Text style={s.labelSeccion}>Por profesional</Text>
          <View style={s.tablaHeader}>
            <Text style={[s.colNombre, s.tablaHeaderTexto]}>Profesional</Text>
            <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Turnos</Text>
            <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Ocupación</Text>
            <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Facturó</Text>
            <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Comisión</Text>
          </View>
          {r.profesionales.map((p, i) => (
            <View key={p.id} style={i % 2 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
              <Text style={s.colNombre}>{p.nombre}</Text><Text style={s.colCantidad}>{p.turnos}</Text><Text style={s.colCantidad}>{p.ocupacion === null ? '—' : `${p.ocupacion} %`}</Text>
              <Text style={s.colPrecio}>{$(p.facturado)}</Text><Text style={s.colPrecio}>{$(p.comision)}</Text>
            </View>
          ))}
        </View>
        <View style={s.seccion}>
          <Text style={s.labelSeccion}>Plata de los turnos</Text>
          <Fila a="Facturado por turnos" b={$(r.plata.facturado)} />
          <Fila a="Productos vendidos en el turno" b={$(r.plata.productos)} />
          <Fila a="Señas cobradas" b={$(r.plata.senasCobradas)} />
          <Fila a="Señas que quedaron por ausencias" b={$(r.plata.senasRetenidas)} />
          <Fila a="Se perdió por ausencias" b={$(r.plata.perdido)} />
          <Fila a="Insumos usados (costo)" b={$(r.plata.insumos)} />
          <Fila a="Comisiones a pagar" b={$(r.plata.comisiones)} />
        </View>
        <PiePagina negocio={negocio} fecha={fecha} />
      </Page>
    </Document>
  )
}
