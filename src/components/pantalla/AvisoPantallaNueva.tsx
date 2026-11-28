import { MonitorUp } from 'lucide-react'
import { usePantallaStore } from '../../lib/pantalla/monitores'
import { usePermiso } from '../../lib/permisos'
import { useNavigationStore } from '../../store/navigationStore'
import { Boton } from '../ui/kit'

/** "Se conectó una pantalla. ¿Configurarla?" (abajo a la derecha, sin tapar la venta). */
export const AvisoPantallaNueva = () => {
  const { nueva, descartarAviso } = usePantallaStore()
  const puede = usePermiso('configuracion') === 'editar'
  if (!nueva) return null
  const configurar = () => {
    descartarAviso()
    useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'pantalla' })
  }
  return (
    <div role="status" className="fixed bottom-12 right-5 z-[90] flex w-[340px] flex-col gap-3 rounded-panel border border-borde bg-superficie p-4 text-cuerpo text-texto shadow-lg animate-modal-in">
      <div className="flex items-start gap-3">
        <MonitorUp size={18} className="mt-0.5 shrink-0 text-acento" aria-hidden="true" />
        <span>
          <span className="block font-medium">Se conectó una pantalla. ¿Configurarla?</span>
          <span className="block text-[12px] text-texto-2">{nueva.ancho} × {nueva.alto} · podés mostrarle la venta al cliente o pasar videos.</span>
        </span>
      </div>
      <div className="flex justify-end gap-2">
        <Boton className="h-8 px-3" onClick={descartarAviso}>Ahora no</Boton>
        {puede && <Boton principal className="h-8 px-3" onClick={configurar}>Configurar</Boton>}
      </div>
    </div>
  )
}
