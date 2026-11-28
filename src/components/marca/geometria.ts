// Geometría del logo de Velora (docs/marca/velora-icono.svg, viewBox 100 × 100). Una sola fuente para
// la pantalla (Logo.tsx, con máscara) y los impresos (PDF: sin máscara, la V ya cortada en tramos).

/** La V completa. */
export const V_PATH = 'M17 22h17l16 42 16-42h17L59 80H41z'
const V_PUNTOS: [number, number][] = [[17, 22], [34, 22], [50, 64], [66, 22], [83, 22], [59, 80], [41, 80]]

/** Los cortes de las barras: [x, ancho]. */
export const BARRAS: [number, number][] = [[27.5, 3], [38, 2], [46, 3.5], [56, 2], [65, 3]]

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
  const xs = [17, ...BARRAS.flatMap(([x, w]) => [x, x + w]), 83]
  const tramos: string[] = []
  for (let i = 0; i < xs.length; i += 2) {
    const pts = recortar(V_PUNTOS, xs[i], xs[i + 1])
    if (pts.length >= 3) tramos.push('M' + pts.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join('L') + 'Z')
  }
  return tramos
})()
