import { useEffect, useMemo } from 'react'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useOTStore } from '../../store/otStore'
import { Pastilla, cabeceraTabla, panel } from '../../components/ui/kit'
import { numeroOT } from './comun'

/** Garantías de las OT entregadas (se crean al entregar una OT con días de garantía). */
export const GarantiasActivas = () => {
  const { garantias, cargarGarantias, ots } = useOTStore()
  useEffect(() => { void cargarGarantias() }, [cargarGarantias])

  const conDias = useMemo(() => garantias.map(g => ({
    ...g, diasRestantes: Math.ceil((new Date(g.fechaVence).getTime() - Date.now()) / 86400000),
  })), [garantias])
  const proximas = conDias.filter(g => g.diasRestantes >= 0 && g.diasRestantes <= 7).length
  const numero = (otId: number) => numeroOT(ots.find(o => o.id === otId)?.numero ?? otId)

  return (
    <div className="flex flex-col gap-3">
      {proximas > 0 && (
        <div className="flex items-center gap-2 rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-2.5 text-[13px] text-alerta">
          <AlertTriangle size={15} aria-hidden="true" /> {proximas} garantía{proximas === 1 ? '' : 's'} vence{proximas === 1 ? '' : 'n'} en los próximos 7 días
        </div>
      )}
      <section className={cn(panel, 'overflow-hidden')}>
        {conDias.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
            <ShieldCheck size={22} aria-hidden="true" />
            <p className="text-[13px]">No hay garantías activas.</p>
            <p className="text-[12px]">Se crean solas al entregar una OT con días de garantía.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-[18px] py-3.5 font-normal">Cliente</th>
                  <th className="px-2 py-3.5 font-normal">Producto</th>
                  <th className="px-2 py-3.5 font-normal">OT</th>
                  <th className="px-2 py-3.5 text-right font-normal">Días</th>
                  <th className="px-2 py-3.5 font-normal">Vence</th>
                  <th className="px-[18px] py-3.5 font-normal">Estado</th>
                </tr>
              </thead>
              <tbody>
                {conDias.map(g => (
                  <tr key={g.id} className="border-b border-borde last:border-0">
                    <td className="px-[18px] py-3 font-medium">{g.clienteNombre}</td>
                    <td className="px-2 py-3 text-texto-2">{g.productoNombre}</td>
                    <td className="px-2 py-3 font-mono text-texto-2">{numero(g.otId)}</td>
                    <td className="px-2 py-3 text-right font-mono">{g.diasGarantia}</td>
                    <td className="px-2 py-3">
                      <span className="font-mono">{new Date(g.fechaVence).toLocaleDateString('es-AR')}</span>
                      <span className={cn('ml-2 text-[12px]', g.diasRestantes < 0 ? 'text-error' : g.diasRestantes <= 7 ? 'text-alerta' : 'text-texto-3')}>
                        {g.diasRestantes < 0 ? 'vencida' : `faltan ${g.diasRestantes} días`}
                      </span>
                    </td>
                    <td className="px-[18px] py-3">
                      {g.diasRestantes < 0 ? <Pastilla tono="error">Vencida</Pastilla> : g.diasRestantes <= 7 ? <Pastilla tono="alerta">Por vencer</Pastilla> : <Pastilla tono="ok">Activa</Pastilla>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
