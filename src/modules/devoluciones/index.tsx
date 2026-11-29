import { conCaja } from '../../lib/numeracion'
import { useEffect, useState } from 'react'
import { useNavigationStore } from '../../store/navigationStore'
import { RotateCcw } from 'lucide-react'
import { useEdicion } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { HistorialDevoluciones } from './HistorialDevoluciones'
import { ModalDevolucion } from './ModalDevolucion'

// Devoluciones como ítem propio del menú (desde 2.1.0): el historial de todas las devoluciones y
// "Nueva devolución" (busca la venta del POS o la OT). Son las mismas piezas que ya se usaban en
// Órdenes de trabajo y en la ficha del cliente.
const Devoluciones = () => {
  const ed = useEdicion('devoluciones')
  const [nueva, setNueva] = useState(false)
  const [ventaNumero, setVentaNumero] = useState<number | undefined>()
  const [otNumero, setOtNumero] = useState<number | undefined>()

  // Otra pantalla (la Caja, el ticket escaneado) pide la devolución de una venta del POS.
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('devoluciones')
    if (p?.seccion === 'venta' && p.id) { setOtNumero(undefined); setVentaNumero(p.id); setNueva(true) }
    if (p?.seccion === 'ot' && p.id) { setVentaNumero(undefined); setOtNumero(p.id); setNueva(true) }
  }, [pedido])

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-1">
        <p className="text-seccion text-texto-2">Devoluciones y cambios de ventas del punto de venta y de órdenes de trabajo.</p>
        <button type="button" onClick={() => { setVentaNumero(undefined); setOtNumero(undefined); setNueva(true) }} {...ed}
          className="flex h-10 items-center gap-2 rounded-pastilla bg-texto px-4 font-medium text-superficie hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
          <RotateCcw size={15} /> Nueva devolución
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <HistorialDevoluciones />
      </div>
      <ModalDevolucion open={nueva} onClose={() => setNueva(false)} ventaNumeroInicial={ventaNumero} otNumeroInicial={otNumero}
        onDevolucion={d => toast.success(`Devolución #${conCaja(d.numero, 3)} registrada`)} />
    </div>
  )
}

export default Devoluciones
