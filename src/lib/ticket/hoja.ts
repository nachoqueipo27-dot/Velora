import { invoke } from '@tauri-apps/api/core'
import { code128 } from '../barras'
import { COLUMNAS, PUNTOS, columnasDe, filaEnRenglones, matrizQr, partir, type Ancho, type Bloque } from './escpos'

// El ticket en una hoja común (4.0.4): A4, carta, oficio o A5 con cualquier impresora. El ticket se
// dibuja como imagen (los mismos bloques y renglones que la térmica y el PDF: columnas de 1,5 mm con
// letra de ancho fijo), se agranda o achica y va donde se eligió en la hoja. La misma imagen se ve en
// la vista previa de Configuración → Ticket, así lo que se ve es lo que sale.

export type TipoHoja = 'rollo' | 'a4' | 'carta' | 'oficio' | 'a5'

/** Medidas en mm y el código de papel de Windows (DMPAPER). */
export const HOJAS: Record<Exclude<TipoHoja, 'rollo'>, { nombre: string; ancho: number; alto: number; papel: number }> = {
  a4: { nombre: 'A4', ancho: 210, alto: 297, papel: 9 },
  carta: { nombre: 'Carta', ancho: 216, alto: 279, papel: 1 },
  oficio: { nombre: 'Oficio', ancho: 216, alto: 356, papel: 5 },
  a5: { nombre: 'A5 (media hoja)', ancho: 148, alto: 210, papel: 11 },
}

/** Puntos por mm de la imagen que se imprime (≈ 305 ppp: el texto sale nítido). */
export const PX_IMPRESION = 12

const COL_MM = 1.5

/** Recorre los bloques: con `ctx` los dibuja; sin `ctx` solo mide. Devuelve dónde termina (mm). */
function recorrer(ctx: CanvasRenderingContext2D | null, bloques: Bloque[], ancho: Ancho, y0: number, px: number): number {
  const impreso = COLUMNAS[ancho] * COL_MM
  const izq = (ancho - impreso) / 2
  let y = y0
  const linea = (x1: number, x2: number, yy: number, grosor: number, guion: number[]) => {
    if (!ctx) return
    ctx.save(); ctx.lineWidth = grosor * px; ctx.setLineDash(guion.map(g => g * px)); ctx.beginPath()
    ctx.moveTo(x1 * px, yy * px); ctx.lineTo(x2 * px, yy * px); ctx.stroke(); ctx.restore()
  }
  const renglones = (lineas: string[], cols: number, opciones: { negrita?: boolean; gris?: boolean; alinear?: string }) => {
    const cw = impreso / cols
    const fuente = cw / 0.6 // Courier: cada letra mide 0,6 de la altura
    const alto = fuente * 1.4
    for (const l of lineas) {
      if (ctx) {
        ctx.font = `${opciones.negrita ? 'bold ' : ''}${fuente * px}px "Courier New", Courier, monospace`
        ctx.fillStyle = opciones.gris ? '#555' : '#000'
        const w = l.length * cw
        const x = opciones.alinear === 'centro' ? izq + (impreso - w) / 2 : opciones.alinear === 'der' ? izq + impreso - w : izq
        ctx.fillText(l, x * px, (y + alto * 0.78) * px)
      }
      y += alto
    }
  }
  for (const b of bloques) {
    switch (b.tipo) {
      case 'texto': renglones(partir(b.texto, columnasDe(ancho, b)), columnasDe(ancho, b), b); break
      case 'fila': {
        const cols = b.grande ? COLUMNAS[ancho] / 2 : COLUMNAS[ancho]
        renglones(filaEnRenglones(b.izq, b.der, cols, b.sangria), cols, b); break
      }
      case 'separador': linea(izq, izq + impreso, y + 2, 0.25, [1, 0.8]); y += 4; break
      case 'espacio': y += 2; break
      case 'barras': {
        const m = code128(b.datos)
        const modulo = (m.length * 2 + 40 > PUNTOS[ancho] ? 1 : 2) / 8 // mm por módulo, como en la térmica
        const x0 = izq + (impreso - m.length * modulo) / 2
        if (ctx) { ctx.fillStyle = '#000'; [...m].forEach((c, i) => { if (c === '1') ctx.fillRect((x0 + i * modulo) * px, (y + 1) * px, Math.ceil(modulo * px), 7.5 * px) }) }
        y += 10; break
      }
      case 'qr': {
        const q = matrizQr(b.datos)
        const n = q.length + 8
        const mod = b.mm / n
        const x0 = izq + (impreso - b.mm) / 2
        if (ctx) { ctx.fillStyle = '#000'; q.forEach((fila, r) => fila.forEach((on, c) => { if (on) ctx.fillRect((x0 + (c + 4) * mod) * px, (y + 1 + (r + 4) * mod) * px, Math.ceil(mod * px), Math.ceil(mod * px)) })) }
        y += b.mm + 3; break
      }
      case 'imagen': {
        const r = b.raster
        const x0 = izq + (impreso - r.ancho / 8) / 2
        if (ctx) {
          ctx.fillStyle = '#000'
          const d = Math.ceil(px / 8)
          for (let fy = 0; fy < r.alto; fy++) for (let fx = 0; fx < r.ancho; fx++) {
            if (r.puntos[fy * r.ancho + fx]) ctx.fillRect((x0 + fx / 8) * px, (y + 1 + fy / 8) * px, d, d)
          }
        }
        y += r.alto / 8 + 2; break
      }
      case 'recuadro': {
        const inicio = y + 1
        const fin = recorrer(ctx, b.bloques, ancho, inicio + 1.5, px) + 1.5
        if (ctx) { ctx.save(); ctx.lineWidth = 0.3 * px; ctx.setLineDash([1 * px, 0.8 * px]); ctx.strokeRect((izq - 1.5) * px, inicio * px, (impreso + 3) * px, (fin - inicio) * px); ctx.restore() }
        y = fin + 1; break
      }
      case 'corte': linea(0, ancho, y + 3, 0.3, [0.4, 0.8]); y += 6; break
    }
  }
  return y
}

