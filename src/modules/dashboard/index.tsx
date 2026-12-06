import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useSessionStore } from '../../store/sessionStore'
import { SelectorAlcance, useAlcance } from '../../components/ui/SelectorAlcance'
import { ParaAtender, useVeModulos } from './ParaAtender'
import { Actualizaciones, MisCajasYLocales, Proximos, TareasDeHoy, useMisCajas } from './Tarjetas'

// Inicio (Inicio.dc.html, 45): un tablero de lo que hay que atender hoy y de lo último de la app.
// Arriba "Para atender"; abajo Mis cajas y locales (multi-local), Próximos turnos, Tareas de hoy y
// Actualizaciones. Los números del día (ventas de hoy, en caja, ventas por hora) y el Estado de
// salud están en Reportes.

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
  const ve = useVeModulos()
  const cajas = useMisCajas(clave)

  // Las tarjetas que van (sin multi-local no hay "Mis cajas y locales"; sin Agenda, las próximas
  // entregas de OT; sin ninguna de las dos, no hay tarjeta y las demás ocupan el lugar).
  const proximos = ve.agenda ? 'turnos' : ve.ot ? 'entregas' : null
  const tarjetas = [
    cajas ? <MisCajasYLocales key="cajas" datos={cajas} /> : null,
    proximos ? <Proximos key="proximos" tipo={proximos} clave={clave} /> : null,
    <TareasDeHoy key="tareas" clave={clave} />,
    <Actualizaciones key="act" />,
  ].filter(Boolean)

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

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {tarjetas.map((t, i) => (
          // Con un número impar de tarjetas, la última ocupa todo el ancho.
          <div key={t!.key ?? i} className={cn('flex min-w-0 flex-col [&>section]:flex-1', tarjetas.length % 2 === 1 && i === tarjetas.length - 1 && 'lg:col-span-2')}>{t}</div>
        ))}
      </div>
    </div>
  )
}

export default Dashboard
