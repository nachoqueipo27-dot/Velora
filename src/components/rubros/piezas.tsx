import type { CSSProperties } from 'react'
import { cn } from '../../lib/utils'
import { tokens } from '../../lib/tokens'
import { FAMILIAS, moduloPorId, rubroPorId, rubrosDeFamilia, type FamiliaId, type ModuloId, type RubroId } from '../../lib/rubros'

// Piezas de los rubros (59): el ícono con el color de su familia, la grilla de los 12 rubros y las
// pastillas de los módulos. Las usan el primer uso, el aviso de la novedad y Configuración.

const violeta = tokens.agenda.colores.find(c => c.id === 'violeta')!
const COLOR_FAMILIA: Record<FamiliaId, { className?: string; style?: CSSProperties }> = {
  ali: { className: 'bg-alerta-suave text-alerta' },
  gas: { className: 'bg-acento-suave text-acento-texto' },
  com: { className: 'bg-info/10 text-info' },
  ser: { style: { background: violeta.fondo, color: violeta.texto } },
  tal: { className: 'bg-superficie-suave text-texto-2' },
}

export const Trazo = ({ d, tamano = 18, className, style }: { d: string; tamano?: number; className?: string; style?: CSSProperties }) => (
  <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" className={cn('shrink-0', className)} style={style}><path d={d} /></svg>
)

/** El cuadrito del rubro, con el color de su familia. */
export const IconoRubro = ({ rubro, className, tamano = 20 }: { rubro: RubroId; className?: string; tamano?: number }) => {
  const r = rubroPorId(rubro), color = COLOR_FAMILIA[r.familia]
  return (
    <span className={cn('flex shrink-0 items-center justify-center', color.className, className)} style={color.style}><Trazo d={r.icono} tamano={tamano} /></span>
  )
}

/** Un módulo como pastilla: "+ Fidelización" si se suma. */
export const PastillaModulo = ({ id, tono, conIcono }: { id: ModuloId; tono: 'acento' | 'neutro' | 'blanco'; conIcono?: boolean }) => {
  const m = moduloPorId(id)
  return (
    <span className={cn('flex min-h-8 items-center gap-1.5 rounded-pastilla border px-3 text-[13px]',
      tono === 'acento' ? 'border-acento/30 bg-acento/5' : tono === 'neutro' ? 'border-borde bg-superficie-suave' : 'border-borde bg-superficie')}>
      {conIcono ? <Trazo d={m.icono} tamano={14} className={tono === 'acento' ? 'text-acento-texto' : ''} /> : tono === 'acento' && '+'}
      {conIcono ? m.corto : m.nombre}
      {!m.disponible && <span className="text-[11.5px] text-texto-3">· próximamente</span>}
    </span>
  )
}

const ANCHO: Record<number, string> = { 1: 'sm:col-span-1 grid-cols-1', 2: 'sm:col-span-2 sm:grid-cols-2', 3: 'sm:col-span-3 sm:grid-cols-3' }

/** Los 12 rubros por familia, cada familia con su título. `tarjeta` dibuja cada uno. */
export const PorFamilia = ({ tarjeta, separacion }: { tarjeta: (id: RubroId) => React.ReactNode; separacion: string }) => (
  <div className={cn('grid grid-cols-1 sm:grid-cols-3', separacion)}>
    {FAMILIAS.map(f => {
      const rubros = rubrosDeFamilia(f.id)
      const [span, cols] = ANCHO[rubros.length].split(' ')
      return (
        <div key={f.id} role="group" aria-label={f.titulo} className={cn('flex min-w-0 flex-col gap-2', span)}>
          <div className="px-0.5 font-mono text-etiqueta uppercase text-texto-3">{f.titulo}</div>
          <div className={cn('grid flex-1 grid-cols-1 gap-2.5', cols)}>{rubros.map(r => tarjeta(r.id))}</div>
        </div>
      )
    })}
  </div>
)

/** La grilla compacta, para elegir uno (cambiar el rubro y el aviso de la novedad). */
export const ElegirRubro = ({ valor, onElegir, nota, sacar = [] }: { valor: RubroId | null; onElegir: (id: RubroId) => void; nota?: Partial<Record<RubroId, string>>; /** Los que no se pueden elegir. */ sacar?: RubroId[] }) => (
  <PorFamilia separacion="gap-x-2.5 gap-y-3.5" tarjeta={id => {
    const on = id === valor
    return (
      <button key={id} type="button" aria-pressed={on} disabled={sacar.includes(id)} onClick={() => onElegir(id)}
        className={cn('flex min-h-12 items-center gap-2.5 rounded-[12px] px-3 py-1.5 text-left text-[13.5px] disabled:cursor-not-allowed disabled:opacity-50',
          on ? 'border-2 border-acento bg-acento/5 font-semibold' : 'border border-borde bg-superficie hover:border-borde-fuerte')}>
        <IconoRubro rubro={id} tamano={16} className="h-7 w-7 rounded-[8px]" />
        <span className="min-w-0 flex-1">{rubroPorId(id).nombre}</span>
        {nota?.[id] && <span className="shrink-0 whitespace-nowrap text-[11px] font-normal text-texto-2">{nota[id]}</span>}
      </button>
    )
  }} />
)
