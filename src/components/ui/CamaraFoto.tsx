import { useEffect, useRef, useState } from 'react'
import { Camera, RotateCcw } from 'lucide-react'
import { camaraGuardada, listarCamaras } from '../../lib/camara'
import { Boton, Dialogo, campo } from './kit'

/**
 * Sacar una foto con la cámara web (39c, fotos de antes y después de la ficha del cliente).
 * Usa la misma cámara que el lector (lib/camara) o la que se elija. Devuelve la foto en JPG.
 */
export const CamaraFoto = ({ abierta, titulo = 'Sacar una foto', onCerrar, onFoto }: {
  abierta: boolean; titulo?: string; onCerrar: () => void; onFoto: (bytes: Uint8Array) => void | Promise<void>
}) => {
  const video = useRef<HTMLVideoElement>(null)
  const [camaras, setCamaras] = useState<MediaDeviceInfo[]>([])
  const [id, setId] = useState<string | null>(camaraGuardada())
  const [foto, setFoto] = useState<{ url: string; bytes: Uint8Array } | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!abierta || foto) return
    let stream: MediaStream | null = null
    let vivo = true
    setError('')
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id } } : { width: { ideal: 1280 } }, audio: false })
        if (!vivo) { stream.getTracks().forEach(t => t.stop()); return }
        if (video.current) { video.current.srcObject = stream; await video.current.play().catch(() => undefined) }
        setCamaras(await listarCamaras())
      } catch (e) {
        console.error('cámara', e)
        if (vivo) setError(id ? 'No se pudo abrir esa cámara. Probá con otra.' : 'No se pudo abrir la cámara. Revisá que esté conectada y que Windows deje usarla.')
      }
    })()
    return () => { vivo = false; stream?.getTracks().forEach(t => t.stop()) }
  }, [abierta, id, foto])

  useEffect(() => { if (!abierta) { setFoto(f => { if (f) URL.revokeObjectURL(f.url); return null }) } }, [abierta])

  if (!abierta) return null

  const sacar = async () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')?.drawImage(v, 0, 0)
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.9))
    if (!blob) return
    setFoto({ url: URL.createObjectURL(blob), bytes: new Uint8Array(await blob.arrayBuffer()) })
  }
  const usar = async () => {
    if (!foto) return
    setGuardando(true)
    try { await onFoto(foto.bytes); URL.revokeObjectURL(foto.url); setFoto(null); onCerrar() } finally { setGuardando(false) }
  }

  return (
    <Dialogo abierto titulo={titulo} onCerrar={onCerrar} ancho="w-[640px]"
      acciones={foto ? <>
        <Boton onClick={() => { URL.revokeObjectURL(foto.url); setFoto(null) }}><RotateCcw size={14} />Sacar otra</Boton>
        <Boton principal onClick={() => void usar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Usar esta foto'}</Boton>
      </> : <>
        <Boton onClick={onCerrar}>Cancelar</Boton>
        <Boton principal onClick={() => void sacar()} disabled={!!error}><Camera size={14} />Sacar foto</Boton>
      </>}>
      <div className="flex flex-col gap-3 pb-1">
        {camaras.length > 1 && !foto && (
          <label className="flex items-center gap-2 text-[12px] text-texto-2">Cámara
            <select value={id ?? ''} onChange={e => setId(e.target.value || null)} className={campo}>
              <option value="">La de siempre</option>
              {camaras.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Cámara ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        {error ? <p className="rounded-control bg-alerta-suave px-3 py-2 text-[13px] text-alerta">{error}</p>
          : foto ? <img src={foto.url} alt="La foto que se va a guardar" className="w-full rounded-tarjeta" />
          : <video ref={video} muted playsInline className="w-full rounded-tarjeta bg-texto" />}
        <p className="text-[12px] text-texto-3">La foto queda guardada en esta PC (entra en el backup) y no se manda a otras computadoras.</p>
      </div>
    </Dialogo>
  )
}
