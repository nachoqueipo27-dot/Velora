import { code128 } from '../../lib/barras'
import { cn } from '../../lib/utils'
import { COLUMNAS, PUNTOS, columnasDe, filaEnRenglones, matrizQr, partir, type Ancho, type Bloque } from '../../lib/ticket/escpos'

// Vista previa del ticket a escala real (Ticket.dc.html): los mismos bloques y los mismos cortes
// de renglón que la impresora (escpos.ts). 1 punto de la impresora = 1/8 mm; el área impresa es
// de 72 mm (80) o 48 mm (58) y cada columna mide 1,5 mm.

const MM_COL = 1.5

const Barras = ({ datos, ancho }: { datos: string; ancho: Ancho }) => {
  const modulos = code128(datos)
  const anchoModulo = modulos.length * 2 + 40 > PUNTOS[ancho] ? 1 : 2
  const mm = (modulos.length * anchoModulo) / 8
  return (
    <svg width={`${mm}mm`} height="7.5mm" viewBox={`0 0 ${modulos.length} 10`} preserveAspectRatio="none" aria-label={`Código ${datos}`} className="mx-auto my-1 block" shapeRendering="crispEdges">
      {[...modulos].map((m, i) => (m === '1' ? <rect key={i} x={i} y={0} width={1} height={10} className="fill-texto" /> : null))}
    </svg>
  )
}

const Qr = ({ datos, mm }: { datos: string; mm: number }) => {
  const m = matrizQr(datos)
  const n = m.length + 8
  return (
    <svg width={`${mm}mm`} height={`${mm}mm`} viewBox={`0 0 ${n} ${n}`} aria-label="QR" className="mx-auto my-1 block" shapeRendering="crispEdges">
      {m.flatMap((fila, y) => fila.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x + 4} y={y + 4} width={1} height={1} className="fill-texto" /> : null)))}
    </svg>
  )
}

const alin = (a?: string) => (a === 'centro' ? 'text-center' : a === 'der' ? 'text-right' : 'text-left')

function Bloques({ bloques, ancho }: { bloques: Bloque[]; ancho: Ancho }) {
  return (
    <>
      {bloques.map((b, i) => {
        switch (b.tipo) {
          case 'texto':
            return (
              <div key={i} className={cn('whitespace-pre', alin(b.alinear), b.negrita && 'font-semibold', b.gris && 'text-texto-2')}
                style={b.grande ? { fontSize: '5mm', lineHeight: 1.25 } : b.chico ? { fontSize: `${(PUNTOS[ancho] / 8 / Math.floor(PUNTOS[ancho] / 9)) / 0.6}mm` } : undefined}>
                {partir(b.texto, columnasDe(ancho, b)).join('\n')}
              </div>
            )
          case 'fila': {
            const cols = b.grande ? COLUMNAS[ancho] / 2 : COLUMNAS[ancho]
            return (
              <div key={i} className={cn('whitespace-pre', b.negrita && 'font-semibold')} style={b.grande ? { fontSize: '5mm', lineHeight: 1.25 } : undefined}>
                {filaEnRenglones(b.izq, b.der, cols, b.sangria).join('\n')}
              </div>
            )
          }
          case 'separador': return <div key={i} className="my-[1.5mm] border-t border-dashed border-texto-3" />
          case 'espacio': return <div key={i} style={{ height: '2mm' }} />
          case 'barras': return <Barras key={i} datos={b.datos} ancho={ancho} />
          case 'qr': return <Qr key={i} datos={b.datos} mm={b.mm} />
          case 'imagen':
            return b.url
              ? <img key={i} src={b.url} alt="Logo" className="mx-auto my-1 block grayscale" style={{ width: `${b.raster.ancho / 8}mm`, height: `${b.raster.alto / 8}mm`, objectFit: 'contain' }} />
              : null
          case 'recuadro': return <div key={i} className="my-1 border border-dashed border-texto p-[1.5mm]"><Bloques bloques={b.bloques} ancho={ancho} /></div>
          case 'corte': return <div key={i} className="-mx-[4mm] my-[3mm] border-t-2 border-dotted border-texto-3" aria-label="Corte" />
        }
      })}
    </>
  )
}

/** El papel del ticket, a escala real. */
export const VistaTicket = ({ bloques, ancho }: { bloques: Bloque[]; ancho: Ancho }) => {
  const impreso = COLUMNAS[ancho] * MM_COL
  return (
    <div className="bg-superficie font-mono text-texto shadow-sm"
      style={{ width: `${ancho}mm`, padding: `4mm ${(ancho - impreso) / 2}mm 6mm`, fontSize: `${MM_COL / 0.6}mm`, lineHeight: 1.45 }}>
      <Bloques bloques={bloques} ancho={ancho} />
    </div>
  )
}
