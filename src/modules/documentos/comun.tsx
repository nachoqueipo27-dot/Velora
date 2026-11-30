import { useEffect, useRef, useState, type ReactElement } from 'react'
import { cn } from '../../lib/utils'
import { urlDe } from '../../lib/documentos/generar'
import type { ClaseDoc, Tono } from '../../lib/documentos/emitidos'

// Piezas comunes de Documentos (Documentos.dc.html).

export const SIGLA: Record<ClaseDoc, [string, string]> = {
  factura: ['FC', 'bg-info/10 text-info'], nc: ['NC', 'bg-error/10 text-error'], presupuesto: ['PR', 'bg-alerta-suave text-alerta'],
  ot: ['OT', 'bg-superficie-suave text-texto-2'], remito: ['RM', 'bg-ok-suave text-ok'], recibo: ['RC', 'bg-acento-suave text-acento-texto'],
  otros: ['CO', 'bg-acento-suave text-acento'], ticket: ['TK', 'bg-superficie-suave text-texto-2'],
}
export const CHIP: Record<Tono, string> = {
  ok: 'bg-ok-suave text-ok', info: 'bg-info/10 text-info', alerta: 'bg-alerta-suave text-alerta', error: 'bg-error/10 text-error', neutro: 'bg-superficie-suave text-texto-2',
}

export const Sigla = ({ clase, grande }: { clase: ClaseDoc; grande?: boolean }) => (
  <span className={cn('flex shrink-0 items-center justify-center rounded-[9px] text-[11px] font-bold', grande ? 'h-10 w-10 rounded-[12px] text-[12px]' : 'h-8 w-8', SIGLA[clase][1])}>{SIGLA[clase][0]}</span>
)

export const Chip = ({ tono, children }: { tono: Tono; children: React.ReactNode }) => (
  <span className={cn('whitespace-nowrap rounded-pastilla px-2.5 py-[3px] text-[12px] font-medium', CHIP[tono])}>{children}</span>
)

export const fechaHora = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Los últimos 12 meses ('2026-11'), del más nuevo al más viejo. */
export function ultimosMeses(n = 12): { id: string; label: string }[] {
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
  const hoy = new Date()
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1)
    return { id: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: `${MESES[d.getMonth()]} ${d.getFullYear()}` }
  })
}
export const rangoMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number)
  const fin = new Date(a, m, 0).getDate()
  return { desde: `${mes}-01`, hasta: `${mes}-${String(fin).padStart(2, '0')}` }
}

/**
 * La vista previa con el generador real: el PDF en un visor. `armar` se vuelve a llamar cuando
 * cambia `clave` (con una espera corta, para la vista en vivo del Diseño).
 */
export const VistaPDF = ({ armar, clave, espera = 0, className, titulo = 'Vista previa del documento' }: {
  armar: () => Promise<ReactElement | null>; clave: string; espera?: number; className?: string; titulo?: string
}) => {
  const [url, setUrl] = useState<string | null>(null)
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'vacio' | 'error'>('cargando')
  const actual = useRef<string | null>(null)
  useEffect(() => {
    let vivo = true
    setEstado(e => (e === 'listo' ? 'listo' : 'cargando'))
    const t = setTimeout(() => {
      void armar().then(async el => {
        if (!vivo) return
        if (!el) { setEstado('vacio'); return }
        const u = await urlDe(el)
        if (!vivo) { URL.revokeObjectURL(u); return }
        if (actual.current) URL.revokeObjectURL(actual.current)
        actual.current = u
        setUrl(u)
        setEstado('listo')
      }).catch(e => { console.error('vista previa', e); if (vivo) setEstado('error') })
    }, espera)
    return () => { vivo = false; clearTimeout(t) }
  }, [clave]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (actual.current) URL.revokeObjectURL(actual.current) }, [])
  return (
    <div className={cn('flex min-h-[520px] w-full items-center justify-center overflow-hidden rounded-panel bg-borde', className)}>
      {estado === 'listo' && url
        ? <iframe title={titulo} src={`${url}#toolbar=0&navpanes=0&view=FitH`} className="h-full min-h-[520px] w-full border-0 bg-superficie" />
        : <span className="text-[13px] text-texto-2">{estado === 'cargando' ? 'Armando la vista previa…' : estado === 'vacio' ? 'Este documento no tiene vista previa.' : 'No se pudo armar la vista previa.'}</span>}
    </div>
  )
}
