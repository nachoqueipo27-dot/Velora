import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { AVISOS_POR_DEFECTO, DEF, completar, estaActivo, guardarConfigAvisos, leerConfigAvisos, puedeEditarPlantillas, textoDe, type ConfigAvisos, type TipoAviso } from '../../../lib/whatsapp/plantillas'
import { CONFIG_FIDELIDAD_FABRICA, guardarConfigFidelidad, leerConfigFidelidad, type ConfigFidelidad } from '../../../lib/fidelidad/config'
import { useNegocioStore } from '../../../store/negocioStore'
import { panel } from '../../../components/ui/kit'

// Configuración → Fidelidad → Avisos automáticos (Fidelidad.dc.html, vista "avisos"): los 6 avisos
// de fidelidad con cuándo, su estado y su texto; el máximo por clienta y la vista previa. Velora los
// prepara en "Para avisar hoy": la persona aprieta Enviar en WhatsApp.

const RESUMEN: Record<string, [string, string]> = {
  fid_ritmo: ['Según el ritmo de cada clienta', 'Cuando se cumple su ritmo'],
  fid_falta_uno: ['Cuando le queda un sello para el premio', 'Al día siguiente de la visita'],
  fid_premio: ['Cuando completa la tarjeta', 'En el momento'],
  fid_extranamos: ['Clientas en riesgo', 'Al pasar a «en riesgo»'],
  fid_cumple: ['Con el regalo de cumpleaños', 'El día del cumpleaños'],
  fid_nivel: ['Cuando pasa a un nivel más alto', 'En el momento'],
}
const ORDEN: TipoAviso[] = ['fid_ritmo', 'fid_falta_uno', 'fid_premio', 'fid_extranamos', 'fid_cumple', 'fid_nivel']
const EJEMPLO = { nombre: 'Romina', cliente: 'Romina Sosa', servicio: 'corte', faltan: '1 corte', premio: 'el corte gratis', nivel: 'Oro', tiempo: 'un mes' }

