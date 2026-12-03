import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'

// Foto de un producto en el punto de venta (42e, PosNuevo.dc.html). Las fotos de los productos se
// guardan grandes (1080 × 720): acá se usa una miniatura chica que se arma una sola vez por foto.
// Se arman de a 3 a la vez (con createImageBitmap, que decodifica y achica fuera del hilo de la
// pantalla) y la grilla las pide antes de que se vean (precargar). Sin foto, un fondo de color con la
// inicial: nunca un hueco vacío.

const cache = new Map<string, string>()
/** Las que ya se intentaron y no se pudieron armar (no se reintentan ni frenan la grilla). */
const fallidas = new Set<string>()
const esperando = new Map<string, ((u: string | null) => void)[]>()
const pendientes: { k: string; imagen: string }[] = []
const SIMULTANEAS = 3
let trabajando = 0
const oyentes = new Set<() => void>()

const clave = (id: number, imagen: string) => `${id}:${imagen.length}:${imagen.slice(-24)}`

async function armar(imagen: string): Promise<string | null> {
  const ancho = 240
  // Rápido: decodificar y achicar en un paso, fuera del hilo de la pantalla.
  try {
    const blob = await (await fetch(imagen)).blob()
    const bmp = await createImageBitmap(blob, { resizeWidth: ancho, resizeQuality: 'medium' })
    const c = document.createElement('canvas')
    c.width = bmp.width; c.height = bmp.height
    c.getContext('2d')?.drawImage(bmp, 0, 0)
    bmp.close()
    const sale = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.72))
    if (sale) return URL.createObjectURL(sale)
  } catch { /* sigue con la forma de siempre */ }
  const img = new Image()
  img.src = imagen
  try { await img.decode() } catch { return null }
  const alto = Math.round((ancho * img.naturalHeight) / Math.max(1, img.naturalWidth)) || 160
  const c = document.createElement('canvas')
  c.width = ancho; c.height = alto
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, ancho, alto)
  return c.toDataURL('image/jpeg', 0.72)
}

function siguiente() {
  while (trabajando < SIMULTANEAS && pendientes.length) {
    const { k, imagen } = pendientes.shift()!
    trabajando++
    void armar(imagen).catch(() => null).then(u => {
      if (u) cache.set(k, u); else fallidas.add(k)
      for (const f of esperando.get(k) ?? []) f(u)
      esperando.delete(k)
      trabajando--
      for (const o of oyentes) o()
      siguiente()
    })
  }
}

/** La miniatura (cacheada) de la foto de un producto. `primero`: pasa adelante de la cola. */
function miniatura(id: number, imagen: string, primero = false): Promise<string | null> {
  const k = clave(id, imagen)
  const ya = cache.get(k)
  if (ya) return Promise.resolve(ya)
  if (fallidas.has(k)) return Promise.resolve(null)
  return new Promise(res => {
    const l = esperando.get(k)
    if (l) {
      l.push(res)
      // Ya estaba en la cola (precargada): si ahora se ve, pasa adelante.
      const i = primero ? pendientes.findIndex(p => p.k === k) : -1
      if (i > 0) pendientes.unshift(...pendientes.splice(i, 1))
      return
    }
    esperando.set(k, [res])
    if (primero) pendientes.unshift({ k, imagen }); else pendientes.push({ k, imagen })
    siguiente()
  })
}

/** ¿La foto de este producto ya está lista para dibujarse (o no tiene, o no se pudo armar)? */
export function fotoLista(id: number, imagen: string | null): boolean {
  if (!imagen) return true
  const k = clave(id, imagen)
  return cache.has(k) || fallidas.has(k)
}

/** Pide las miniaturas de estos productos antes de que se vean (al final de la cola). */
export function precargarFotos(productos: { id: number; imagen: string | null }[]): void {
  for (const p of productos) if (p.imagen && !fotoLista(p.id, p.imagen)) void miniatura(p.id, p.imagen)
}

/** Avisa cada vez que termina una miniatura (para la grilla). Devuelve cómo dejar de escuchar. */
export function alTerminarFoto(f: () => void): () => void {
  oyentes.add(f)
  return () => { oyentes.delete(f) }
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
    void miniatura(id, imagen, true).then(u => { if (vivo) setUrl(u) })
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
