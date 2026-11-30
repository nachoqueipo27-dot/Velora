import qrcode from 'qrcode-generator'
import { code128 } from '../barras'

// Bytes ESC/POS para impresoras térmicas (desde 2.8.0).
//
// El ticket se describe como una lista de BLOQUES (texto, fila con importe, separador, código de
// barras, QR, imagen…). La misma lista la dibuja la vista previa en HTML (VistaTicket) y el PDF del
// plan B, así lo que se ve en pantalla es lo que sale en el papel. Acá se pasan a bytes.
//
//  - Ancho: 80 mm = 576 puntos y 48 columnas (fuente A de 12 puntos); 58 mm = 384 puntos y 32.
//  - Acentos y ñ: página de códigos PC858 (ESC t 19, la de PC850 con €) o PC850 (ESC t 2).
//  - Imágenes (logo, QR de respaldo): raster en blanco y negro con GS v 0.
//  - Código de barras: Code 128 con GS k. QR: comando nativo GS ( k, o como imagen.
//  - Corte: GS V. Cajón de dinero: ESC p.

export type Ancho = 58 | 80
export type PaginaCodigos = 'pc858' | 'pc850'
export type Alineacion = 'izq' | 'centro' | 'der'

/** Imagen de 1 bit: `filas` de `ancho` puntos; true = negro. */
export interface Raster { ancho: number; alto: number; puntos: Uint8Array }

export type Bloque =
  | { tipo: 'texto'; texto: string; alinear?: Alineacion; negrita?: boolean; grande?: boolean; chico?: boolean; gris?: boolean }
  | { tipo: 'fila'; izq: string; der: string; negrita?: boolean; grande?: boolean; sangria?: boolean }
  | { tipo: 'separador' }
  | { tipo: 'espacio' }
  | { tipo: 'barras'; datos: string }
  | { tipo: 'qr'; datos: string; mm: number }
  | { tipo: 'imagen'; raster: Raster; url?: string }
  | { tipo: 'recuadro'; bloques: Bloque[] }
  | { tipo: 'corte' }

export const PUNTOS: Record<Ancho, number> = { 58: 384, 80: 576 }
export const COLUMNAS: Record<Ancho, number> = { 58: 32, 80: 48 }
const PUNTOS_POR_MM = 8 // 203 ppp

export interface OpcionesEscPos {
  ancho: Ancho
  pagina: PaginaCodigos
  /** QR con el comando de la impresora (true) o como imagen (false). */
  qrNativo: boolean
  /** Abrir el cajón al final. */
  cajon?: boolean
  /** Cortar el papel al final (la mayoría de las térmicas tienen cuchilla). */
  cortar?: boolean
}

// ── Texto: página de códigos ────────────────────────────────────────────────

// PC850 / PC858 (iguales salvo 0xD5: "ı" en 850, "€" en 858). Solo lo que se usa en castellano.
const TABLA_850: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8a,
  'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'É': 0x90, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97,
  'Ö': 0x99, 'Ü': 0x9a, '£': 0x9c, '×': 0x9e, 'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5,
  'ª': 0xa6, 'º': 0xa7, '¿': 0xa8, '®': 0xa9, '¬': 0xaa, '½': 0xab, '¼': 0xac, '¡': 0xad, '«': 0xae, '»': 0xaf,
  'Á': 0xb5, 'Â': 0xb6, 'À': 0xb7, '©': 0xb8, 'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4, 'Í': 0xd6, 'Î': 0xd7, 'Ï': 0xd8,
  'Ì': 0xde, 'Ó': 0xe0, 'Ô': 0xe2, 'Ò': 0xe3, 'Ú': 0xe9, 'Û': 0xea, 'Ù': 0xeb, '°': 0xf8, '·': 0xfa, '±': 0xf1,
}
// Lo que no está en la tabla y tiene un equivalente simple.
const REEMPLAZOS: Record<string, string> = {
  '–': '-', '—': '-', '‒': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '…': '...', '→': '->', '•': '·',
  // 42c: la tarjeta de sellos del ticket.
  '●': '*', '○': 'o', '🎁': 'PREMIO',
  ' ': ' ', ' ': ' ',
}
const NUMERO_PAGINA: Record<PaginaCodigos, number> = { pc858: 19, pc850: 2 }

