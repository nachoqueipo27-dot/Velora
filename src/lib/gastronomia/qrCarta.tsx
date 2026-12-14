import { Document, Image, Page, Path, Svg, Text, View } from '@react-pdf/renderer'
import { getDb } from '../../db'
import { tokens } from '../tokens'
import { matrizQr } from '../ticket/escpos'
import { C, FUENTE } from '../pdf/estilos'
import { generarYAbrirPDF, generarYDescargarPDF } from '../pdf/generarPDF'
import { textoSql, ejecutarScript } from '../finanzas/sql'

// Los QR de la carta (54), con la librería de QR (qrcode-generator, matrizQr) y la de PDF
// (@react-pdf) que ya usa Velora (como descargarQr de Reservas y el catálogo en PDF):
//  - QR general: PNG de 2000 px (historia de Instagram: 1080 × 1920), dibujado en un canvas; PDF A5.
//  - QR de las mesas: PDF en hojas A4 con los carteles acomodados y las líneas de corte (punteadas):
//    cartel de carpa de 10 × 15 cm (se dobla al medio: la mitad de arriba va dada vuelta para que se
//    lea de los dos lados; 2 por hoja), sticker redondo de 8 cm (6 por hoja) u hoja A5 (2 por hoja
//    A4 apaisada).
//  - "Imprimir" arma el mismo PDF y lo abre con el visor de Windows, desde donde se imprime (como
//    los demás PDF de Velora).

export type FormatoGeneral = 'solo' | 'cartel' | 'historia'
export type FormatoMesa = 'carpa' | 'sticker' | 'hoja'

export const FORMATOS_GENERAL: { id: FormatoGeneral; nombre: string; ayuda: string }[] = [
  { id: 'solo', nombre: 'Solo el QR', ayuda: 'Para sumar a tu propio diseño' },
  { id: 'cartel', nombre: 'Cartel A5', ayuda: 'Con logo, nombre y texto, para la vidriera o el mostrador' },
  { id: 'historia', nombre: 'Historia de Instagram', ayuda: '9:16, con el color del local' },
]
export const FORMATOS_MESA: { id: FormatoMesa; nombre: string; ayuda: string; porHoja: number }[] = [
  { id: 'carpa', nombre: 'Cartel de mesa', ayuda: 'Se dobla en carpa · 10 × 15 cm · 2 por hoja A4', porHoja: 2 },
  { id: 'sticker', nombre: 'Sticker', ayuda: 'Redondo de 8 cm, para pegar en la mesa · 6 por hoja A4', porHoja: 6 },
  { id: 'hoja', nombre: 'Hoja A5', ayuda: 'Una por mesa, para un portacarteles · 2 por hoja A4', porHoja: 2 },
]
export const TEXTO_GENERAL = 'Mirá la carta y pedí para llevar'
export const TEXTO_MESA = 'Escaneá para ver la carta, pedir y pagar'
/** El color "Negro" de los QR (se lee mejor en impresoras viejas o con poca luz). */
export const NEGRO = tokens.colores.texto
const BLANCO = tokens.colores.superficie

/** "12 carteles · 3 hojas A4". */
export function resumenImpresion(n: number, formato: FormatoMesa): { carteles: string; hojas: string } {
  const f = FORMATOS_MESA.find(x => x.id === formato)!
  const h = Math.ceil(n / f.porHoja)
  const cosa = formato === 'sticker' ? ['sticker', 'stickers'] : formato === 'hoja' ? ['hoja A5', 'hojas A5'] : ['cartel', 'carteles']
  return { carteles: `${n} ${n === 1 ? cosa[0] : cosa[1]}`, hojas: n ? `${h} ${h === 1 ? 'hoja A4' : 'hojas A4'}` : '' }
}

/** El dibujo del QR como un camino SVG (módulos de 1 × 1, con 2 de margen). */
export function caminoQr(datos: string): { d: string; n: number } {
  const m = matrizQr(datos)
  let d = ''
  m.forEach((fila, y) => fila.forEach((on, x) => { if (on) d += `M${x + 2} ${y + 2}h1v1h-1z` }))
  return { d, n: m.length + 4 }
}

/** Una imagen de internet (logo) como PNG en data URL, para el canvas y el PDF (no aceptan WebP). Null si no se puede. */
export async function imagenLocal(url: string | null | undefined, lado = 600): Promise<string | null> {
  if (!url) return null
  try {
    const blob = await (await fetch(url)).blob()
    const bmp = await createImageBitmap(blob)
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    return c.toDataURL('image/png')
  } catch { return null }
}

