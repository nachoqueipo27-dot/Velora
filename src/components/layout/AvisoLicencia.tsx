import { useLicenciaStore } from '../../lib/licencia'
import { BotonAviso, ChipAviso } from './ChipAviso'

/**
 * Aviso de la barra superior para los comercios que ya usaban Velora y todavía no activaron la
 * licencia: tienen 30 días desde que abrieron esta versión.
 */
export const AvisoLicencia = () => {
  const estado = useLicenciaStore(s => s.estado)
  const abrirActivacion = useLicenciaStore(s => s.setMostrarActivacion)
  if (estado?.tipo !== 'gracia') return null
  const dias = estado.diasRestantes
  const quedan = dias === 1 ? 'queda 1 día' : `quedan ${dias} días`

  return (
    <ChipAviso etiqueta={<span className="tabular-nums">Activá tu licencia · {quedan}</span>}>
      <div role="status">
        <div className="text-seccion font-medium">Activá tu licencia de Velora</div>
        <div className="mt-0.5 text-[13px] text-texto-2">Te {quedan} para activarla.</div>
      </div>
      <div className="flex justify-end">
        <BotonAviso principal onClick={() => abrirActivacion(true)}>Activar ahora</BotonAviso>
      </div>
    </ChipAviso>
  )
}
