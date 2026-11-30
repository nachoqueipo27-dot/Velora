import { Text, View, Image } from '@react-pdf/renderer'
import { estilosPDF as s } from '../estilos'
import { colorHex, useDisenoDocs, type DisenoDocs, type FiscalEncabezado } from '../../documentos/diseno'

export interface DatosNegocio {
  nombre: string
  direccion: string
  telefono: string
  logo: string | null
}

interface EncabezadoProps {
  negocio: DatosNegocio
  titulo: string
  numero?: string
  /** Multi-local (3.9.0): de qué local o caja son los números ("Todos los locales", "Local Centro · Caja 2"). */
  alcance?: string | null
  /** 42b: el diseño (Documentos → Diseño): color y CUIT. Sin él, el guardado; en reportes no se pasa. */
  diseno?: DisenoDocs
  /** 42b: aplicar el diseño de los documentos (presupuestos, remitos, recibos…; no los reportes). */
  conDiseno?: boolean
  fiscal?: FiscalEncabezado | null
}

export const Encabezado = ({ negocio, titulo, numero, alcance, diseno, conDiseno, fiscal }: EncabezadoProps) => {
  const st = useDisenoDocs.getState()
  const d = conDiseno || diseno ? (diseno ?? st.diseno) : null
  const color = d ? colorHex(d.color) : null
  const fis = fiscal !== undefined ? fiscal : st.fiscal
  return (
    <View style={color ? [s.encabezado, { borderBottomWidth: 3, borderBottomColor: color }] : s.encabezado}>
      <View style={s.encabezadoIzq}>
        {negocio.logo
          ? <Image style={s.logo} src={negocio.logo} />
          : <Text style={color ? [s.logoPlaceholder, { backgroundColor: color }] : s.logoPlaceholder}>{(negocio.nombre || 'V').charAt(0).toUpperCase()}</Text>}
        <View>
          <Text style={s.nombreNegocio}>{negocio.nombre}</Text>
          {negocio.direccion ? <Text style={s.subtituloNegocio}>{negocio.direccion}</Text> : null}
          {negocio.telefono ? <Text style={s.subtituloNegocio}>Tel: {negocio.telefono}</Text> : null}
          {d?.mostrarCuit && fis?.cuit ? <Text style={s.subtituloNegocio}>CUIT {fis.cuit}{fis.condicion ? ` · ${fis.condicion}` : ''}</Text> : null}
        </View>
      </View>
      <View style={s.encabezadoDer}>
        <Text style={color ? [s.tituloPDF, { color }] : s.tituloPDF}>{titulo}</Text>
        {numero ? <Text style={s.numeroPDF}>{numero}</Text> : null}
        {alcance ? <Text style={s.numeroPDF}>{alcance}</Text> : null}
      </View>
    </View>
  )
}
