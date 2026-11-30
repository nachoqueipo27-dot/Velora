import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '../../lib/utils'
import { campo } from '../../components/ui/kit'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { NOMBRE_ROL, type Rol } from '../../lib/ayuda/contenido'
import { PASOS_INICIALES, marcarManual, pasosHechos, pasosManuales, rolDeUsuario } from '../../lib/ayuda/primerosPasos'
import { irARuta } from './store'
import type { VistaAyuda } from './index'

// Primeros pasos (42b, Ayuda.dc.html vista "pasos"): por rol (por defecto, el de quien entró).
// Se tildan solos mirando los datos; los que no se pueden detectar se tildan tocando el círculo.

export const PrimerosPasos = ({ ir }: { ir: (v: VistaAyuda) => void }) => {
  const usuario = useAuthGlobalStore(s => s.usuario)
  const [rol, setRol] = useState<Rol>(() => rolDeUsuario(usuario))
  const [hechos, setHechos] = useState<Set<string> | null>(null)
  const [vuelta, setVuelta] = useState(0)
  useEffect(() => {
    let vivo = true
    setHechos(null)
    void pasosHechos(rol).then(h => { if (vivo) setHechos(h) })
    return () => { vivo = false }
  }, [rol, vuelta])

  const pasos = PASOS_INICIALES[rol]
  const n = hechos ? pasos.filter(p => hechos.has(p.id)).length : 0
  const actual = hechos ? pasos.find(p => !hechos.has(p.id))?.id : undefined
  const manual = pasosManuales()
  const alternar = (id: string, hecho: boolean) => { marcarManual(id, !hecho); setVuelta(v => v + 1) }

  return (
    <section className="flex flex-col gap-[18px] rounded-[20px] border border-borde bg-superficie px-7 py-[26px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Primeros pasos</h1>
          <p className="mt-1.5 text-[14px] text-texto-2">Lo que hay que dejar listo para usar Velora tranquilo. Se tildan solos cuando los hacés.</p>
        </div>
        <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Ver los pasos de
          <select value={rol} onChange={e => setRol(e.target.value as Rol)} className={cn(campo, 'min-w-[180px] text-[14px]')}>
            {(Object.keys(NOMBRE_ROL) as Rol[]).map(r => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-3.5">
        <div className="h-2.5 flex-1 overflow-hidden rounded-[5px] bg-superficie-suave">
          <div className="h-full bg-ok transition-all" style={{ width: `${Math.round((n / pasos.length) * 100)}%` }} />
        </div>
        <span className="text-[14px] font-medium">{hechos ? `${n} de ${pasos.length}` : 'Revisando…'}</span>
      </div>

      <ol className="flex flex-col gap-2.5">
        {pasos.map((p, i) => {
          const ok = !!hechos?.has(p.id)
          const esActual = p.id === actual
          // Se tilda a mano si no se puede detectar (o si ya se había tildado a mano).
          const aMano = !p.detectar || manual.has(p.id)
          return (
            <li key={p.id} className={cn('flex flex-wrap items-center gap-4 rounded-tarjeta border px-[18px] py-4', esActual ? 'border-texto' : 'border-borde', ok ? 'bg-fondo' : 'bg-superficie')}>
              <button type="button" disabled={!aMano || !hechos} onClick={() => alternar(p.id, ok)}
                title={aMano ? (ok ? 'Destildar' : 'Tildar: ya lo hice') : 'Se tilda solo cuando lo hacés'}
                aria-label={ok ? `${p.titulo}: hecho` : `${p.titulo}: pendiente`}
                className={cn('flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[13px] font-semibold disabled:cursor-default',
                  ok ? 'bg-ok text-white' : esActual ? 'bg-texto text-superficie' : 'border-2 border-borde-fuerte text-texto-3')}>
                {ok ? <Check size={15} /> : i + 1}
              </button>
              <div className="min-w-0 flex-1">
                <div className={cn('text-[15.5px] font-semibold', ok ? 'text-texto-2' : 'text-texto')}>{p.titulo}</div>
                {(p.detalle || aMano) && <div className="mt-0.5 text-[13px] text-texto-2">{p.detalle}{aMano && !p.detectar ? `${p.detalle ? ' · ' : ''}tocá el círculo cuando lo hayas hecho` : ''}</div>}
              </div>
              <span className="whitespace-nowrap text-[12.5px] text-texto-2">{p.minutos} min</span>
              {!ok && hechos && <>
                {p.guia && <button type="button" onClick={() => ir({ v: 'guia', id: p.guia! })} className="h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px]">Ver guía</button>}
                {p.ruta && <button type="button" onClick={() => irARuta(p.ruta!)} className="h-9 rounded-pastilla bg-texto px-4 text-[13px] text-superficie">Hacerlo ahora</button>}
              </>}
            </li>
          )
        })}
      </ol>
      <p className="text-[12.5px] text-texto-2">Cuando terminás todos, la tarjeta de primeros pasos deja de aparecer en el inicio.</p>
    </section>
  )
}