/** El ticket como imagen, al ancho del rollo elegido (58 u 80 mm), con `px` puntos por mm. */
export function dibujarTicket(bloques: Bloque[], ancho: Ancho, px = PX_IMPRESION): HTMLCanvasElement {
  const altoMm = recorrer(null, bloques, ancho, 4, px) + 6
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.round(ancho * px)
  lienzo.height = Math.round(altoMm * px)
  const ctx = lienzo.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, lienzo.width, lienzo.height)
  recorrer(ctx, bloques, ancho, 4, px)
  return lienzo
}

/** La imagen en 1 bit para Windows: 1 = negro, 8 puntos por byte, cada fila completa a 4 bytes. */
export function aBits(lienzo: HTMLCanvasElement): Uint8Array {
  const { width: w, height: h } = lienzo
  const datos = lienzo.getContext('2d')!.getImageData(0, 0, w, h).data
  const fila = Math.ceil(w / 32) * 4
  const bits = new Uint8Array(fila * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    if (datos[i] * 0.3 + datos[i + 1] * 0.59 + datos[i + 2] * 0.11 < 170) bits[y * fila + (x >> 3)] |= 0x80 >> (x & 7)
  }
  return bits
}

/** Dónde y de qué tamaño va el ticket en la hoja (mm). */
export function cajaEnHoja(lienzo: HTMLCanvasElement, cfg: { escala: number; posX: number; posY: number }, px = PX_IMPRESION) {
  const k = cfg.escala / 100
  return { x: cfg.posX, y: cfg.posY, ancho: (lienzo.width / px) * k, alto: (lienzo.height / px) * k }
}

/** Imprime el ticket en la hoja con la impresora elegida (sin la ventana de impresión). */
export async function imprimirEnHoja(bloques: Bloque[], cfg: { impresora: string; ancho: Ancho; hoja: Exclude<TipoHoja, 'rollo'>; escala: number; posX: number; posY: number }): Promise<void> {
  const lienzo = dibujarTicket(bloques, cfg.ancho)
  const c = cajaEnHoja(lienzo, cfg)
  await invoke('imprimir_hoja', {
    impresora: cfg.impresora, papel: HOJAS[cfg.hoja].papel, xMm: c.x, yMm: c.y, anchoMm: c.ancho, altoMm: c.alto,
    anchoPx: lienzo.width, altoPx: lienzo.height, bits: Array.from(aBits(lienzo)),
  })
}
