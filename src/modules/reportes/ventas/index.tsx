import { numeroVenta } from '../../../lib/ticket/contenido'
import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { useReporteVentasStore } from '../../../store/reporteVentasStore'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { BarraPeriodo, EncabezadoReporte, FilaVenta, GraficoBarras, Paginador, Seccion, usePeriodo } from '../comun'
import { ventasEnElTiempo, type PuntoSerie } from '../../../lib/reportes/series'
import { CardMetrica } from '../../dashboard/components/CardMetrica'
import { PDFReporteVentas } from '../../../lib/pdf/documentos/PDFReporteVentas'
import { NOMBRE_CANAL, type CanalVentas, type ListaVentas, type ProductoTop } from '../../../store/reporteVentasStore'
import { MINORISTA, useListasPrecio } from '../../../lib/listasPrecio'
import { Segmentado } from '../../../components/ui/kit'
import { UNIDAD_ABREVIADA } from '../../../types/inventario'
import { DollarSign, ShoppingCart, Receipt } from 'lucide-react'
import { formatearPesos } from '../../../lib/dinero'
import { resultadosPromociones, type ResultadoPromo } from '../../../lib/promociones'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos


const PAGE = 10

const Ventas = () => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const {
    cargando, totalFacturado, cantidadVentas, ticketPromedio,
    topPorCantidad, topPorFacturacion, ventas, totalVentas, cargarReporte, obtenerTodasLasVentas, porLocal, porCanal,
  } = useReporteVentasStore()

  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const [pagina, setPagina] = useState(0)
  // 42: canal (local / Tiendanube / Mercado Libre). El filtro aparece si hay ventas online.
  const [canal, setCanal] = useState<CanalVentas>('todos')
  const hayOnline = porCanal.some(c => c.canal !== 'local') || canal !== 'todos'
  // 42e: lista de precios. El filtro aparece si hay listas además de Minorista.
  const [lista, setLista] = useState<ListaVentas>('todas')
  const listas = useListasPrecio(s => s.listas)
  useEffect(() => { void useListasPrecio.getState().cargar().catch(() => {}) }, [])
  const [serie, setSerie] = useState<{ porMes: boolean; puntos: PuntoSerie[] } | null>(null)
  // Promociones: cuánto se vendió con cada una y cuánto se descontó (desde 2.9.0).
  const [promos, setPromos] = useState<ResultadoPromo[]>([])
  useEffect(() => { ventasEnElTiempo(desde, hasta).then(setSerie).catch(() => setSerie(null)) }, [desde, hasta])

  useEffect(() => { cargarReporte(desde, hasta, pagina, canal, lista) }, [desde, hasta, pagina, canal, lista, cargarReporte])

  // Al cambiar el período o el canal, vuelve a la primera página.
  useEffect(() => { setPagina(0) }, [desde, hasta, canal, lista])
  useEffect(() => { resultadosPromociones(desde.slice(0, 10), hasta.slice(0, 10)).then(setPromos).catch(() => setPromos([])) }, [desde, hasta])

  const totalPaginas = Math.max(1, Math.ceil(totalVentas / PAGE))

  const handleDescargar = async () => {
    const ventasCompletas = await obtenerTodasLasVentas(desde, hasta, canal, lista)
    const r = await descargar(
      <PDFReporteVentas
        negocio={negocio}
        desde={desde} hasta={hasta}
        totalFacturado={totalFacturado} cantidadVentas={cantidadVentas} ticketPromedio={ticketPromedio}
        topPorCantidad={topPorCantidad} topPorFacturacion={topPorFacturacion}
        ventas={ventasCompletas}
        fecha={format(new Date(), 'dd/MM/yyyy HH:mm')}
      />,
      `Reporte-Ventas-${desde}-a-${hasta}.pdf`,
    )
    return r
  }

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoReporte titulo="Reporte de ventas" descripcion="Métricas y detalle de ventas del Punto de Venta en el período seleccionado." onPdf={handleDescargar} generando={generando} deshabilitado={cantidadVentas === 0} />

      <BarraPeriodo periodo={periodo} />

      {hayOnline && (
        <Segmentado etiqueta="Canal" valor={canal} onCambiar={setCanal} chico
          opciones={[{ id: 'todos', label: 'Todos' }, { id: 'local', label: 'Local' }, { id: 'tiendanube', label: 'Tiendanube' }, { id: 'mercadolibre', label: 'Mercado Libre' }]} />
      )}

      {listas.length > 0 && (
        <label className="flex items-center gap-2 self-start text-[13px] text-texto-2">Lista de precios
          <select value={String(lista)} onChange={e => setLista(e.target.value === 'todas' || e.target.value === 'minorista' ? e.target.value : Number(e.target.value))}
            className="h-9 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px] text-texto">
            <option value="todas">Todas</option>
            <option value="minorista">{MINORISTA}</option>
            {listas.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
          </select>
        </label>
      )}

      {/* Métricas */}
      <div className="grid grid-cols-3 gap-3">
        <CardMetrica titulo="Total facturado" valor={totalFacturado} formato={money} icono={<DollarSign size={15} />} />
        <CardMetrica titulo="Ventas realizadas" valor={cantidadVentas} icono={<ShoppingCart size={15} />} />
        <CardMetrica titulo="Ticket promedio" valor={ticketPromedio} formato={money} icono={<Receipt size={15} />} />
      </div>

      {serie && serie.puntos.length > 1 && (
        <Seccion titulo={serie.porMes ? 'Ventas por mes' : 'Ventas por día'} nota="Tocá una barra para ver el monto y la cantidad de ventas">
          <GraficoBarras etiquetaAria={serie.porMes ? 'Ventas por mes del período' : 'Ventas por día del período'}
            barras={serie.puntos.map((p, i) => ({ etiqueta: p.etiqueta, valor: p.valor, destacada: i === serie.puntos.length - 1, detalle: `${p.ventas} venta${p.ventas === 1 ? '' : 's'}` }))} />
        </Seccion>
      )}

      {/* Top 5 */}
      <div className="grid grid-cols-2 gap-4">
        <TopTabla titulo="Top 5 — Más vendidos" items={topPorCantidad} valor={i => `${i.cantidad} ${UNIDAD_ABREVIADA[i.unidadMedida]}`} />
        <TopTabla titulo="Top 5 — Mayor facturación" items={topPorFacturacion} valor={i => money(i.facturacion)} />
      </div>

      {/* Multi-local con "Todos": las ventas y lo más vendido de cada local. */}
      {porLocal.length > 0 && (
        <Seccion titulo="Ventas por local" nota="Con «Todos los locales»: el total de cada uno y sus 3 productos que más facturaron">
          <table className="w-full text-[13px] tabular-nums">
            <thead><tr className="border-b border-borde text-left font-mono text-etiqueta uppercase text-texto-3">
              <th className="py-2 font-normal">Local</th><th className="py-2 text-right font-normal">Ventas</th>
              <th className="py-2 text-right font-normal">Total</th><th className="py-2 pl-4 font-normal">Los que más facturaron</th>
            </tr></thead>
            <tbody>
              {porLocal.map(l => (
                <tr key={l.local} className="border-b border-borde last:border-0">
                  <td className="py-2 font-medium">{l.local}</td>
                  <td className="py-2 text-right font-mono">{l.cantidad}</td>
                  <td className="py-2 text-right font-mono font-semibold">{money(l.total)}</td>
                  <td className="py-2 pl-4 text-texto-2">{l.top.length ? l.top.map(t => `${t.nombre} (${money(t.facturacion)})`).join(' · ') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Seccion>
      )}

      {/* 42: corte por canal (el local y cada tienda online). */}
      {porCanal.some(c => c.canal !== 'local') && (
        <Seccion titulo="Ventas por canal" nota="El local y cada tienda online, por separado">
          <table className="w-full text-[13px] tabular-nums">
            <thead><tr className="border-b border-borde text-left font-mono text-etiqueta uppercase text-texto-3">
              <th className="py-2 font-normal">Canal</th><th className="py-2 text-right font-normal">Ventas</th>
              <th className="py-2 text-right font-normal">Total</th><th className="py-2 text-right font-normal">Del total</th>
            </tr></thead>
            <tbody>
              {porCanal.map(c => {
                const todo = porCanal.reduce((t, x) => t + x.total, 0)
                return (
                  <tr key={c.canal} className="border-b border-borde last:border-0">
                    <td className="py-2 font-medium">{NOMBRE_CANAL[c.canal] ?? c.canal}</td>
                    <td className="py-2 text-right font-mono">{c.cantidad}</td>
                    <td className="py-2 text-right font-mono font-semibold">{money(c.total)}</td>
                    <td className="py-2 text-right font-mono text-texto-2">{todo > 0 ? `${Math.round((c.total / todo) * 100)}%` : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Seccion>
      )}

      {promos.length > 0 && (
        <Seccion titulo="Promociones" nota="Lo vendido con cada promoción (ya con el descuento) y lo que se descontó">
          <table className="w-full text-[13px] tabular-nums">
            <thead><tr className="border-b border-borde text-left font-mono text-etiqueta uppercase text-texto-3">
              <th className="px-3 py-2 font-medium">Promoción</th><th className="px-3 py-2 text-right font-medium">Ventas</th>
              <th className="px-3 py-2 text-right font-medium">Vendido</th><th className="px-3 py-2 text-right font-medium">Descontado</th>
            </tr></thead>
            <tbody>{promos.map(p => (
              <tr key={p.promocionId} className="border-b border-borde last:border-0">
                <td className="px-3 py-2">{p.nombre}</td><td className="px-3 py-2 text-right font-mono">{p.ventas}</td>
                <td className="px-3 py-2 text-right font-mono">{money(p.vendido)}</td><td className="px-3 py-2 text-right font-mono text-alerta">− {money(p.descontado)}</td>
              </tr>
            ))}</tbody>
          </table>
        </Seccion>
      )}

      {/* Detalle */}
      <div>
        <span className="font-mono text-etiqueta uppercase text-texto-3 mb-2 block">Detalle de ventas</span>
        <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left font-mono text-etiqueta uppercase text-texto-3 border-b border-borde">
              <th className="w-8" />
              <th className="font-medium px-3 py-2.5">N°</th>
              <th className="font-medium px-3 py-2.5">Fecha</th>
              <th className="font-medium px-3 py-2.5 text-right">Ítems</th>
              <th className="font-medium px-3 py-2.5 text-right">Total</th>
            </tr></thead>
            <tbody>
              {!cargando && ventas.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-texto-3">Sin ventas en el período</td></tr>
              )}
              {ventas.map(v => (
                <FilaVenta key={v.id} numero={v.numero} columnas={4}>
                  <td className="px-3 py-2.5 font-mono text-texto">{numeroVenta(v.numero)}{v.canal && <span className="ml-2 rounded-pastilla bg-superficie-suave px-1.5 py-0.5 font-sans text-[11px] text-texto-2">{NOMBRE_CANAL[v.canal] ?? v.canal}</span>}</td>
                  <td className="px-3 py-2.5 text-texto-2">{format(new Date(v.fecha), 'dd/MM/yyyy HH:mm')}</td>
                  <td className="px-3 py-2.5 text-right text-texto-2">{v.cantidadItems}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-texto font-medium">{money(v.totalFinal)}</td>
                </FilaVenta>
              ))}
            </tbody>
          </table>
        </div>
        <Paginador pagina={pagina} total={totalPaginas} onCambiar={setPagina} />
      </div>
    </div>
  )
}

const TopTabla = ({ titulo, items, valor }: {
  titulo: string
  items: ProductoTop[]
  valor: (i: ProductoTop) => string
}) => (
  <div className="rounded-panel border border-borde bg-superficie overflow-hidden">
    <div className="px-3 py-2 border-b border-borde">
      <span className="font-mono text-etiqueta uppercase text-texto-3">{titulo}</span>
    </div>
    {items.length === 0 ? (
      <p className="text-[12px] text-texto-3 px-3 py-4 text-center">Sin datos en el período</p>
    ) : (
      <table className="w-full text-[13px]">
        <tbody>
          {items.map((it, i) => (
            <tr key={it.productoNombre} className="border-b border-borde last:border-0">
              <td className="px-3 py-2 text-texto-3 w-6">{i + 1}</td>
              <td className="px-3 py-2 text-texto truncate">{it.productoNombre}</td>
              <td className="px-3 py-2 text-right text-texto-2">{valor(it)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </div>
)

export default Ventas
