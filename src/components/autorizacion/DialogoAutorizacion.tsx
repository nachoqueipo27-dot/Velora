import { useEffect, useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { cn } from '../../lib/utils'
import { PIN_MAX } from '../../lib/pin'
import { registrarAutorizacion, textoAccion, useAutorizacionStore, verificarAutorizador } from '../../lib/autorizacion'
import { Boton, campo } from '../ui/kit'

const primerNombre = (n: string) => n.trim().split(/\s+/)[0] ?? n

/**
 * Autorizacion.dc.html: un superior pone su PIN para que quien está atendiendo haga una acción
 * sensible, sin cerrar su sesión. Se monta una vez en Layout (lo abre `autorizar()`).
 */
export const DialogoAutorizacion = () => {
  const abierto = useAutorizacionStore(s => s.abierto)
  const [dni, setDni] = useState('')
  const [pin, setPin] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [verificando, setVerificando] = useState(false)
  const pinRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!abierto) return
    setDni(abierto.autorizadores[0]?.dni ?? ''); setPin(''); setMotivo(''); setError(null); setVerificando(false)
    setTimeout(() => pinRef.current?.focus(), 0)
  }, [abierto])

  useEffect(() => {
    if (!abierto) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); abierto.resolver(null) } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [abierto])

  if (!abierto) return null
  const a = textoAccion(abierto.accion)
  const quien = primerNombre(abierto.quien)
  const elegido = abierto.autorizadores.find(x => x.dni === dni)

  const confirmar = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!elegido || pin.length < 4 || verificando) return
    setVerificando(true)
    try {
      const r = await verificarAutorizador(elegido.dni, pin)
      if (!r.ok) { setError(r.mensaje); setPin(''); pinRef.current?.focus(); return }
      await registrarAutorizacion(abierto, elegido, motivo.trim())
      abierto.resolver(elegido, pin)
    } catch (err) {
      console.error('autorización', err)
      setError('No se pudo verificar el PIN. Probá de nuevo.')
    } finally { setVerificando(false) }
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-texto/30 p-6 animate-overlay-in" onMouseDown={() => abierto.resolver(null)}>
      <form role="dialog" aria-modal="true" aria-labelledby="aut-titulo" onMouseDown={e => e.stopPropagation()} onSubmit={e => void confirmar(e)}
        className="flex w-[440px] max-w-full flex-col gap-4 rounded-panel border border-borde bg-superficie p-[26px] text-cuerpo text-texto shadow-lg animate-modal-in">
        <div>
          <div className="font-mono text-[11px] tracking-[0.08em] text-acento-texto">{abierto.soloDueno ? 'CONFIRMÁ CON TU PIN' : 'NECESITA AUTORIZACIÓN'}</div>
          <h2 id="aut-titulo" className="mt-1.5 text-[20px] font-semibold tracking-[-0.01em]">{abierto.titulo}</h2>
          <p className="mt-1.5 text-[14px] leading-normal text-texto-2">
            {abierto.soloDueno
              ? <>Para {a.frase} hace falta el PIN del dueño.</>
              : <>{quien} no tiene permiso para {a.frase}. Un encargado o administrador lo autoriza acá, sin cerrar la sesión de {quien}.</>}
          </p>
        </div>
        {abierto.resumen && (
          <div className="flex justify-between gap-3 rounded-control bg-superficie-suave px-3.5 py-3 text-[14px] tabular-nums">
            <span>{abierto.resumen[0]}</span><span className="font-semibold">{abierto.resumen[1]}</span>
          </div>
        )}
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Quién autoriza
          <select value={dni} onChange={e => { setDni(e.target.value); setError(null) }} className={cn(campo, 'h-11')}>
            {abierto.autorizadores.map(x => <option key={x.dni} value={x.dni}>{x.nombre} · {x.rol}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Su PIN secreto
          <input ref={pinRef} type="password" inputMode="numeric" autoComplete="off" value={pin}
            onChange={e => { setPin(e.target.value.replace(/\D/g, '').slice(0, PIN_MAX)); setError(null) }}
            className="h-[52px] rounded-control border-2 border-texto bg-superficie px-4 font-mono text-[22px] tracking-[0.4em] text-texto outline-none" />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Motivo
          <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Opcional" maxLength={200} className={cn(campo, 'h-11')} />
        </label>
        {error && <p role="alert" className="-mt-1 text-[13px] text-error">{error}</p>}
        <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
          <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
          <span>{abierto.soloDueno ? 'Queda en el historial de actividad, con el motivo y la hora.' : <>Queda en el historial de actividad: {quien} lo pidió, {elegido ? primerNombre(elegido.nombre) : 'el superior'} lo autorizó, con el motivo y la hora.</>}</span>
        </div>
        <div className="flex justify-end gap-2">
          <Boton className="h-11" onClick={() => abierto.resolver(null)} disabled={verificando}>Cancelar</Boton>
          <Boton principal type="submit" className="h-11" disabled={!elegido || pin.length < 4 || verificando}>{verificando ? 'Verificando…' : a.boton}</Boton>
        </div>
      </form>
    </div>
  )
}