/** Texto a bytes de la página de códigos (lo desconocido sin acento, o "?"). */
export function codificarTexto(texto: string, pagina: PaginaCodigos): number[] {
  const res: number[] = []
  for (const ch0 of texto) {
    const ch = REEMPLAZOS[ch0] ?? ch0
    for (const c of ch) {
      const n = c.charCodeAt(0)
      if (n >= 0x20 && n < 0x7f) { res.push(n); continue }
      if (c === '€') { res.push(pagina === 'pc858' ? 0xd5 : 0x45); continue }
      const t = TABLA_850[c]
      if (t !== undefined) { res.push(t); continue }
      const base = c.normalize('NFD').replace(/[̀-ͯ]/g, '')
      res.push(base.length === 1 && base.charCodeAt(0) < 0x7f ? base.charCodeAt(0) : 0x3f)
    }
  }
  return res
}

// ── Armado de líneas (compartido con la vista previa) ───────────────────────

/** Corta un texto en renglones de `cols` (por palabras; una palabra larga se parte). */
export function partir(texto: string, cols: number): string[] {
  const renglones: string[] = []
  for (const parrafo of texto.split('\n')) {
    let actual = ''
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      let p = palabra
      while (p.length > cols) {
        if (actual) { renglones.push(actual); actual = '' }
        renglones.push(p.slice(0, cols)); p = p.slice(cols)
      }
      if (!actual) actual = p
      else if (actual.length + 1 + p.length <= cols) actual += ' ' + p
      else { renglones.push(actual); actual = p }
    }
    renglones.push(actual)
  }
  return renglones
}

/** "Producto ......... $ 1.000": el importe a la derecha; si no entra, el nombre sigue abajo. */
export function filaEnRenglones(izq: string, der: string, cols: number, sangria = false): string[] {
  const pre = sangria ? '  ' : ''
  const disponible = cols - der.length - 1
  const partes = partir(pre + izq, Math.max(8, disponible))
  const ultima = partes.pop() ?? ''
  if (ultima.length + 1 + der.length <= cols) return [...partes, ultima + ' '.repeat(cols - ultima.length - der.length) + der]
  return [...partes, ultima, ' '.repeat(Math.max(0, cols - der.length)) + der]
}

export const columnasDe = (ancho: Ancho, b: { grande?: boolean; chico?: boolean }) =>
  b.grande ? COLUMNAS[ancho] / 2 : b.chico ? Math.floor(PUNTOS[ancho] / 9) : COLUMNAS[ancho]

// ── Imágenes ────────────────────────────────────────────────────────────────

/** GS v 0 por tramos de hasta 255 filas (algunas impresoras no aceptan más de una vez). */
function bytesRaster(r: Raster): number[] {
  const bytesFila = Math.ceil(r.ancho / 8)
  const res: number[] = []
  for (let y0 = 0; y0 < r.alto; y0 += 255) {
    const filas = Math.min(255, r.alto - y0)
    res.push(0x1d, 0x76, 0x30, 0x00, bytesFila & 0xff, bytesFila >> 8, filas & 0xff, filas >> 8)
    for (let y = y0; y < y0 + filas; y++) {
      for (let bx = 0; bx < bytesFila; bx++) {
        let b = 0
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit
          if (x < r.ancho && r.puntos[y * r.ancho + x]) b |= 0x80 >> bit
        }
        res.push(b)
      }
    }
  }
  return res
}

/** Matriz del QR (con margen de 4 módulos) como raster de `lado` puntos aprox. */
export function qrComoRaster(datos: string, lado: number): Raster {
  const q = qrcode(0, 'M')
  q.addData(datos, 'Byte')
  q.make()
  const n = q.getModuleCount()
  const total = n + 8
  const escala = Math.max(1, Math.floor(lado / total))
  const ancho = total * escala
  const puntos = new Uint8Array(ancho * ancho)
  for (let y = 0; y < ancho; y++) for (let x = 0; x < ancho; x++) {
    const my = Math.floor(y / escala) - 4, mx = Math.floor(x / escala) - 4
    puntos[y * ancho + x] = my >= 0 && mx >= 0 && my < n && mx < n && q.isDark(my, mx) ? 1 : 0
  }
  return { ancho, alto: ancho, puntos }
}

/** Matriz del QR (sin margen) para dibujarla en HTML o PDF. */
export function matrizQr(datos: string): boolean[][] {
  const q = qrcode(0, 'M')
  q.addData(datos, 'Byte')
  q.make()
  const n = q.getModuleCount()
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => q.isDark(y, x)))
}

