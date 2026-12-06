import { useEffect, useState } from 'react'
import { useSessionStore } from '../../store/sessionStore'
import { SelectorAlcance, useAlcance } from '../../components/ui/SelectorAlcance'
import { ParaAtender } from './ParaAtender'

// Inicio (Inicio.dc.html, 45): un tablero de lo que hay que atender hoy y de lo último de la app.
// Los números del día (ventas de hoy, en caja, ventas por hora) y el Estado de salud están en Reportes.

const fechaYHora = (d: Date) => {
  const f = d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
  const h = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
  return `${f} · ${h}`.toUpperCase()
}
const saludo = (d: Date) => { const h = d.getHours(); return h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches' }

/** La hora del encabezado, al minuto. */
function useAhora(): Date {
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 30000); return () => clearInterval(t) }, [])
  return ahora
}

const Dashboard = () => {
  const nombre = useSessionStore(s => s.usuario?.nombre)
  const ahora = useAhora()
  // Multi-local: de qué local (lib/alcance, pantalla 'inicio'). Con 1 PC el selector no aparece;
  // Encargado y Cajero ven solo su local.
  const { clave } = useAlcance('inicio')

  return (
    <div className="flex h-full flex-col gap-3.5 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-1 pt-2">
        <div>
          <div className="font-mono text-etiqueta text-texto-3">{fechaYHora(ahora)}</div>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">{saludo(ahora)}{nombre ? `, ${nombre.split(' ')[0]}` : ''}</h1>
        </div>
        <SelectorAlcance pantalla="inicio" />
      </header>

      <ParaAtender clave={clave} />
    </div>
  )
}

export default Dashboard
