import { usePosStore } from '../../store/posStore'
import { ItemCarrito } from './components/ItemCarrito'
import { ShoppingCart } from 'lucide-react'

export const Carrito = () => {
  const { carrito } = usePosStore()

  if (carrito.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-superficie-suave"><ShoppingCart size={20} className="text-texto-3" /></div>
        <p className="text-seccion text-texto-2">Agregá productos para comenzar</p>
        <p className="text-[12px] text-texto-3">Escaneá un código o tocá un producto.</p>
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {carrito.map(item => <ItemCarrito key={item.productoId} item={item} />)}
    </div>
  )
}
