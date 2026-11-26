import { useState } from 'react'
import { Input } from '../../components/ui/Input'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { obtenerPreguntaSeguridad, cambiarPassword } from '../../db/master'
import { verifyPassword } from '../../lib/crypto'
import { labelPreguntaSeguridad } from '../../lib/preguntasSeguridad'
import { toast } from '../../store/toastStore'

type PasoRecuperar = 1 | 2 | 3

/** Recuperar la contraseña con la pregunta de seguridad (DNI → respuesta → contraseña nueva). */
export const RecuperarPassword = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [paso, setPaso] = useState<PasoRecuperar>(1)
  const [dni, setDni] = useState('')
  const [preguntaId, setPreguntaId] = useState('')
  const [respuestaHash, setRespuestaHash] = useState('')
  const [respuesta, setRespuesta] = useState('')
  const [nuevaPassword, setNuevaPassword] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)

  const reset = () => {
    setPaso(1); setDni(''); setPreguntaId(''); setRespuestaHash('')
    setRespuesta(''); setNuevaPassword(''); setConfirmar(''); setError(null); setCargando(false)
  }
  const cerrar = () => { reset(); onClose() }

  const buscarPregunta = async () => {
    setError(null)
    if (!/^\d{7,}$/.test(dni.trim())) { setError('DNI inválido.'); return }
    setCargando(true)
    try {
      const datos = await obtenerPreguntaSeguridad(dni.trim())
      if (!datos) {
        setError('No encontramos una pregunta de seguridad configurada para ese DNI.')
        return
      }
      setPreguntaId(datos.preguntaId)
      setRespuestaHash(datos.respuestaHash)
      setPaso(2)
    } finally {
      setCargando(false)
    }
  }

  const verificarRespuesta = async () => {
    setError(null)
    if (respuesta.trim() === '') { setError('Ingresá una respuesta.'); return }
    setCargando(true)
    try {
      const ok = await verifyPassword(respuesta, respuestaHash)
      if (!ok) { setError('Respuesta incorrecta.'); return }
      setPaso(3)
    } finally {
      setCargando(false)
    }
  }

  const guardarNuevaPassword = async () => {
    setError(null)
    if (nuevaPassword === '' || nuevaPassword !== confirmar) { setError('Las contraseñas no coinciden.'); return }
    setCargando(true)
    try {
      await cambiarPassword(dni.trim(), nuevaPassword)
      toast.success('Contraseña actualizada')
      cerrar()
    } finally {
      setCargando(false)
    }
  }

  return (
    <Modal open={open} onClose={cerrar} title="Recuperar contraseña" maxWidth="max-w-sm">
      <div className="flex flex-col gap-3 pb-1">
        {paso === 1 && (
          <>
            <p className="text-[12px] text-texto-2">Ingresá tu DNI para buscar tu pregunta de seguridad.</p>
            <Input label="DNI" placeholder="Tu DNI" inputMode="numeric" autoFocus
              value={dni} onChange={e => setDni(e.target.value.replace(/\D/g, ''))} />
          </>
        )}
        {paso === 2 && (
          <>
            <p className="text-[12px] text-texto-2">{labelPreguntaSeguridad(preguntaId)}</p>
            <Input label="Respuesta" placeholder="Tu respuesta" autoFocus
              value={respuesta} onChange={e => setRespuesta(e.target.value)} />
          </>
        )}
        {paso === 3 && (
          <>
            <p className="text-[12px] text-texto-2">Elegí una contraseña nueva.</p>
            <Input label="Contraseña nueva" type="password" placeholder="••••••••" autoFocus
              value={nuevaPassword} onChange={e => setNuevaPassword(e.target.value)} />
            <Input label="Confirmar contraseña" type="password" placeholder="••••••••"
              value={confirmar} onChange={e => setConfirmar(e.target.value)} />
          </>
        )}

        {error && (
          <div className="text-xs text-error bg-error/10 rounded-control px-3 py-2">{error}</div>
        )}

        <Button
          className="w-full mt-1"
          disabled={cargando}
          onClick={paso === 1 ? buscarPregunta : paso === 2 ? verificarRespuesta : guardarNuevaPassword}
        >
          {cargando ? 'Procesando...' : paso === 3 ? 'Guardar contraseña' : 'Continuar'}
        </Button>
      </div>
    </Modal>
  )
}
