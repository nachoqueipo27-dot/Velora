import { Power } from 'lucide-react'
import { moduloPorId, type ModuloId } from '../../lib/rubros'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNavigationStore } from '../../store/navigationStore'
import { Boton } from './kit'

/** Se llegó por un link a una pantalla de un módulo apagado (59). Solo el dueño lo puede sumar. */
export const FuncionApagada = ({ modulo }: { modulo: ModuloId }) => {
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const m = moduloPorId(modulo)
  return (
    <div className="flex h-full items-center justify-center p-6 text-center">
      <div className="flex max-w-sm flex-col items-center gap-3 rounded-panel border border-borde bg-superficie px-8 py-7">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-superficie-suave">
          <Power size={20} className="text-texto-2" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-titulo font-semibold text-texto">Esta función no está prendida</p>
          <p className="text-cuerpo text-texto-2">
            {m && <><strong className="font-medium text-texto">{m.nombre}</strong>: {m.ayuda} </>}
            {soyDueno ? 'Se suma en Configuración → Más funciones.' : 'Si la necesitás, pedísela al dueño.'}
          </p>
        </div>
        {soyDueno && <Boton principal onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'mas-funciones' })}>Ir a Más funciones</Boton>}
      </div>
    </div>
  )
}
