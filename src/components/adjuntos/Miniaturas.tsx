import { useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import { abrirConVisor, urlDeImagen, type Adjunto } from '../../lib/adjuntos'
import { toast } from '../../store/toastStore'

/** Foto en miniatura (se carga desde la carpeta de datos). */
const Foto = ({ a, className }: { a: Adjunto; className: string }) => {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let vigente = true
    let creada: string | null = null
    urlDeImagen(a).then(u => { creada = u; if (vigente) setUrl(u); else URL.revokeObjectURL(u) })
      .catch(e => console.error('miniatura', e))
    return () => { vigente = false; if (creada) URL.revokeObjectURL(creada) }
  }, [a])
  return url
    ? <img src={url} alt={a.nombre} className={className} />
    : <div className={`${className} animate-pulse bg-superficie-suave`} />
}

const abrir = (a: Adjunto) => abrirConVisor(a).catch(() => toast.error('No se pudo abrir el archivo'))

/**
 * Miniaturas de los adjuntos de una recepción. Las fotos se abren grandes; los PDF, con el
 * visor del sistema. `onQuitar` solo mientras la recepción está abierta.
 */
export const Miniaturas = ({ adjuntos, onQuitar }: { adjuntos: Adjunto[]; onQuitar?: (a: Adjunto) => void }) => {
  const [grande, setGrande] = useState<Adjunto | null>(null)
  if (adjuntos.length === 0) return null

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {adjuntos.map(a => (
          <div key={a.id} className="group relative">
            <button type="button" onClick={() => (a.tipo === 'imagen' ? setGrande(a) : void abrir(a))} title={a.nombre}
              className="block h-[72px] w-[72px] overflow-hidden rounded-control border border-borde bg-superficie hover:border-texto">
              {a.tipo === 'imagen'
                ? <Foto a={a} className="h-full w-full object-cover" />
                : <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-texto-2"><FileText size={22} /><span className="font-mono text-[10px]">PDF</span></span>}
            </button>
            {onQuitar && (
              <button type="button" onClick={() => onQuitar(a)} aria-label={`Quitar ${a.nombre}`}
                className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-borde-fuerte bg-superficie text-[12px] text-texto-2 hover:text-error group-hover:flex">×</button>
            )}
          </div>
        ))}
      </div>

      {grande && (
        <div className="fixed inset-0 z-[960] flex flex-col items-center justify-center gap-3 bg-texto/70 p-6" onMouseDown={e => { if (e.target === e.currentTarget) setGrande(null) }}>
          <Foto a={grande} className="max-h-[80vh] max-w-full rounded-tarjeta object-contain" />
          <div className="flex gap-2">
            <button type="button" onClick={() => void abrir(grande)}
              className="h-9 rounded-pastilla bg-superficie px-4 text-cuerpo font-medium text-texto hover:bg-superficie-suave">Abrir con el visor</button>
            <button type="button" onClick={() => setGrande(null)}
              className="h-9 rounded-pastilla border border-superficie/40 px-4 text-cuerpo text-superficie hover:bg-superficie/10">Cerrar</button>
          </div>
        </div>
      )}
    </>
  )
}