// ── PNG (canvas) ─────────────────────────────────────────────────────────────

function dibujarQr(ctx: CanvasRenderingContext2D, datos: string, x: number, y: number, lado: number, color: string) {
  const m = matrizQr(datos)
  const n = m.length + 4
  const k = lado / n
  ctx.fillStyle = BLANCO
  ctx.fillRect(x, y, lado, lado)
  ctx.fillStyle = color
  m.forEach((fila, j) => fila.forEach((on, i) => { if (on) ctx.fillRect(Math.floor(x + (i + 2) * k), Math.floor(y + (j + 2) * k), Math.ceil(k), Math.ceil(k)) }))
}

function renglones(ctx: CanvasRenderingContext2D, texto: string, ancho: number): string[] {
  const palabras = texto.split(/\s+/).filter(Boolean)
  const out: string[] = []
  let linea = ''
  for (const p of palabras) {
    const prueba = linea ? `${linea} ${p}` : p
    if (ctx.measureText(prueba).width > ancho && linea) { out.push(linea); linea = p } else linea = prueba
  }
  if (linea) out.push(linea)
  return out.slice(0, 3)
}

const cargarImg = (src: string) => new Promise<HTMLImageElement | null>(res => { const i = new window.Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src })

export interface DatosQrGeneral { url: string; nombre: string; texto: string; color: string; logo: string | null; formato: FormatoGeneral }

/** El QR general como PNG: 2000 × 2000 (solo el QR), 1414 × 2000 (cartel A5) o 1080 × 1920 (historia). */
export async function pngQrGeneral(d: DatosQrGeneral): Promise<Blob> {
  const [w, h] = d.formato === 'solo' ? [2000, 2000] : d.formato === 'cartel' ? [1414, 2000] : [1080, 1920]
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('No se pudo armar el QR.')
  const sitio = d.url.replace(/^https?:\/\//, '')
  if (d.formato === 'solo') {
    dibujarQr(ctx, d.url, 0, 0, 2000, d.color)
  } else {
    const historia = d.formato === 'historia'
    const fondo = historia ? d.color : BLANCO
    const tinta = historia ? BLANCO : NEGRO
    ctx.fillStyle = fondo
    ctx.fillRect(0, 0, w, h)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    let y = historia ? 220 : 150
    const logo = d.logo ? await cargarImg(d.logo) : null
    if (logo) {
      const lado = historia ? 180 : 220
      const k = Math.min(lado / logo.width, lado / logo.height)
      ctx.drawImage(logo, (w - logo.width * k) / 2, y, logo.width * k, logo.height * k)
      y += lado + 50
    }
    ctx.fillStyle = tinta
    ctx.font = `700 ${historia ? 76 : 96}px Geist, sans-serif`
    for (const l of renglones(ctx, d.nombre, w - 200)) { ctx.fillText(l, w / 2, y); y += historia ? 90 : 112 }
    y += 20
    ctx.font = `500 ${historia ? 50 : 60}px Geist, sans-serif`
    for (const l of renglones(ctx, d.texto, w - 220)) { ctx.fillText(l, w / 2, y); y += historia ? 64 : 76 }
    y += 50
    const lado = historia ? 720 : 960
    const x = (w - lado) / 2
    if (historia) {
      ctx.fillStyle = BLANCO
      ctx.beginPath(); ctx.roundRect(x - 40, y - 40, lado + 80, lado + 80, 48); ctx.fill()
    }
    dibujarQr(ctx, d.url, x, y, lado, historia ? NEGRO : d.color)
    y += lado + (historia ? 90 : 60)
    ctx.fillStyle = tinta
    ctx.font = `500 ${historia ? 40 : 44}px Geist, sans-serif`
    ctx.fillText(sitio, w / 2, y)
  }
  const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/png'))
  if (!blob) throw new Error('No se pudo armar el QR.')
  return blob
}

/** Guarda un PNG donde elija la persona. False si canceló. */
export async function guardarPng(blob: Blob, nombre: string): Promise<boolean> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  const ruta = await save({ defaultPath: `${nombre.replace(/[\\/:*?"<>|]/g, '')}.png`, filters: [{ name: 'Imagen PNG', extensions: ['png'] }] })
  if (!ruta) return false
  await writeFile(ruta, new Uint8Array(await blob.arrayBuffer()))
  return true
}

// ── PDF ──────────────────────────────────────────────────────────────────────

const cm = (v: number) => v * 28.3465
const negrita = `${FUENTE}-Bold`

