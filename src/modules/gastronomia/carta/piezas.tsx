import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../../lib/utils'
import { aPesos, formatearPesos } from '../../../lib/dinero'
import { pesosACentavos, centavosAPesos } from '../../configuracion/catalogo/comunes'

// Piezas del editor de la carta (61), con las medidas de docs/diseno/CartaEditor.dc.html.

export const pesos = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
/** Para buscar sin importar mayúsculas ni tildes. */
export const simple = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

/** Campo de texto del editor. */
export const entrada = 'h-[42px] w-full min-w-0 rounded-control border border-borde-fuerte bg-superficie px-3 text-[14px] text-texto outline-none focus:border-texto disabled:opacity-60'
export const rotulo = 'flex min-w-0 flex-col gap-1 text-[12px] text-texto-3'

/** El interruptor del editor (verde = prendido). */
export const Llave = ({ activo, onCambiar, etiqueta, disabled, titulo }: { activo: boolean; onCambiar: (v: boolean) => void; etiqueta: string; disabled?: boolean; titulo?: string }) => (
  <button type="button" role="switch" aria-checked={activo} aria-label={etiqueta} title={titulo} disabled={disabled} onClick={() => onCambiar(!activo)}
    className={cn('relative h-6 w-10 shrink-0 rounded-pastilla transition-colors disabled:cursor-not-allowed disabled:opacity-50', activo ? 'bg-ok' : 'bg-borde-fuerte')}>
    <span className={cn('absolute top-[3px] h-[18px] w-[18px] rounded-pastilla bg-superficie transition-all', activo ? 'left-[19px]' : 'left-[3px]')} />
  </button>
)

/** Chip chico de estado ("En la carta", "Agotado hoy"). */
export const Marca = ({ tono, children }: { tono: 'ok' | 'neutro' | 'error' | 'acento' | 'alerta'; children: ReactNode }) => (
  <span className={cn('whitespace-nowrap rounded-pastilla px-2 py-[3px] text-[11px] font-semibold',
    tono === 'ok' ? 'bg-ok-suave text-ok' : tono === 'error' ? 'bg-error/10 text-error' : tono === 'acento' ? 'bg-acento-suave text-acento-texto'
      : tono === 'alerta' ? 'bg-alerta-suave text-alerta' : 'bg-superficie-suave text-texto-2')}>{children}</span>
)

/** Botón chico con borde ("Quitar de este plato"). */
export const BotonChico = ({ className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className={cn('min-h-8 rounded-[8px] border border-borde-fuerte bg-superficie px-2.5 text-[12px] font-semibold text-texto hover:bg-superficie-suave disabled:cursor-not-allowed disabled:opacity-50', className)} />
)

/** Pesos mientras se escriben: al salir queda con los puntos de miles. `valor` y onCambiar, en centavos. */
export const CampoPesos = ({ valor, onCambiar, etiqueta, signo = '$', alto = 'h-[42px]', disabled, title }: {
  valor: number; onCambiar: (centavos: number) => void; etiqueta: string; signo?: string; alto?: string; disabled?: boolean; title?: string
}) => {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <span title={title} className={cn('flex min-w-0 items-center gap-1.5 rounded-control border border-borde-fuerte bg-superficie px-3 focus-within:border-texto', alto, disabled && 'opacity-60')}>
      <span className="font-mono text-[14px] font-semibold text-texto-3">{signo}</span>
      <input type="text" inputMode="decimal" aria-label={etiqueta} placeholder="0" disabled={disabled} value={texto ?? (valor ? centavosAPesos(valor) : '')}
        onFocus={() => setTexto(valor ? String(aPesos(valor)).replace('.', ',') : '')}
        onBlur={() => setTexto(null)}
        onChange={e => { const t = e.target.value.replace(/[^\d.,]/g, ''); setTexto(t); onCambiar(pesosACentavos(t) ?? 0) }}
        className="w-full min-w-0 flex-1 border-0 bg-transparent font-mono text-[15px] font-semibold text-texto outline-none" />
    </span>
  )
}

/**
 * Arrastrar para ordenar, con el mouse: el arrastre del navegador no anda dentro de la ventana de Velora
 * (Tauri se lo queda para los archivos). Lo que no arrastra (botones, interruptores) lleva `data-fijo`; la
 * caja que se desliza, `data-orden-caja`. Con el teclado: Alt + flechas sobre la fila.
 */
export function useOrdenar(grupo: string, ids: number[], activo: boolean, onOrden: (ids: number[]) => void) {
  const [drag, setDrag] = useState<{ id: number; sobre: number | null } | null>(null)
  const datos = useRef({ ids, onOrden })
  datos.current = { ids, onOrden }
  const soltar = useRef<(() => void) | null>(null)
  useEffect(() => () => soltar.current?.(), [])
  const marca = `data-orden-${grupo}`

  const mover = useCallback((id: number, a: number) => {
    const l = datos.current.ids
    const de = l.indexOf(id)
    if (de < 0 || a < 0 || a >= l.length || a === de) return
    const r = [...l]
    r.splice(de, 1); r.splice(a, 0, id)
    datos.current.onOrden(r)
  }, [])

  const fila = (id: number) => ({
    [marca]: id,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (!activo || e.button !== 0 || (e.target as HTMLElement).closest('[data-fijo]')) return
      const x0 = e.clientX, y0 = e.clientY
      const caja = e.currentTarget.closest<HTMLElement>('[data-orden-caja]')
      let sobre: number | null = null, moviendo = false
      const mueve = (ev: PointerEvent) => {
        if (!moviendo && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 7) return
        if (!moviendo) { moviendo = true; document.body.style.cursor = 'grabbing'; window.getSelection()?.removeAllRanges() }
        // Cerca del borde, la lista se corre sola.
        const r = caja?.getBoundingClientRect()
        if (caja && r) { if (ev.clientY < r.top + 36) caja.scrollTop -= 14; else if (ev.clientY > r.bottom - 36) caja.scrollTop += 14 }
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>(`[${marca}]`)
        sobre = el ? Number(el.getAttribute(marca)) : null
        setDrag({ id, sobre: sobre === id ? null : sobre })
      }
      const terminar = (soltado: boolean) => {
        window.removeEventListener('pointermove', mueve)
        window.removeEventListener('pointerup', sube)
        window.removeEventListener('pointercancel', cancela)
        soltar.current = null
        if (!moviendo) return
        document.body.style.cursor = ''
        setDrag(null)
        // El clic que sigue a soltar no abre el plato.
        const tapar = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault() }
        window.addEventListener('click', tapar, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', tapar, true), 0)
        if (soltado && sobre != null && sobre !== id) mover(id, datos.current.ids.indexOf(sobre))
      }
      const sube = () => terminar(true)
      const cancela = () => terminar(false)
      soltar.current = cancela
      window.addEventListener('pointermove', mueve)
      window.addEventListener('pointerup', sube)
      window.addEventListener('pointercancel', cancela)
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (!activo || !e.altKey) return
      const paso = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0
      if (!paso) return
      e.preventDefault(); e.stopPropagation()
      mover(id, datos.current.ids.indexOf(id) + paso)
    },
  })
  return { fila, arrastrando: drag?.id ?? null, sobre: drag?.sobre ?? null }
}
