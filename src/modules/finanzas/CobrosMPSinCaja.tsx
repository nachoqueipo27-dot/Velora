import { useCallback, useEffect, useState } from 'react'
import { Boton } from '../../components/ui/kit'
import { formatearPesos } from '../../lib/dinero'
import { cobrosSinVenta, mpDisponible, type CobroSinVenta } from '../../lib/mercadopago'
import { etiquetaMedio, horaCobro, ignorarCobro, registrarSuelto } from '../../lib/caja/cobrosSinVenta'
import { leerInfoCajas } from '../../lib/miCaja'
import { toast } from '../../store/toastStore'

// Multi-local (3.8.0): cobros de Mercado Pago que no son de ninguna caja (una transferencia que
// entró sin que ninguna caja la esperara, un QR viejo). El cierre de cada caja muestra solo los
// suyos; estos quedan acá, en una lista común, para asignarlos a mano: entran a la caja de esta PC
// como cobro suelto, o se ignoran con motivo. Con 1 PC no aparece (el cierre muestra todo).

export const CobrosMPSinCaja = ({ puedeEditar }: { puedeEditar: boolean }) => {
  const [cobros, setCobros] = useState<CobroSinVenta[]>([])
  const [ocupado, setOcupado] = useState<string | null>(null)
  const cargar = useCallback(async () => {
    try {
      const info = await leerInfoCajas()
      if (info.yo === 'local' || !mpDisponible()) return
      setCobros(await cobrosSinVenta({ comunes: true, dias: 7 }))
    } catch (e) { console.error('cobros de MP sin caja', e) }
  }, [])
  useEffect(() => { void cargar() }, [cargar])
  if (cobros.length === 0) return null

  const clave = (c: CobroSinVenta) => c.paymentId ?? c.orderId ?? `${c.fecha}-${c.monto}`
  const hacer = async (c: CobroSinVenta, que: 'suelto' | 'ignorar') => {
    const texto = window.prompt(que === 'suelto' ? 'Concepto del cobro (entra a la caja de esta PC):' : '¿Por qué se ignora? (queda en el Historial)')
    if (!texto?.trim()) return
    setOcupado(clave(c))
    try {
      if (que === 'suelto') await registrarSuelto(c, texto)
      else await ignorarCobro(c, texto)
      setCobros(l => l.filter(x => x !== c))
      toast.success(que === 'suelto' ? 'Registrado en la caja de esta PC' : 'Ignorado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo completar') }
    finally { setOcupado(null) }
  }

  return (
    <section className="flex flex-col gap-1 rounded-panel border border-alerta/30 bg-superficie px-5 py-4">
      <h2 className="m-0 text-[15px] font-semibold">Cobros de Mercado Pago sin caja</h2>
      <p className="text-[13px] text-texto-2">
        Entraron a Mercado Pago sin que ninguna caja los esperara. Cada caja ve en su cierre solo los suyos; estos se asignan a mano.
      </p>
      {cobros.map(c => (
        <div key={clave(c)} className="flex flex-wrap items-center gap-3 border-t border-borde py-2.5 text-[13px]">
          <span className="min-w-0 flex-[1_1_240px]">
            <span className="font-mono font-semibold">{formatearPesos(c.monto)}</span> · {etiquetaMedio(c)} · {new Date(c.fecha).toLocaleDateString('es-AR')} {horaCobro(c.fecha)}
            {c.paymentId && <span className="text-texto-3"> · operación {c.paymentId}</span>}
          </span>
          {puedeEditar && (
            <span className="flex shrink-0 gap-2">
              <Boton className="h-8" disabled={ocupado === clave(c)} onClick={() => void hacer(c, 'suelto')}>Registrar en esta caja</Boton>
              <Boton className="h-8" disabled={ocupado === clave(c)} onClick={() => void hacer(c, 'ignorar')}>Ignorar</Boton>
            </span>
          )}
        </div>
      ))}
    </section>
  )
}
