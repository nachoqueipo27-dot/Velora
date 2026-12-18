import { useNavigationStore, conGastronomia } from '../../store/navigationStore'
import { conSalon, useGastronomia } from '../../lib/gastronomia/config'
import { modulosVisiblesDe, useRubros } from '../../lib/modulos'
import { Segmentado } from '../../components/ui/kit'

// 59: en gastronomía el menú tiene un solo "Pedidos online". Estas pestañas, arriba de las tres pantallas,
// llevan a lo que piden las mesas (Pedidos de la carta), lo que entra por internet (para llevar y la
// tienda) y la Carta de todos los días. En los demás rubros no aparecen.

type Pestana = 'mesas' | 'internet' | 'carta'

export const PestanasPedidos = ({ activa }: { activa: Pestana }) => {
  const modulos = modulosVisiblesDe(useRubros())
  const visibles = useNavigationStore(s => s.modulosVisibles)
  const pedir = useNavigationStore(s => s.pedir)
  const conMesas = useGastronomia(s => conSalon(s.config))
  const conCarta = modulos.includes('carta') && visibles.includes('gastronomia')
  const opciones: { id: Pestana; label: string }[] = [
    ...(conCarta && conMesas ? [{ id: 'mesas' as const, label: 'De las mesas' }] : []),
    ...(visibles.includes('punto-venta') ? [{ id: 'internet' as const, label: 'Por internet' }] : []),
    ...(conCarta ? [{ id: 'carta' as const, label: 'Carta' }] : []),
  ]
  if (!conGastronomia(modulos) || opciones.length < 2) return null
  const ir = (id: Pestana) => pedir(id === 'internet' ? { modulo: 'punto-venta', seccion: 'pedidos' } : { modulo: 'gastronomia', seccion: id === 'mesas' ? 'pedidos' : 'carta' })
  return (
    <div data-ayuda="pedidos-pestanas" className="shrink-0">
      <Segmentado etiqueta="Pedidos y carta" valor={activa} onCambiar={ir} opciones={opciones} />
    </div>
  )
}