function bytesQrNativo(datos: string, lado: number): number[] {
  const n = matrizQr(datos).length
  const modulo = Math.max(1, Math.min(16, Math.floor(lado / (n + 8))))
  const d = [...new TextEncoder().encode(datos)]
  const largo = d.length + 3
  return [
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00, // modelo 2
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, modulo, // tamaño del módulo
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31, // corrección M
    0x1d, 0x28, 0x6b, largo & 0xff, largo >> 8, 0x31, 0x50, 0x30, ...d, // datos
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30, // imprimir
  ]
}

// ── Ticket completo ─────────────────────────────────────────────────────────

const ESC = 0x1b, GS = 0x1d, LF = 0x0a
const alinear = (a: Alineacion = 'izq') => [ESC, 0x61, a === 'izq' ? 0 : a === 'centro' ? 1 : 2]

export function aEscPos(bloques: Bloque[], op: OpcionesEscPos): Uint8Array {
  const out: number[] = [ESC, 0x40, ESC, 0x74, NUMERO_PAGINA[op.pagina]]
  const cols = COLUMNAS[op.ancho]
  const linea = (t: string) => out.push(...codificarTexto(t, op.pagina), LF)

  const escribir = (lista: Bloque[]) => {
    for (const b of lista) {
      switch (b.tipo) {
        case 'texto': {
          out.push(...alinear(b.alinear), ESC, 0x45, b.negrita ? 1 : 0, GS, 0x21, b.grande ? 0x11 : 0x00, ESC, 0x4d, b.chico ? 1 : 0)
          for (const r of partir(b.texto, columnasDe(op.ancho, b))) linea(r)
          out.push(ESC, 0x45, 0, GS, 0x21, 0, ESC, 0x4d, 0)
          break
        }
        case 'fila': {
          const c = b.grande ? cols / 2 : cols
          out.push(...alinear('izq'), ESC, 0x45, b.negrita ? 1 : 0, GS, 0x21, b.grande ? 0x11 : 0x00)
          for (const r of filaEnRenglones(b.izq, b.der, c, b.sangria)) linea(r)
          out.push(ESC, 0x45, 0, GS, 0x21, 0)
          break
        }
        case 'separador': out.push(...alinear('izq')); linea('-'.repeat(cols)); break
        case 'espacio': out.push(LF); break
        case 'barras': {
          // Code 128 subconjunto B ("{B"); módulo de 2 puntos, 60 de alto, sin texto debajo.
          const d = [...codificarTexto(b.datos, op.pagina)]
          const anchoModulo = code128(b.datos).length * 2 + 40 > PUNTOS[op.ancho] ? 1 : 2
          out.push(...alinear('centro'), GS, 0x68, 60, GS, 0x77, anchoModulo, GS, 0x48, 0,
            GS, 0x6b, 73, d.length + 2, 0x7b, 0x42, ...d, LF)
          break
        }
        case 'qr': {
          const lado = Math.min(PUNTOS[op.ancho], Math.round(b.mm * PUNTOS_POR_MM))
          out.push(...alinear('centro'))
          out.push(...(op.qrNativo ? bytesQrNativo(b.datos, lado) : bytesRaster(qrComoRaster(b.datos, lado))), LF)
          break
        }
        case 'imagen': out.push(...alinear('centro'), ...bytesRaster(b.raster), LF); break
        case 'recuadro': {
          out.push(...alinear('izq')); linea('='.repeat(cols))
          escribir(b.bloques)
          out.push(...alinear('izq')); linea('='.repeat(cols))
          break
        }
        case 'corte': out.push(ESC, 0x64, 4, GS, 0x56, 66, 0); break
      }
    }
  }
  escribir(bloques)
  if (op.cortar !== false && bloques[bloques.length - 1]?.tipo !== 'corte') out.push(ESC, 0x64, 4, GS, 0x56, 66, 0)
  if (op.cajon) out.push(...BYTES_CAJON)
  return new Uint8Array(out)
}

/** ESC p 0: pulso al pin 2 del conector del cajón (50 ms prendido, 500 ms apagado). */
export const BYTES_CAJON = [ESC, 0x70, 0x00, 25, 250]
export const bytesAbrirCajon = () => new Uint8Array([ESC, 0x40, ...BYTES_CAJON])
