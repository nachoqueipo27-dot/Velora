import { useEtiquetasStore } from '../../store/etiquetasStore'
import { useNavigationStore } from '../../store/navigationStore'
import { usePermiso } from '../../lib/permisos'
import { useModulo } from '../../lib/modulos'
import { toast } from '../../store/toastStore'
import { BotonAviso, ChipAviso } from './ChipAviso'

/**
 * "Cambiaron N precios. ¿Reimprimir sus etiquetas?" — solo si las etiquetas llevan precio.
 * Va en la barra superior (pastilla) y el detalle se abre al tocarla.
 * Lleva a Inventario → Imprimir etiquetas con esos productos cargados.
 */
export const AvisoReimprimir = () => {
  const { reimprimir, prefs, pedirEtiquetas, quitarDeReimprimir } = useEtiquetasStore()
  const setModule = useNavigationStore(s => s.setModule)
  const puedeEditar = usePermiso('inventario') === 'editar'
  const conCodigos = useModulo('cod')
  if (!conCodigos || !prefs.incluirPrecio || reimprimir.length === 0 || !puedeEditar) return null
  const n = reimprimir.length

  return (
    <ChipAviso etiqueta={`Reimprimir ${n} etiqueta${n === 1 ? '' : 's'}`}>
      <div role="status" aria-live="polite">
        <div className="text-seccion font-medium">Cambiaron {n} precio{n === 1 ? '' : 's'}</div>
        <div className="mt-0.5 text-[13px] text-texto-2">
          {n === 1 ? 'Su etiqueta tiene' : 'Sus etiquetas tienen'} el precio viejo. ¿{n === 1 ? 'La' : 'Las'} reimprimís?
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <BotonAviso onClick={() => quitarDeReimprimir().catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'))}>Ahora no</BotonAviso>
        <BotonAviso principal onClick={() => { pedirEtiquetas(reimprimir.map(productoId => ({ productoId }))); setModule('inventario') }}>Reimprimir etiquetas</BotonAviso>
      </div>
    </ChipAviso>
  )
}
