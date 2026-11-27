import { useState } from 'react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { anotarMotivo, tonoDiferencia } from '../../lib/caja/cierre'
import type { CierreCaja } from '../../types/caja'
import { Boton, Pastilla, campo } from './ui'

const money = formatearPesos

/** El detalle de un cierre del historial: esperado, contado y diferencia por medio, fondo y retiro. */
export const DetalleCierre = ({ c, ve, umbral, cuentas, onCambio }: {
  c: CierreCaja; ve: boolean; umbral: number; cuentas: { id: number; nombre: string }[]; onCambio: () => void
}) => {
  const ed = useEdicion('caja-diaria')
  const [motivo, setMotivo] = useState('')
  if (c.efectivoContado == null) {
    return <p className="text-[13px] text-texto-2">Cierre de antes del cierre ciego (sin conteo).{c.notas ? ` Notas: ${c.notas}` : ''}</p>
  }
  const filas: { medio: string; esperado: number | null; contado: number; dif: number | null }[] = [
    { medio: 'Efectivo', esperado: c.efectivoEsperado, contado: c.efectivoContado, dif: c.diferenciaEfectivo },
    ...(c.mpEsperado != null
      ? [{ medio: 'Mercado Pago (QR y alias)', esperado: c.mpEsperado, contado: c.mpContado ?? 0, dif: c.diferenciaMp },
         { medio: 'Transferencias a otras cuentas', esperado: (c.transferenciaContado ?? 0) - (c.diferenciaTransferencia ?? 0), contado: c.transferenciaContado ?? 0, dif: c.diferenciaTransferencia }]
      : [{ medio: 'Transferencias + Mercado Pago', esperado: c.totalTransferencia, contado: (c.transferenciaContado ?? 0) + (c.mpContado ?? 0), dif: c.diferenciaTransferencia }]),
    { medio: 'Tarjeta', esperado: c.totalTarjeta, contado: c.tarjetaContado ?? 0, dif: c.diferenciaTarjeta },
  ]
  const hayDif = filas.some(f => (f.dif ?? 0) !== 0)
  const destino = c.retiroDestino === 'dueno' ? 'retiro del dueño' : cuentas.find(x => String(x.id) === c.retiroDestino)?.nombre ?? 'Finanzas'

  const guardar = async () => {
    try { await anotarMotivo(c.id, motivo); toast.success('Motivo guardado'); onCambio() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <table className="w-full border-collapse tabular-nums">
        <thead><tr className="text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
          <th className="py-1.5 font-normal">Medio</th>
          {ve && <th className="py-1.5 text-right font-normal">Esperado</th>}
          <th className="py-1.5 text-right font-normal">Contado</th>
          {ve && <th className="py-1.5 text-right font-normal">Diferencia</th>}
        </tr></thead>
        <tbody>
          {filas.map(f => (
            <tr key={f.medio} className="border-t border-borde">
              <td className="py-2">{f.medio}</td>
              {ve && <td className="py-2 text-right font-mono text-texto-2">{f.esperado != null ? money(f.esperado) : '—'}</td>}
              <td className="py-2 text-right font-mono">{money(f.contado)}</td>
              {ve && <td className="py-2 text-right">
                <Pastilla tono={tonoDiferencia(f.dif ?? 0, umbral)}>{(f.dif ?? 0) === 0 ? 'Justo' : `${(f.dif ?? 0) < 0 ? 'Faltaron' : 'Sobraron'} ${money(Math.abs(f.dif ?? 0))}`}</Pastilla>
              </td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid gap-x-6 gap-y-1 text-texto-2 sm:grid-cols-2">
        <span>Fondo inicial: <span className="font-mono text-texto">{money(c.fondoInicial ?? 0)}</span></span>
        <span>Fondo para mañana: <span className="font-mono text-texto">{money(c.fondoManana ?? 0)}</span></span>
        {!!c.retiro && <span>Retiro: <span className="font-mono text-texto">{money(c.retiro)}</span> · {destino}</span>}
        <span>Contó: {c.contadoPor ?? c.cerradoPor} · Cerró: {c.cerradoPor}</span>
        {c.notas && <span className="sm:col-span-2">Notas: {c.notas}</span>}
      </div>
      {ve && hayDif && (c.motivoDiferencia ? (
        <p className="text-texto-2">Motivo de la diferencia: <span className="text-texto">{c.motivoDiferencia}</span></p>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-control border border-alerta/30 bg-alerta-suave p-2.5">
          <span className="text-alerta">Diferencia sin motivo (la contó alguien que no ve las diferencias).</span>
          <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Motivo" maxLength={200} className={cn(campo, 'h-8 min-w-[200px] flex-1')} />
          <Boton className="h-8 px-3" onClick={() => void guardar()} disabled={!motivo.trim()} {...ed}>Guardar motivo</Boton>
        </div>
      ))}
    </div>
  )
}
