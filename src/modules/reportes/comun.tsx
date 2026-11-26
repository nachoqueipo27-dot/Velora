import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { format, startOfWeek, startOfMonth, endOfMonth, startOfYear, subMonths } from 'date-fns'
import { Check, ChevronDown, ChevronRight, Download } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { detalleDeVenta, type DetalleVenta } from '../../lib/fichaProducto'
import { ETIQUETA_FORMA } from '../../types/pos'
import { Boton, Segmentado } from '../../components/ui/kit'

// Piezas compartidas de Reportes (Reportes.dc.html): período, encabezado con "Exportar PDF",
// paginador, gráfico de barras en SVG (con los tokens) y la venta que se despliega.

export type RangoId = 'hoy' | 'semana' | 'mes' | 'mesAnterior' | 'anio' | 'doce'

export const RANGOS: { id: RangoId; label: string }[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'semana', label: 'Esta semana' },
  { id: 'mes', label: 'Este mes' },
  { id: 'mesAnterior', label: 'Mes anterior' },
  { id: 'anio', label: 'Este año' },
  { id: 'doce', label: 'Últimos 12 meses' },
]

const hoyStr = () => format(new Date(), 'yyyy-MM-dd')

export function calcularRango(id: RangoId): { desde: string; hasta: string } {
  const ahora = new Date()
  if (id === 'hoy') return { desde: hoyStr(), hasta: hoyStr() }
  if (id === 'semana') return { desde: format(startOfWeek(ahora, { weekStartsOn: 1 }), 'yyyy-MM-dd'), hasta: hoyStr() }
  if (id === 'mes') return { desde: format(startOfMonth(ahora), 'yyyy-MM-dd'), hasta: hoyStr() }
  if (id === 'anio') return { desde: format(startOfYear(ahora), 'yyyy-MM-dd'), hasta: hoyStr() }
  if (id === 'doce') return { desde: format(startOfMonth(subMonths(ahora, 11)), 'yyyy-MM-dd'), hasta: hoyStr() }
  const anterior = subMonths(ahora, 1)
  return { desde: format(startOfMonth(anterior), 'yyyy-MM-dd'), hasta: format(endOfMonth(anterior), 'yyyy-MM-dd') }
}

/** El período elegido se comparte entre el índice y los reportes (se elige una vez). */
interface PeriodoStore { rango: RangoId | null; desde: string; hasta: string; set: (p: { rango: RangoId | null; desde: string; hasta: string }) => void }
export const usePeriodoReportes = create<PeriodoStore>(set => ({ rango: 'mes', ...calcularRango('mes'), set: p => set(p) }))

export function usePeriodo() {
  const { rango, desde, hasta, set } = usePeriodoReportes()
  return {
    rango, desde, hasta,
    aplicar: (id: RangoId) => set({ rango: id, ...calcularRango(id) }),
    setDesde: (d: string) => set({ rango: null, desde: d, hasta }),
    setHasta: (h: string) => set({ rango: null, desde, hasta: h }),
  }
}
export type Periodo = ReturnType<typeof usePeriodo>

const fechaInput = 'h-[34px] rounded-control border border-borde-fuerte bg-superficie px-2.5 font-mono text-[12px] text-texto outline-none focus:border-texto'

/** Período: atajos y desde/hasta. */
export const BarraPeriodo = ({ periodo, nota }: { periodo: Periodo; nota?: string }) => (
  <div className="flex flex-wrap items-end gap-3">
    <Segmentado etiqueta="Período" chico valor={(periodo.rango ?? '') as RangoId} onCambiar={periodo.aplicar} opciones={RANGOS} />
    <div className="ml-auto flex items-end gap-2">
      <label className="flex flex-col gap-1 text-[11px] text-texto-3">Desde
        <input type="date" value={periodo.desde} onChange={e => periodo.setDesde(e.target.value)} className={fechaInput} />
      </label>
      <label className="flex flex-col gap-1 text-[11px] text-texto-3">Hasta
        <input type="date" value={periodo.hasta} onChange={e => periodo.setHasta(e.target.value)} className={fechaInput} />
      </label>
    </div>
    {nota && <p className="w-full text-[12px] text-texto-3">{nota}</p>}
  </div>
)

