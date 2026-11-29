import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { useReporteClientesStore } from '../../../store/reporteClientesStore'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { BarraPeriodo, EncabezadoReporte, Paginador, usePeriodo } from '../comun'
import { CardMetrica } from '../../dashboard/components/CardMetrica'
import { PDFReporteClientes } from '../../../lib/pdf/documentos/PDFReporteClientes'
import { UserPlus, DollarSign, UserX, MessageCircle } from 'lucide-react'
import { formatearPesos } from '../../../lib/dinero'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos


const PAGE = 10

const Clientes = () => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const {
    cargando, clientesNuevos, totalFacturado, ranking, inactivos, clientes, totalClientes, avisos,
    cargarReporte, obtenerTodosLosClientes,
  } = useReporteClientesStore()

  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const [pagina, setPagina] = useState(0)

  useEffect(() => { cargarReporte(desde, hasta, pagina) }, [desde, hasta, pagina, cargarReporte])

  // Al cambiar el período, vuelve a la primera página.
  useEffect(() => { setPagina(0) }, [desde, hasta])

  const totalPaginas = Math.max(1, Math.ceil(totalClientes / PAGE))

  const handleDescargar = async () => {
    const clientesCompletos = await obtenerTodosLosClientes(desde, hasta)
    const r = await descargar(
      <PDFReporteClientes
        negocio={negocio}
        desde={desde} hasta={hasta}
        clientesNuevos={clientesNuevos}
        totalFacturado={totalFacturado}
        ranking={ranking}
        inactivos={inactivos}
        clientes={clientesCompletos}
        fecha={format(new Date(), 'dd/MM/yyyy HH:mm')}
      />,
      `Reporte-Clientes-${desde}-a-${hasta}.pdf`,
    )
    return r
  }

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoReporte titulo="Clientes" descripcion="Altas, facturación por cliente e inactividad." onPdf={handleDescargar} generando={generando} />

      <BarraPeriodo periodo={periodo} />

      {/* Clientes nuevos + facturación del período */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Clientes nuevos</span>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          <CardMetrica titulo="Altas del período" valor={clientesNuevos} subtitulo="clientes dados de alta" icono={<UserPlus size={15} />} />
          <CardMetrica titulo="Facturado" valor={totalFacturado} formato={money} subtitulo="atribuible a clientes" icono={<DollarSign size={15} />} />
          <CardMetrica titulo="Avisos enviados en el período" valor={avisos.total} icono={<MessageCircle size={15} />}
            subtitulo={avisos.porTipo.length ? avisos.porTipo.map(t => `${t.nombre}: ${t.n}`).join(' · ') : 'por WhatsApp, ninguno todavía'} />
        </div>
      </div>

      {/* Ranking */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Ranking de clientes</span>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5 w-10">#</th>
              <th className="font-medium px-3 py-2.5">Cliente</th>
              <th className="font-medium px-3 py-2.5 text-right">Operaciones</th>
              <th className="font-medium px-3 py-2.5 text-right">Facturación</th>
            </tr></thead>
            <tbody>
              {!cargando && ranking.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-texto-3">Sin facturación en el período</td></tr>
              )}
              {ranking.map((r, i) => (
                <tr key={r.clienteId} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto-3 tabular-nums">{i + 1}</td>
                  <td className="px-3 py-2.5 text-texto">{r.nombre}</td>
                  <td className="px-3 py-2.5 text-right text-texto-2 tabular-nums">{r.operaciones}</td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium tabular-nums">{money(r.facturacion)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-texto-3 mt-2">
          Incluye OTs finalizadas o entregadas y presupuestos convertidos sin OT asociada. Las ventas de mostrador no se
          pueden atribuir a un cliente porque la tabla no registra cliente.
        </p>
      </div>

      {/* Clientes inactivos */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Clientes inactivos</span>
        <div className="mb-3">
          <CardMetrica titulo="Sin operaciones" valor={inactivos.length} subtitulo="en los últimos 90 días"
            color={inactivos.length > 0 ? 'warning' : 'default'} icono={<UserX size={15} />} />
        </div>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Cliente</th>
              <th className="font-medium px-3 py-2.5">Teléfono</th>
              <th className="font-medium px-3 py-2.5">Email</th>
              <th className="font-medium px-3 py-2.5">Última operación</th>
            </tr></thead>
            <tbody>
              {!cargando && inactivos.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-texto-3">No hay clientes inactivos</td></tr>
              )}
              {inactivos.map(c => (
                <tr key={c.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{c.nombre}</td>
                  <td className="px-3 py-2.5 text-texto-2">{c.telefono ?? '—'}</td>
                  <td className="px-3 py-2.5 text-texto-3 truncate max-w-[200px]">{c.email ?? '—'}</td>
                  <td className="px-3 py-2.5 text-texto-2">
                    {c.ultimaOperacion ? format(new Date(c.ultimaOperacion), 'dd/MM/yyyy') : 'Nunca'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detalle de clientes del período */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Detalle de clientes del período</span>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Cliente</th>
              <th className="font-medium px-3 py-2.5">Categoría</th>
              <th className="font-medium px-3 py-2.5">Alta</th>
              <th className="font-medium px-3 py-2.5 text-right">Facturación</th>
            </tr></thead>
            <tbody>
              {!cargando && clientes.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-texto-3">Sin clientes en el período</td></tr>
              )}
              {clientes.map(c => (
                <tr key={c.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{c.nombre}</td>
                  <td className="px-3 py-2.5 text-texto-2">{c.categoria ?? '—'}</td>
                  <td className="px-3 py-2.5 text-texto-2">{format(new Date(c.creadoEn), 'dd/MM/yyyy')}</td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium tabular-nums">{money(c.facturacion)}</td>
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

export default Clientes
