import { conCaja } from '../../../lib/numeracion'
import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { useReporteOTPresupuestosStore } from '../../../store/reporteOTPresupuestosStore'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { BarraPeriodo, BarrasHorizontales, EncabezadoReporte, Paginador, usePeriodo } from '../comun'
import { CardMetrica } from '../../dashboard/components/CardMetrica'
import { EstadoBadgeOT } from '../../ordenes-trabajo/components/EstadoBadgeOT'
import { PDFReporteOTPresupuestos } from '../../../lib/pdf/documentos/PDFReporteOTPresupuestos'
import { ClipboardList, DollarSign, FileText, Percent } from 'lucide-react'
import { formatearPesos } from '../../../lib/dinero'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos


const PAGE = 10

const OTPresupuestos = () => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const {
    cargando, otsPorEstado, otsCompletadas, facturacionOTs,
    presupuestosCreados, presupuestosAprobados, tasaAprobacion, montoPresupuestado, montoAprobado,
    otsDetalle, totalOTs,
    cargarReporte, obtenerTodasLasOTs,
  } = useReporteOTPresupuestosStore()

  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const [pagina, setPagina] = useState(0)

  useEffect(() => { cargarReporte(desde, hasta, pagina) }, [desde, hasta, pagina, cargarReporte])

  // Al cambiar el período, vuelve a la primera página.
  useEffect(() => { setPagina(0) }, [desde, hasta])

  const totalPaginas = Math.max(1, Math.ceil(totalOTs / PAGE))

  const handleDescargar = async () => {
    const otsCompletas = await obtenerTodasLasOTs(desde, hasta)
    const r = await descargar(
      <PDFReporteOTPresupuestos
        negocio={negocio}
        desde={desde} hasta={hasta}
        otsPorEstado={otsPorEstado}
        otsCompletadas={otsCompletadas}
        facturacionOTs={facturacionOTs}
        presupuestosCreados={presupuestosCreados}
        presupuestosAprobados={presupuestosAprobados}
        tasaAprobacion={tasaAprobacion}
        montoPresupuestado={montoPresupuestado}
        montoAprobado={montoAprobado}
        otsDetalle={otsCompletas}
        fecha={format(new Date(), 'dd/MM/yyyy HH:mm')}
      />,
      `Reporte-OT-Presupuestos-${desde}-a-${hasta}.pdf`,
    )
    return r
  }

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoReporte titulo="Órdenes de trabajo y presupuestos" descripcion="Actividad de OTs y presupuestos del período seleccionado." onPdf={handleDescargar} generando={generando} />

      <BarraPeriodo periodo={periodo} nota="El período aplica a fecha de creación de OTs y presupuestos." />

      {/* Órdenes de trabajo del período */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Órdenes de trabajo del período</span>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <CardMetrica titulo="OTs completadas" valor={otsCompletadas} subtitulo="finalizadas o entregadas" icono={<ClipboardList size={15} />} />
          <CardMetrica titulo="Facturación" valor={facturacionOTs} formato={money} subtitulo="de OTs completadas" icono={<DollarSign size={15} />} />
        </div>
        <div className="rounded-panel border border-borde bg-superficie p-4">
          <BarrasHorizontales filas={otsPorEstado.map(e => ({ etiqueta: e.label, valor: e.cantidad }))} formato={n => String(n)} />
        </div>
      </div>

      {/* Presupuestos del período */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Presupuestos del período</span>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <CardMetrica titulo="Creados" valor={presupuestosCreados} icono={<FileText size={15} />} />
          <CardMetrica titulo="Tasa de aprobación" valor={tasaAprobacion} formato={(n) => `${Math.round(n)}%`}
            subtitulo={`${presupuestosAprobados} de ${presupuestosCreados} aprobados`} icono={<Percent size={15} />} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <CardMetrica titulo="Monto presupuestado" valor={montoPresupuestado} formato={money} icono={<DollarSign size={15} />} />
          <CardMetrica titulo="Monto aprobado" valor={montoAprobado} formato={money} icono={<DollarSign size={15} />} />
        </div>
      </div>

      {/* Detalle de OTs del período */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Detalle de órdenes de trabajo</span>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Fecha</th>
              <th className="font-medium px-3 py-2.5">N°</th>
              <th className="font-medium px-3 py-2.5">Cliente</th>
              <th className="font-medium px-3 py-2.5">Estado</th>
              <th className="font-medium px-3 py-2.5 text-right">Monto</th>
            </tr></thead>
            <tbody>
              {!cargando && otsDetalle.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-texto-3">Sin órdenes de trabajo en el período</td></tr>
              )}
              {otsDetalle.map(o => (
                <tr key={o.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{format(new Date(o.fecha), 'dd/MM/yyyy')}</td>
                  <td className="px-3 py-2.5 text-texto-2">#{conCaja(o.numero, 3)}</td>
                  <td className="px-3 py-2.5 text-texto-2">{o.clienteNombre}</td>
                  <td className="px-3 py-2.5"><EstadoBadgeOT estado={o.estado} /></td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium">{money(o.totalFinal)}</td>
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

export default OTPresupuestos
