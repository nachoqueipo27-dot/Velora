import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { cn } from '../../../lib/utils'
import { useReporteCajaFinanzasStore } from '../../../store/reporteCajaFinanzasStore'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { BarraPeriodo, BarrasHorizontales, EncabezadoReporte, Paginador, usePeriodo } from '../comun'
import { CardMetrica } from '../../dashboard/components/CardMetrica'
import { PDFReporteCajaFinanzas } from '../../../lib/pdf/documentos/PDFReporteCajaFinanzas'
import { DollarSign, Receipt, Scale, ClipboardCheck, Lock, Clock, Percent } from 'lucide-react'
import { formatearPesos } from '../../../lib/dinero'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos


const PAGE = 10

const CajaFinanzas = () => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const {
    cargando, totalCobrado, totalGastos, balanceNeto, comisiones, otrosEgresos, devoluciones, saldoFavorUsado, cantidadCierres, gastosPorCategoria,
    cierres, totalCierres, gastos, totalGastosDetalle, cierreMes, avanceMes,
    cargarReporte, obtenerTodosLosCierres, obtenerTodosLosGastos,
  } = useReporteCajaFinanzasStore()

  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const [paginaCierres, setPaginaCierres] = useState(0)
  const [paginaGastos, setPaginaGastos] = useState(0)

  useEffect(() => {
    cargarReporte(desde, hasta, paginaCierres, paginaGastos)
  }, [desde, hasta, paginaCierres, paginaGastos, cargarReporte])

  // Al cambiar el período, vuelve a la primera página.
  useEffect(() => { setPaginaCierres(0); setPaginaGastos(0) }, [desde, hasta])

  const totalPaginasCierres = Math.max(1, Math.ceil(totalCierres / PAGE))
  const totalPaginasGastos = Math.max(1, Math.ceil(totalGastosDetalle / PAGE))

  const handleDescargar = async () => {
    const [cierresCompletos, gastosCompletos] = await Promise.all([
      obtenerTodosLosCierres(desde, hasta),
      obtenerTodosLosGastos(desde, hasta),
    ])
    const r = await descargar(
      <PDFReporteCajaFinanzas
        negocio={negocio}
        desde={desde} hasta={hasta}
        totalCobrado={totalCobrado} totalGastos={totalGastos} balanceNeto={balanceNeto} cantidadCierres={cantidadCierres}
        comisiones={comisiones} otrosEgresos={otrosEgresos}
        gastosPorCategoria={gastosPorCategoria}
        cierres={cierresCompletos}
        gastos={gastosCompletos}
        cierreMes={cierreMes}
        avanceMes={avanceMes}
        fecha={format(new Date(), 'dd/MM/yyyy HH:mm')}
      />,
      `Reporte-Caja-Finanzas-${desde}-a-${hasta}.pdf`,
    )
    return r
  }

  const sinDatos = totalCierres === 0 && totalGastosDetalle === 0 && totalCobrado === 0

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoReporte titulo="Caja y finanzas" descripcion="Cobros, gastos operativos y cierres de caja del período seleccionado." onPdf={handleDescargar} generando={generando} deshabilitado={sinDatos} />

      <BarraPeriodo periodo={periodo} />

      {/* Métricas */}
      <div className="grid grid-cols-5 gap-3">
        <CardMetrica titulo="Total cobrado" valor={totalCobrado} formato={money} icono={<DollarSign size={15} />}
          subtitulo={devoluciones || saldoFavorUsado
            ? [devoluciones ? `Neto de ${money(devoluciones)} devueltos` : '', saldoFavorUsado ? `Aparte: ${money(saldoFavorUsado)} con saldo a favor` : ''].filter(Boolean).join(' · ')
            : undefined} />
        <CardMetrica titulo="Comisiones de cobro" valor={comisiones} formato={money} subtitulo="Mercado Pago y tarjetas" icono={<Percent size={15} />} />
        <CardMetrica titulo="Gastos" valor={totalGastos + otrosEgresos} formato={money}
          subtitulo={otrosEgresos ? `${money(totalGastos)} de caja + ${money(otrosEgresos)} proveedores y otros` : 'Gastos de caja'} icono={<Receipt size={15} />} />
        <CardMetrica titulo="Resultado" valor={balanceNeto} formato={money} subtitulo="Cobrado − comisiones − gastos" color={balanceNeto >= 0 ? 'success' : 'error'} icono={<Scale size={15} />} />
        <CardMetrica titulo="Cierres de caja" valor={cantidadCierres} icono={<ClipboardCheck size={15} />} />
      </div>

      {/* Cierre de mes — dato oficial ya cerrado, separado de las métricas calculadas en tiempo real */}
      {cierreMes && (
        <div className="rounded-tarjeta border border-alerta/40 bg-alerta/[0.06] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Lock size={14} className="text-alerta" />
              <span className="text-[13px] font-semibold text-texto capitalize">
                Cierre de mes — {format(new Date(cierreMes.anio, cierreMes.mes - 1, 1), 'MMMM yyyy', { locale: es })}
              </span>
            </div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-alerta px-2 py-0.5 rounded-control border border-alerta/40">
              Oficial
            </span>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-texto-3">Ingresos</span>
              <span className="text-[13px] font-medium text-texto">{money(cierreMes.totalIngresos)}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-texto-3">Gastos</span>
              <span className="text-[13px] font-medium text-texto">{money(cierreMes.totalGastos)}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-texto-3">Margen operativo</span>
              <span className={cn('text-[13px] font-medium', cierreMes.margenOperativo >= 0 ? 'text-ok' : 'text-error')}>
                {money(cierreMes.margenOperativo)}
              </span>
            </div>
          </div>
          <span className="text-[11px] text-texto-3">Cerrado por {cierreMes.cerradoPor}</span>
        </div>
      )}

      {/* Mes en curso — avance parcial (mismos totales del reporte), todavía sin cerrar oficialmente */}
      {!cierreMes && avanceMes && (
        <div className="rounded-tarjeta border border-info/40 bg-info/[0.06] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock size={14} className="text-info" />
              <span className="text-[13px] font-semibold text-texto capitalize">
                Cierre de mes — {format(new Date(avanceMes.anio, avanceMes.mes - 1, 1), 'MMMM yyyy', { locale: es })}
              </span>
            </div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-info px-2 py-0.5 rounded-control border border-info/40">
              Mes en curso
            </span>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-texto-3">Ingresos</span>
              <span className="text-[13px] font-medium text-texto">{money(avanceMes.totalIngresos)}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-texto-3">Gastos</span>
              <span className="text-[13px] font-medium text-texto">{money(avanceMes.totalGastos)}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-texto-3">Margen operativo</span>
              <span className={cn('text-[13px] font-medium', avanceMes.margenOperativo >= 0 ? 'text-ok' : 'text-error')}>
                {money(avanceMes.margenOperativo)}
              </span>
            </div>
          </div>
          <span className="text-[11px] text-texto-3">Avance parcial hasta hoy — el mes todavía no se cerró</span>
        </div>
      )}

      {/* Gastos por categoría */}
      <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
        <div className="px-3 py-2 border-b border-borde">
          <span className="font-mono text-etiqueta uppercase text-texto-3">Gastos por categoría</span>
        </div>
        <div className="px-4 py-4">
          <BarrasHorizontales filas={gastosPorCategoria.map(g => ({ etiqueta: g.categoria, valor: g.monto }))} formato={money} />
        </div>
      </div>

      {/* Cierres de caja */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Cierres de caja</span>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Fecha</th>
              <th className="font-medium px-3 py-2.5 text-right">Cobrado</th>
              <th className="font-medium px-3 py-2.5 text-right">Gastos</th>
              <th className="font-medium px-3 py-2.5 text-right">Balance</th>
              <th className="font-medium px-3 py-2.5">Cerrado por</th>
            </tr></thead>
            <tbody>
              {!cargando && cierres.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-texto-3">Sin cierres en el período</td></tr>
              )}
              {cierres.map(c => (
                <tr key={c.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{format(new Date(c.fecha), 'dd/MM/yyyy')}</td>
                  <td className="px-3 py-2.5 text-right text-texto-2">{money(c.totalIngresos)}</td>
                  <td className="px-3 py-2.5 text-right text-texto-2">{money(c.totalGastos)}</td>
                  <td className={cn('px-3 py-2.5 text-right font-medium', c.saldoNeto >= 0 ? 'text-ok' : 'text-error')}>{money(c.saldoNeto)}</td>
                  <td className="px-3 py-2.5 text-texto-2">{c.cerradoPor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginador pagina={paginaCierres} total={totalPaginasCierres} onCambiar={setPaginaCierres} />
      </div>

      {/* Gastos operativos */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Gastos operativos</span>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Fecha</th>
              <th className="font-medium px-3 py-2.5">Categoría</th>
              <th className="font-medium px-3 py-2.5 text-right">Monto</th>
              <th className="font-medium px-3 py-2.5">Descripción</th>
            </tr></thead>
            <tbody>
              {!cargando && gastos.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-texto-3">Sin gastos en el período</td></tr>
              )}
              {gastos.map(g => (
                <tr key={g.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{format(new Date(g.fecha), 'dd/MM/yyyy')}</td>
                  <td className="px-3 py-2.5 text-texto-2">{g.categoria}</td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium">{money(g.monto)}</td>
                  <td className="px-3 py-2.5 text-texto-3 truncate max-w-[200px]">{g.descripcion ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginador pagina={paginaGastos} total={totalPaginasGastos} onCambiar={setPaginaGastos} />
      </div>
    </div>
  )
}

export default CajaFinanzas
