import { Segmentado } from '../../components/ui/kit'
import ListaPrecios from '../lista-precios'

// Productos y precios para un rol con permiso de Precios pero sin Productos y precios (42e): solo la
// pestaña Precios (la Lista de precios de antes), sin el resto del inventario.

export const SoloPrecios = () => (
  <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
    <Segmentado etiqueta="Secciones de Productos y precios" valor="precios" onCambiar={() => {}} opciones={[{ id: 'precios', label: 'Precios' }]} />
    <ListaPrecios incrustada />
  </div>
)
