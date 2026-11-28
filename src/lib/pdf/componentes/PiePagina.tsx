import { Path, Svg, Text, View } from '@react-pdf/renderer'
import { tokens } from '../../tokens'
import { V_TRAMOS } from '../../../components/marca/geometria'
import { estilosPDF as s } from '../estilos'
import type { DatosNegocio } from './Encabezado'

interface PiePaginaProps {
  negocio: DatosNegocio
  fecha: string
}

export const PiePagina = ({ negocio, fecha }: PiePaginaProps) => (
  <View style={s.piePagina} fixed>
    <Text>
      {negocio.nombre}
      {negocio.direccion ? ` · ${negocio.direccion}` : ''}
      {negocio.telefono ? ` · Tel: ${negocio.telefono}` : ''}
    </Text>
    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
      <Text>Documento emitido el {fecha} — Hecho con</Text>
      {/* La V chica de la marca (sin cuadrado), ya cortada: @react-pdf no tiene máscaras. */}
      <Svg width={8} height={7} viewBox="15 20 70 62" style={{ marginHorizontal: 2.5 }}>
        {V_TRAMOS.map(d => <Path key={d} d={d} fill={tokens.marca.terracota} />)}
      </Svg>
      <Text>velora</Text>
    </View>
  </View>
)
