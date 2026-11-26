import { useLicenciaStore } from '../../lib/licencia'

/**
 * Barra arriba de la app para los comercios que ya usaban Velora y todavía no activaron la
 * licencia: tienen 30 días desde que abrieron esta versión.
 */
export const AvisoLicencia = () => {
  const estado = useLicenciaStore(s => s.estado)
  const abrirActivacion = useLicenciaStore(s => s.setMostrarActivacion)
  if (estado?.tipo !== 'gracia') return null
  const dias = estado.diasRestantes

  return (
    <div role="status"
      className="flex items-center gap-3 px-4 py-2 border-b border-aviso-texto/15 bg-aviso-fondo text-aviso-texto text-[13px]">
      <span className="flex-1 font-medium tabular-nums">
        Activá tu licencia de Velora · {dias === 1 ? 'queda 1 día' : `quedan ${dias} días`}
      </span>
      <button onClick={() => abrirActivacion(true)}
        className="px-3 py-1 rounded-input bg-aviso-texto text-aviso-fondo text-[12px] font-semibold transition-opacity duration-150 hover:opacity-90">
        Activar ahora
      </button>
    </div>
  )
}
