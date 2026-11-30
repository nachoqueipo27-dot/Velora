import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { FileDown } from 'lucide-react'
import { toast } from '../../../store/toastStore'
import { formatearPesos, aPesos } from '../../../lib/dinero'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { registrarActividad } from '../../../lib/registrarActividad'
import { guardarXlsx } from '../../../lib/excel/modelo'
import { comisionesDelPeriodo, totalesPorProfesional, type FilaComision } from '../../../lib/agenda/comisiones'
import { PDFComisiones } from '../../../lib/pdf/documentos/PDFComisiones'
import { Boton } from '../../../components/ui/kit'

// Reportes → Recursos humanos → Comisiones (39b): por profesional y servicio, con PDF y Excel.
// La comisión es la que se calculó al cobrar cada servicio.

export const ComisionesProfesionales = ({ desde, hasta }: { desde: string; hasta: string }) => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const [filas, setFilas] = useState<FilaComision[]>([])
  useEffect(() => { void comisionesDelPeriodo(desde, hasta).then(setFilas).catch(e => console.error('comisiones', e)) }, [desde, hasta])
  const totales = totalesPorProfesional(filas)
  if (!filas.length) return null

  const pdf = () => descargar(<PDFComisiones negocio={negocio} desde={desde} hasta={hasta} filas={filas} fecha={format(new Date(), 'dd/MM/yyyy HH:mm')} />, `Comisiones-${desde}-a-${hasta}.pdf`)
  const excel = async () => {
    try {
      const ok = await guardarXlsx(`comisiones_${desde}_a_${hasta}.xlsx`, [{
        nombre: 'Comisiones',
        columnas: [{ titulo: 'Profesional', ancho: 24 }, { titulo: 'Servicio', ancho: 28 }, { titulo: 'Cantidad', ancho: 10 }, { titulo: 'Cobrado', ancho: 14, formato: 'pesos' }, { titulo: 'Comisión', ancho: 14, formato: 'pesos' }, { titulo: 'En premios', ancho: 14, formato: 'pesos' }],
        filas: filas.map(f => [f.profesional, f.servicio, f.cantidad, aPesos(f.vendido), aPesos(f.comision), aPesos(f.enPremios)]),
      }])
      if (ok) { await registrarActividad({ modulo: 'Reportes', accion: 'Exportó las comisiones a Excel', detalle: `${desde} a ${hasta}` }); toast.success('Excel guardado') }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo exportar') }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="block font-mono text-etiqueta uppercase text-texto-3">Comisiones de profesionales</span>
        <span className="flex gap-2">
          <Boton onClick={() => void pdf()} disabled={generando} className="h-8 text-[12.5px]"><FileDown size={13} />PDF</Boton>
          <Boton onClick={() => void excel()} className="h-8 text-[12.5px]"><FileDown size={13} />Excel</Boton>
        </span>
      </div>
      <div className="mb-3 flex flex-wrap gap-2 text-[13px]">
        {totales.map(t => <span key={t.empleadoId} className="rounded-pastilla border border-borde bg-superficie px-3 py-1">{t.profesional}: <span className="font-mono font-medium">{formatearPesos(t.comision)}</span>{t.enPremios > 0 && <span className="text-texto-2"> · En premios <span className="font-mono">{formatearPesos(t.enPremios)}</span></span>}</span>)}
      </div>
      <div className="overflow-hidden rounded-panel border border-borde bg-superficie">
        <table className="w-full text-[13px]">
          <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
            <th className="px-3 py-2.5 font-medium">Profesional</th><th className="px-3 py-2.5 font-medium">Servicio</th>
            <th className="px-3 py-2.5 text-right font-medium">Cant.</th><th className="px-3 py-2.5 text-right font-medium">Cobrado</th><th className="px-3 py-2.5 text-right font-medium">Comisión</th><th className="px-3 py-2.5 text-right font-medium">En premios</th>
          </tr></thead>
          <tbody>
            {filas.map(f => (
              <tr key={`${f.empleadoId}-${f.servicioId}`} className="border-b border-borde last:border-0">
                <td className="px-3 py-2.5">{f.profesional}</td><td className="px-3 py-2.5 text-texto-2">{f.servicio}</td>
                <td className="px-3 py-2.5 text-right font-mono">{f.cantidad.toLocaleString('es-AR')}</td>
                <td className="px-3 py-2.5 text-right font-mono">{formatearPesos(f.vendido)}</td>
                <td className="px-3 py-2.5 text-right font-mono font-medium">{formatearPesos(f.comision)}</td>
                <td className="px-3 py-2.5 text-right font-mono text-texto-2">{f.enPremios ? formatearPesos(f.enPremios) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12px] text-texto-3">El pago de la comisión se registra como un gasto en la Caja del día o un pago en Finanzas.</p>
    </div>
  )
}
