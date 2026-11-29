import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import {
  AVISOS, AVISOS_POR_DEFECTO, VARIABLES, completar, estaActivo, guardarConfigAvisos, leerConfigAvisos, puedeEditarPlantillas,
  textoDe, variablesDesconocidas, type ConfigAvisos as Config, type DefAviso, type Valores,
} from '../../lib/whatsapp/plantillas'
import { ejemplo } from '../../lib/whatsapp/mensajes'
import { Interruptor } from './components/Interruptor'

/**
 * Configuración → Avisos por WhatsApp (39): una plantilla por tipo de aviso, con las variables
 * entre llaves, la vista previa al lado con un ejemplo real, "Restaurar texto original" y un
 * interruptor por tipo. Las edita el dueño o el encargado; los demás las ven.
 */
export const ConfigAvisos = () => {
  const [cfg, setCfg] = useState<Config>(AVISOS_POR_DEFECTO)
  const [puede, setPuede] = useState(false)
  const [dias, setDias] = useState('30')

  useEffect(() => {
    leerConfigAvisos().then(c => { setCfg(c); setDias(String(c.diasSaldo)) }).catch(e => console.error('avisos: leer', e))
    puedeEditarPlantillas().then(setPuede).catch(() => setPuede(false))
  }, [])

  const guardar = async (nuevo: Config) => {
    const antes = cfg
    setCfg(nuevo)
    try { await guardarConfigAvisos(nuevo); toast.success('Guardado') }
    catch (e) { setCfg(antes); toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const guardarDias = () => {
    const n = Number(dias)
    if (!Number.isInteger(n) || n < 1 || n > 365) { setDias(String(cfg.diasSaldo)); toast.error('Elegí entre 1 y 365 días.'); return }
    if (n !== cfg.diasSaldo) void guardar({ ...cfg, diasSaldo: n })
  }

  return (
    <div className="flex max-w-5xl flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="text-lg font-semibold text-texto">Avisos por WhatsApp</h2>
        <p className="text-[12px] text-texto-3">
          Velora prepara el mensaje y abre WhatsApp con el número y el texto listos: la persona aprieta Enviar. Nunca se manda nada solo y no tiene costo.
        </p>
        {!puede && <p className="mt-1 text-[12px] text-alerta">Las plantillas las edita el dueño o el encargado. Vos podés verlas.</p>}
      </header>

      <fieldset disabled={!puede} className="m-0 flex flex-col gap-1 rounded-panel border border-borde bg-superficie px-5 py-4">
        <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
          Avisar saldos de más de
          <input value={dias} onChange={e => setDias(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={guardarDias}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} inputMode="numeric" aria-label="Días de deuda"
            className="h-9 w-16 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[14px] outline-none focus:border-texto" />
          días
        </label>
        <p className="mt-1 text-[13px] text-texto-2">
          Un cliente que debe desde hace más de esos días aparece en «Para avisar hoy». Después de avisarle, no vuelve a aparecer hasta que pasen otros tantos días.
        </p>
      </fieldset>

      <fieldset disabled={!puede} className="m-0 flex flex-col gap-1 rounded-panel border border-borde bg-superficie px-5 py-4">
        <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
          Cupón de regalo en el aviso de cumpleaños
          <select value={cfg.cuponCumplePct} onChange={e => void guardar({ ...cfg, cuponCumplePct: Number(e.target.value) })} aria-label="Cupón de cumpleaños"
            className="h-9 rounded-control border border-borde-fuerte bg-superficie px-2 text-[14px] outline-none focus:border-texto">
            {[0, 5, 10, 15, 20, 25].map(n => <option key={n} value={n}>{n ? `${n} %` : 'Sin cupón'}</option>)}
          </select>
        </label>
        <p className="mt-1 text-[13px] text-texto-2">Al mandar el saludo de cumpleaños se crea un cupón de un solo uso (vale 30 días) y su código va en {'{cupon}'}. Se usa en el punto de venta como los cupones del ticket.</p>
      </fieldset>

      {AVISOS.map(a => (
        <Plantilla key={a.id} def={a} cfg={cfg} puede={puede}
          onActivo={v => void guardar({ ...cfg, activos: { ...cfg.activos, [a.id]: v } })}
          onTexto={t => void guardar({ ...cfg, textos: { ...cfg.textos, [a.id]: t } })}
          onRestaurar={() => { const { [a.id]: _omit, ...resto } = cfg.textos; void guardar({ ...cfg, textos: resto }) }} />
      ))}
    </div>
  )
}

const Plantilla = ({ def, cfg, puede, onActivo, onTexto, onRestaurar }: {
  def: DefAviso; cfg: Config; puede: boolean
  onActivo: (v: boolean) => void; onTexto: (t: string) => void; onRestaurar: () => void
}) => {
  const guardado = textoDe(cfg, def.id)
  const [texto, setTexto] = useState(guardado)
  const [valores, setValores] = useState<{ valores: Valores; real: boolean } | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setTexto(guardado), [guardado])
  useEffect(() => { ejemplo(def.id).then(setValores).catch(() => setValores(null)) }, [def.id])

  const activo = estaActivo(cfg, def.id)
  const cambiado = guardado !== def.texto
  const desconocidas = variablesDesconocidas(texto)
  const salir = () => { if (texto !== guardado) { if (texto.trim()) onTexto(texto); else setTexto(guardado) } }
  // Inserta la variable donde está el cursor.
  const insertar = (v: string) => {
    const el = area.current
    const i = el?.selectionStart ?? texto.length, j = el?.selectionEnd ?? texto.length
    const nuevo = texto.slice(0, i) + v + texto.slice(j)
    setTexto(nuevo)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(i + v.length, i + v.length) })
  }

  return (
    <section className={cn('rounded-panel border border-borde bg-superficie px-5 pb-4', !activo && 'opacity-80')}>
      <Interruptor titulo={def.nombre} ayuda={def.cuando} activo={activo} onChange={onActivo} disabled={!puede} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <textarea ref={area} value={texto} onChange={e => setTexto(e.target.value)} onBlur={salir} rows={5} disabled={!puede}
            aria-label={`Texto de ${def.nombre}`}
            className="w-full resize-y rounded-control border border-borde-fuerte bg-superficie px-3 py-2 text-[13px] leading-relaxed text-texto outline-none focus:border-texto disabled:opacity-60" />
          <div className="flex flex-wrap gap-1.5">
            {VARIABLES.filter(v => def.variables.includes(v.id)).map(v => (
              <button key={v.id} type="button" title={v.ayuda} disabled={!puede} onMouseDown={e => e.preventDefault()} onClick={() => insertar(v.escrita)}
                className="rounded-pastilla border border-borde px-2 py-0.5 font-mono text-[11px] text-texto-2 hover:border-borde-fuerte hover:text-texto disabled:opacity-50">{v.escrita}</button>
            ))}
          </div>
          <p className="text-[12px] text-texto-3">Tocá una variable para sumarla donde está el cursor. Se cambia por el dato de cada cliente al mandar el aviso.</p>
          {cambiado && puede && (
            <button type="button" onClick={onRestaurar} className="flex w-fit items-center gap-1.5 text-[12px] text-acento-texto hover:underline">
              <RotateCcw size={12} />Restaurar texto original
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-etiqueta uppercase text-texto-3">Vista previa{valores ? (valores.real ? ' · con un caso real' : ' · con un ejemplo') : ''}</span>
          <div className="whitespace-pre-wrap rounded-tarjeta border border-ok/30 bg-ok-suave px-3 py-2.5 text-[13px] leading-relaxed text-texto">
            {valores ? completar(texto, valores.valores) : 'Cargando…'}
          </div>
          {desconocidas.length > 0 && (
            <p className="text-[12px] text-alerta">Velora no conoce {desconocidas.join(', ')}: va así, entre llaves. Revisá cómo está escrita.</p>
          )}
        </div>
      </div>
    </section>
  )
}
