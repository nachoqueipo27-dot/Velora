import { useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { linkWhatsAppSoporte, useLicenciaStore, validarLicencia, type MotivoBloqueo } from '../../lib/licencia'
import { BackupDelDueno } from './BackupDelDueno'
import { NotaLicencia, PantallaLicencia } from './PantallaLicencia'

// La última validación dijo que la licencia está revocada o suspendida. Se queda así (aunque
// no haya internet) hasta que "Verificar de nuevo" diga que está activa.

const TITULO: Record<MotivoBloqueo, string> = {
  revocada: 'Esta licencia fue dada de baja',
  suspendida: 'Esta licencia está suspendida',
}

export const LicenciaBloqueada = ({ motivo }: { motivo: MotivoBloqueo }) => {
  const numero = useLicenciaStore(s => s.config.whatsapp_soporte)
  const link = linkWhatsAppSoporte(numero, `Hola, mi licencia de Velora figura como ${motivo}.`)
  const [verificando, setVerificando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const verificar = async () => {
    setVerificando(true)
    setAviso(null)
    const r = await validarLicencia(true)
    setVerificando(false)
    // 'activa' o 'desvinculada': App cambia de pantalla sola.
    if (r === 'sin_conexion') setAviso('No hay conexión a internet. Conectate y probá de nuevo.')
    else if (r === 'bloqueada') setAviso(`La licencia sigue ${motivo}. Escribinos para resolverlo.`)
    else if (r === 'error' || r === 'omitida') setAviso('No se pudo verificar. Probá de nuevo en un rato.')
  }

  return (
    <PantallaLicencia>
      <div>
        <h1 className="m-0 text-[26px] font-semibold tracking-tight">{TITULO[motivo]}</h1>
        <p className="mt-1.5 text-[14px] text-texto-2 leading-normal">
          Velora no se puede usar en esta PC hasta resolverlo. Tus datos siguen guardados en esta computadora y no se tocaron.
        </p>
      </div>

      <NotaLicencia>
        Si ya lo hablaste con soporte, tocá “Verificar de nuevo” con internet: si la licencia volvió a estar activa, Velora abre normalmente.
      </NotaLicencia>

      {aviso && <p role="status" className="m-0 rounded-control bg-acento-suave px-3 py-2.5 text-[13px] text-acento-texto">{aviso}</p>}

      <div className="flex flex-col gap-2">
        {link && (
          <button type="button" onClick={() => openUrl(link).catch(() => {})}
            className="h-[50px] rounded-pastilla bg-texto text-superficie text-[15px] font-medium hover:opacity-90">
            Escribir a soporte por WhatsApp
          </button>
        )}
        <button type="button" onClick={verificar} disabled={verificando}
          className="h-[44px] rounded-pastilla border border-borde-fuerte bg-superficie text-[14px] text-texto hover:bg-fondo disabled:opacity-50">
          {verificando ? 'Verificando…' : 'Verificar de nuevo'}
        </button>
      </div>

      <BackupDelDueno />
    </PantallaLicencia>
  )
}
