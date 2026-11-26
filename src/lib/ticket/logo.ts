import { useNegocioStore } from '../../store/negocioStore'
import { PUNTOS, type Ancho, type Raster } from './escpos'
import type { NegocioTicket } from './contenido'

// El logo del negocio para el ticket: blanco y negro (umbral por luminancia; lo transparente es
// blanco), escalado a un ancho que entra en el papel. Se calcula una vez por logo y ancho.

const cache = new Map<string, Raster | null>()

function cargarImagen(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = () => mal(new Error('No se pudo leer el logo'))
    img.src = url
  })
}

export async function logoComoRaster(url: string, ancho: Ancho): Promise<Raster | null> {
  const clave = `${ancho}:${url.length}:${url.slice(-64)}`
  if (cache.has(clave)) return cache.get(clave)!
  let r: Raster | null = null
  try {
    const img = await cargarImagen(url)
    const maxAncho = Math.round(PUNTOS[ancho] * 0.6), maxAlto = 160
    const escala = Math.min(maxAncho / img.width, maxAlto / img.height, 1.5)
    const w = Math.max(8, Math.round(img.width * escala)), h = Math.max(8, Math.round(img.height * escala))
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const datos = ctx.getImageData(0, 0, w, h).data
    const puntos = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) {
      const lum = 0.299 * datos[i * 4] + 0.587 * datos[i * 4 + 1] + 0.114 * datos[i * 4 + 2]
      puntos[i] = lum < 140 ? 1 : 0
    }
    r = { ancho: w, alto: h, puntos }
  } catch (e) {
    console.error('logo del ticket', e)
  }
  cache.set(clave, r)
  return r
}

/** Los datos del negocio para el ticket (con el logo listo para la impresora). */
export async function negocioParaTicket(ancho: Ancho): Promise<NegocioTicket> {
  const s = useNegocioStore.getState()
  if (!s.cargado) await s.cargar()
  const d = useNegocioStore.getState().datos
  return {
    nombre: d.nombreNegocio, direccion: d.direccion, telefono: d.telefono, linkResenas: d.linkResenas ?? '',
    logo: d.logo ? await logoComoRaster(d.logo, ancho) : null, logoUrl: d.logo,
  }
}
