import { useEffect, useState } from 'react'
import { useConfigStore } from '../../store/configStore'
import { useListaPreciosStore } from '../../store/listaPreciosStore'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { Boton, campo, etiqueta, panel } from '../../components/ui/kit'

/**
 * Recálculo por dólar: el mismo de Configuración → Multimoneda. "Actualizar y recalcular" pone
 * el precio de venta de los productos con costo en USD en costo × dólar.
 */
export const RecalculoDolar = () => {
  const { tipoCambioActual, historialTC, cargarTodo, actualizarTipoCambio } = useConfigStore()
  const { cargarItems } = useListaPreciosStore()
  const ed = useEdicion('configuracion')
  const [valor, setValor] = useState('')
  const [enUSD, setEnUSD] = useState<number | null>(null)
  const [procesando, setProcesando] = useState(false)

  useEffect(() => { void cargarTodo() }, [cargarTodo])
  useEffect(() => { setValor(tipoCambioActual ? String(tipoCambioActual) : '') }, [tipoCambioActual])
  useEffect(() => {
    getDb().then(db => db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM productos WHERE moneda_costo = 'USD' AND COALESCE(activo, 1) = 1`))
      .then(f => setEnUSD(f[0]?.n ?? 0)).catch(() => setEnUSD(null))
  }, [])

  const nuevo = Number(valor.replace(',', '.'))
  const valido = Number.isFinite(nuevo) && nuevo > 0

  const aplicar = async (recalcular: boolean) => {
    if (!valido) return
    setProcesando(true)
    try {
      await actualizarTipoCambio(nuevo, recalcular)
      await cargarItems()
      toast.success(recalcular ? 'Dólar actualizado y precios en USD recalculados' : 'Dólar actualizado')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo actualizar')
    } finally {
      setProcesando(false)
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'flex min-w-0 max-w-[420px] flex-[1_1_340px] flex-col gap-3.5 p-5')}>
        <h2 className="text-[15px] font-semibold">Recalcular por dólar</h2>
        <div>
          <div className="font-mono text-etiqueta uppercase text-texto-3">Dólar actual</div>
          <div className="mt-1 font-mono text-[26px] font-semibold tabular-nums">{tipoCambioActual ? formatearPesos(aCentavos(tipoCambioActual)) : '—'}</div>
        </div>
        <label className={etiqueta}>Dólar nuevo
          <input value={valor} onChange={e => setValor(e.target.value)} inputMode="decimal" className={cn(campo, 'font-mono')} />
          <span className="text-[12px] text-texto-3">Pesos por dólar.</span>
        </label>
        <p className="text-[13px] text-texto-2">
          {enUSD === null ? '' : enUSD === 0 ? 'No hay productos con costo en dólares.' : `${enUSD} producto${enUSD === 1 ? '' : 's'} con costo en dólares.`} "Actualizar y recalcular" pone su precio de venta en costo × dólar y queda en el historial de cambios.
        </p>
        <div className="flex flex-wrap gap-2">
          <Boton onClick={() => void aplicar(false)} disabled={!valido || procesando} {...ed}>Solo actualizar el dólar</Boton>
          <Boton principal onClick={() => void aplicar(true)} disabled={!valido || procesando || !enUSD} {...ed}>{procesando ? 'Actualizando…' : 'Actualizar y recalcular'}</Boton>
        </div>
      </section>
      <section className={cn(panel, 'min-w-0 flex-[999_1_360px] overflow-hidden')}>
        <div className="border-b border-borde px-[18px] py-4 text-[15px] font-semibold">Historial del dólar</div>
        {historialTC.length === 0 ? <p className="px-[18px] py-8 text-center text-[13px] text-texto-3">Todavía no se cargó el dólar.</p> : (
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <tbody>
              {historialTC.slice(0, 12).map(t => (
                <tr key={t.id} className="border-b border-borde last:border-0">
                  <td className="px-[18px] py-2.5 font-mono text-texto-2">{new Date(t.fecha).toLocaleDateString('es-AR')}</td>
                  <td className="px-2 py-2.5 text-texto-2">{t.creadoPor}</td>
                  <td className="px-[18px] py-2.5 text-right font-mono font-medium">{formatearPesos(aCentavos(t.valor))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
