import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { useReporteRRHHStore } from '../../../store/reporteRRHHStore'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { BarraPeriodo, EncabezadoReporte, Paginador, usePeriodo } from '../comun'
import { CardMetrica } from '../../dashboard/components/CardMetrica'
import { TIPOS_AUSENCIA } from '../../../types/empleados'
import { PDFReporteRRHH } from '../../../lib/pdf/documentos/PDFReporteRRHH'
import { Clock, Timer, CalendarX } from 'lucide-react'
import { ComisionesProfesionales } from './Comisiones'

const LABEL_AUSENCIA = Object.fromEntries(TIPOS_AUSENCIA.map(t => [t.value, t.label]))

const horas = (n: number) => `${n.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`
const minutos = (m: number) => {
  const h = Math.floor(m / 60)
  const r = Math.round(m % 60)
  return h > 0 ? `${h}h ${r}m` : `${r}m`
}


const PAGE = 10

const RecursosHumanos = () => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const {
    cargando, totalHorasTrabajadas, rankingHoras, horasPorLocal,
    totalMinutosExtra, extrasPorTipo, rankingExtras,
    totalAusencias, ausenciasPorTipo, ausencias, fichajes, totalFichajes,
    cargarReporte, obtenerTodosLosFichajes,
  } = useReporteRRHHStore()

  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const [pagina, setPagina] = useState(0)

  useEffect(() => { cargarReporte(desde, hasta, pagina) }, [desde, hasta, pagina, cargarReporte])

  // Al cambiar el período, vuelve a la primera página.
  useEffect(() => { setPagina(0) }, [desde, hasta])

  const totalPaginas = Math.max(1, Math.ceil(totalFichajes / PAGE))

  const handleDescargar = async () => {
    const fichajesCompletos = await obtenerTodosLosFichajes(desde, hasta)
    const r = await descargar(
      <PDFReporteRRHH
        negocio={negocio}
        desde={desde} hasta={hasta}
        totalHorasTrabajadas={totalHorasTrabajadas}
        rankingHoras={rankingHoras}
        totalMinutosExtra={totalMinutosExtra}
        extrasPorTipo={extrasPorTipo}
        rankingExtras={rankingExtras}
        totalAusencias={totalAusencias}
        ausenciasPorTipo={ausenciasPorTipo}
        ausencias={ausencias}
        fichajes={fichajesCompletos}
        fecha={format(new Date(), 'dd/MM/yyyy HH:mm')}
      />,
      `Reporte-Recursos-Humanos-${desde}-a-${hasta}.pdf`,
    )
    return r
  }

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoReporte titulo="Recursos humanos" descripcion="Horas trabajadas, horas extra y ausencias del período seleccionado." onPdf={handleDescargar} generando={generando} />

      <BarraPeriodo periodo={periodo} />

      {/* 39b: comisiones de los profesionales de la agenda (solo si hubo). */}
      <ComisionesProfesionales desde={desde} hasta={hasta} />

      {/* Horas trabajadas */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Horas trabajadas</span>
        <div className="mb-3">
          <CardMetrica titulo="Total del período" valor={totalHorasTrabajadas} formato={horas}
            subtitulo="suma de todos los empleados" icono={<Clock size={15} />} />
        </div>
        {/* Multi-local con "Todos": horas de cada local. */}
        {horasPorLocal.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-3 text-[13px]">
            {horasPorLocal.map(h => (
              <span key={h.local} className="rounded-pastilla border border-borde bg-superficie px-3 py-1">{h.local}: <span className="font-mono font-medium">{horas(h.horas)}</span></span>
            ))}
          </div>
        )}
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5 w-10">#</th>
              <th className="font-medium px-3 py-2.5">Empleado</th>
              <th className="font-medium px-3 py-2.5 text-right">Horas</th>
            </tr></thead>
            <tbody>
              {!cargando && rankingHoras.length === 0 && (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-texto-3">Sin fichajes en el período</td></tr>
              )}
              {rankingHoras.map((r, i) => (
                <tr key={r.empleadoId} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto-3 tabular-nums">{i + 1}</td>
                  <td className="px-3 py-2.5 text-texto">{r.empleadoNombre}</td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium tabular-nums">{horas(r.horas)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Horas extra */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Horas extra</span>
        <div className="mb-3">
          <CardMetrica titulo="Total del período" valor={totalMinutosExtra} formato={minutos}
            subtitulo="suma de todos los empleados" icono={<Timer size={15} />} />
        </div>
        <div className="flex flex-wrap gap-2 mb-3">
          {extrasPorTipo.map(t => (
            <span key={t.tipo} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control border border-borde text-[12px]">
              <span className="text-texto-2">{t.label}</span>
              <span className="font-semibold text-texto tabular-nums">{minutos(t.minutos)}</span>
            </span>
          ))}
        </div>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5 w-10">#</th>
              <th className="font-medium px-3 py-2.5">Empleado</th>
              <th className="font-medium px-3 py-2.5 text-right">Horas extra</th>
            </tr></thead>
            <tbody>
              {!cargando && rankingExtras.length === 0 && (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-texto-3">Sin horas extra en el período</td></tr>
              )}
              {rankingExtras.map((r, i) => (
                <tr key={r.empleadoId} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto-3 tabular-nums">{i + 1}</td>
                  <td className="px-3 py-2.5 text-texto">{r.empleadoNombre}</td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium tabular-nums">{minutos(r.minutos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ausencias */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Ausencias</span>
        <div className="mb-3">
          <CardMetrica titulo="Total del período" valor={totalAusencias}
            subtitulo="solapadas con el rango seleccionado"
            color={totalAusencias > 0 ? 'warning' : 'default'} icono={<CalendarX size={15} />} />
        </div>
        <div className="flex flex-wrap gap-2 mb-3">
          {ausenciasPorTipo.map(t => (
            <span key={t.tipo} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control border border-borde text-[12px]">
              <span className="text-texto-2">{t.label}</span>
              <span className="font-semibold text-texto tabular-nums">{t.cantidad}</span>
            </span>
          ))}
        </div>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Empleado</th>
              <th className="font-medium px-3 py-2.5">Tipo</th>
              <th className="font-medium px-3 py-2.5">Desde</th>
              <th className="font-medium px-3 py-2.5">Hasta</th>
            </tr></thead>
            <tbody>
              {!cargando && ausencias.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-texto-3">Sin ausencias en el período</td></tr>
              )}
              {ausencias.map(a => (
                <tr key={a.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{a.empleadoNombre}</td>
                  <td className="px-3 py-2.5 text-texto-2">{LABEL_AUSENCIA[a.tipo] ?? a.tipo}</td>
                  <td className="px-3 py-2.5 text-texto-2">{format(new Date(a.fechaInicio), 'dd/MM/yyyy')}</td>
                  <td className="px-3 py-2.5 text-texto-2">{format(new Date(a.fechaFin), 'dd/MM/yyyy')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detalle de fichajes */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Detalle de fichajes</span>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Empleado</th>
              <th className="font-medium px-3 py-2.5">Fecha</th>
              <th className="font-medium px-3 py-2.5">Entrada</th>
              <th className="font-medium px-3 py-2.5">Salida</th>
              <th className="font-medium px-3 py-2.5 text-right">Horas</th>
            </tr></thead>
            <tbody>
              {!cargando && fichajes.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-texto-3">Sin fichajes en el período</td></tr>
              )}
              {fichajes.map(f => (
                <tr key={f.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{f.empleadoNombre}</td>
                  <td className="px-3 py-2.5 text-texto-2">{format(new Date(f.fecha), 'dd/MM/yyyy')}</td>
                  <td className="px-3 py-2.5 text-texto-2">{f.entrada ?? '—'}</td>
                  <td className="px-3 py-2.5 text-texto-2">{f.salida ?? '—'}</td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium tabular-nums">
                    {f.horasTrabajadas != null ? horas(f.horasTrabajadas) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginador pagina={pagina} total={totalPaginas} onCambiar={setPagina} />
      </div>
    </div>
  )
}

export default RecursosHumanos