/** Título del reporte y "Exportar PDF". */
export const EncabezadoReporte = ({ titulo, descripcion, onPdf, generando, deshabilitado }: {
  titulo: string; descripcion: string; onPdf: () => Promise<unknown>; generando: boolean; deshabilitado?: boolean
}) => {
  const [ok, setOk] = useState(false)
  const pdf = async () => { const r = await onPdf(); if (r) { setOk(true); setTimeout(() => setOk(false), 2500) } }
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 px-1">
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{titulo}</h1>
        <p className="mt-1 text-seccion text-texto-2">{descripcion}</p>
      </div>
      <Boton principal onClick={() => void pdf()} disabled={generando || deshabilitado}>
        {ok ? <><Check size={15} />Descargado</> : <><Download size={15} />{generando ? 'Generando…' : 'Exportar PDF'}</>}
      </Boton>
    </header>
  )
}

export const Paginador = ({ pagina, total, onCambiar }: { pagina: number; total: number; onCambiar: (p: number) => void }) =>
  total <= 1 ? null : (
    <div className="mt-3 flex items-center justify-center gap-3">
      <Boton className="h-8 px-3" onClick={() => onCambiar(Math.max(0, pagina - 1))} disabled={pagina === 0}>Anterior</Boton>
      <span className="text-[12px] text-texto-3">Página {pagina + 1} de {total}</span>
      <Boton className="h-8 px-3" onClick={() => onCambiar(Math.min(total - 1, pagina + 1))} disabled={pagina >= total - 1}>Siguiente</Boton>
    </div>
  )

/** Título de sección dentro de un reporte. */
export const Seccion = ({ titulo, nota, children, className }: { titulo: string; nota?: string; children: React.ReactNode; className?: string }) => (
  <section className={cn('flex flex-col gap-3 rounded-panel border border-borde bg-superficie p-[18px]', className)}>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-[15px] font-semibold">{titulo}</h2>
      {nota && <span className="text-[12px] text-texto-2">{nota}</span>}
    </div>
    {children}
  </section>
)

export interface Barra { etiqueta: string; valor: number; destacada?: boolean; detalle?: string }

/**
 * Barras verticales en SVG con los tokens (como "Ventas por hora" de Inicio). La destacada va en
 * acento; cada barra tiene su tooltip.
 */
export const GraficoBarras = ({ barras, formato = (n: number) => formatearPesos(n, { sinCentavosSiCero: true }), alto = 200, etiquetaAria }: {
  barras: Barra[]; formato?: (n: number) => string; alto?: number; etiquetaAria: string
}) => {
  if (barras.length === 0) return <p className="py-8 text-center text-[13px] text-texto-3">Sin datos en el período.</p>
  const W = Math.max(320, barras.length * 56), H = alto, ABAJO = 22, ARRIBA = 18
  const max = Math.max(1, ...barras.map(b => b.valor))
  const ancho = W / barras.length
  const y = (v: number) => ARRIBA + (H - ABAJO - ARRIBA) * (1 - v / max)
  const corto = (n: number) => {
    const p = n / 100
    if (Math.abs(p) >= 1e6) return `${(p / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`
    if (Math.abs(p) >= 1e3) return `${(p / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 0 })} mil`
    return p.toLocaleString('es-AR', { maximumFractionDigits: 0 })
  }
  const esPesos = formato(100).includes('$')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: alto }} role="img" aria-label={etiquetaAria}>
      <line x1={0} x2={W} y1={H - ABAJO} y2={H - ABAJO} className="stroke-borde" strokeWidth={1} />
      {barras.map((b, i) => {
        const cx = i * ancho + ancho / 2
        const alto = Math.max(b.valor > 0 ? 3 : 0, H - ABAJO - y(b.valor))
        const bw = Math.min(40, ancho * 0.62)
        return (
          <g key={i}>
            <title>{`${b.etiqueta} · ${formato(b.valor)}${b.detalle ? ` · ${b.detalle}` : ''}`}</title>
            <rect x={i * ancho} y={0} width={ancho} height={H} fill="transparent" />
            <rect x={cx - bw / 2} width={bw} y={H - ABAJO - alto} height={alto} rx={5} className={b.destacada ? 'fill-acento' : 'fill-texto'} />
            {b.valor > 0 && <text x={cx} y={H - ABAJO - alto - 5} textAnchor="middle" className="fill-texto-2 text-[11px] tabular-nums">{esPesos ? corto(b.valor) : formato(b.valor)}</text>}
            <text x={cx} y={H - 6} textAnchor="middle" className="fill-texto-3 font-mono text-[11px] uppercase">{b.etiqueta}</text>
          </g>
        )
      })}
    </svg>
  )
}

