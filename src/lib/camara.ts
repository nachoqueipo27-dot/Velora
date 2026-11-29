import { useEffect, useState } from 'react'

// Cámara web como lector de códigos (desde 3.5.0). Lo que lee pasa por el mismo camino que el
// lector USB (procesarEscaneo en useLectorCodigos): mismo sonido y mismo evento `codigo-escaneado`.

const CLAVE_CAMARA = 'velora_camara'
/** No se lee el mismo código dos veces seguidas antes de esto. */
export const REPETIDO_MS = 1500

/** Cámaras de la PC (sin pedir permiso: los nombres pueden venir vacíos hasta que se abra una). */
export async function listarCamaras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput') } catch { return [] }
}

/** ¿Hay alguna cámara? Se actualiza si se conecta o desconecta una. Sin cámara, el botón no aparece. */
export function useHayCamara(): boolean {
  const [hay, setHay] = useState(false)
  useEffect(() => {
    let vivo = true
    const revisar = () => { void listarCamaras().then(l => { if (vivo) setHay(l.length > 0) }) }
    revisar()
    navigator.mediaDevices?.addEventListener?.('devicechange', revisar)
    return () => { vivo = false; navigator.mediaDevices?.removeEventListener?.('devicechange', revisar) }
  }, [])
  return hay
}

/** La cámara elegida la última vez (en esta PC). */
export const camaraGuardada = () => localStorage.getItem(CLAVE_CAMARA)
export const guardarCamara = (id: string) => localStorage.setItem(CLAVE_CAMARA, id)

/** Formatos que se leen: EAN-13, EAN-8, UPC, ITF-14, Code 128 y QR. */
export const FORMATOS_DETECTOR = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'code_128', 'qr_code']

interface Detector { detect: (fuente: CanvasImageSource) => Promise<{ rawValue: string }[]> }
type ConstructorDetector = (new (o: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> }

/** BarcodeDetector del navegador si existe y lee estos formatos; si no, null (se usa zxing). */
export async function detectorNativo(): Promise<Detector | null> {
  const BD = (window as unknown as { BarcodeDetector?: ConstructorDetector }).BarcodeDetector
  if (!BD) return null
  try {
    const soportados = (await BD.getSupportedFormats?.()) ?? []
    const formatos = FORMATOS_DETECTOR.filter(f => soportados.includes(f))
    if (!formatos.includes('ean_13') || !formatos.includes('qr_code')) return null
    return new BD({ formats: formatos })
  } catch { return null }
}
