import { useAlcance } from '../../../components/ui/SelectorAlcance'
import { useNavigationStore } from '../../../store/navigationStore'
import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { useReporteInventarioStore } from '../../../store/reporteInventarioStore'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { BarraPeriodo, EncabezadoReporte, Paginador, usePeriodo } from '../comun'
import { CardMetrica } from '../../dashboard/components/CardMetrica'
import { PDFReporteInventario } from '../../../lib/pdf/documentos/PDFReporteInventario'
import { UNIDADES_MEDIDA } from '../../../types/inventario'
import { PackageX, DollarSign, Clock, PackagePlus, PackageMinus } from 'lucide-react'
import { formatearPesos } from '../../../lib/dinero'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos

const TIPO_LABEL: Record<string, string> = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste' }
const LABEL_UNIDAD: Record<string, string> = Object.fromEntries(UNIDADES_MEDIDA.map(u => [u.value, u.label]))


const PAGE = 10

const InventarioStock = () => {
  const { alcance: alcanceRep, multi } = useAlcance('reportes')
  const porLocal = multi && alcanceRep.tipo === 'todos'
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const {
    cargando, productosStockCritico, valorizacionInventario, valorizacionVenta, productosStockEstancado,
    movimientosEntrada, movimientosSalida, movimientos, totalMovimientos,
    cargarReporte, obtenerTodosLosMovimientos,
  } = useReporteInventarioStore()

  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const [pagina, setPagina] = useState(0)

  useEffect(() => { cargarReporte(desde, hasta, pagina) }, [desde, hasta, pagina, cargarReporte])

  // Al cambiar el período, vuelve a la primera página.
  useEffect(() => { setPagina(0) }, [desde, hasta])

  const totalPaginas = Math.max(1, Math.ceil(totalMovimientos / PAGE))

  const handleDescargar = async () => {
    const movimientosCompletos = await obtenerTodosLosMovimientos(desde, hasta)
    const r = await descargar(
      <PDFReporteInventario
        negocio={negocio}
        desde={desde} hasta={hasta}
        productosStockCritico={productosStockCritico}
        valorizacionInventario={valorizacionInventario}
        valorizacionVenta={valorizacionVenta}
        productosStockEstancado={productosStockEstancado}
        movimientosEntrada={movimientosEntrada}
        movimientosSalida={movimientosSalida}
        movimientos={movimientosCompletos}
        fecha={format(new Date(), 'dd/MM/yyyy HH:mm')}
      />,
      `Reporte-Inventario-Stock-${desde}-a-${hasta}.pdf`,
    )
    return r
  }

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoReporte titulo="Inventario y stock" descripcion="Estado actual del inventario y movimientos de stock del período seleccionado." onPdf={handleDescargar} generando={generando} />

      {/* Multi-local con "Todos": el stock de cada local está en Inventario (37). */}
      {porLocal && (
        <p className="rounded-tarjeta border border-borde bg-superficie px-4 py-2.5 text-[13px] text-texto-2">
          Estos números suman todos los locales. El stock de cada local, con sus avisos, está en{' '}
          <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'inventario', seccion: 'locales' })} className="font-medium text-texto underline-offset-2 hover:underline">Inventario → Todos los locales</button>.
        </p>
      )}
      {/* Estado actual — foto de ahora mismo, sin filtro de fecha */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Estado actual</span>
        <div className="grid grid-cols-3 gap-3">
          <CardMetrica titulo="Stock crítico" valor={productosStockCritico} subtitulo="bajo el mínimo"
            color={productosStockCritico > 0 ? 'error' : 'default'} icono={<PackageX size={15} />} />
          {/* A costo solo con editar en inventario (o admin); si no, a precio de venta. */}
          {valorizacionInventario !== null
            ? <CardMetrica titulo="Valorización" valor={valorizacionInventario} formato={money} subtitulo="a precio de costo"
                icono={<DollarSign size={15} />} />
            : <CardMetrica titulo="Valorización" valor={valorizacionVenta} formato={money} subtitulo="a precio de venta"
                icono={<DollarSign size={15} />} />}
          <CardMetrica titulo="Stock estancado" valor={productosStockEstancado} subtitulo="sin movimiento en 90 días"
            color={productosStockEstancado > 0 ? 'warning' : 'default'} icono={<Clock size={15} />} />
        </div>
      </div>

      <BarraPeriodo periodo={periodo} nota="El período aplica a los movimientos, no al estado actual." />

      {/* Movimientos del período */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Movimientos del período</span>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <CardMetrica titulo="Entradas" valor={movimientosEntrada} icono={<PackagePlus size={15} />} />
          <CardMetrica titulo="Salidas" valor={movimientosSalida} icono={<PackageMinus size={15} />} />
        </div>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="font-medium px-3 py-2.5">Fecha</th>
              <th className="font-medium px-3 py-2.5">Producto</th>
              <th className="font-medium px-3 py-2.5">Tipo</th>
              <th className="font-medium px-3 py-2.5 text-right">Cantidad</th>
              <th className="font-medium px-3 py-2.5">Motivo</th>
            </tr></thead>
            <tbody>
              {!cargando && movimientos.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-texto-3">Sin movimientos en el período</td></tr>
              )}
              {movimientos.map(m => (
                <tr key={m.id} className="border-b border-borde last:border-0">
                  <td className="px-3 py-2.5 text-texto">{format(new Date(m.fecha), 'dd/MM/yyyy')}</td>
                  <td className="px-3 py-2.5 text-texto-2">{m.productoNombre}</td>
                  <td className="px-3 py-2.5 text-texto-2">{TIPO_LABEL[m.tipo] ?? m.tipo}</td>
                  <td className="px-3 py-2.5 text-right text-texto font-medium">{m.cantidad} {LABEL_UNIDAD[m.unidadMedida] ?? ''}</td>
                  <td className="px-3 py-2.5 text-texto-3 truncate max-w-[200px]">{m.motivo ?? '—'}</td>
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

export default InventarioStock
