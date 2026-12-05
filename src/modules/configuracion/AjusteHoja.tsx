import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlignHorizontalJustifyCenter, ArrowUpLeft, ArrowUpRight, Info } from 'lucide-react'
import { cn } from '../../lib/utils'
import { ESCALA_MAX, ESCALA_MIN, type TicketConfig } from '../../lib/ticket/config'
import { HOJAS, dibujarTicket } from '../../lib/ticket/hoja'
import type { Bloque } from '../../lib/ticket/escpos'
import { Boton } from '../../components/ui/kit'

// Configuración → Ticket con una hoja común (4.0.4): la hoja a escala con el ticket encima. El ticket
// se arrastra para ubicarlo y se agranda o achica desde la esquina (o con los números de abajo). La
// imagen es la misma que se imprime (lib/ticket/hoja.ts).

const PX_VISTA = 8 // puntos por mm de la imagen de la vista previa
const ANCHO_VISTA = 300 // px que mide la hoja en pantalla
const MARGEN_SEGURO = 5 // mm: casi ninguna impresora llega al borde de la hoja

const Ayuda = ({ children }: { children: ReactNode }) => (
  <div className="flex items-start gap-2 rounded-control bg-superficie px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

/** Un número (mm o %) que se guarda al salir del campo o con Enter. */
const Numero = ({ valor, onGuardar, etiqueta, unidad, disabled }: { valor: number; onGuardar: (n: number) => void; etiqueta: string; unidad: string; disabled?: boolean }) => {
  const [t, setT] = useState(String(valor))
  useEffect(() => setT(String(valor)), [valor])
  return (
    <label className="flex items-center justify-between gap-3 text-[13px] text-texto-2">{etiqueta}
      <span className="flex items-center gap-1.5">
        <input value={t} disabled={disabled} inputMode="decimal" aria-label={etiqueta}
          onChange={e => setT(e.target.value.replace(/[^\d,.]/g, '').slice(0, 5))}
          onBlur={() => { const n = Number(t.replace(',', '.')); if (Number.isFinite(n) && t !== '' && n !== valor) onGuardar(n); else setT(String(valor)) }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          className="h-8 w-16 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] text-texto outline-none focus:border-texto disabled:opacity-50" />
        <span className="w-5 font-mono text-[12px]">{unidad}</span>
      </span>
    </label>
  )
}

type Ubicacion = Pick<TicketConfig, 'escala' | 'posX' | 'posY'>

export const AjusteHoja = ({ bloques, config, cambiar, bloqueado }: {
  bloques: Bloque[]
  config: TicketConfig
  cambiar: (c: Partial<TicketConfig>) => void
  bloqueado: boolean
}) => {
  const hoja = HOJAS[config.hoja as keyof typeof HOJAS]
  const imagen = useMemo(() => {
    if (!bloques.length) return null
    const l = dibujarTicket(bloques, config.ancho, PX_VISTA)
    return { url: l.toDataURL('image/png'), ancho: l.width / PX_VISTA, alto: l.height / PX_VISTA }
  }, [bloques, config.ancho])

  // Mientras se arrastra, la ubicación va en `borrador`; al soltar se guarda.
  const [borrador, setBorrador] = useState<Ubicacion | null>(null)
  const u: Ubicacion = borrador ?? { escala: config.escala, posX: config.posX, posY: config.posY }
  const gesto = useRef<{ tipo: 'mover' | 'tamano'; x: number; y: number; desde: Ubicacion } | null>(null)

  if (!hoja) return null
  const s = ANCHO_VISTA / hoja.ancho // px de pantalla por mm
  const k = u.escala / 100
  const w = (imagen?.ancho ?? config.ancho) * k
  const h = (imagen?.alto ?? 100) * k
  const noEntraAncho = u.posX + w > hoja.ancho + 0.05
  const noEntraAlto = u.posY + h > hoja.alto + 0.05
  const fueraDelMargen = u.posX < MARGEN_SEGURO || u.posY < MARGEN_SEGURO || u.posX + w > hoja.ancho - MARGEN_SEGURO || u.posY + h > hoja.alto - MARGEN_SEGURO

  const redondo = (n: number) => Math.round(n * 2) / 2 // de a medio mm
  const ubicar = (c: Partial<Ubicacion>, guardar: boolean) => {
    const sig = { ...u, ...c }
    sig.escala = Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, Math.round(sig.escala)))
    const ww = (imagen?.ancho ?? config.ancho) * sig.escala / 100
    sig.posX = redondo(Math.min(Math.max(0, hoja.ancho - ww), Math.max(0, sig.posX)))
    sig.posY = redondo(Math.min(Math.max(0, hoja.alto - 10), Math.max(0, sig.posY)))
    if (guardar) { setBorrador(null); cambiar(sig) } else setBorrador(sig)
  }

  const empezar = (tipo: 'mover' | 'tamano') => (e: React.PointerEvent) => {
    if (bloqueado) return
    e.preventDefault(); e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    gesto.current = { tipo, x: e.clientX, y: e.clientY, desde: u }
  }
  const mover = (e: React.PointerEvent) => {
    const g = gesto.current
    if (!g) return
    const dx = (e.clientX - g.x) / s, dy = (e.clientY - g.y) / s
    if (g.tipo === 'mover') ubicar({ posX: g.desde.posX + dx, posY: g.desde.posY + dy }, false)
    else {
      const base = imagen?.ancho ?? config.ancho
      ubicar({ escala: ((base * g.desde.escala / 100 + dx) / base) * 100 }, false)
    }
  }
  const soltar = () => { if (gesto.current && borrador) ubicar(borrador, true); gesto.current = null }
  const conTeclas = (e: React.KeyboardEvent) => {
    const paso = e.shiftKey ? 10 : 1
    const d: Record<string, [number, number]> = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] }
    const m = d[e.key]
    if (!m || bloqueado) return
    e.preventDefault()
    ubicar({ posX: u.posX + m[0], posY: u.posY + m[1] }, true)
  }

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div className="font-mono text-[11px] tracking-[0.08em] text-texto-2">VISTA PREVIA · HOJA {hoja.nombre.toUpperCase()} · {hoja.ancho} × {hoja.alto} MM</div>

      <div className="relative overflow-hidden bg-superficie shadow-sm" style={{ width: ANCHO_VISTA, height: hoja.alto * s }}
        onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}>
        {/* El margen que casi ninguna impresora puede imprimir. */}
        <div aria-hidden="true" className="pointer-events-none absolute border border-dashed border-borde-fuerte"
          style={{ left: MARGEN_SEGURO * s, top: MARGEN_SEGURO * s, right: MARGEN_SEGURO * s, bottom: MARGEN_SEGURO * s }} />
        <div role="slider" tabIndex={bloqueado ? -1 : 0} aria-label="Ubicación del ticket en la hoja (flechas para mover)"
          aria-valuetext={`${u.posX} mm desde la izquierda, ${u.posY} mm desde arriba, ${u.escala} %`}
          onPointerDown={empezar('mover')} onKeyDown={conTeclas}
          className={cn('absolute touch-none outline outline-1 focus-visible:outline-2', bloqueado ? 'cursor-not-allowed' : 'cursor-move',
            noEntraAncho || noEntraAlto ? 'outline-error' : borrador ? 'outline-acento' : 'outline-borde-fuerte focus-visible:outline-acento')}
          style={{ left: u.posX * s, top: u.posY * s, width: w * s, height: h * s }}>
          {imagen && <img src={imagen.url} alt="" draggable={false} className="pointer-events-none h-full w-full select-none" />}
          {!bloqueado && (
            <span onPointerDown={empezar('tamano')} aria-hidden="true" title="Arrastrá para agrandar o achicar"
              className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-[3px] border-2 border-superficie bg-acento shadow-sm" />
          )}
        </div>
      </div>

      {(noEntraAncho || noEntraAlto) && (
        <span role="alert" className="text-center text-[12.5px] text-error">
          {noEntraAlto ? 'El ticket es más largo que la hoja: achicalo o subilo, si no se corta abajo.' : 'El ticket no entra a lo ancho: achicalo o movelo a la izquierda.'}
        </span>
      )}
      {!noEntraAncho && !noEntraAlto && fueraDelMargen && (
        <span className="text-center text-[12.5px] text-alerta">Está pegado al borde: la mayoría de las impresoras no imprimen en los primeros 5 mm (la línea punteada).</span>
      )}

      <div className="flex w-full flex-col gap-2.5">
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">
          <span className="flex items-center justify-between">Tamaño del ticket<span className="font-mono text-texto">{u.escala} %</span></span>
          <input type="range" min={ESCALA_MIN} max={ESCALA_MAX} step={5} value={u.escala} disabled={bloqueado} aria-label="Tamaño del ticket"
            onChange={e => ubicar({ escala: Number(e.target.value) }, false)} onPointerUp={() => borrador && ubicar(borrador, true)}
            onKeyUp={() => borrador && ubicar(borrador, true)} onBlur={() => borrador && ubicar(borrador, true)}
            className="w-full accent-acento" />
        </label>
        <Ayuda>100 % es el tamaño real del rollo de {config.ancho} mm. Agrandalo para que se lea mejor en la hoja o achicalo para que entre entero. También podés tirar de la esquina del ticket.</Ayuda>
        <Numero etiqueta="Desde la izquierda" unidad="mm" valor={u.posX} disabled={bloqueado} onGuardar={n => ubicar({ posX: n }, true)} />
        <Numero etiqueta="Desde arriba" unidad="mm" valor={u.posY} disabled={bloqueado} onGuardar={n => ubicar({ posY: n }, true)} />
        <Ayuda>Dónde empieza el ticket, medido desde el borde de la hoja. Arrastralo en la vista previa o movelo con las flechas del teclado (con Mayúscula, de a 10 mm).</Ayuda>
        <div className="flex flex-wrap gap-2">
          <Boton className="h-8 px-2.5 text-[12.5px]" disabled={bloqueado} onClick={() => ubicar({ posX: MARGEN_SEGURO * 2, posY: MARGEN_SEGURO * 2 }, true)}><ArrowUpLeft size={13} />Arriba a la izquierda</Boton>
          <Boton className="h-8 px-2.5 text-[12.5px]" disabled={bloqueado} onClick={() => ubicar({ posX: (hoja.ancho - w) / 2 }, true)}><AlignHorizontalJustifyCenter size={13} />Centrar</Boton>
          <Boton className="h-8 px-2.5 text-[12.5px]" disabled={bloqueado} onClick={() => ubicar({ posX: hoja.ancho - w - MARGEN_SEGURO * 2, posY: MARGEN_SEGURO * 2 }, true)}><ArrowUpRight size={13} />Arriba a la derecha</Boton>
        </div>
        <Ayuda>Atajos para ubicarlo rápido, dejando 1 cm de margen. Después imprimí una prueba y, si sale corrido, ajustá los milímetros.</Ayuda>
      </div>
    </div>
  )
}
