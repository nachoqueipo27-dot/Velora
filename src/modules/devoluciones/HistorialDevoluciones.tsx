import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { useDevolucionesStore } from '../../store/devolucionesStore'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFDevolucion } from '../../lib/pdf/documentos/PDFDevolucion'
import type { Devolucion, TipoDevolucion } from '../../types/devoluciones'
import { ChevronDown, Download, PackageOpen } from 'lucide-react'
import { BotonIcono, Pastilla, cabeceraTabla, campo, etiqueta } from '../../components/ui/kit'
import { format } from 'date-fns'
import { formatearPesos } from '../../lib/dinero'

import { ETIQUETA_FORMA } from '../../types/pos'
import type { ResolucionDevolucion } from '../../types/devoluciones'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos

const RESOLUCION: Record<ResolucionDevolucion, string> = { dinero: 'Dinero', cambio: 'Cambio', saldo: 'Saldo a favor' }

interface HistorialDevolucionesProps {
  filtroOtId?: number
  filtroClienteId?: number
  compacto?: boolean
}

export const HistorialDevoluciones = ({ filtroOtId, filtroClienteId, compacto = false }: HistorialDevolucionesProps) => {
  const { devoluciones, cargarDevoluciones } = useDevolucionesStore()
  const negocio = useNegocio()
  const { descargar } = usePDF()
  const [expandida, setExpandida] = useState<number | null>(null)
  const [filtroTipo, setFiltroTipo] = useState<'todos' | TipoDevolucion>('todos')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')

  useEffect(() => { cargarDevoluciones() }, [cargarDevoluciones])

  const lista = useMemo(() => {
    return devoluciones.filter(d => {
      if (filtroOtId != null && d.otId !== filtroOtId) return false
      if (filtroClienteId != null && d.clienteId !== filtroClienteId) return false
      if (filtroTipo !== 'todos' && d.tipo !== filtroTipo) return false
      const fechaDia = d.fecha.split('T')[0]
      if (desde && fechaDia < desde) return false
      if (hasta && fechaDia > hasta) return false
      return true
    })
  }, [devoluciones, filtroOtId, filtroClienteId, filtroTipo, desde, hasta])

  return (
    <div className="flex flex-col gap-3">
      {!compacto && (
        <div className="flex flex-wrap items-end gap-2">
          <label className={etiqueta}>Tipo
            <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value as any)} className={cn(campo, 'h-9 w-auto')}>
              <option value="todos">Todos</option>
              <option value="ot">Orden de trabajo</option>
              <option value="pos">Venta</option>
            </select>
          </label>
          <label className={etiqueta}>Desde
            <input type="date" value={desde} onChange={e => setDesde(e.target.value)} className={cn(campo, 'h-9 w-auto')} />
          </label>
          <label className={etiqueta}>Hasta
            <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} className={cn(campo, 'h-9 w-auto')} />
          </label>
        </div>
      )}

      {lista.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-panel border border-borde bg-superficie py-10 text-center">
          <PackageOpen size={22} className="text-texto-3" />
          <span className="text-[13px] text-texto-3">Sin devoluciones registradas</span>
        </div>
      ) : (
        <div className="overflow-hidden rounded-panel border border-borde bg-superficie">
          {!compacto && (
            <div className="border-b border-borde px-[18px] py-3 font-mono text-etiqueta uppercase text-texto-3">
              {lista.length} devolucion{lista.length === 1 ? '' : 'es'} · tocá una para ver lo devuelto
            </div>
          )}
          {lista.map(d => (
            <DevolucionFila key={d.id} d={d} abierta={expandida === d.id}
              onToggle={() => setExpandida(expandida === d.id ? null : d.id)}
              onPdf={() => descargar(<PDFDevolucion devolucion={d} negocio={negocio} />, `Devolucion-${conCaja(d.numero, 3)}.pdf`)} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Una devolución: se despliega con sus ítems (cantidad devuelta de la original, precio y subtotal). */
const DevolucionFila = ({ d, abierta, onToggle, onPdf }: { d: Devolucion; abierta: boolean; onToggle: () => void; onPdf: () => void }) => {
  const nProductos = d.items.reduce((s, it) => s + it.cantidadDevuelta, 0)
  return (
    <div className={cn('border-b border-borde last:border-0', abierta && 'bg-fondo')}>
      <div className="flex items-center gap-3.5 px-[18px] py-3.5">
        <button type="button" onClick={onToggle} aria-expanded={abierta} className="flex min-w-0 flex-1 items-center gap-3.5 text-left">
          <span className="w-[72px] shrink-0 font-mono text-[12px] text-texto-2">{format(new Date(d.fecha), 'dd/MM/yy')}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-seccion font-medium">
              Devolución <span className="font-mono">#{conCaja(d.numero, 3)}</span> · {nProductos.toLocaleString('es-AR', { maximumFractionDigits: 3 })} u. · {d.items.length} ítem{d.items.length !== 1 ? 's' : ''}
            </span>
            <span className="mt-0.5 block truncate text-[12px] text-texto-2">{d.motivo}{d.clienteNombre ? ` · ${d.clienteNombre}` : ''}</span>
          </span>
          {d.resolucion && <Pastilla tono={d.resolucion === 'dinero' ? 'alerta' : 'ok'}>{RESOLUCION[d.resolucion]}</Pastilla>}
          {d.fueraPlazoDias != null && <Pastilla tono="alerta">Fuera de plazo</Pastilla>}
          <Pastilla tono={d.tipo === 'ot' ? 'info' : 'neutro'}>{d.tipo === 'ot' ? 'OT' : 'Venta'}</Pastilla>
          <span className="w-24 shrink-0 text-right font-mono text-[15px] font-semibold tabular-nums">{money(d.totalDevuelto)}</span>
          <ChevronDown size={16} aria-hidden="true" className={cn('shrink-0 text-texto-3 transition-transform', abierta && 'rotate-180')} />
        </button>
        <BotonIcono onClick={onPdf} title="Descargar comprobante" aria-label="Descargar comprobante"><Download size={14} /></BotonIcono>
      </div>
      {abierta && (
        <div className="pb-4 pl-[104px] pr-[18px]">
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead><tr className={cabeceraTabla}>
              <th className="py-2 font-normal">Producto</th>
              <th className="py-2 text-right font-normal">Devuelto</th>
              <th className="py-2 text-right font-normal">Precio</th>
              <th className="py-2 text-right font-normal">Subtotal</th>
            </tr></thead>
            <tbody>
              {d.items.map(it => (
                <tr key={it.id} className="border-t border-borde">
                  <td className="py-2">{it.nombre}{it.productoId === 0 && <span className="ml-2 text-[11px] text-texto-3">Producto X</span>}
                    {it.productoId !== 0 && !it.vuelveStock && <span className="ml-2 text-[11px] text-alerta">No volvió al stock{it.motivoSinStock ? ` · ${it.motivoSinStock.toLowerCase()}` : ''}</span>}</td>
                  <td className="py-2 text-right font-mono">{it.cantidadDevuelta} de {it.cantidadOriginal}</td>
                  <td className="py-2 text-right font-mono text-texto-2">{money(it.precioUnitario)}</td>
                  <td className="py-2 text-right font-mono font-medium">{money(it.subtotalDevuelto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-borde-fuerte pt-2.5 text-[13px] text-texto-2">
            <span>
              {d.observacion ? `Obs.: ${d.observacion} · ` : ''}Procesó {d.procesadoPor}
              {d.resolucion === 'dinero' && ` · Se devolvió en ${(ETIQUETA_FORMA[d.formaDevolucion ?? 'efectivo'] ?? d.formaDevolucion ?? '').toLowerCase()}`}
              {d.fueraPlazoDias != null && ` · Fuera del plazo (hace ${d.fueraPlazoDias} días), autorizó ${d.autorizadoPor ?? '—'}`}
            </span>
            <span className="font-mono font-semibold text-texto">Total {money(d.totalDevuelto)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
