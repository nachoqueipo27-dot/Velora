import { Path, Rect, Svg, Text, View } from '@react-pdf/renderer'
import { tokens } from '../../tokens'
import { V_TRAMOS } from '../../../components/marca/geometria'
import { matrizQr } from '../../ticket/escpos'
import { estilosPDF as s, C } from '../estilos'
import { useDisenoDocs, type DisenoDocs, type DocDiseno } from '../../documentos/diseno'
import type { DatosNegocio } from './Encabezado'

interface PiePaginaProps {
  negocio: DatosNegocio
  fecha: string
  /** 42b: el documento (para su texto al pie, el QR de reseñas y la firma del Diseño). Los reportes no lo pasan. */
  doc?: DocDiseno
  /** Vista previa del Diseño (sin guardar). */
  diseno?: DisenoDocs
  /** El documento ya tiene su propia línea de firma (remito, constancia de recepción). */
  sinFirma?: boolean
}

const Qr = ({ datos, tam }: { datos: string; tam: number }) => {
  const q = matrizQr(datos)
  const n = q.length + 8
  return (
    <Svg width={tam} height={tam} viewBox={`0 0 ${n} ${n}`}>
      {q.flatMap((f, y) => f.map((on, x) => (on ? <Rect key={`${x}-${y}`} x={x + 4} y={y + 4} width={1} height={1} fill={C.texto} /> : null)))}
    </Svg>
  )
}

/** Texto al pie, QR para reseñas y línea de firma (Documentos → Diseño). */
export const CierreDocumento = ({ doc, diseno, sinFirma }: { doc: DocDiseno; diseno?: DisenoDocs; sinFirma?: boolean }) => {
  const st = useDisenoDocs.getState()
  const d = diseno ?? st.diseno
  const texto = d.pie[doc]?.trim()
  const qr = d.qrResenas ? st.resenas : null
  const firma = d.firma && !sinFirma
  if (!texto && !qr && !firma) return null
  return (
    <View wrap={false} style={{ marginTop: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
      <View style={{ flex: 1 }}>
        {texto ? <Text style={[s.dato, { color: C.suave, fontSize: 9 }]}>{texto}</Text> : null}
        {firma ? (
          <View style={{ marginTop: 26 }}>
            <View style={s.firmaLinea} />
            <Text style={s.firmaLabel}>Firma y aclaración del cliente</Text>
          </View>
        ) : null}
      </View>
      {qr ? (
        <View style={{ alignItems: 'center' }}>
          <Qr datos={qr} tam={58} />
          <Text style={{ fontSize: 7, color: C.suave, marginTop: 2 }}>Dejanos tu reseña</Text>
        </View>
      ) : null}
    </View>
  )
}

export const PiePagina = ({ negocio, fecha, doc, diseno, sinFirma }: PiePaginaProps) => (
  <>
    {doc ? <CierreDocumento doc={doc} diseno={diseno} sinFirma={sinFirma} /> : null}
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
  </>
)