const QrPdf = ({ datos, lado, color }: { datos: string; lado: number; color: string }) => {
  const { d, n } = caminoQr(datos)
  return (
    <Svg width={lado} height={lado} viewBox={`0 0 ${n} ${n}`}>
      <Path d={d} fill={color} />
    </Svg>
  )
}

const DocQrGeneral = ({ d }: { d: DatosQrGeneral }) => {
  const historia = d.formato === 'historia'
  const tinta = historia ? BLANCO : C.texto
  return (
    <Document title={`QR ${d.nombre}`}>
      <Page size="A5" style={{ fontFamily: FUENTE, backgroundColor: historia ? d.color : C.papel, color: tinta, padding: cm(1.2), alignItems: 'center', justifyContent: 'center' }}>
        {d.formato === 'solo' ? <QrPdf datos={d.url} lado={cm(11)} color={d.color} /> : (
          <>
            {d.logo && <Image src={d.logo} style={{ maxWidth: cm(3), maxHeight: cm(3), objectFit: 'contain', marginBottom: cm(0.5) }} />}
            <Text style={{ fontFamily: negrita, fontSize: 24, textAlign: 'center', marginBottom: 6 }}>{d.nombre}</Text>
            <Text style={{ fontSize: 14, textAlign: 'center', marginBottom: cm(0.7) }}>{d.texto}</Text>
            <View style={{ backgroundColor: BLANCO, padding: historia ? cm(0.4) : 0, borderRadius: 8 }}>
              <QrPdf datos={d.url} lado={cm(8.5)} color={historia ? NEGRO : d.color} />
            </View>
            <Text style={{ fontSize: 11, marginTop: cm(0.6), color: historia ? BLANCO : C.suave }}>{d.url.replace(/^https?:\/\//, '')}</Text>
          </>
        )}
      </Page>
    </Document>
  )
}

/** El PDF A5 del QR general: lo guarda donde elija la persona (`imprimir`: lo abre para imprimir). */
export async function pdfQrGeneral(d: DatosQrGeneral, imprimir = false): Promise<boolean> {
  const nombre = `QR carta ${d.nombre.replace(/[\\/:*?"<>|]/g, '')}.pdf`
  return imprimir ? generarYAbrirPDF(<DocQrGeneral d={d} />, nombre) : generarYDescargarPDF(<DocQrGeneral d={d} />, nombre)
}

export interface MesaQr { uid: string; numero: string; url: string }
export interface DatosQrMesas { mesas: MesaQr[]; formato: FormatoMesa; color: string; nombre: string; logo: string | null }

const corte = { borderWidth: 0.75, borderStyle: 'dashed' as const, borderColor: C.tenue }

/** Una cara del cartel de carpa (10 × 7,5 cm). */
const CaraCarpa = ({ m, d, girada }: { m: MesaQr; d: DatosQrMesas; girada?: boolean }) => (
  <View style={{ width: cm(10), height: cm(7.5), flexDirection: 'row', alignItems: 'center', padding: cm(0.5), gap: cm(0.4), ...(girada ? { transform: 'rotate(180deg)' } : {}) }}>
    <View style={{ flex: 1, gap: 4 }}>
      {d.logo ? <Image src={d.logo} style={{ maxWidth: cm(2.2), maxHeight: cm(1.1), objectFit: 'contain' }} /> : <Text style={{ fontSize: 9, color: C.suave }}>{d.nombre}</Text>}
      <Text style={{ fontFamily: negrita, fontSize: 24, color: d.color }}>Mesa {m.numero}</Text>
      <Text style={{ fontSize: 9, color: C.texto }}>{TEXTO_MESA}</Text>
    </View>
    <QrPdf datos={m.url} lado={cm(4.6)} color={d.color} />
  </View>
)

const Pieza = ({ m, d }: { m: MesaQr; d: DatosQrMesas }) => {
  if (d.formato === 'carpa') {
    return (
      <View style={{ width: cm(10), height: cm(15), ...corte }}>
        <CaraCarpa m={m} d={d} girada />
        <View style={{ borderTopWidth: 0.75, borderTopStyle: 'dashed', borderTopColor: C.borde }} />
        <CaraCarpa m={m} d={d} />
      </View>
    )
  }
  if (d.formato === 'sticker') {
    return (
      <View style={{ width: cm(8), height: cm(8), borderRadius: cm(4), alignItems: 'center', justifyContent: 'center', ...corte }}>
        <Text style={{ fontFamily: negrita, fontSize: 15, color: d.color, marginBottom: 2 }}>Mesa {m.numero}</Text>
        <QrPdf datos={m.url} lado={cm(4.6)} color={d.color} />
        <Text style={{ fontSize: 8, color: C.texto, marginTop: 2 }}>Pedí desde acá</Text>
      </View>
    )
  }
  return (
    <View style={{ width: cm(14.8), height: cm(21), alignItems: 'center', justifyContent: 'center', padding: cm(1), ...corte }}>
      {d.logo ? <Image src={d.logo} style={{ maxWidth: cm(3), maxHeight: cm(2), objectFit: 'contain', marginBottom: cm(0.4) }} /> : <Text style={{ fontSize: 12, color: C.suave, marginBottom: cm(0.4) }}>{d.nombre}</Text>}
      <Text style={{ fontFamily: negrita, fontSize: 40, color: d.color }}>Mesa {m.numero}</Text>
      <Text style={{ fontSize: 13, color: C.texto, marginTop: 6, marginBottom: cm(0.7), textAlign: 'center' }}>{TEXTO_MESA}</Text>
      <QrPdf datos={m.url} lado={cm(9)} color={d.color} />
    </View>
  )
}

const DocQrMesas = ({ d }: { d: DatosQrMesas }) => {
  const porHoja = FORMATOS_MESA.find(f => f.id === d.formato)!.porHoja
  const hojas: MesaQr[][] = []
  for (let i = 0; i < d.mesas.length; i += porHoja) hojas.push(d.mesas.slice(i, i + porHoja))
  const apaisada = d.formato === 'hoja'
  return (
    <Document title={`QR de las mesas ${d.nombre}`}>
      {hojas.map((h, i) => (
        <Page key={i} size="A4" orientation={apaisada ? 'landscape' : 'portrait'}
          style={{ fontFamily: FUENTE, backgroundColor: C.papel, padding: apaisada ? 0 : cm(0.5), flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', justifyContent: 'center' }}>
          {h.map(m => (
            <View key={m.uid} style={{ padding: d.formato === 'sticker' ? cm(0.4) : 0 }}><Pieza m={m} d={d} /></View>
          ))}
        </Page>
      ))}
    </Document>
  )
}

/** El PDF de los QR de las mesas: lo guarda (o, con `imprimir`, lo abre para imprimir). */
export async function pdfQrMesas(d: DatosQrMesas, imprimir = false): Promise<boolean> {
  if (!d.mesas.length) throw new Error('Elegí al menos una mesa.')
  const nombre = `QR mesas ${d.nombre.replace(/[\\/:*?"<>|]/g, '')}.pdf`
  return imprimir ? generarYAbrirPDF(<DocQrMesas d={d} />, nombre) : generarYDescargarPDF(<DocQrMesas d={d} />, nombre)
}

/** Anota en cada mesa cuándo y cómo se imprimió su QR. */
export async function marcarQrImpresos(uids: string[], formato: FormatoMesa, ahora = new Date().toISOString()): Promise<void> {
  if (!uids.length) return
  const db = await getDb()
  await ejecutarScript(db, uids.map(u =>
    `UPDATE mesas SET qr_impreso_en = ${textoSql(ahora)}, qr_formato = ${textoSql(formato)}, actualizado_en = ${textoSql(ahora)} WHERE uid = ${textoSql(u)};`))
}

/** "Impreso el 02/12/2026 como cartel de mesa." */
export function textoImpreso(iso: string | null, formato: string | null): string | null {
  if (!iso) return null
  const f = new Date(iso)
  const fecha = `${String(f.getDate()).padStart(2, '0')}/${String(f.getMonth() + 1).padStart(2, '0')}/${f.getFullYear()}`
  const como = formato === 'sticker' ? 'como sticker' : formato === 'hoja' ? 'en hoja A5' : formato === 'carpa' ? 'como cartel de mesa' : ''
  return `Impreso el ${fecha}${como ? ` ${como}` : ''}.`
}

/** Cuándo y cómo se imprimió el QR de cada mesa (por uid). */
export async function leerImpresos(): Promise<Map<string, { en: string; formato: string | null }>> {
  const db = await getDb()
  const f = await db.select<{ uid: string; qr_impreso_en: string; qr_formato: string | null }[]>('SELECT uid, qr_impreso_en, qr_formato FROM mesas WHERE uid IS NOT NULL AND qr_impreso_en IS NOT NULL')
  return new Map(f.map(x => [x.uid, { en: x.qr_impreso_en, formato: x.qr_formato }]))
}

/** Orden natural de los números de mesa (2 antes que 10; "B1" después de los números). */
export const porNumero = (a: { numero: string }, b: { numero: string }) => a.numero.localeCompare(b.numero, 'es', { numeric: true, sensitivity: 'base' })
