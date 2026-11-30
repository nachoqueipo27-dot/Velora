import { DIRECCION_VACIA, direccionCompleta, type DireccionMP } from '../../lib/mercadopago'
import { CamposDireccionMP, textoDireccionMP } from '../../components/ui/CamposDireccionMP'
import { useState } from 'react'
import { terminarActivacion, type LocalLicencia } from '../../lib/licencia'
import { elegirLocalDeEstaPC } from '../../lib/dispositivos'
import { cn } from '../../lib/utils'
import { NotaLicencia, PantallaLicencia } from './PantallaLicencia'

// Multi-local (desde 3.6.0): después de activar, "¿En qué local está esta computadora?".
// La PC de la casa del dueño es un local más (por ejemplo, "Casa").

const SUGERIDOS = ['Caja 1', 'Caja 2', 'Casa', 'Depósito']
const campo = 'h-11 rounded-control border border-borde-fuerte bg-superficie px-3 text-[14px] text-texto outline-none focus:border-texto'

interface Props {
  locales: LocalLicencia[]; localId: string | null; alias: string | null
  /** Dentro de la app (la PC no tenía local, 3.7.0): qué hacer al terminar. Si no, entra a Velora. */
  onListo?: () => void
}

export const ElegirLocal = ({ locales, localId, alias: aliasInicial, onListo }: Props) => {
  const listo = onListo ?? terminarActivacion
  const [elegido, setElegido] = useState<string | 'nuevo'>(localId ?? locales[0]?.id ?? 'nuevo')
  const [nombre, setNombre] = useState(locales.length ? '' : 'Local principal')
  const [direccion, setDireccion] = useState<DireccionMP>(DIRECCION_VACIA)
  const [alias, setAlias] = useState(aliasInicial ?? (locales.length ? 'Caja 2' : 'Caja 1'))
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (guardando) return
    if (elegido === 'nuevo' && !nombre.trim()) { setError('Poné el nombre del local nuevo.'); return }
    if (!alias.trim()) { setError('Poné un nombre para esta computadora.'); return }
    setGuardando(true); setError(null)
    try {
      await elegirLocalDeEstaPC(elegido === 'nuevo' ? { nuevo: { nombre: nombre.trim(), direccion: textoDireccionMP(direccion), ...(direccionCompleta(direccion) ? { direccion_mp: direccion } : {}) } } : { localId: elegido }, alias.trim())
      listo()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Probá de nuevo.')
      setGuardando(false)
    }
  }

  return (
    <PantallaLicencia>
      <div>
        <div className="font-mono text-etiqueta uppercase text-texto-3">Licencia multi-local · activada</div>
        <h1 className="m-0 mt-1.5 text-[26px] font-semibold tracking-tight">¿En qué local está esta computadora?</h1>
        <p className="mt-1.5 text-[14px] leading-normal text-texto-2">Las computadoras de un mismo local van a compartir productos y stock. La de tu casa es un local más (por ejemplo, «Casa»).</p>
        <p className="mt-1.5 text-[13px] leading-normal text-texto-3">Con el plan multi-local tus datos se guardan también en la nube de Velora para compartirlos entre tus computadoras.</p>
      </div>
      <form onSubmit={guardar} className="flex flex-col gap-4">
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1.5 text-[13px] text-texto-2">Local</legend>
          {locales.map(l => (
            <label key={l.id} className={cn('flex cursor-pointer items-center gap-3 rounded-tarjeta border px-4 py-3', elegido === l.id ? 'border-texto' : 'border-borde')}>
              <input type="radio" name="local" checked={elegido === l.id} onChange={() => setElegido(l.id)} className="accent-acento" />
              <span><span className="block text-[14px] font-medium">{l.nombre}</span>{l.direccion && <span className="block text-[12px] text-texto-2">{l.direccion}</span>}</span>
            </label>
          ))}
          <label className={cn('flex cursor-pointer items-center gap-3 rounded-tarjeta border px-4 py-3', elegido === 'nuevo' ? 'border-texto' : 'border-borde')}>
            <input type="radio" name="local" checked={elegido === 'nuevo'} onChange={() => setElegido('nuevo')} className="accent-acento" />
            <span className="text-[14px] font-medium">Crear local nuevo</span>
          </label>
          {elegido === 'nuevo' && (
            <div className="flex flex-col gap-3 pl-1">
              <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Nombre
                <input value={nombre} onChange={e => setNombre(e.target.value)} maxLength={60} placeholder="Local Centro" className={campo} autoFocus />
              </label>
              <CamposDireccionMP valor={direccion} onCambiar={setDireccion} />
            </div>
          )}
        </fieldset>
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Nombre de esta PC
          <input value={alias} onChange={e => setAlias(e.target.value)} maxLength={40} className={campo} />
          <span className="flex flex-wrap gap-1.5">
            {SUGERIDOS.map(s => (
              <button key={s} type="button" onClick={() => setAlias(s)}
                className="h-7 rounded-pastilla border border-borde-fuerte bg-superficie px-2.5 text-[12px] text-texto hover:bg-superficie-suave">{s}</button>
            ))}
          </span>
        </label>
        <NotaLicencia>Se puede cambiar después en Configuración → Locales y computadoras (solo el dueño).</NotaLicencia>
        {error && <p role="alert" className="m-0 rounded-control bg-acento-suave px-3 py-2.5 text-[13px] text-error">{error}</p>}
        <button type="submit" disabled={guardando}
          className="h-[50px] rounded-pastilla bg-texto text-[15px] font-medium text-superficie hover:opacity-90 disabled:opacity-40">
          {guardando ? 'Guardando…' : 'Continuar'}
        </button>
      </form>
      {!onListo && <button type="button" onClick={terminarActivacion} className="self-center text-[13px] text-texto-2 hover:text-texto">Elegirlo más tarde</button>}
      {onListo && <p className="m-0 text-center text-[12px] text-texto-3">Hasta elegirlo, esta computadora no comparte datos con las demás.</p>}
    </PantallaLicencia>
  )
}
