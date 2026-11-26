import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { MIN_DIAS_CON_VENTAS, type Clima, type Pronostico } from '../../lib/finanzas/pronostico'

// Pronóstico de caja · próximos 90 días (Finanzas.dc.html): seis tarjetas "tipo clima" con el
// saldo proyectado al cierre de cada quincena, y arriba el central con la franja optimista /
// pesimista. Al tocar una tarjeta, "Por qué este número" muestra lo que suma y resta.

const ETIQUETA_CLIMA: Record<Clima, string> = { despejado: 'Despejado', nublado: 'Nublado', tormenta: 'Tormenta' }

/** Íconos del diseño, dibujados en SVG (colores de los tokens por clase). */
export const IconoClima = ({ clima }: { clima: Clima }) => {
  const comun = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', strokeWidth: 1.8, strokeLinecap: 'round' as const, role: 'img', 'aria-label': ETIQUETA_CLIMA[clima] }
  if (clima === 'despejado') return (
    <svg {...comun} className="stroke-alerta"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
  )
  if (clima === 'nublado') return (
    <svg {...comun} className="stroke-texto-2"><path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z" /></svg>
  )
  return (
    <svg {...comun} className="stroke-error"><path d="M7 16h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9a3.5 3.5 0 0 0 1 7z" /><path d="M12 16l-2 4h3l-2 3" /></svg>
  )
}

/** Central con la franja (una sola serie: sin leyenda; cada punto tiene su tooltip). */
const Franja = ({ p }: { p: Pronostico }) => {
  const q = p.quincenas
  const W = 600, H = 84, PX = W / q.length / 2, PY = 8
  const valores = q.flatMap(x => [x.optimista, x.pesimista, x.saldo]).concat(0)
  const min = Math.min(...valores), max = Math.max(...valores)
  const y = (v: number) => PY + (H - 2 * PY) * (1 - (v - min) / (max - min || 1))
  const x = (i: number) => PX + i * (W - 2 * PX) / Math.max(1, q.length - 1)
  const banda = q.map((v, i) => `${x(i)},${y(v.optimista)}`).concat([...q].reverse().map((v, i) => `${x(q.length - 1 - i)},${y(v.pesimista)}`)).join(' ')
  const linea = q.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v.saldo)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-3 h-[84px] w-full" role="img"
      aria-label="Saldo proyectado de cada quincena, con el rango optimista y pesimista">
      {min < 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="stroke-error/40" strokeDasharray="4 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      <polygon points={banda} className="fill-acento-suave" />
      <path d={linea} fill="none" className="stroke-texto" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {q.map((v, i) => (
        <g key={v.etiqueta}>
          <title>{`${v.etiqueta}: ${formatearPesos(v.saldo, { sinCentavosSiCero: true })} (entre ${formatearPesos(v.pesimista, { sinCentavosSiCero: true })} y ${formatearPesos(v.optimista, { sinCentavosSiCero: true })})`}</title>
          <circle cx={x(i)} cy={y(v.saldo)} r={12} fill="transparent" />
          <circle cx={x(i)} cy={y(v.saldo)} r={4} className={cn('stroke-superficie', v.saldo < 0 ? 'fill-error' : 'fill-texto')} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  )
}

export const PronosticoCaja = ({ p, elegida, onElegir }: { p: Pronostico | null; elegida: number | null; onElegir: (i: number) => void }) => (
  <section className="rounded-panel border border-borde bg-superficie px-5 py-[18px]">
    <div className="flex flex-wrap items-baseline justify-between gap-3">
      <h2 className="m-0 text-[15px] font-semibold">Pronóstico de caja · próximos 90 días</h2>
      <span className="text-[12px] text-texto-2">Saldo proyectado al cierre de cada quincena</span>
    </div>
    {!p ? <p className="mt-3 text-texto-3">Calculando…</p> : !p.suficiente ? (
      <p className="mt-3 text-texto-2">
        Todavía no hay suficientes datos para pronosticar. Hacen falta al menos {MIN_DIAS_CON_VENTAS} días con ventas en las
        últimas 8 semanas{p.diasConVentas > 0 ? ` (hay ${p.diasConVentas})` : ''}.
      </p>
    ) : (
      <>
        <Franja p={p} />
        <div className="mt-2 grid grid-cols-3 gap-2 lg:grid-cols-6">
          {p.quincenas.map((w, i) => (
            <button key={w.etiqueta} type="button" onClick={() => onElegir(i)} aria-pressed={elegida === i}
              className={cn('flex flex-col gap-2 rounded-tarjeta border px-2.5 py-3 text-left transition-colors',
                w.clima === 'tormenta' ? 'border-error/30 bg-error/5' : 'border-borde bg-superficie',
                elegida === i ? 'outline outline-2 outline-texto' : 'hover:border-borde-fuerte')}>
              <span className="font-mono text-[11px] text-texto-3">{w.etiqueta}</span>
              <IconoClima clima={w.clima} />
              <span className="text-[14px] font-semibold tabular-nums">{formatearPesos(w.saldo, { sinCentavosSiCero: true })}</span>
              <span className="text-[11px] leading-snug text-texto-2">{w.nota}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-texto-3">
          La franja va de un escenario con 15% menos de ventas a uno con 15% más. Despejado: alcanza para más de un mes de gastos
          ({formatearPesos(p.egresoMensual, { sinCentavosSiCero: true })}); nublado: alcanza para menos; tormenta: el saldo da negativo.
        </p>
      </>
    )}
  </section>
)
