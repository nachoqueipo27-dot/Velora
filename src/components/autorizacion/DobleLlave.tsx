import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Info, Lock } from 'lucide-react'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { loginLocal } from '../../db/master'
import { pideContrasena } from '../../db/acceso'
import { verificarPin } from '../../db/pin'
import { PIN_MAX } from '../../lib/pin'
import { marcarUsoProtegido, necesitaLlave, useSeguridadStore } from '../../lib/seguridad'
import { cn } from '../../lib/utils'
import { Boton } from '../ui/kit'
import { OlvideContrasena } from '../../modules/login-global/OlvideContrasena'

const EVENTOS = ['pointerdown', 'keydown', 'wheel'] as const
const QUE_SE_VE: Record<string, string> = {
  finanzas: 'ver saldos, ganancias y márgenes',
  reportes: 'ver los reportes de ventas, caja, stock y personal',
}

/**
 * Doble llave (DobleLlave.dc.html): Finanzas y Reportes vuelven a pedir la contraseña si pasaron
 * más de N minutos sin usarlos (Configuración → General), aunque ya se entró con el PIN. Quien
 * no usa contraseña (su rol entra solo con PIN) confirma con su PIN.
 */
export const DobleLlave = ({ modulo, titulo, children }: { modulo: string; titulo: string; children: ReactNode }) => {
  const usuario = useAuthGlobalStore(s => s.usuario)
  const minutos = useSeguridadStore(s => s.dobleLlaveMinutos)
  const dni = usuario?.dni ?? ''
  const [abierta, setAbierta] = useState(() => !!dni && !necesitaLlave(dni, modulo, minutos))
  const [conClave, setConClave] = useState(true)
  const [valor, setValor] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [verificando, setVerificando] = useState(false)
  const [recuperar, setRecuperar] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  // Otra persona (desbloqueó Velora) o cambió el módulo: se vuelve a evaluar.
  useEffect(() => {
    setAbierta(!!dni && !necesitaLlave(dni, modulo, minutos)); setValor(''); setError(null)
    if (dni) pideContrasena(dni).then(setConClave).catch(() => setConClave(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dni, modulo])

  // Abierta: cada uso la mantiene; N minutos sin tocar nada, se vuelve a cerrar.
  useEffect(() => {
    if (!abierta || !dni) return
    marcarUsoProtegido(dni, modulo)
    const uso = () => marcarUsoProtegido(dni, modulo)
    for (const ev of EVENTOS) window.addEventListener(ev, uso, { capture: true, passive: true })
    const t = minutos > 0 ? setInterval(() => { if (necesitaLlave(dni, modulo, minutos)) setAbierta(false) }, 15000) : undefined
    return () => {
      clearInterval(t)
      for (const ev of EVENTOS) window.removeEventListener(ev, uso, { capture: true })
      marcarUsoProtegido(dni, modulo)
    }
  }, [abierta, dni, modulo, minutos])

  useEffect(() => { if (!abierta) setTimeout(() => ref.current?.focus(), 0) }, [abierta])

  if (abierta) return <>{children}</>

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dni || valor === '' || verificando) return
    setVerificando(true)
    try {
      const ok = conClave ? !!(await loginLocal(dni, valor)) : (await verificarPin(dni, valor)).ok
      if (!ok) { setError(conClave ? 'Contraseña incorrecta.' : 'PIN incorrecto.'); setValor(''); return }
      setValor(''); setError(null); setAbierta(true)
    } catch (err) {
      console.error('doble llave', err)
      setError('No se pudo verificar. Probá de nuevo.')
    } finally { setVerificando(false) }
  }

  const nombre = usuario?.nombre.trim().split(/\s+/)[0] ?? ''
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      <form onSubmit={e => void confirmar(e)} className="flex w-[440px] max-w-full flex-col gap-4 rounded-panel border border-borde bg-superficie p-[30px]">
        <span className="flex h-11 w-11 items-center justify-center rounded-control bg-superficie-suave"><Lock size={22} strokeWidth={1.8} aria-hidden="true" /></span>
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{titulo} está protegida</h1>
          <p className="mt-1.5 text-[14px] leading-normal text-texto-2">
            {nombre}, confirmá tu {conClave ? 'contraseña' : 'PIN'} para {QUE_SE_VE[modulo] ?? 'seguir'}.
          </p>
        </div>
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">{conClave ? 'Contraseña' : 'PIN secreto'}
          <input ref={ref} type="password" value={valor} autoComplete="off" inputMode={conClave ? undefined : 'numeric'}
            onChange={e => { setValor(conClave ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, PIN_MAX)); setError(null) }}
            className={cn('h-[50px] rounded-control border-2 border-texto bg-superficie px-3.5 text-[16px] text-texto outline-none', !conClave && 'font-mono tracking-[0.4em]')} />
        </label>
        {error && <p role="alert" className="-mt-1 text-[13px] text-error">{error}</p>}
        <Boton principal type="submit" className="h-12 text-[15px]" disabled={valor === '' || verificando}>{verificando ? 'Verificando…' : `Ver ${titulo}`}</Boton>
        <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
          <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
          <span>
            Aunque ya entraste con tu PIN, Finanzas y Reportes piden la {conClave ? 'contraseña' : 'confirmación'} otra vez
            {minutos > 0 ? ` si pasaron ${minutos} minutos sin usarlos` : ' cada vez que se entra'}. Así nadie los ve si dejaste la computadora abierta en el mostrador.
          </span>
        </div>
        {conClave && <button type="button" onClick={() => setRecuperar(true)} className="text-center text-[13px] text-texto-2 hover:text-texto">Olvidé mi contraseña</button>}
      </form>
      {usuario && <OlvideContrasena open={recuperar} dni={usuario.dni} nombre={usuario.nombre} onClose={() => setRecuperar(false)} />}
    </div>
  )
}
