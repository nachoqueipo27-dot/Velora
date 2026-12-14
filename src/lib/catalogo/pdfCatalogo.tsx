import { Document, Image, Page, Rect, Svg, Text, View } from '@react-pdf/renderer'
import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { matrizQr } from '../ticket/escpos'
import { C, FUENTE } from '../pdf/estilos'
import { generarYAbrirPDF } from '../pdf/generarPDF'
import { SQL_PUBLICABLES } from './publicar'

// Catálogo en PDF (51): A4 con lo que se publica, por categoría (foto, nombre y precio), y el
// link y el QR de la página al pie de cada hoja. Las fotos salen de esta PC (achicadas a JPEG:
// el PDF no acepta WebP).

interface ItemPdf { nombre: string; precio: number; foto: string | null }
interface GrupoPdf { categoria: string; items: ItemPdf[] }

/** La foto del producto achicada a JPEG (para que el PDF no pese). */
async function miniatura(dataUrl: string, lado = 240): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob())
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#FFFFFF' // fondo blanco para las PNG con transparencia (JPEG no tiene)
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    return c.toDataURL('image/jpeg', 0.8)
  } catch { return null }
}

async function armarGrupos(): Promise<GrupoPdf[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; precio: number; imagen: string | null; categoria: string | null }[]>(
    `SELECT p.id, p.nombre, p.precio, p.imagen, c.nombre AS categoria ${SQL_PUBLICABLES} ORDER BY c.nombre COLLATE NOCASE, p.nombre COLLATE NOCASE`)
  const grupos = new Map<string, ItemPdf[]>()
  for (const x of f) {
    const cat = x.categoria ?? 'Otros'
    grupos.set(cat, [...(grupos.get(cat) ?? []), { nombre: x.nombre, precio: x.precio, foto: x.imagen ? await miniatura(x.imagen) : null }])
  }
  return [...grupos].map(([categoria, items]) => ({ categoria, items }))
}

const Qr = ({ datos, tam }: { datos: string; tam: number }) => {
  const q = matrizQr(datos)
  const n = q.length + 8
  return (
    <Svg width={tam} height={tam} viewBox={`0 0 ${n} ${n}`}>
      {q.flatMap((fila, y) => fila.map((on, x) => (on ? <Rect key={`${x}-${y}`} x={x + 4} y={y + 4} width={1} height={1} fill={C.texto} /> : null)))}
    </Svg>
  )
}

const DocCatalogo = ({ nombre, url, grupos }: { nombre: string; url: string; grupos: GrupoPdf[] }) => (
  <Document title={`Catálogo ${nombre}`}>
    <Page size="A4" style={{ fontFamily: FUENTE, fontSize: 10, color: C.texto, padding: 32, paddingBottom: 96 }}>
      <Text style={{ fontSize: 20, fontFamily: `${FUENTE}-Bold`, marginBottom: 2 }}>{nombre}</Text>
      <Text style={{ fontSize: 10, color: C.suave, marginBottom: 14 }}>Catálogo · precios al {new Date().toLocaleDateString('es-AR')}</Text>
      {grupos.map(g => (
        <View key={g.categoria} style={{ marginBottom: 12 }}>
          <Text minPresenceAhead={60} style={{ fontSize: 12, fontFamily: `${FUENTE}-Bold`, borderBottomWidth: 1, borderBottomColor: C.borde, paddingBottom: 4, marginBottom: 6 }}>{g.categoria}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {g.items.map((it, i) => (
              <View key={i} wrap={false} style={{ width: '25%', padding: 4 }}>
                <View style={{ borderWidth: 1, borderColor: C.bordeTenue, borderRadius: 6, padding: 6, height: 150 }}>
                  <View style={{ height: 84, alignItems: 'center', justifyContent: 'center', backgroundColor: C.fondoAlt, borderRadius: 4, marginBottom: 5 }}>
                    {it.foto ? <Image src={it.foto} style={{ maxHeight: 80, maxWidth: '100%', objectFit: 'contain' }} /> : <Text style={{ fontSize: 8, color: C.tenue }}>Sin foto</Text>}
                  </View>
                  <Text style={{ fontSize: 8.5, height: 30 }}>{it.nombre.length > 60 ? `${it.nombre.slice(0, 58)}…` : it.nombre}</Text>
                  <Text style={{ fontSize: 10.5, fontFamily: `${FUENTE}-Bold` }}>{formatearPesos(it.precio, { sinCentavosSiCero: true })}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
      <View fixed style={{ position: 'absolute', left: 32, right: 32, bottom: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: C.borde, paddingTop: 8 }}>
        <View>
          <Text style={{ fontSize: 9, color: C.suave }}>Pedí online en</Text>
          <Text style={{ fontSize: 11, fontFamily: `${FUENTE}-Bold` }}>{url.replace(/^https?:\/\//, '')}</Text>
          <Text style={{ fontSize: 8, color: C.tenue, marginTop: 2 }} render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        </View>
        <Qr datos={url} tam={56} />
      </View>
    </Page>
  </Document>
)

/** Arma el PDF del catálogo y lo abre. */
export async function abrirCatalogoPdf(nombre: string, url: string): Promise<boolean> {
  const grupos = await armarGrupos()
  if (!grupos.length) throw new Error('No hay productos para publicar: revisá las categorías prendidas.')
  return generarYAbrirPDF(<DocCatalogo nombre={nombre} url={url} grupos={grupos} />, `Catalogo ${nombre.replace(/[\\/:*?"<>|]/g, '')}.pdf`)
}
