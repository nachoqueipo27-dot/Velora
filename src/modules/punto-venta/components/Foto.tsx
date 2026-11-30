import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'

// Foto de un producto en el punto de venta (42e, PosNuevo.dc.html). Las fotos de los productos se
// guardan grandes (1080 × 720): acá se usa una miniatura chica que se arma una sola vez por foto,
// de a una por vez y recién cuando la tarjeta se ve (la grilla solo dibuja lo visible). Sin foto, un
// fondo de color con la inicial: nunca un hueco vacío.

const cache = new Map<string, string>()
const esperando = new Map<string, ((u: string | null) => void)[]>()
let cola: Promise<void> = Promise.resolve()

const clave = (id: number, imagen: string) => `${id}:${imagen.length}:${imagen.slice(-24)}`

async function armar(imagen: string): Promise<string | null> {
  const img = new Image()
  img.src = imagen
  try { await img.decode() } catch { return null }
  const ancho = 240, alto = Math.round((ancho * img.naturalHeight) / Math.max(1, img.naturalWidth)) || 160
  const c = document.createElement('canvas')
  c.width = ancho; c.height = alto
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, ancho, alto)
  return c.toDataURL('image/jpeg', 0.72)
}

/** La miniatura (cacheada) de la foto de un producto. */
function miniatura(id: number, imagen: string): Promise<string | null> {
  const k = clave(id, imagen)
  const ya = cache.get(k)
  if (ya) return Promise.resolve(ya)
  return new Promise(res => {
    const l = esperando.get(k)
    if (l) { l.push(res); return }
    esperando.set(k, [res])
    cola = cola.then(async () => {
      const u = await armar(imagen).catch(() => null)
      if (u) cache.set(k, u)
      for (const f of esperando.get(k) ?? []) f(u)
      esperando.delete(k)
    })
  })
}

/** Color de fondo de un producto sin foto (de la paleta de la agenda, según el nombre). */
export function colorDe(nombre: string): { fondo: string; texto: string } {
  let h = 0
  for (const ch of nombre) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const c = tokens.agenda.colores[h % tokens.agenda.colores.length]
  return { fondo: c.fondo, texto: c.texto }
}

export const Foto = ({ id, nombre, imagen, className, letra = 'text-[34px]' }: { id: number; nombre: string; imagen: string | null; className?: string; letra?: string }) => {
  const k = imagen ? clave(id, imagen) : null
  const [url, setUrl] = useState<string | null>(() => (k ? cache.get(k) ?? null : null))
  useEffect(() => {
    if (!imagen) { setUrl(null); return }
    let vivo = true
    void miniatura(id, imagen).then(u => { if (vivo) setUrl(u) })
    return () => { vivo = false }
  }, [id, imagen])
  const c = colorDe(nombre)
  return (
    <span role="img" aria-label={`Foto de ${nombre}`} className={cn('flex shrink-0 items-center justify-center overflow-hidden', className)}
      style={url ? undefined : { background: c.fondo, color: c.texto }}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        : <span className={cn('font-semibold', letra)}>{(nombre.trim()[0] ?? '?').toUpperCase()}</span>}
    </span>
  )
}
