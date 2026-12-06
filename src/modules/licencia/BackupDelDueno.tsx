import { useState } from 'react'
import { realizarBackupConClave } from '../../lib/backup'

/**
 * Backup de las bases sin entrar a Velora (licencia sin activar o bloqueada).
 * Solo el dueño: confirma con su DNI y contraseña.
 */
export const BackupDelDueno = ({ textoBoton = 'Hacer un backup de mis datos' }: { textoBoton?: string } = {}) => {
  const [abierto, setAbierto] = useState(false)
  const [dni, setDni] = useState('')
  const [clave, setClave] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null)

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setResultado(null)
    setTrabajando(true)
    try {
      const carpeta = await realizarBackupConClave(dni, clave)
      setResultado(carpeta
        ? { ok: true, texto: `Backup guardado en ${carpeta}` }
        : { ok: false, texto: 'No se eligió ninguna carpeta: no se guardó el backup.' })
      if (carpeta) setClave('')
    } catch (err) {
      setResultado({ ok: false, texto: err instanceof Error ? err.message : 'No se pudo hacer el backup.' })
    } finally {
      setTrabajando(false)
    }
  }

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)}
        className="self-center text-[13px] text-texto-2 underline underline-offset-2 hover:text-texto">
        {textoBoton}
      </button>
    )
  }

  return (
    <form onSubmit={guardar} className="flex flex-col gap-3 border-t border-borde pt-4">
      <div>
        <div className="text-[14px] font-semibold">Backup de tus datos</div>
        <p className="mt-1 text-[12.5px] text-texto-2 leading-relaxed">
          Solo el dueño. Guarda una copia de todo lo de Velora en la carpeta que elijas (un pendrive, por ejemplo).
        </p>
      </div>
      <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">DNI del dueño
        <input value={dni} onChange={e => setDni(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="off"
          className="h-10 rounded-control border border-borde-fuerte bg-superficie px-3 font-mono text-[14px] text-texto outline-none focus:border-texto" />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Contraseña
        <input value={clave} onChange={e => setClave(e.target.value)} type="password" autoComplete="off"
          className="h-10 rounded-control border border-borde-fuerte bg-superficie px-3 text-[14px] text-texto outline-none focus:border-texto" />
      </label>
      {resultado && (
        <p className={`text-[12.5px] leading-relaxed ${resultado.ok ? 'text-ok' : 'text-error'}`} role="status">{resultado.texto}</p>
      )}
      <button type="submit" disabled={trabajando || !dni || !clave}
        className="h-10 rounded-pastilla border border-borde-fuerte bg-superficie text-[13px] font-medium text-texto hover:bg-fondo disabled:opacity-50">
        {trabajando ? 'Guardando…' : 'Elegir carpeta y guardar'}
      </button>
    </form>
  )
}
