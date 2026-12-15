import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { lugarDe, textoDeLugar, type MesaPlano, type SalonPlano } from '../../../lib/gastronomia/plano'

// El plano de un salón para mirar (54: ventana QR de las mesas; 55: El salón): dibujado igual que en
// el editor (PlanoSalon.tsx), pero sin poder mover nada. Cada mesa es un botón con el color de su
// estado (tokens.salon.estados). 58 (El salón): con `reloj`, la mesa muestra el cronómetro de su
// ronda más atrasada, con el color de su límite (tokens.cronometro).

export type EstadoMesa = 'libre' | 'abierta' | 'cuenta' | 'llama' | 'pagada' | 'limpiar'
export const NOMBRE_ESTADO: Record<EstadoMesa, string> = {
  libre: 'Libre', abierta: 'Abierta', cuenta: 'Pidió la cuenta', llama: 'Llama al mozo', pagada: 'Pagada online', limpiar: 'Por limpiar',
}
export const LEYENDA_ESTADO: Record<EstadoMesa, string> = {
  libre: 'Libre · solo ver la carta', abierta: 'Abierta · se puede pedir', cuenta: 'Pidió la cuenta', llama: 'Llama al mozo',
  pagada: 'Pagada online · falta la venta', limpiar: 'Por limpiar',
}

export const PlanoVista = ({ salon, mesas, estado, sub, reloj, elegida, onElegir }: {
  salon: SalonPlano
  mesas: MesaPlano[]
  estado: (m: MesaPlano) => EstadoMesa
  /** 55: el texto de abajo del número ("4 · Juan", "Pidió la cuenta"…); sin esto, las personas. */
  sub?: (m: MesaPlano) => string
  /** 58: el reloj de la mesa ("07:12" y su nivel: 0 verde, 1 amarillo, 2 rojo), o null. */
  reloj?: (m: MesaPlano) => { texto: string; nivel: 0 | 1 | 2 } | null
  elegida: string | null
  onElegir: (uid: string) => void
}) => {
  const caja = useRef<HTMLDivElement>(null)
  const [px, setPx] = useState(8)
  useLayoutEffect(() => {
    const el = caja.current
    if (!el) return
    const medir = () => setPx(Math.max(4, Math.min(14, el.clientWidth / salon.ancho)))
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [salon.ancho])
  const lugar = (q: { x: number; y: number; w: number; h: number }): CSSProperties => ({ left: q.x * px, top: q.y * px, width: q.w * px, height: q.h * px })

  return (
    <div ref={caja} className="relative w-full select-none overflow-hidden rounded-[14px] bg-fondo"
      style={{ height: salon.alto * px, backgroundImage: `radial-gradient(${tokens.salon.puntos} 1px, transparent 1px)`, backgroundSize: `${px * 2}px ${px * 2}px` }}>
      {salon.lugares.map(l => {
        const c = tokens.salon.lugares[l.tipo] ?? tokens.salon.lugares.cocina
        const vertical = l.h > l.w * 1.6 && l.w < 9
        return (
          <div key={l.id} aria-hidden="true" className="absolute flex items-center justify-center rounded-[10px] border-2"
            style={{ ...lugar(l), background: c.fondo, color: c.texto, borderColor: c.borde, borderStyle: c.punteado ? 'dashed' : 'solid' }}>
            <b className={cn('text-center font-semibold uppercase leading-tight tracking-[0.06em]', vertical ? '-rotate-90 whitespace-nowrap' : 'px-1.5')}
              style={{ fontSize: Math.max(8, Math.min(12, px * 1.2)) }}>{textoDeLugar(l) || lugarDe(l.tipo).nombre}</b>
          </div>
        )
      })}
      {mesas.map(m => {
        const e = estado(m)
        const c = tokens.salon.estados[e]
        const sel = m.uid === elegida
        const r = reloj?.(m) ?? null
        const rc = r ? tokens.cronometro[r.nivel] : null
        return (
          <button key={m.uid} type="button" onClick={() => onElegir(m.uid)} aria-pressed={sel} aria-label={`Mesa ${m.numero}, ${NOMBRE_ESTADO[e]}${r ? `, ronda más atrasada ${r.texto}` : ''}`}
            className={cn('absolute flex flex-col items-center justify-center gap-0.5 border-2 p-0 transition-transform', e === 'llama' && 'animate-llama',
              m.forma === 'redonda' || m.forma === 'banqueta' ? 'rounded-pastilla' : 'rounded-[14px]', sel && 'z-[2] scale-105 ring-4 ring-texto ring-offset-2 ring-offset-fondo')}
            style={{ ...lugar(m), background: c.fondo, borderColor: c.borde, color: c.texto }}>
            <b className="font-mono font-bold leading-none" style={{ fontSize: Math.max(9, Math.min(20, px * (m.forma === 'banqueta' ? 1.4 : 2))) }}>{m.numero}</b>
            {r && rc && m.h * px >= 34
              ? <span className="rounded-[6px] px-1.5 py-px font-mono text-[11.5px] font-bold" style={{ background: rc.fondo, color: rc.texto }}>{r.texto}</span>
              : m.forma !== 'banqueta' && m.h * px >= 44 && <span className="max-w-full truncate px-1 text-[10.5px] font-semibold opacity-80">{sub ? sub(m) : `${m.personas}p`}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Las referencias de colores de abajo del plano. */
export const LeyendaEstados = ({ estados = ['libre', 'abierta', 'cuenta', 'llama'] }: { estados?: EstadoMesa[] }) => (
  <div className="flex flex-wrap gap-4 text-[12.5px] text-texto-2">
    {estados.map(e => (
      <span key={e} className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2 w-2 rounded-pastilla" style={{ background: tokens.salon.estados[e].punto }} />{LEYENDA_ESTADO[e]}
      </span>
    ))}
  </div>
)
