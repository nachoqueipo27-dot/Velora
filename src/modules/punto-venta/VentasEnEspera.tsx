import { useCallback, useEffect, useState } from 'react'
import { PauseCircle } from 'lucide-react'
import { usePosStore } from '../../store/posStore'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import { descartarVenta, retomarVenta, ventasEnEspera, type VentaEnEspera } from '../../lib/ventasEnEspera'
import { Boton } from '../../components/ui/kit'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })

/**
 * Aviso arriba del punto de venta: ventas que quedaron en espera cuando otra persona desbloqueó
 * Velora. "Retomar" la carga tal como estaba (con el POS vacío).
 */
export const AvisoVentasEnEspera = () => {
  const vacio = usePosStore(s => s.carrito.length === 0)
  const ed = useEdicion('punto-venta')
  const [ventas, setVentas] = useState<VentaEnEspera[]>([])

  const cargar = useCallback(() => {
    ventasEnEspera().then(setVentas).catch(e => console.error('ventas en espera', e))
  }, [])
  useEffect(() => { cargar() }, [cargar, vacio])

  const v = ventas[0]
  if (!v) return null

  const retomar = async () => {
    try { await retomarVenta(v.id); cargar() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo retomar la venta') }
  }
  const descartar = async () => {
    try { await descartarVenta(v.id); cargar(); toast.success('Venta en espera descartada') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo descartar') }
  }

  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-tarjeta border border-borde-fuerte bg-superficie px-4 py-2.5 text-[13px]">
      <PauseCircle size={15} className="shrink-0 text-texto-2" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        Venta en espera de <span className="font-medium">{v.empleadoNombre}</span>
        <span className="text-texto-2"> · {v.productos} producto{v.productos === 1 ? '' : 's'} · desde las <span className="font-mono">{hora(v.creadoEn)}</span></span>
        {ventas.length > 1 && <span className="text-texto-2"> · y {ventas.length - 1} más</span>}
      </span>
      <span className="flex shrink-0 gap-2">
        <Boton className="h-8 px-3" onClick={() => void descartar()} {...ed}>Descartar</Boton>
        <Boton principal className="h-8 px-3" onClick={() => void retomar()}
          {...('disabled' in ed ? ed : vacio ? {} : { disabled: true, title: 'Terminá o vaciá la venta actual antes de retomar otra' })}>
          Retomar
        </Boton>
      </span>
    </div>
  )
}
