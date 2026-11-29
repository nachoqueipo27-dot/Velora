import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { panel, Boton } from '../../../components/ui/kit'
import { paquetesDeCliente, type PaqueteDelCliente } from '../../../lib/agenda/paquetes'

// Paquetes del cliente en su ficha (39c, FichaCliente.dc.html): sesiones usadas, vencimiento y la
// próxima sesión sugerida (la última más la frecuencia del paquete).

const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')

export const PaquetesDelCliente = ({ clienteId, onDarTurno }: { clienteId: number; onDarTurno: () => void }) => {
  const [lista, setLista] = useState<PaqueteDelCliente[]>([])
  useEffect(() => { paquetesDeCliente(clienteId).then(setLista).catch(() => setLista([])) }, [clienteId])
  if (!lista.length) return null
  const activos = lista.filter(p => p.estado === 'activo')
  return (
    <section aria-label="Paquetes" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
      <h2 className="text-[15px] font-semibold">Paquetes</h2>
      {lista.slice(0, 4).map(p => {
        const sugerida = p.estado === 'activo' && p.frecuenciaSemanas
          ? new Date(new Date(p.ultimaSesion ?? p.compradoEn).getTime() + p.frecuenciaSemanas * 7 * 86400000) : null
        return (
          <div key={p.id} className={cn('flex flex-col gap-1.5', p.estado !== 'activo' && 'opacity-60')}>
            <div className="flex items-baseline justify-between gap-2 text-[13px]"><strong className="font-semibold">{p.nombre}</strong><span className="font-mono text-texto-2">{p.usadas} de {p.sesiones}</span></div>
            <div aria-hidden="true" className="flex gap-1">
              {Array.from({ length: p.sesiones }, (_, i) => <span key={i} className={cn('h-1.5 flex-1 rounded-full', i < p.usadas ? 'bg-acento' : 'bg-superficie-suave')} />)}
            </div>
            <div className="text-[12px] text-texto-2">
              {p.estado === 'activo' ? `Le quedan ${p.sesiones - p.usadas}${p.venceEn ? ` · vence el ${fecha(p.venceEn)}` : ''}${sugerida ? ` · próxima sesión sugerida: ${sugerida.getDate()}/${sugerida.getMonth() + 1}` : ''}`
                : p.estado === 'vencido' ? `Venció el ${fecha(p.venceEn)}` : 'Terminado'}
            </div>
          </div>
        )
      })}
      {activos.length > 0 && <Boton onClick={onDarTurno}>Agendar la próxima sesión</Boton>}
    </section>
  )
}
