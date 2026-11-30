import { useEffect, useState } from 'react'
import { useConfigStore } from '../../store/configStore'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { DollarSign } from 'lucide-react'
import { format } from 'date-fns'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { actualizarCotizaciones, cotizacionMasReciente, etiquetaCasa, leerDolarPreferido, type Casa, type Cotizacion } from '../../lib/finanzas/cotizaciones'

// El tipo de cambio NO es plata guardada en centavos: es ARS por USD con decimales.
// Se pasa a centavos solo para mostrarlo con el formato de pesos.
const money = (tipoCambio: number) => formatearPesos(aCentavos(tipoCambio))

export const Multimoneda = () => {
  const { tipoCambioActual, historialTC, actualizarTipoCambio } = useConfigStore()
  const [valor, setValor] = useState(String(tipoCambioActual || ''))
  const [confirmar, setConfirmar] = useState(false)
  const [procesando, setProcesando] = useState(false)
  // Sugerencia: la cotización del día del dólar preferido (Configuración → Finanzas). No se aplica sola.
  const [sugerida, setSugerida] = useState<{ casa: Casa; c: Cotizacion } | null>(null)
  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        await actualizarCotizaciones()
        const casa = await leerDolarPreferido()
        const c = await cotizacionMasReciente(casa)
        if (vivo && c) setSugerida({ casa, c })
      } catch (e) { console.error('cotización sugerida', e) }
    })()
    return () => { vivo = false }
  }, [])

  const nuevoValor = Number(valor) || 0
  const aplicar = async (recalcular: boolean) => {
    if (nuevoValor <= 0) return
    setProcesando(true)
    await actualizarTipoCambio(nuevoValor, recalcular)
    setProcesando(false); setConfirmar(false)
  }

  return (
    <div className="max-w-xl flex flex-col gap-6">
      <header>
        <h2 className="font-mono text-etiqueta uppercase text-texto-3">Costos en dólares</h2>
        <p className="text-[12px] text-texto-3">Tipo de cambio USD → ARS para costos y recálculo de precios.</p>
      </header>

      <div className="rounded-tarjeta border border-borde bg-superficie p-4 flex flex-col gap-3">
        <span className="text-[11px] uppercase tracking-wider text-texto-3">Tipo de cambio actual</span>
        <div className="text-3xl font-bold text-texto tabular-nums">{money(tipoCambioActual)}</div>
        <div className="flex items-end gap-2 pt-1">
          <div className="flex flex-col gap-1 flex-1">
            <label className="text-[11px] text-texto-3">Nuevo valor (ARS por USD)</label>
            <div className="relative">
              <DollarSign size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-texto-3" />
              <input type="number" min={0} value={valor} onChange={e => setValor(e.target.value)}
                className="w-full pl-8 pr-3 py-2 text-sm rounded-control border bg-transparent outline-none border-borde text-texto focus:border-texto" />
            </div>
          </div>
          <Button onClick={() => setConfirmar(true)} disabled={nuevoValor <= 0}>Actualizar</Button>
        </div>
        <p className="text-[12px] text-texto-3">Pesos por dólar. Se usa para los costos cargados en USD; "Actualizar y recalcular" pone el precio de esos productos en costo × dólar.</p>
        {sugerida && (
          <p className="text-[12px] text-texto-3">
            Dólar {etiquetaCasa(sugerida.casa)} del {sugerida.c.fecha.split('-').reverse().join('/')}: {money(sugerida.c.venta)}.{' '}
            <button type="button" onClick={() => setValor(String(sugerida.c.venta))} className="text-texto-2 underline underline-offset-2 hover:text-texto">Usar este valor</button>
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-texto-3">Historial</span>
        <div className="rounded-tarjeta border border-borde overflow-hidden">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-texto-3 border-b border-borde">
              <th className="font-medium px-4 py-2">Fecha</th><th className="font-medium px-4 py-2 text-right">Valor</th><th className="font-medium px-4 py-2">Actualizado por</th>
            </tr></thead>
            <tbody>
              {historialTC.map(tc => (
                <tr key={tc.id} className="border-b border-borde last:border-0">
                  <td className="px-4 py-2 text-texto-2">{format(new Date(tc.fecha), 'dd/MM/yyyy HH:mm')}</td>
                  <td className="px-4 py-2 text-right text-texto tabular-nums">{money(tc.valor)}</td>
                  <td className="px-4 py-2 text-texto-3">{tc.creadoPor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={confirmar} onClose={() => setConfirmar(false)} title="Actualizar tipo de cambio" maxWidth="max-w-md"
        footer={<>
          <Button variant="ghost" onClick={() => setConfirmar(false)} disabled={procesando}>Cancelar</Button>
          <Button variant="secondary" onClick={() => aplicar(false)} disabled={procesando}>Solo actualizar</Button>
          <Button onClick={() => aplicar(true)} disabled={procesando}>{procesando ? '...' : 'Actualizar y recalcular'}</Button>
        </>}>
        <p className="text-[13px] text-texto-2 pb-1">¿Actualizar el tipo de cambio a <b className="text-texto">{money(nuevoValor)}</b>?</p>
        <p className="text-[12px] text-texto-3">«Actualizar y recalcular» actualiza el precio de venta de todos los productos con costo en USD (costo × {money(nuevoValor)}) y lo registra en el historial de precios.</p>
      </Modal>
    </div>
  )
}
