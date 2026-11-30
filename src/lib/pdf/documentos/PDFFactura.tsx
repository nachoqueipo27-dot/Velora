import { Document, Page, Rect, Svg, Text, View } from '@react-pdf/renderer'
import { formatearPesos } from '../../dinero'
import { matrizQr } from '../../ticket/escpos'
import { C, FUENTE } from '../estilos'
import { formatoCuit } from '../../arca/cuit'
import { fechaLegible } from '../../arca/armar'
import { CONSUMIDOR_FINAL, NOMBRE_CONDICION, NOMBRE_DOC, codigo3, nombreCondicionReceptor, tipoCbte } from '../../arca/tipos'
import { llevaTransparencia, numeroComprobante } from '../../arca/ticket'
import type { DatosFiscales } from '../../arca/config'
import type { Comprobante } from '../../arca/emitir'
import { CierreDocumento } from '../componentes/PiePagina'
import type { DisenoDocs } from '../../documentos/diseno'

// Factura A4 (40): el mismo contenido que el ticket fiscal, con el formato de factura (la letra en
// el recuadro del medio). El emisor es el comercio: Velora no aparece.

const $ = (c: number) => formatearPesos(c)
const s = {
  pagina: { padding: 32, fontFamily: FUENTE, fontSize: 9, color: C.texto },
  caja: { borderWidth: 1, borderColor: C.texto },
  fila: { flexDirection: 'row' as const },
  chico: { fontSize: 8, color: C.suave },
  negrita: { fontFamily: 'Helvetica-Bold' },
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

export const PDFFactura = ({ c, fiscal, qr, diseno }: { c: Comprobante; fiscal: DatosFiscales; qr: string | null; diseno?: DisenoDocs }) => {
  const t = tipoCbte(c.tipoCbte)
  const letra = t?.letra ?? ''
  const discrimina = letra === 'A' || letra === 'M'
  const cf = c.docTipo === 99 && c.condicionIvaReceptor === CONSUMIDOR_FINAL
  return (
    <Document>
      <Page size="A4" style={s.pagina}>
        <View style={[s.caja, s.fila]}>
          <View style={{ flex: 1, padding: 10 }}>
            {!!fiscal.fantasia && <Text style={[s.negrita, { fontSize: 14 }]}>{fiscal.fantasia}</Text>}
            <Text style={[s.negrita, { fontSize: fiscal.fantasia ? 10 : 14, marginTop: 2 }]}>{fiscal.razonSocial}</Text>
            <Text style={{ marginTop: 6 }}>{fiscal.domicilio}</Text>
            <Text style={{ marginTop: 2 }}>{NOMBRE_CONDICION[fiscal.condicion]}</Text>
          </View>
          <View style={{ width: 64, alignItems: 'center', borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.texto, paddingTop: 6 }}>
            <Text style={[s.negrita, { fontSize: 30 }]}>{letra}</Text>
            <Text style={s.chico}>COD. {codigo3(c.tipoCbte)}</Text>
          </View>
          <View style={{ flex: 1, padding: 10 }}>
            <Text style={[s.negrita, { fontSize: 13 }]}>{(t?.nombre ?? 'Comprobante').toUpperCase()}</Text>
            <Text style={{ marginTop: 4 }}>N° {numeroComprobante(c)}</Text>
            <Text>Fecha de emisión: {fechaLegible(c.fecha)}</Text>
            <Text style={{ marginTop: 6 }}>CUIT: {formatoCuit(fiscal.cuit)}</Text>
            {!!fiscal.iibb && <Text>Ingresos brutos: {fiscal.iibb}</Text>}
            {!!fiscal.inicioActividades && <Text>Inicio de actividades: {fiscal.inicioActividades.split('-').reverse().join('/')}</Text>}
          </View>
        </View>

        <View style={[s.caja, { marginTop: 8, padding: 10 }]}>
          {cf ? <Text style={s.negrita}>A CONSUMIDOR FINAL</Text> : <>
            <Text><Text style={s.negrita}>Cliente: </Text>{c.receptorNombre ?? ''}</Text>
            <Text style={{ marginTop: 2 }}>{NOMBRE_DOC[c.docTipo] ?? 'Doc.'}: {c.docTipo === 80 || c.docTipo === 86 ? formatoCuit(c.docNro) : c.docNro} · {nombreCondicionReceptor(c.condicionIvaReceptor)}</Text>
            {!!c.receptorDomicilio && <Text style={{ marginTop: 2 }}>Domicilio: {c.receptorDomicilio}</Text>}
          </>}
        </View>

        <View style={{ marginTop: 10 }}>
          <View style={[s.fila, { borderBottomWidth: 1, borderColor: C.texto, paddingBottom: 3 }]}>
            <Text style={[s.negrita, { width: 50 }]}>Cant.</Text>
            <Text style={[s.negrita, { flex: 1 }]}>Descripción</Text>
            {discrimina && <Text style={[s.negrita, { width: 50, textAlign: 'right' }]}>IVA</Text>}
            {discrimina && <Text style={[s.negrita, { width: 80, textAlign: 'right' }]}>IVA $</Text>}
            <Text style={[s.negrita, { width: 90, textAlign: 'right' }]}>{discrimina ? 'Neto' : 'Importe'}</Text>
          </View>
          {c.items.map((i, k) => (
            <View key={k} style={[s.fila, { paddingVertical: 3, borderBottomWidth: 0.5, borderColor: C.borde }]}>
              <Text style={{ width: 50 }}>{i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })}</Text>
              <Text style={{ flex: 1 }}>{i.nombre}</Text>
              {discrimina && <Text style={{ width: 50, textAlign: 'right' }}>{i.alicuota === 'exento' ? 'Ex.' : `${i.alicuota.replace('.', ',')} %`}</Text>}
              {discrimina && <Text style={{ width: 80, textAlign: 'right' }}>{$(i.ivaImporte)}</Text>}
              <Text style={{ width: 90, textAlign: 'right' }}>{$(discrimina ? i.neto : i.total)}</Text>
            </View>
          ))}
        </View>

        <View style={{ marginTop: 10, alignSelf: 'flex-end', width: 240 }}>
          {discrimina && c.iva.map(v => <View key={`n${v.id}`} style={[s.fila, { justifyContent: 'space-between' }]}><Text>Neto gravado {v.alicuota.replace('.', ',')} %</Text><Text>{$(v.base)}</Text></View>)}
          {discrimina && c.iva.map(v => <View key={`i${v.id}`} style={[s.fila, { justifyContent: 'space-between' }]}><Text>IVA {v.alicuota.replace('.', ',')} %</Text><Text>{$(v.importe)}</Text></View>)}
          {discrimina && c.impOpEx > 0 && <View style={[s.fila, { justifyContent: 'space-between' }]}><Text>Exento</Text><Text>{$(c.impOpEx)}</Text></View>}
          <View style={[s.fila, { justifyContent: 'space-between', borderTopWidth: 1, borderColor: C.texto, marginTop: 4, paddingTop: 4 }]}>
            <Text style={[s.negrita, { fontSize: 12 }]}>TOTAL</Text><Text style={[s.negrita, { fontSize: 12 }]}>{$(c.impTotal)}</Text>
          </View>
        </View>

        {llevaTransparencia(fiscal, c) && (
          <View style={[s.caja, { marginTop: 10, padding: 8 }]}>
            <Text style={s.negrita}>Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)</Text>
            <View style={[s.fila, { justifyContent: 'space-between', marginTop: 3 }]}><Text>IVA contenido</Text><Text>{$(c.impIva)}</Text></View>
            <View style={[s.fila, { justifyContent: 'space-between' }]}><Text>Otros impuestos nacionales indirectos</Text><Text>{$(0)}</Text></View>
          </View>
        )}

        <View style={[s.fila, { marginTop: 16, alignItems: 'center' }]}>
          {qr && c.cae ? <>
            <Qr datos={qr} tam={90} />
            <View style={{ marginLeft: 14 }}>
              <Text style={s.negrita}>CAE N° {c.cae}</Text>
              {!!c.caeVto && <Text>Fecha de vencimiento del CAE: {fechaLegible(c.caeVto)}</Text>}
              <Text style={[s.chico, { marginTop: 4 }]}>Comprobante autorizado por ARCA</Text>
            </View>
          </> : <Text style={s.negrita}>Comprobante pendiente de autorización de ARCA</Text>}
        </View>
        {/* 42b: texto al pie, QR de reseñas y firma del Diseño. Lo que exige ARCA (CAE, QR, CUIT y
            condición de IVA) está arriba y no depende del Diseño. */}
        <CierreDocumento doc="factura" diseno={diseno} />
      </Page>
    </Document>
  )
}