/** Barras horizontales (categorías, formas de pago…). */
export const BarrasHorizontales = ({ filas, formato = formatearPesos }: { filas: { etiqueta: string; valor: number }[]; formato?: (n: number) => string }) => {
  const max = Math.max(1, ...filas.map(f => f.valor))
  if (filas.length === 0) return <p className="py-4 text-center text-[13px] text-texto-3">Sin datos en el período.</p>
  return (
    <div className="flex flex-col gap-2.5">
      {filas.map(f => (
        <div key={f.etiqueta} className="flex items-center gap-3 text-[13px]">
          <span className="w-36 shrink-0 truncate text-texto-2">{f.etiqueta}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-pastilla bg-superficie-suave"><div className="h-full rounded-pastilla bg-texto" style={{ width: `${(f.valor / max) * 100}%` }} /></div>
          <span className="w-28 shrink-0 text-right font-mono tabular-nums">{formato(f.valor)}</span>
        </div>
      ))}
    </div>
  )
}

/** Fila de venta que se despliega con lo vendido (regla general de las tablas de ventas). */
export const FilaVenta = ({ numero, columnas, children }: { numero: number; columnas: number; children: React.ReactNode }) => {
  const [abierta, setAbierta] = useState(false)
  const [detalle, setDetalle] = useState<DetalleVenta | null | undefined>(undefined)
  useEffect(() => { if (abierta && detalle === undefined) detalleDeVenta(numero).then(setDetalle).catch(() => setDetalle(null)) }, [abierta, detalle, numero])
  return (
    <>
      <tr onClick={() => setAbierta(a => !a)} aria-expanded={abierta} className="cursor-pointer border-b border-borde last:border-0 hover:bg-superficie-suave/60">
        <td className="w-8 py-2.5 pl-3 text-texto-3">{abierta ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
        {children}
      </tr>
      {abierta && (
        <tr className="border-b border-borde bg-fondo">
          <td colSpan={columnas + 1} className="px-6 py-3">
            {detalle === undefined ? <span className="text-[12px] text-texto-3">Cargando…</span> : !detalle ? <span className="text-[12px] text-texto-3">No se encontró la venta.</span> : (
              <div className="flex flex-col gap-1.5 text-[13px]">
                {detalle.items.map((it, i) => (
                  <div key={i} className="flex justify-between gap-3">
                    <span className="truncate text-texto-2"><span className="font-mono">{it.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })}×</span> {it.nombre}</span>
                    <span className="font-mono tabular-nums">{formatearPesos(it.subtotal)}</span>
                  </div>
                ))}
                <div className="flex justify-between gap-3 border-t border-borde pt-1.5 text-[12px] text-texto-2">
                  <span>{ETIQUETA_FORMA[detalle.formaPago] ?? detalle.formaPago}{detalle.empleado ? ` · ${detalle.empleado}` : ''}</span>
                  <span className="font-mono font-medium text-texto">{formatearPesos(detalle.total)}</span>
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}
