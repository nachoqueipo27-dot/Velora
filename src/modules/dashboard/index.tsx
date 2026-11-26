import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useDashboardStore } from '../../store/dashboardStore'
import { useSessionStore } from '../../store/sessionStore'
import { VistaGeneral } from './VistaGeneral'
import { EstadoSalud } from './EstadoSalud'
import { RefreshCw } from 'lucide-react'

type Tab = 'general' | 'salud'

const fechaLarga = () => new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
const saludo = () => { const h = new Date().getHours(); return h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches' }

// Inicio (Inicio.dc.html): fecha, saludo con el nombre y dos vistas (Hoy y Estado de salud).
const Dashboard = () => {
  const { cargarDashboard, loading } = useDashboardStore()
  const nombre = useSessionStore(s => s.usuario?.nombre)
  const [tab, setTab] = useState<Tab>('general')

  // Carga automática al montar (respeta caché < 5 min internamente).
  useEffect(() => { cargarDashboard() }, [cargarDashboard])

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-1 pt-1">
        <div>
          <div className="font-mono text-etiqueta uppercase text-texto-3">{fechaLarga()}</div>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">{saludo()}{nombre ? `, ${nombre.split(' ')[0]}` : ''}</h1>
        </div>
        <div className="flex items-center gap-2">
          <div role="tablist" aria-label="Vista" className="flex gap-1 rounded-tarjeta bg-superficie-suave p-1">
            {([['general', 'Hoy'], ['salud', 'Estado de salud']] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={cn('h-8 rounded-control px-3.5 text-[13px] transition-colors',
                  tab === id ? 'border border-borde-fuerte bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => cargarDashboard(true)} disabled={loading} title="Actualizar"
            className="flex h-10 items-center gap-1.5 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px] text-texto-2 hover:text-texto disabled:opacity-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualizar
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === 'general' ? <VistaGeneral /> : <EstadoSalud />}
      </div>
    </div>
  )
}

export default Dashboard
