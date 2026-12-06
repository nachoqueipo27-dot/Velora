import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { panel } from '../../components/ui/kit'
import { formatearPesos } from '../../lib/dinero'
import { comparacionesDelDia, nombreDelDia, ventasDeHoy, ventasPorHora, type ComparacionesDelDia, type VentasPorHora } from '../../lib/inicio'
import { filtroAlcance, filtroGastos } from '../../lib/alcance'
import { useCajaStore } from '../../store/cajaStore'
import { useNavigationStore } from '../../store/navigationStore'
import { CardMetrica } from '../dashboard/components/CardMetrica'
import { Comparacion } from '../dashboard/components/Comparacion'
import { GraficoVentasHora } from '../dashboard/components/GraficoVentasHora'

// Reportes → "Hoy" (45): los números del día que antes estaban en el Inicio (ventas de hoy con la
// comparación, lo que hay en la caja y las ventas por hora), con el alcance de Reportes.

const money = formatearPesos
const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? '' : 's'}`

export const HoyEnReportes = () => {
  const verCaja = useNavigationStore(s => s.modulosVisibles.includes('caja-diaria'))
  const setModule = useNavigationStore(s => s.setModule)
  const { resumenHoy, cargarCajaHoy } = useCajaStore()
  const [ventas, setVentas] = useState<{ total: number; cobros: number } | null>(null)
  const [comp, setComp] = useState<ComparacionesDelDia | null>(null)
  const [porHora, setPorHora] = useState<VentasPorHora | null>(null)

  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const filtro = { cobros: await filtroAlcance('reportes'), gastos: await filtroGastos('reportes') }
        const [v, c, h] = await Promise.all([ventasDeHoy('reportes'), comparacionesDelDia(filtro), ventasPorHora('reportes')])
        if (vivo) { setVentas(v); setComp(c); setPorHora(h) }
      } catch (e) { console.error('reportes: hoy', e) }
    })()
    return () => { vivo = false }
  }, [])
  useEffect(() => { if (verCaja) cargarCajaHoy().catch(e => console.error('reportes: caja', e)) }, [verCaja, cargarCajaHoy])

  const ticket = ventas && ventas.cobros > 0 ? Math.round(ventas.total / ventas.cobros) : 0

  return (
    <section className={cn(panel, 'flex flex-col gap-4 px-5 py-[18px]')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Hoy</h2>
        <span className="text-[12px] text-texto-2">Ventas por hora{porHora?.promedio ? ` contra el promedio de los ${nombreDelDia().replace(/o$/, 'os')}` : ''}</span>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <CardMetrica titulo="Ventas de hoy" valor={ventas?.total ?? 0} formato={money}
          subtitulo={ventas ? `${plural(ventas.cobros, 'cobro')} · ticket promedio ${money(ticket)}` : 'Cargando…'}
          extra={<Comparacion c={comp?.ingresos} />} />
        {verCaja && resumenHoy && (
          <CardMetrica titulo="En caja" valor={resumenHoy.saldoNeto} formato={money}
            subtitulo={`Esta caja · Efectivo ${money(resumenHoy.totalEfectivo)} · Transf. ${money(resumenHoy.totalTransferencia)} · Tarjeta ${money(resumenHoy.totalTarjeta)}`}
            color={resumenHoy.saldoNeto < 0 ? 'error' : 'default'} onClick={() => setModule('caja-diaria')}
            extra={<Comparacion c={comp?.saldo} />} />
        )}
      </div>
      {porHora ? <GraficoVentasHora d={porHora} /> : <p className="text-[13px] text-texto-3">Cargando…</p>}
    </section>
  )
}