export const AvisosFidelidad = ({ onVolver }: { onVolver: () => void }) => {
  const negocio = useNegocioStore(s => s.datos.nombreNegocio)
  const [cfg, setCfg] = useState<ConfigAvisos>(AVISOS_POR_DEFECTO)
  const [fid, setFid] = useState<ConfigFidelidad>(CONFIG_FIDELIDAD_FABRICA)
  const [puede, setPuede] = useState(false)
  const [abierto, setAbierto] = useState<TipoAviso | null>('fid_ritmo')
  const [borrador, setBorrador] = useState('')
  useEffect(() => {
    void leerConfigAvisos().then(setCfg)
    void leerConfigFidelidad().then(setFid)
    void puedeEditarPlantillas().then(setPuede).catch(() => setPuede(false))
  }, [])
  useEffect(() => { if (abierto) setBorrador(textoDe(cfg, abierto)) }, [abierto, cfg])

  const guardar = async (n: ConfigAvisos) => {
    const antes = cfg
    setCfg(n)
    try { await guardarConfigAvisos(n); toast.success('Guardado') } catch (e) { setCfg(antes); toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const valores = { ...EJEMPLO, negocio: negocio || 'Tu negocio' }
  const burbujas = ORDEN.filter(t => estaActivo(cfg, t)).slice(0, 3).map(t => completar(textoDe(cfg, t), { ...valores, premio: t === 'fid_cumple' ? 'Este mes tenés 20 % en el servicio que quieras.' : valores.premio }))

  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto" data-ayuda="avisos-fidelidad">
      <div className="flex items-center gap-2 text-[13px] text-texto-2">
        <button type="button" onClick={onVolver} className="hover:text-texto">← Fidelidad</button><span>/</span><span className="text-texto">Avisos automáticos</span>
      </div>
      <header>
        <h2 className="text-lg font-semibold">Avisos automáticos</h2>
        <p className="mt-1 text-[13px] text-texto-2">Velora los prepara solos en «Para avisar hoy», solo para quienes aceptaron recibir avisos: la persona aprieta Enviar en WhatsApp. No llevan link: invitan a responder el mensaje.</p>
        {!puede && <p className="mt-1 text-[12px] text-alerta">Los avisos los cambia el dueño o el encargado. Vos podés verlos.</p>}
      </header>
      <div className="flex flex-wrap items-start gap-4">
        <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-2.5">
          {ORDEN.map(t => {
            const activo = estaActivo(cfg, t), ab = abierto === t
            return (
              <div key={t} className={cn(panel, 'flex flex-col gap-2.5 px-4 py-3', ab && 'border-texto')}>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => setAbierto(ab ? null : t)} className="min-w-0 flex-1 text-left">
                    <div className="text-[14px] font-semibold">{DEF[t].nombre}</div>
                    <div className="text-[12.5px] text-texto-2">{RESUMEN[t][0]}</div>
                  </button>
                  <span className="rounded-control border border-borde px-2.5 py-1 text-[12.5px] text-texto-2" title={DEF[t].cuando}>{RESUMEN[t][1]}</span>
                  <select aria-label={`Estado de ${DEF[t].nombre}`} value={activo ? 'si' : 'no'} disabled={!puede}
                    onChange={e => void guardar({ ...cfg, activos: { ...cfg.activos, [t]: e.target.value === 'si' } })}
                    className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 text-[12.5px]">
                    <option value="si">Activo</option><option value="no">Apagado</option>
                  </select>
                </div>
                {ab && <>
                  <textarea rows={3} value={borrador} disabled={!puede} onChange={e => setBorrador(e.target.value)} aria-label={`Texto de ${DEF[t].nombre}`}
                    onBlur={() => { if (borrador.trim() && borrador !== textoDe(cfg, t)) void guardar({ ...cfg, textos: { ...cfg.textos, [t]: borrador } }) }}
                    className="w-full resize-y rounded-control border border-borde-fuerte bg-superficie px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-texto disabled:opacity-60" />
                  <div className="text-[12px] text-texto-3">Podés usar: {'{nombre}'} · {'{servicio}'} · {'{faltan}'} · {'{premio}'}{t === 'fid_nivel' ? ' · {nivel}' : ''}{t === 'fid_ritmo' || t === 'fid_extranamos' ? ' · {tiempo}' : ''}</div>
                  <div className="text-[12px] text-texto-3">{DEF[t].cuando}</div>
                </>}
              </div>
            )
          })}
          <label className={cn(panel, 'flex flex-wrap items-center gap-2 px-4 py-3 text-[13.5px]')}>Para no cansar: como máximo
            <select value={fid.maxAvisos} disabled={!puede} onChange={e => { const n = { ...fid, maxAvisos: e.target.value as ConfigFidelidad['maxAvisos'] }; setFid(n); void guardarConfigFidelidad(n).then(() => toast.success('Guardado')) }}
              className="h-9 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13.5px]">
              <option value="semana">1 aviso de fidelidad por semana</option><option value="15d">1 cada 15 días</option><option value="mes">1 por mes</option>
            </select> por clienta.
            <span className="basis-full text-[12px] text-texto-3">Vale para los 6 avisos juntos: si ya recibió uno, el siguiente espera.</span>
          </label>
        </section>
        <section aria-label="Vista previa" className="flex min-w-0 flex-[1_1_300px] flex-col gap-2.5 rounded-panel bg-superficie-suave px-4 py-4">
          <div className="text-center text-[12.5px] text-texto-2">Romina Sosa · vista previa</div>
          {burbujas.map((b, i) => <div key={i} className="max-w-[88%] self-start whitespace-pre-wrap rounded-[4px_14px_14px_14px] bg-superficie px-3 py-2.5 text-[13.5px] leading-relaxed">{b}</div>)}
          {!burbujas.length && <p className="text-center text-[12.5px] text-texto-3">Todos los avisos están apagados.</p>}
        </section>
      </div>
    </div>
  )
}
