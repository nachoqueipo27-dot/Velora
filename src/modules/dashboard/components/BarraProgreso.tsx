import { cn } from '../../../lib/utils'

export type TonoBarra = 'ok' | 'alerta' | 'error' | 'info' | 'texto'

const RELLENO: Record<TonoBarra, string> = {
  ok: 'bg-ok', alerta: 'bg-alerta', error: 'bg-error', info: 'bg-info', texto: 'bg-texto',
}

interface BarraProgresoProps {
  label: string
  valor: number
  maximo: number
  tono?: TonoBarra
  sufijo?: React.ReactNode
}

export const BarraProgreso = ({ label, valor, maximo, tono = 'info', sufijo }: BarraProgresoProps) => {
  const pct = maximo > 0 ? Math.min(100, Math.round((valor / maximo) * 100)) : 0
  return (
    <div className="flex flex-col gap-1.5">
      {(label || sufijo) && (
        <div className="flex items-center justify-between">
          <span className="truncate text-[13px] text-texto">{label}</span>
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-[12px] tabular-nums text-texto-3">{valor}</span>
            {sufijo}
          </div>
        </div>
      )}
      <div className="h-2 overflow-hidden rounded-full bg-superficie-suave">
        <div className={cn('h-full rounded-full transition-all duration-700', RELLENO[tono])} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
