import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { REPETIDO_MS, camaraGuardada, detectorNativo, guardarCamara, listarCamaras } from '../../lib/camara'
import { procesarEscaneo } from '../../hooks/useLectorCodigos'
import { campo } from '../ui/kit'
import { cn } from '../../lib/utils'

// Ventanita "Escanear con la cámara" (desde 3.5.0). Queda abierta para seguir escaneando hasta
// cerrarla. Usa BarcodeDetector si el navegador lo trae; si no, zxing.

const FORMATOS_ZXING = [
  BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
  BarcodeFormat.ITF, BarcodeFormat.CODE_128, BarcodeFormat.QR_CODE,
]

export const LectorCamara = ({ onCerrar }: { onCerrar: () => void }) => {
  const video = useRef<HTMLVideoElement>(null)
  const [camaras, setCamaras] = useState<MediaDeviceInfo[]>([])
  // La que pidió el usuario (o la guardada) y la que quedó abierta.
  const [pedida, setPedida] = useState<string | null>(camaraGuardada())
  const [abierta, setAbierta] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [leido, setLeido] = useState<{ codigo: string; en: number } | null>(null)
  const ultimo = useRef<{ codigo: string; en: number } | null>(null)

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCerrar() } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [onCerrar])

  // Un código leído: el mismo camino que el lector USB (sin repetir el mismo antes de 1,5 s).
  const alLeer = (codigo: string) => {
    const t = Date.now()
    const u = ultimo.current
    if (u && u.codigo === codigo && t - u.en < REPETIDO_MS) { ultimo.current = { codigo, en: t }; return }
    ultimo.current = { codigo, en: t }
    setLeido({ codigo, en: t })
    void procesarEscaneo(codigo)
  }
  const alLeerRef = useRef(alLeer)
  alLeerRef.current = alLeer

  useEffect(() => {
    let vivo = true
    let stream: MediaStream | null = null
    let controles: IScannerControls | null = null
    let intervalo: ReturnType<typeof setInterval> | null = null
    setError(null)
    ;(async () => {
      const abrir = (id: string | null) => navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id } } : { facingMode: 'environment', width: { ideal: 1280 } },
        audio: false,
      })
      try {
        try { stream = await abrir(pedida) }
        catch (e) {
          // La cámara guardada ya no está: la que haya.
          if (pedida && e instanceof DOMException && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) stream = await abrir(null)
          else throw e
        }
      } catch (e) {
        console.error('cámara', e)
        if (vivo) setError(e instanceof DOMException && e.name === 'NotAllowedError'
          ? 'Velora no tiene permiso para usar la cámara. Aceptá el permiso y volvé a abrir esta ventana.'
          : 'No se pudo abrir la cámara. Revisá que esté conectada y que no la esté usando otro programa.')
        return
      }
      if (!vivo) { stream.getTracks().forEach(t => t.stop()); return }
      // Con permiso ya se ven los nombres de las cámaras.
      const lista = await listarCamaras()
      if (!vivo) return
      setCamaras(lista)
      const actual = stream.getVideoTracks()[0]?.getSettings().deviceId ?? null
      setAbierta(actual)
      if (actual) guardarCamara(actual)
      const v = video.current
      if (!v) return
      const nativo = await detectorNativo()
      if (nativo) {
        v.srcObject = stream
        await v.play().catch(() => {})
        let ocupado = false
        intervalo = setInterval(() => {
          if (ocupado || v.readyState < 2) return
          ocupado = true
          nativo.detect(v).then(r => { if (r[0]?.rawValue) alLeerRef.current(r[0].rawValue.trim()) })
            .catch(() => {}).finally(() => { ocupado = false })
        }, 200)
      } else {
        const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, FORMATOS_ZXING], [DecodeHintType.TRY_HARDER, true]])
        const lector = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150, delayBetweenScanSuccess: 300 })
        controles = await lector.decodeFromStream(stream, v, r => { if (r) alLeerRef.current(r.getText().trim()) })
        if (!vivo) controles.stop()
      }
    })()
    return () => {
      vivo = false
      controles?.stop()
      if (intervalo) clearInterval(intervalo)
      stream?.getTracks().forEach(t => t.stop())
    }
  }, [pedida])

  const recien = leido && Date.now() - leido.en < 2500

  return (
    <div className="fixed inset-0 z-[980] flex items-center justify-center bg-texto/30 p-6" onMouseDown={e => { if (e.target === e.currentTarget) onCerrar() }}>
      <section role="dialog" aria-modal="true" aria-labelledby="camara-t"
        className="flex w-[520px] max-w-full flex-col gap-3 rounded-panel border border-borde bg-superficie p-5 text-cuerpo text-texto shadow-lg">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Lector</div>
            <h2 id="camara-t" className="text-titulo font-semibold">Escanear con la cámara</h2>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto"><X size={16} /></button>
        </div>
        <div className="relative aspect-[4/3] overflow-hidden rounded-tarjeta bg-texto">
          <video ref={video} muted playsInline className="h-full w-full object-cover" />
          {/* Guía: el código va dentro del recuadro. */}
          <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-[12%] top-[30%] bottom-[30%] rounded-[12px] border-2 transition-colors',
            recien ? 'border-ok' : 'border-superficie/80')} />
          {error && <div role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-[14px] text-superficie">{error}</div>}
        </div>
        <div role="status" aria-live="polite" className="min-h-[20px] text-[13px] text-texto-2">
          {leido ? <>Leído: <span className="font-mono text-texto">{leido.codigo}</span></> : 'Acercá el código de barras o el QR al recuadro. La ventana queda abierta para seguir escaneando.'}
        </div>
        {camaras.length > 1 && (
          <label className="flex flex-col gap-1.5 text-[12px] text-texto-2">Cámara
            <select value={abierta ?? pedida ?? ''} onChange={e => { setPedida(e.target.value); guardarCamara(e.target.value) }} className={campo}>
              {camaras.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Cámara ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        <span className="text-[12px] text-texto-3">Lee EAN-13, EAN-8, UPC, ITF-14, Code 128 y QR. Es más lento que un lector USB: conviene como respaldo.</span>
      </section>
    </div>
  )
}

export default LectorCamara
