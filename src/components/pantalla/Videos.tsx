import { useEffect, useRef, useState } from 'react'
import { emit } from '@tauri-apps/api/event'
import { convertFileSrc } from '@tauri-apps/api/core'
import { EV_ERROR_ARCHIVO, type ArchivoPantalla } from '../../lib/pantalla/tipos'

// Pantalla de Videos (PantallaVideo.dc.html): videos e imágenes copiados a la PC, en el orden
// elegido, sin internet. Las imágenes duran N segundos. Un archivo que no se puede reproducir se
// saltea y se avisa a la ventana del cajero (queda marcado en la configuración).

const url = (carpeta: string, archivo: string) => convertFileSrc(`${carpeta}${carpeta.includes('\\') ? '\\' : '/'}${archivo}`)

export const Videos = ({ carpeta, archivos, segundosImagen, bucle, sinSonido, volumen }: {
  carpeta: string
  archivos: ArchivoPantalla[]
  segundosImagen: number
  bucle: boolean
  sinSonido: boolean
  volumen: number
}) => {
  const lista = archivos.filter(a => !a.error)
  const [i, setI] = useState(0)
  const [fin, setFin] = useState(false)
  const fallidos = useRef(new Set<string>())
  const video = useRef<HTMLVideoElement>(null)

  useEffect(() => { setI(0); setFin(false) }, [archivos])
  const actual = lista.length ? lista[i % lista.length] : null

  const siguiente = () => {
    if (!lista.length) return
    if (!bucle && i + 1 >= lista.length) { setFin(true); return }
    setI(n => (n + 1) % Math.max(1, lista.length))
  }
  const fallo = (a: ArchivoPantalla) => {
    if (!fallidos.current.has(a.archivo)) { fallidos.current.add(a.archivo); void emit(EV_ERROR_ARCHIVO, { archivo: a.archivo }).catch(() => {}) }
    if (lista.length > 1) siguiente()
  }

  // Imágenes: N segundos. Un solo video en bucle: se repite solo.
  useEffect(() => {
    if (!actual || fin || actual.tipo !== 'imagen') return
    const t = setTimeout(siguiente, Math.max(2, segundosImagen) * 1000)
    return () => clearTimeout(t)
  }, [actual, fin, segundosImagen, i]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (video.current) video.current.volume = Math.max(0, Math.min(1, volumen / 100)) }, [volumen, actual])

  if (!actual || fin) return <div className="h-full w-full bg-texto" />
  return (
    <div className="flex h-full w-full items-center justify-center bg-texto">
      {actual.tipo === 'imagen' ? (
        <img key={`${actual.archivo}-${i}`} src={url(carpeta, actual.archivo)} alt="" onError={() => fallo(actual)} className="vlr-rise h-full w-full object-contain" />
      ) : (
        <video key={`${actual.archivo}-${i}`} ref={video} src={url(carpeta, actual.archivo)} autoPlay muted={sinSonido} playsInline
          loop={bucle && lista.length === 1} onEnded={siguiente} onError={() => fallo(actual)} className="h-full w-full object-contain" />
      )}
    </div>
  )
}
