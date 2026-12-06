import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { useDashboardStore, type PeriodoSalud } from '../../../store/dashboardStore'
import { CardMetrica } from '../../dashboard/components/CardMetrica'
import { BarraProgreso } from '../../dashboard/components/BarraProgreso'
import { ComparativoTabla } from '../../dashboard/components/ComparativoTabla'
import { TrendingUp, TrendingDown, Wallet, CheckCircle2, XCircle, Receipt, Package, UserCheck, Star } from 'lucide-react'
import { formatearPesos } from '../../../lib/dinero'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos
const panel = 'rounded-tarjeta border border-borde bg-superficie p-4'
const fechaCampo = 'h-9 rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto'

const TABS: { id: PeriodoSalud; label: string }[] = [
  { id: 'mes_actual',    label: 'Mes actual' },
  { id: 'mes_anterior',  label: 'Mes anterior' },
  { id: 'personalizado', label: 'Personalizado' },
]

// Reportes → Estado de salud (45: antes era la segunda vista del Inicio). Ingresos, egresos y margen,
// las OT del período, los mejores y el comparativo con el período anterior. Solo con Finanzas.
const EstadoSalud = () => {
  const { salud, comparativo, loadingSalud, cargarEstadoSalud } = useDashboardStore()
  const [periodo, setPeriodo] = useState<PeriodoSalud>('mes_actual')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')

  useEffect(() => {
    if (periodo !== 'personalizado') cargarEstadoSalud(periodo)
  }, [periodo, cargarEstadoSalud])

  const calcularPersonalizado = () => {
    if (desde && hasta) cargarEstadoSalud('personalizado', desde, hasta)
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="px-1">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Estado de salud</h1>
        <p className="mt-1 text-[13px] text-texto-2">Ingresos, egresos y margen del período, las órdenes de trabajo y lo mejor del mes, comparado con el período anterior.</p>
      </header>
      {/* Selector de período */}
      <div className="flex flex-wrap items-end gap-3">
        <div role="tablist" aria-label="Período" className="flex gap-1 rounded-tarjeta bg-superficie-suave p-1">
          {TABS.map(t => (
            <button key={t.id} type="button" role="tab" aria-selected={periodo === t.id} onClick={() => setPeriodo(t.id)}
              className={cn('h-8 rounded-control px-3.5 text-[13px] transition-colors',
                periodo === t.id ? 'border border-borde-fuerte bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
              {t.label}
            </button>
          ))}
        </div>
        {periodo === 'personalizado' && (
          <div className="flex items-end gap-2">
            <label className="flex flex-col gap-1 text-[12px] text-texto-2">Desde
              <input type="date" value={desde} onChange={e => setDesde(e.target.value)} className={fechaCampo} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-texto-2">Hasta
              <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} className={fechaCampo} />
            </label>
            <button type="button" onClick={calcularPersonalizado} disabled={!desde || !hasta}
              className="h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-4 text-[13px] hover:bg-superficie-suave disabled:opacity-40">Calcular</button>
          </div>
        )}
        {salud && <span className="ml-auto font-mono text-etiqueta uppercase text-texto-3">{salud.periodo.label}</span>}
      </div>

      {loadingSalud || !salud ? (
        <div className="text-[13px] text-texto-3">Calculando indicadores…</div>
      ) : (
        <>
          {/* Sección 1 — Financieras */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <CardMetrica titulo="Ingresos" valor={salud.ingresos} formato={money} subtitulo="del período" color="success" icono={<TrendingUp size={15} />} />
            <CardMetrica titulo="Egresos" valor={salud.egresos} formato={money} subtitulo="del período" color="error" icono={<TrendingDown size={15} />} />
            <div className={cn(panel, 'flex flex-col gap-1')}>
              <div className="flex items-center justify-between">
                <span className="font-mono text-etiqueta uppercase text-texto-3">Margen operativo</span>
                <Wallet size={15} className="text-texto-3" />
              </div>
              <span className={cn('mt-1 font-mono text-[24px] font-semibold leading-tight tracking-[-0.02em] tabular-nums', salud.margenOperativo >= 0 ? 'text-ok' : 'text-error')}>
                {money(salud.margenOperativo)} <span className="text-[14px]">({salud.margenPorcentaje}%)</span>
              </span>
              <div className="mt-1.5">
                <BarraProgreso label="" valor={Math.max(0, salud.margenPorcentaje)} maximo={100} tono={salud.margenOperativo >= 0 ? 'ok' : 'error'} />
              </div>
            </div>
          </div>

          {/* Sección 2 — Operaciones */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className={cn(panel, 'flex flex-col gap-3')}>
              <span className="font-mono text-etiqueta uppercase text-texto-3">OTs del período</span>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="flex items-center gap-2"><CheckCircle2 size={15} className="text-ok" /><span className="text-[13px]">Completadas: <b className="font-mono">{salud.otsCompletadas}</b></span></div>
                <div className="flex items-center gap-2"><XCircle size={15} className="text-error" /><span className="text-[13px]">Canceladas: <b className="font-mono">{salud.otsCanceladas}</b> ({salud.tasaCancelacion}%)</span></div>
              </div>
              <BarraProgreso label="Tasa de cancelación" valor={salud.tasaCancelacion} maximo={100} tono="error"
                sufijo={<span className="text-[11px] text-texto-3">%</span>} />
            </div>
            <CardMetrica titulo="Ticket promedio" valor={salud.ticketPromedio} formato={money} subtitulo="por cobro" icono={<Receipt size={15} />} />
          </div>

          {/* Sección 3 — Top performers */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <TopCard icono={<Package size={15} />} titulo="Producto top"
              nombre={salud.productoMasVendido?.nombre ?? '—'} detalle={salud.productoMasVendido ? `${salud.productoMasVendido.unidades} unidades vendidas` : 'Sin ventas'} />
            <TopCard icono={<UserCheck size={15} />} titulo="Cliente más activo"
              nombre={salud.clienteMasActivo?.nombre ?? '—'} detalle={salud.clienteMasActivo ? `${salud.clienteMasActivo.ots} OTs` : 'Sin actividad'} />
            <TopCard icono={<Star size={15} />} titulo="Empleado destacado"
              nombre={salud.empleadoDestacado?.nombre ?? '—'} detalle={salud.empleadoDestacado ? `${salud.empleadoDestacado.ots} OTs cerradas` : 'Sin OTs cerradas'} />
          </div>

          {/* Sección 4 — Comparativo */}
          {comparativo && (
            <div>
              <h3 className="mb-2 px-1 font-mono text-etiqueta uppercase text-texto-3">
                Comparativo · {comparativo.actual.label} vs {comparativo.anterior.label}
              </h3>
              <ComparativoTabla periodoActual={comparativo.actual} periodoAnterior={comparativo.anterior} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

const TopCard = ({ icono, titulo, nombre, detalle }: { icono: React.ReactNode; titulo: string; nombre: string; detalle: string }) => (
  <div className={cn(panel, 'flex flex-col gap-1')}>
    <div className="flex items-center gap-1.5 text-texto-3">{icono}<span className="font-mono text-etiqueta uppercase">{titulo}</span></div>
    <span className="mt-1 truncate text-titulo font-semibold text-texto">{nombre}</span>
    <span className="text-[12px] text-texto-2">{detalle}</span>
  </div>
)

export default EstadoSalud
