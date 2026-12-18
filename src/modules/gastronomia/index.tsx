import { useEffect, useState } from 'react'
import { useNavigationStore } from '../../store/navigationStore'
import { conSalon, useGastronomia } from '../../lib/gastronomia/config'
import { useModulo } from '../../lib/modulos'
import { FuncionApagada } from '../../components/ui/FuncionApagada'
import { PestanasPedidos } from './PestanasPedidos'
import { Carta } from './Carta'
import { Salon } from './Salon'
import { PedidosCarta } from './PedidosCarta'
import { ComandasEnVivo } from './ComandasEnVivo'

// Gastronomía: lo que el menú llama "Salón y pedidos" (59). Cuatro secciones: El salón (módulo Salón y
// mesas, con el modo "Salón con mesas"), Comandas en vivo (58), y Pedidos de la carta (55) y la Carta de
// todos los días (54), que son de la Carta QR y se abren desde Pedidos online con las pestañas de arriba.
// El menú las abre con pedir { seccion: 'salon' | 'comandas' | 'pedidos' | 'carta' }.
type Vista = 'salon' | 'comandas' | 'pedidos' | 'carta'

const Gastronomia = () => {
  const conMesas = useGastronomia(s => conSalon(s.config))
  const conSalonPrendido = useModulo('salon'), conComandas = useModulo('comandas'), conCarta = useModulo('carta')
  const seVeVista: Record<Vista, boolean> = { salon: conSalonPrendido && conMesas, comandas: conComandas, pedidos: conCarta && conMesas, carta: conCarta }
  const [vista, setVista] = useState<Vista>('salon')
  const [abrir, setAbrir] = useState<string | null>(null)
  const pedido = useNavigationStore(s => s.pedido)
  const setSubseccion = useNavigationStore(s => s.setSubseccion)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('gastronomia')
    if (!p) return
    if (p.seccion === 'salon' || p.seccion === 'comandas' || p.seccion === 'pedidos' || p.seccion === 'carta') setVista(p.seccion)
    setAbrir(p.seccion === 'pedidos' ? p.nombre ?? null : null)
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
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
      <div className="px-1"><PestanasPedidos activa="carta" /></div>
      <header className="flex shrink-0 flex-col gap-1 px-1">
        <span className="text-[13px] text-texto-2">Gastronomía</span>
        <h1 className="text-[26px] font-semibold leading-none tracking-[-0.02em]">Carta</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4">
        <Carta />
      </div>
    </div>
  )
}

export default Gastronomia
