// Geometría del logo de Velora (docs/marca/velora-icono.svg, viewBox 100 × 100). Una sola fuente para
// la pantalla (Logo.tsx, con máscara) y los impresos (PDF: sin máscara, la V ya cortada en tramos).
// Logo de diciembre 2026 (docs/marca/velora-logo-original.jpg): la V más alta y ancha, partida en
// seis barras por cinco cortes (tres anchos y dos finos), sobre el cuadrado con esquinas más cerradas.

/** Radio de las esquinas del cuadrado terracota. */
export const RADIO_CUADRO = 12

/** La V completa. */
export const V_PATH = 'M15.5 16H33l17 51.4L67 16h17.5L60.35 84h-20.7z'
const V_PUNTOS: [number, number][] = [[15.5, 16], [33, 16], [50, 67.4], [67, 16], [84.5, 16], [60.35, 84], [39.65, 84]]

/** Los cortes de las barras: [x, ancho]. */
export const BARRAS: [number, number][] = [[24.3, 4.1], [37.65, 2], [47.95, 4.1], [60.35, 2], [72.6, 4.1]]

/** Recorta un polígono a la franja vertical x ∈ [x0, x1] (Sutherland–Hodgman, dos bordes). */
function recortar(puntos: [number, number][], x0: number, x1: number): [number, number][] {
  const borde = (pts: [number, number][], dentro: (x: number) => boolean, xb: number) => {
    const out: [number, number][] = []
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length]
      const cruza = () => { const t = (xb - p[0]) / (q[0] - p[0]); out.push([xb, p[1] + t * (q[1] - p[1])]) }
      if (dentro(p[0])) { out.push(p); if (!dentro(q[0])) cruza() }
      else if (dentro(q[0])) cruza()
    })
    return out
  }
  return borde(borde(puntos, x => x >= x0, x0), x => x <= x1, x1)
}

/** La V con los cortes, como paths sueltos (uno por tramo entre cortes). Para donde no hay máscaras. */
export const V_TRAMOS: string[] = (() => {
  const bordes = V_PUNTOS.map(([x]) => x)
  const xs = [Math.min(...bordes), ...BARRAS.flatMap(([x, w]) => [x, x + w]), Math.max(...bordes)]
  const tramos: string[] = []
  for (let i = 0; i < xs.length; i += 2) {
    const pts = recortar(V_PUNTOS, xs[i], xs[i + 1])
    if (pts.length >= 3) tramos.push('M' + pts.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join('L') + 'Z')
  }
  return tramos
})()
