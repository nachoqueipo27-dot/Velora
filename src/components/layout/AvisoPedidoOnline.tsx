import { Bell } from 'lucide-react'
import { usePedidosOnline } from '../../lib/catalogo/pedidos'
import { useNavigationStore } from '../../store/navigationStore'

// El aviso de un pedido online (52, PedidosOnline.dc.html): "Pedido nuevo · #1043" (o el comprobante de
// una transferencia) arriba a la derecha, con Ver pedido y Más tarde. Suena al llegar (lib/catalogo/pedidos).

export const AvisoPedidoOnline = () => {
  const aviso = usePedidosOnline(s => s.aviso)
  if (!aviso) return null
  const cerrar = () => usePedidosOnline.setState({ aviso: null })
  const ver = () => { cerrar(); useNavigationStore.getState().pedir({ modulo: 'punto-venta', seccion: 'pedidos', nombre: aviso.id }) }
  return (
    <div role="status" className="fixed right-10 top-16 z-[90] flex w-[380px] gap-3 rounded-[16px] bg-texto p-4 text-superficie shadow-xl animate-fade-slide-down">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-acento text-white"><Bell size={20} aria-hidden="true" /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <b className="text-[15px]">{aviso.titulo}</b>
        <span className="text-[13px] text-borde-fuerte">{aviso.linea1}</span>
        <span className="text-[12.5px] font-semibold text-ok-suave">{aviso.linea2}</span>
        <span className="mt-2 flex gap-2">
          <button type="button" onClick={ver} className="h-9 rounded-control bg-acento px-3.5 text-[13px] font-semibold text-white hover:opacity-90">Ver pedido</button>
          <button type="button" onClick={cerrar} className="h-9 rounded-control border border-texto-2 px-3 text-[13px] font-semibold text-superficie hover:bg-texto-2/40">Más tarde</button>
        </span>
      </span>
    </div>
  )
}
