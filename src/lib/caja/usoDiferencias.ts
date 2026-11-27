import { useEffect, useState } from 'react'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { puedoVerDiferencias } from '../autorizacion'

/** ¿Quien está usando Velora ve lo esperado y las diferencias de la caja? (cierre ciego) */
export function usePuedoVerDiferencias(): boolean | null {
  const dni = useAuthGlobalStore(s => s.usuario?.dni)
  const [ve, setVe] = useState<boolean | null>(null)
  useEffect(() => {
    let vivo = true
    setVe(null)
    puedoVerDiferencias().then(v => { if (vivo) setVe(v) }).catch(() => { if (vivo) setVe(false) })
    return () => { vivo = false }
  }, [dni])
  return ve
}
