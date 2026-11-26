import { Lock } from 'lucide-react'

/** Se muestra en lugar de un módulo al que el rol no tiene acceso. */
export const AccesoRestringido = () => (
  <div className="flex h-full items-center justify-center p-6 text-center">
    <div className="flex max-w-sm flex-col items-center gap-3 rounded-panel border border-borde bg-superficie px-8 py-7">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-superficie-suave">
        <Lock size={20} className="text-texto-2" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-titulo font-semibold text-texto">Acceso restringido</p>
        <p className="text-cuerpo text-texto-2">
          Tu rol no tiene acceso a esta sección. Si la necesitás, pedíselo al dueño.
        </p>
      </div>
    </div>
  </div>
)
