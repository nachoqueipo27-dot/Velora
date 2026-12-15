import { useEffect, useState } from 'react'
import { useNavigationStore } from '../../store/navigationStore'
import { conSalon, useGastronomia } from '../../lib/gastronomia/config'
import { Carta } from './Carta'
import { Salon } from './Salon'
import { PedidosCarta } from './PedidosCarta'
import { ComandasEnVivo } from './ComandasEnVivo'

// Gastronomía: el módulo del menú (con la función Gastronomía prendida). Cuatro secciones, cada una con
// su ítem en el menú: El salón, Comandas en vivo (58) y Pedidos de la carta (55, con el modo "Salón con
// mesas") y la Carta de todos los días (54). El menú las abre con
// pedir { seccion: 'salon' | 'comandas' | 'pedidos' | 'carta' }.
type Vista = 'salon' | 'comandas' | 'pedidos' | 'carta'

const Gastronomia = () => {
  const salon = useGastronomia(s => conSalon(s.config))
  const [vista, setVista] = useState<Vista>(salon ? 'salon' : 'carta')
  const [abrir, setAbrir] = useState<string | null>(null)
  const pedido = useNavigationStore(s => s.pedido)
  const setSubseccion = useNavigationStore(s => s.setSubseccion)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('gastronomia')
    if (!p) return
    if (p.seccion === 'salon' || p.seccion === 'comandas' || p.seccion === 'pedidos' || p.seccion === 'carta') setVista(p.seccion)
    setAbrir(p.seccion === 'pedidos' ? p.nombre ?? null : null)
  }, [pedido])
  const actual: Vista = salon ? vista : 'carta'
  useEffect(() => { setSubseccion(actual) }, [actual, setSubseccion])
  useEffect(() => () => setSubseccion(null), [setSubseccion])

  if (actual === 'salon' || actual === 'pedidos' || actual === 'comandas') {
    return (
      <div className="h-full overflow-y-auto bg-fondo px-8 py-7 text-cuerpo text-texto">
        {actual === 'salon'
          ? <Salon onVerRonda={id => { setAbrir(id); setVista('pedidos') }} onVerPedidos={() => { setAbrir(null); setVista('pedidos') }} onVerComandas={() => setVista('comandas')} />
          : actual === 'comandas'
            ? <ComandasEnVivo onVerRonda={id => { setAbrir(id); setVista('pedidos') }} onVerSalon={() => setVista('salon')} />
            : <PedidosCarta abrir={abrir} onVolver={() => setVista('salon')} />}
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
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
