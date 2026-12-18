import { useEffect, useState } from 'react'
import { useNavigationStore } from '../../store/navigationStore'
import { conSalon, useGastronomia } from '../../lib/gastronomia/config'
import { useModulo } from '../../lib/modulos'
import { FuncionApagada } from '../../components/ui/FuncionApagada'
import { PestanasPedidos } from './PestanasPedidos'
import { EditorCarta } from './carta/EditorCarta'
import { Salon } from './Salon'
import { PedidosCarta } from './PedidosCarta'
import { ComandasEnVivo } from './ComandasEnVivo'

// Gastronomía: lo que el menú llama "Salón y pedidos" (59). Cuatro secciones: El salón (módulo Salón y
// mesas, con el modo "Salón con mesas"), Comandas en vivo (58), y Pedidos de la carta (55) y la Carta
// (61: el editor, en carta/), que son de la Carta QR y se abren desde Pedidos online con las pestañas de arriba.
// El menú las abre con pedir { seccion: 'salon' | 'comandas' | 'pedidos' | 'carta' }.
type Vista = 'salon' | 'comandas' | 'pedidos' | 'carta'

const Gastronomia = () => {
  const conMesas = useGastronomia(s => conSalon(s.config))
  const conSalonPrendido = useModulo('salon'), conComandas = useModulo('comandas'), conCarta = useModulo('carta')
  const seVeVista: Record<Vista, boolean> = { salon: conSalonPrendido && conMesas, comandas: conComandas, pedidos: conCarta && conMesas, carta: conCarta }
  const [vista, setVista] = useState<Vista>('salon')
  const [abrir, setAbrir] = useState<string | null>(null)
  // 61: «Editar en la carta» (ficha del producto) entra con ese plato abierto.
  const [plato, setPlato] = useState<number | null>(null)
  const pedido = useNavigationStore(s => s.pedido)
  const setSubseccion = useNavigationStore(s => s.setSubseccion)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('gastronomia')
    if (!p) return
    if (p.seccion === 'salon' || p.seccion === 'comandas' || p.seccion === 'pedidos' || p.seccion === 'carta') setVista(p.seccion)
    setAbrir(p.seccion === 'pedidos' ? p.nombre ?? null : null)
    setPlato(p.seccion === 'carta' ? p.id ?? null : null)
  }, [pedido])
  const primera = (['salon', 'pedidos', 'carta', 'comandas'] as const).find(v => seVeVista[v]) ?? 'carta'
  const actual: Vista = seVeVista[vista] ? vista : vista === 'pedidos' && conCarta ? 'carta' : primera
  useEffect(() => { setSubseccion(actual) }, [actual, setSubseccion])
  useEffect(() => () => setSubseccion(null), [setSubseccion])

  if (!conCarta && actual === 'carta') return <FuncionApagada modulo="salon" />
  if (actual === 'salon' || actual === 'pedidos' || actual === 'comandas') {
    return (
      <div className="flex h-full flex-col gap-5 overflow-y-auto bg-fondo px-8 py-7 text-cuerpo text-texto">
        {actual === 'pedidos' && <PestanasPedidos activa="mesas" />}
        {actual === 'salon'
          ? <Salon onVerRonda={id => { setAbrir(id); setVista('pedidos') }} onVerPedidos={() => { setAbrir(null); setVista('pedidos') }} onVerComandas={conComandas ? () => setVista('comandas') : undefined} />
          : actual === 'comandas'
            ? <ComandasEnVivo onVerRonda={id => { setAbrir(id); setVista('pedidos') }} onVerSalon={seVeVista.salon ? () => setVista('salon') : undefined} />
            : <PedidosCarta abrir={abrir} onVolver={seVeVista.salon ? () => setVista('salon') : undefined} />}
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col gap-3.5 overflow-hidden bg-fondo px-5 py-[18px] text-cuerpo text-texto">
      <PestanasPedidos activa="carta" />
      <EditorCarta abrir={plato} onAbierto={() => setPlato(null)} />
    </div>
  )
}

export default Gastronomia
