import { formatearPesos } from '../../../lib/dinero'
import { cn } from '../../../lib/utils'
import { nombreDelDia, type VentasPorHora } from '../../../lib/inicio'

// Ventas por hora (Inicio.dc.html): barras de hoy y, con 2 semanas o más de datos, la línea del
// promedio del mismo día de la semana. Una sola serie de barras: la leyenda nombra las dos marcas.
// Cada hora tiene su tooltip (title) con los dos valores.

const pesos = (n: number) => formatearPesos(n, { sinCentavosSiCero: true })

export const GraficoVentasHora = ({ d }: { d: VentasPorHora }) => {
  const W = 640, H = 180, ABAJO = 20, ARRIBA = 8
  const n = d.horas.length
  const max = Math.max(1, ...d.hoy, ...(d.promedio ?? []))
  const ancho = W / n
  const y = (v: number) => ARRIBA + (H - ABAJO - ARRIBA) * (1 - v / max)
  const x = (i: number) => i * ancho + ancho / 2
  const linea = d.promedio?.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ')
  const hayVentas = d.hoy.some(v => v > 0)

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[180px] w-full" role="img"
        aria-label={`Ventas por hora de hoy${d.promedio ? ' y el promedio del mismo día de la semana' : ''}`}>
        <line x1={0} x2={W} y1={H - ABAJO} y2={H - ABAJO} className="stroke-borde" strokeWidth={1} />
        {d.horas.map((h, i) => {
          const v = d.hoy[i]
          const futura = h > d.horaActual
          const alto = Math.max(v > 0 ? 3 : 0, H - ABAJO - y(v))
          return (
            <g key={h}>
              <title>{`${h} h · hoy ${pesos(v)}${d.promedio ? ` · promedio ${pesos(d.promedio[i])}` : ''}`}</title>
              <rect x={i * ancho} y={0} width={ancho} height={H} fill="transparent" />
              <rect x={x(i) - Math.min(14, ancho * 0.32)} width={Math.min(28, ancho * 0.64)} y={H - ABAJO - alto} height={alto} rx={4}
                className={cn(futura ? 'fill-borde-fuerte' : 'fill-texto')} />
              <text x={x(i)} y={H - 5} textAnchor="middle" className="fill-texto-3 font-mono text-[11px]">{h}</text>
            </g>
          )
        })}
        {linea && <path d={linea} fill="none" className="stroke-acento" strokeWidth={2} strokeLinejoin="round" />}
        {d.promedio?.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3} className="fill-acento stroke-superficie" strokeWidth={1.5} />)}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-texto-2">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-texto" />Hoy</span>
        {d.promedio
          ? <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-acento" />Promedio de los {nombreDelDia().replace(/o$/, 'os')} ({d.semanas} semanas)</span>
          : <span className="text-texto-3">Con 2 semanas de ventas aparece el promedio del mismo día</span>}
        {!hayVentas && <span className="text-texto-3">Todavía no hay ventas hoy</span>}
      </div>
    </div>
  )
}
