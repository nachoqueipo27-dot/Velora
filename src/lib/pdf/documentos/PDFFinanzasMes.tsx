import { Document, Page, Text, View } from '@react-pdf/renderer'
import { estilosPDF as s } from '../estilos'
import { Encabezado, type DatosNegocio } from '../componentes/Encabezado'
import { PiePagina } from '../componentes/PiePagina'
import { formatearPesos } from '../../dinero'
import type { ResumenFinanzas } from '../../finanzas/resumen'
import { ETIQUETA_ORIGEN, type Cuenta, type MovimientoFin } from '../../finanzas/cuentas'

const money = formatearPesos
const fecha = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const signo = (m: MovimientoFin) =>
  m.tipo === 'ingreso' || m.tipo === 'transferencia_entrada' || (m.tipo === 'ajuste' && m.monto > 0) ? '' : '- '

interface Props {
  negocio: DatosNegocio
  /** "Noviembre 2026". */
  mes: string
  resumen: ResumenFinanzas
  cuentas: Cuenta[]
  movimientos: MovimientoFin[]
  fecha: string
}

/** Finanzas del mes: resultado, desglose, saldos de las cuentas y movimientos. */
export const PDFFinanzasMes = ({ negocio, mes, resumen: r, cuentas, movimientos, fecha: hoy }: Props) => (
  <Document>
    <Page size="A4" style={s.pagina}>
      <Encabezado negocio={negocio} titulo="FINANZAS DEL MES" numero={mes} />

      <View style={s.totalesBox}>
        <View style={s.filaTotal}><Text style={s.totalLabel}>Vendiste</Text><Text style={s.totalValor}>{money(r.ventas)}</Text></View>
        {r.otrosIngresos !== 0 && <View style={s.filaTotal}><Text style={s.totalLabel}>Otros ingresos</Text><Text style={s.totalValor}>{money(r.otrosIngresos)}</Text></View>}
        <View style={s.filaTotal}><Text style={s.totalLabel}>Comisiones de cobro</Text><Text style={s.totalValor}>- {money(r.comisiones)}</Text></View>
        <View style={s.filaTotal}><Text style={s.totalLabel}>Gastos del mes</Text><Text style={s.totalValor}>- {money(r.gastos)}</Text></View>
        <View style={[s.filaTotal, { marginTop: 4 }]}><Text style={s.totalFinalLabel}>Resultado</Text><Text style={s.totalFinalValor}>{money(r.resultado)}</Text></View>
      </View>

      <View style={[s.seccion, { marginTop: 12 }]}>
        <Text style={s.labelSeccion}>Gastos por categoría</Text>
        {r.porque.gastos.map((g, i) => (
          <View key={g.concepto} style={i % 2 === 1 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
            <Text style={s.colNombre}>{g.concepto}</Text><Text style={s.colSubtotal}>{money(g.monto)}</Text>
          </View>
        ))}
        {r.porque.gastos.length === 0 && <Text style={s.dato}>Sin gastos en el mes</Text>}
      </View>

      <View style={[s.seccion, { marginTop: 12 }]}>
        <Text style={s.labelSeccion}>Cuentas (saldo de hoy)</Text>
        {cuentas.map((c, i) => (
          <View key={c.id} style={i % 2 === 1 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila}>
            <Text style={s.colNombre}>{c.nombre}</Text><Text style={s.colSubtotal}>{money(c.saldo)}</Text>
          </View>
        ))}
        <View style={s.tablaFila}>
          <Text style={[s.colNombre, { fontWeight: 'bold' }]}>Total disponible</Text>
          <Text style={[s.colSubtotal, { fontWeight: 'bold' }]}>{money(cuentas.reduce((t, c) => t + c.saldo, 0))}</Text>
        </View>
      </View>

      <View style={[s.seccion, { marginTop: 12 }]}>
        <Text style={s.labelSeccion}>Movimientos ({movimientos.length})</Text>
        <View style={s.tablaHeader}>
          <Text style={[s.colCantidad, s.tablaHeaderTexto]}>Fecha</Text>
          <Text style={[s.colNombre, s.tablaHeaderTexto]}>Concepto</Text>
          <Text style={[s.colNombre, s.tablaHeaderTexto]}>Cuenta</Text>
          <Text style={[s.colPrecio, s.tablaHeaderTexto]}>Comisión</Text>
          <Text style={[s.colSubtotal, s.tablaHeaderTexto]}>Monto</Text>
        </View>
        {movimientos.map((m, i) => (
          <View key={m.id} style={i % 2 === 1 ? [s.tablaFila, s.tablaFilaAlt] : s.tablaFila} wrap={false}>
            <Text style={s.colCantidad}>{fecha(m.fecha)}</Text>
            <Text style={s.colNombre}>{m.descripcion || m.categoria || ETIQUETA_ORIGEN[m.origen]}</Text>
            <Text style={s.colNombre}>{m.cuentaNombre}</Text>
            <Text style={s.colPrecio}>{m.comision ? money(m.comision) : '—'}</Text>
            <Text style={s.colSubtotal}>{signo(m)}{money(Math.abs(m.monto))}</Text>
          </View>
        ))}
      </View>

      <PiePagina negocio={negocio} fecha={hoy} />
    </Page>
  </Document>
)
