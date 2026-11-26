import { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { MessageCircle } from 'lucide-react'
import { cambiarPassword, esDueno } from '../../db/master'
import { CLAVE_POR_DEFECTO } from '../../db/claves'
import {
  actualizarConfigPublica, canjearCodigoDesbloqueo, claveDeEstaPC, linkWhatsAppSoporte, nuevaSolicitud, useLicenciaStore,
} from '../../lib/licencia'
import { registrarActividad } from '../../lib/registrarActividad'
import { cn } from '../../lib/utils'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'

const LARGO_MINIMO = 6

/**
 * "Olvidé mi contraseña" (desde 2.7.0, solo el dueño): muestra un número de solicitud para
 * pedirle el código a soporte por WhatsApp; con el código válido (8 números, 1 hora, un solo uso,
 * se valida en línea) elige una contraseña nueva. Los encargados se la piden al dueño.
 */
export const OlvideContrasena = ({ open, dni, nombre, onClose }: { open: boolean; dni: string; nombre: string; onClose: () => void }) => {
  const whatsapp = useLicenciaStore(s => s.config.whatsapp_soporte)
  const [dueno, setDueno] = useState<boolean | null>(null)
  const [solicitud, setSolicitud] = useState('')
  const [clave4, setClave4] = useState('')
  const [paso, setPaso] = useState<'codigo' | 'nueva' | 'listo'>('codigo')
  const [codigo, setCodigo] = useState('')
  const [nueva, setNueva] = useState('')
  const [repetida, setRepetida] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [procesando, setProcesando] = useState(false)

  useEffect(() => {
    if (!open) return
    setPaso('codigo'); setCodigo(''); setNueva(''); setRepetida(''); setError(null); setProcesando(false)
    setSolicitud(nuevaSolicitud())
    esDueno(dni).then(setDueno).catch(() => setDueno(false))
    claveDeEstaPC().then(c => setClave4(c ? c.slice(-4) : '')).catch(() => setClave4(''))
    if (!useLicenciaStore.getState().config.whatsapp_soporte) actualizarConfigPublica().catch(() => { /* sin internet */ })
  }, [open, dni])

  const link = linkWhatsAppSoporte(whatsapp,
    `Hola, soy ${nombre}, el dueño. Olvidé mi contraseña de Velora. Mi número de solicitud es ${solicitud}${clave4 ? ` (licencia terminada en ${clave4})` : ''}.`)

  const validar = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (codigo.replace(/\D/g, '').length !== 8 || procesando) return
    setProcesando(true); setError(null)
    const r = await canjearCodigoDesbloqueo(codigo, solicitud)
    setProcesando(false)
    if (!r.ok) { setError(r.mensaje); return }
    setPaso('nueva')
  }

  const guardar = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (nueva.trim().length < LARGO_MINIMO) { setError(`La contraseña tiene que tener al menos ${LARGO_MINIMO} caracteres.`); return }
    if (nueva.trim().toLowerCase() === CLAVE_POR_DEFECTO) { setError('Elegí otra contraseña.'); return }
    if (nueva !== repetida) { setError('Las contraseñas no coinciden.'); return }
    setProcesando(true); setError(null)
    try {
      await cambiarPassword(dni, nueva)
      await registrarActividad({ modulo: 'Seguridad', accion: 'Cambió la contraseña con un código de soporte', detalle: `${nombre} · solicitud ${solicitud}` })
      setPaso('listo')
    } catch (err) {
      console.error('contraseña nueva', err)
      setError('No se pudo guardar la contraseña. Probá de nuevo.')
    } finally { setProcesando(false) }
  }

  const titulo = paso === 'nueva' ? 'Elegí una contraseña nueva' : paso === 'listo' ? 'Contraseña cambiada' : 'Olvidé mi contraseña'
  return (
    <Dialogo abierto={open} titulo={titulo} onCerrar={onClose} ancho="w-[420px]"
      acciones={dueno === false || paso === 'listo' ? <Boton principal onClick={onClose}>Listo</Boton>
        : paso === 'codigo' ? <>
            <Boton onClick={onClose}>Cancelar</Boton>
            <Boton principal onClick={() => void validar()} disabled={codigo.replace(/\D/g, '').length !== 8 || procesando}>{procesando ? 'Validando…' : 'Validar código'}</Boton>
          </>
        : <>
            <Boton onClick={onClose}>Cancelar</Boton>
            <Boton principal onClick={() => void guardar()} disabled={procesando || nueva === ''}>{procesando ? 'Guardando…' : 'Guardar contraseña'}</Boton>
          </>}>
      <div className="flex flex-col gap-3.5 pb-1 text-[13px]">
        {dueno === null ? <p className="text-texto-3">Un momento…</p>
          : !dueno ? (
            <p className="text-texto-2">Pedile al dueño que te ponga una contraseña nueva desde Configuración → Usuarios y permisos. Mientras tanto, entrás con tu PIN.</p>
          ) : paso === 'listo' ? (
            <p className="text-texto-2">Listo. Entrá con tu contraseña nueva.</p>
          ) : paso === 'codigo' ? (
            <form onSubmit={e => void validar(e)} className="flex flex-col gap-3.5">
              <div className="flex flex-col items-center gap-1 rounded-tarjeta bg-superficie-suave px-4 py-3.5">
                <span className="font-mono text-etiqueta uppercase text-texto-3">Número de solicitud</span>
                <span className="font-mono text-[28px] font-semibold tracking-[0.12em] tabular-nums">{solicitud.replace(/(\d{3})(\d{3})/, '$1 $2')}</span>
              </div>
              <p className="text-texto-2">Pedile el código a soporte por WhatsApp: pasale este número. El código vale una hora y sirve una sola vez.</p>
              {link && (
                <Boton onClick={() => void openUrl(link).catch(() => setError('No se pudo abrir WhatsApp.'))}><MessageCircle size={14} />Escribir a soporte por WhatsApp</Boton>
              )}
              <label className={etiqueta}>Código de soporte (8 números)
                <input value={codigo} onChange={e => { setCodigo(e.target.value.replace(/\D/g, '').slice(0, 8)); setError(null) }} inputMode="numeric" autoComplete="off" autoFocus
                  className={cn(campo, 'h-11 font-mono text-[18px] tracking-[0.3em]')} />
              </label>
              <p className="text-[12px] text-texto-3">Hace falta internet: el código se valida en línea. Sin conexión no se puede cambiar la contraseña así.</p>
            </form>
          ) : (
            <form onSubmit={e => void guardar(e)} className="flex flex-col gap-3">
              <label className={etiqueta}>Contraseña nueva
                <input type="password" value={nueva} onChange={e => { setNueva(e.target.value); setError(null) }} autoComplete="new-password" autoFocus className={campo} />
              </label>
              <label className={etiqueta}>Repetila
                <input type="password" value={repetida} onChange={e => { setRepetida(e.target.value); setError(null) }} autoComplete="new-password" className={campo} />
              </label>
              <button type="submit" className="hidden" />
            </form>
          )}
        {error && <p role="alert" className="text-error">{error}</p>}
      </div>
    </Dialogo>
  )
}
