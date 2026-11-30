import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { esMultilocal, useAlcanceStore } from '../../lib/alcance'
import { numeracionDeCaja, type FilaNumeracion } from '../../lib/documentos/numeracion'
import { campo, panel } from '../../components/ui/kit'
import { Chip } from './comun'

// Documentos → Numeración (Documentos.dc.html, vista "numeracion"). Solo lectura: muestra la
// numeración que ya existe (no la cambia).

export const Numeracion = () => {
  const info = useAlcanceStore(s => s.info)
  const [caja, setCaja] = useState<string>('')
  const [filas, setFilas] = useState<FilaNumeracion[]>([])
  useEffect(() => { void useAlcanceStore.getState().cargar() }, [])
  const multi = esMultilocal(info)
  const cajas = multi ? info!.cajas.map(c => ({ equipo: c.equipo, nro: c.nroCaja, label: `${c.nombre ?? `Caja ${c.nroCaja ?? '?'}`} · ${info!.locales.find(l => l.id === c.localId)?.nombre ?? ''}` })) : [{ equipo: info?.yo ?? 'local', nro: null as number | null, label: 'Esta PC' }]
  const elegida = cajas.find(c => c.equipo === caja) ?? cajas.find(c => c.equipo === info?.yo) ?? cajas[0]
  useEffect(() => { if (elegida) void numeracionDeCaja(elegida.equipo, elegida.nro).then(setFilas) }, [elegida?.equipo, elegida?.nro]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <section className={cn(panel, 'flex flex-wrap items-end justify-between gap-3 px-[18px] py-4')}>
        <div><h1 className="text-[24px] font-semibold tracking-tight">Numeración</h1><p className="mt-1 text-[13.5px] text-texto-2">Por qué número va cada documento. Cada caja numera por su cuenta, así nunca se repiten.</p></div>
        <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Caja
          <select value={elegida?.equipo ?? ''} onChange={e => setCaja(e.target.value)} className={cn(campo, 'min-w-[200px]')} disabled={!multi}>
            {cajas.map(c => <option key={c.equipo} value={c.equipo}>{c.label}</option>)}
          </select>
        </label>
      </section>
      <section className={cn(panel, 'overflow-x-auto')}>
        <table className="w-full min-w-[760px] border-collapse text-[14px]">
          <thead><tr className="text-left font-mono text-[11px] tracking-[0.05em] text-texto-3">
            <th scope="col" className="px-[18px] py-3 font-medium">DOCUMENTO</th><th scope="col" className="px-2 py-3 font-medium">PREFIJO</th><th scope="col" className="px-2 py-3 font-medium">ÚLTIMO</th>
            <th scope="col" className="px-2 py-3 font-medium">PRÓXIMO</th><th scope="col" className="py-3 pl-2 pr-[18px] font-medium">QUIÉN LO MANEJA</th>
          </tr></thead>
          <tbody>
            {filas.map(f => (
              <tr key={f.documento + f.prefijo} className="border-t border-borde">
                <th scope="row" className="px-[18px] py-[13px] text-left font-medium">{f.documento}</th>
                <td className="px-2 py-[13px] font-mono">{f.prefijo}</td>
                <td className="px-2 py-[13px] font-mono text-texto-2">{f.ultimo ?? '—'}</td>
                <td className="px-2 py-[13px] font-mono font-semibold">{f.proximo}</td>
                <td className="py-[13px] pl-2 pr-[18px]"><Chip tono={f.quien === 'ARCA' ? 'info' : 'neutro'}>{f.quien}</Chip></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="rounded-tarjeta border border-acento/40 bg-acento-suave px-3.5 py-3 text-[13.5px] leading-normal">
        <strong className="font-semibold">Ojo:</strong> los números de facturas y notas los da ARCA y no se pueden cambiar. Esta versión muestra la numeración sin cambiarla: el prefijo de cada caja es su número de caja.
      </div>
    </>
  )
}
