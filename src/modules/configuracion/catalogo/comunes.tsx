import type { ReactNode } from 'react'
import { cn } from '../../../lib/utils'
import { aCentavos, formatearPesos } from '../../../lib/dinero'

// Piezas de Configuración → Catálogo online (51), con el estilo de los diseños CatalogoOnline y
// CatalogoMayorista (iguales a las de Reservas online).

export const Interruptor = ({ activo, onCambiar, etiqueta, disabled }: { activo: boolean; onCambiar: (v: boolean) => void; etiqueta: string; disabled?: boolean }) => (
  <button type="button" role="switch" aria-checked={activo} aria-label={etiqueta} disabled={disabled} onClick={() => onCambiar(!activo)}
    className={cn('relative h-[26px] w-11 shrink-0 rounded-pastilla transition-colors disabled:opacity-50', activo ? 'bg-acento' : 'bg-borde-fuerte')}>
    <span className={cn('absolute top-[3px] h-5 w-5 rounded-pastilla bg-superficie shadow transition-all', activo ? 'left-[21px]' : 'left-[3px]')} />
  </button>
)

export const Tarjeta = ({ titulo, extra, children, ayuda, className }: { titulo: string; extra?: ReactNode; children: ReactNode; ayuda?: string; className?: string }) => (
  <div className={cn('flex min-w-0 flex-col rounded-[18px] border border-borde bg-superficie p-[22px]', className)}>
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <b className="text-[16px]">{titulo}</b>
      {extra}
    </div>
    {ayuda && <span className="mb-2 text-[12.5px] text-texto-2">{ayuda}</span>}
    {children}
  </div>
)

/** Una fila con título, línea de ayuda y el control a la derecha (y algo debajo, opcional). */
export const Fila = ({ titulo, ayuda, children, debajo, primera }: { titulo: string; ayuda: string; children?: ReactNode; debajo?: ReactNode; primera?: boolean }) => (
  <div className={cn('flex flex-col gap-2.5 py-3.5', !primera && 'border-t border-borde')}>
    <div className="flex items-center justify-between gap-4">
      <span className="flex min-w-0 flex-col gap-[3px]">
        <b className="text-[14px] font-semibold">{titulo}</b>
        <span className="text-[13px] text-texto-2">{ayuda}</span>
      </span>
      {children}
    </div>
    {debajo}
  </div>
)

/** Opción con punto (una de varias), con su ejemplo debajo del nombre. */
export const Opcion = ({ activo, nombre, ejemplo, onClick, disabled }: { activo: boolean; nombre: string; ejemplo: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" aria-pressed={activo} onClick={onClick} disabled={disabled}
    className={cn('flex min-h-12 w-full items-center gap-2.5 rounded-[12px] bg-superficie px-3 py-1.5 text-left text-texto disabled:opacity-50',
      activo ? 'border-[1.5px] border-acento' : 'border border-borde')}>
    <span className={cn('h-[18px] w-[18px] shrink-0 rounded-pastilla', activo ? 'border-[5px] border-acento' : 'border-2 border-borde-fuerte')} />
    <span className="flex min-w-0 flex-col gap-0.5">
      <b className="text-[13.5px] font-semibold">{nombre}</b>
      <span className="text-[12.5px] text-texto-2">{ejemplo}</span>
    </span>
  </button>
)

/** Pastilla para elegir (negra si está elegida). */
export const Chip = ({ activo, children, onClick, disabled }: { activo: boolean; children: ReactNode; onClick: () => void; disabled?: boolean }) => (
  <button type="button" aria-pressed={activo} onClick={onClick} disabled={disabled}
    className={cn('min-h-9 rounded-pastilla border px-3 text-[12.5px] font-semibold disabled:opacity-50',
      activo ? 'border-texto bg-texto text-superficie' : 'border-borde-fuerte bg-superficie text-texto')}>
    {children}
  </button>
)

/** Segmentado de tres o más opciones (Cómo te piden). */
export function Segmentos<T extends string>({ opciones, valor, onCambiar }: { opciones: [T, string][]; valor: T; onCambiar: (v: T) => void }) {
  return (
    <div className="flex gap-1 rounded-[12px] bg-superficie-suave p-1">
      {opciones.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={v === valor} onClick={() => onCambiar(v)}
          className={cn('min-h-10 flex-1 rounded-[9px] px-1.5 text-[13px] font-semibold', v === valor ? 'bg-superficie text-texto shadow' : 'text-texto-2')}>
          {t}
        </button>
      ))}
    </div>
  )
}

/** Título chico de un bloque ("Entrega", "Pago"). */
export const Subtitulo = ({ children }: { children: ReactNode }) => (
  <span className="mt-3 font-mono text-etiqueta uppercase text-texto-3">{children}</span>
)

/** Pesos en un input ("2.500") → centavos; vacío → null. */
export const pesosACentavos = (t: string): number | null => (t.trim() ? Math.max(0, aCentavos(t)) : null)
/** Centavos → "2.500" para un input (sin el signo). */
export const centavosAPesos = (c: number | null | undefined) => (c == null ? '' : formatearPesos(c, { sinCentavosSiCero: true }).replace('$ ', ''))

/** 20123456789 → "20-12345678-9". */
export const cuitConGuiones = (c: string) => { const d = c.replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : c }
