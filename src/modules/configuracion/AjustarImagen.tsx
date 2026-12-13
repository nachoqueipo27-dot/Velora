import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'

// Ajustar imagen (50, AjustarImagen.dc.html): antes de subir la portada, el logo o la foto de alguien
// del equipo se elige el encuadre. La imagen se ve entera, oscurecida fuera del marco fijo del centro;
// se arrastra (mouse o dedo), se acerca con la ruedita, la barra o pellizcando, y se mueve con las
// flechas. Guardar recorta con un canvas al tamaño de salida y la pasa a WebP 0.85. Sin dependencias.

export type TipoImagen = 'portada' | 'logo' | 'equipo'

const TIPOS: Record<TipoImagen, { marco: [number, number]; salida: [number, number]; radio: string; titulo: string; ayuda: string }> = {
  // 13:7, como en la página (390 × 210).
  portada: { marco: [520, 280], salida: [1600, 862], radio: '0', titulo: 'la portada', ayuda: 'Formato apaisado, como se ve arriba de tu página. Lo que queda fuera del marco no se muestra.' },
  logo: { marco: [260, 260], salida: [600, 600], radio: '22%', titulo: 'el logo', ayuda: 'Cuadrado con esquinas redondeadas. Dejá un poco de aire alrededor del logo.' },
  // Se muestra en un círculo, pero se guarda cuadrada.
  equipo: { marco: [260, 260], salida: [600, 600], radio: '50%', titulo: 'la foto', ayuda: 'Se muestra en un círculo. Centrá la cara.' },
}

const ZOOM_MAX = 3
const VISTA_MAX = 2048 // la copia que se dibuja en pantalla (la de salida usa la original)
const PASO_FLECHA = 10

type Lienzo = ImageBitmap | HTMLCanvasElement
interface Imagen { fuente: Lienzo; vista: HTMLCanvasElement; w: number; h: number }

/** Abre el selector de archivos (PNG, JPG o WebP). null si se cancela. */
export function pedirImagen(): Promise<File | null> {
  return new Promise(res => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png,image/jpeg,image/webp'
    input.onchange = () => res(input.files?.[0] ?? null)
    input.addEventListener('cancel', () => res(null))
    input.click()
  })
}

function copia(src: Lienzo, w: number, h: number, girar = false): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = girar ? h : w
  c.height = girar ? w : h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('No se pudo procesar la imagen.')
  if (girar) { ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2) }
  ctx.drawImage(src, 0, 0, w, h)
  return c
}

function armarVista(fuente: Lienzo): HTMLCanvasElement {
  const k = Math.min(1, VISTA_MAX / Math.max(fuente.width, fuente.height))
  return copia(fuente, Math.max(1, Math.round(fuente.width * k)), Math.max(1, Math.round(fuente.height * k)))
}

/** Lee el archivo respetando la orientación EXIF (las fotos de celular no quedan acostadas). */
async function cargarImagen(archivo: Blob): Promise<Imagen> {
  let fuente: ImageBitmap
  try { fuente = await createImageBitmap(archivo, { imageOrientation: 'from-image' }) }
  catch { throw new Error('No se pudo abrir esa imagen. Probá con una foto PNG, JPG o WebP.') }
  return { fuente, vista: armarVista(fuente), w: fuente.width, h: fuente.height }
}

/** La parte elegida, en píxeles de la imagen original. */
interface Recorte { x: number; y: number; w: number; h: number }

/** Recorta al tamaño de salida (sin agrandar si la parte elegida es más chica) y pasa a WebP 0.85. */
async function recortar(img: Imagen, r: Recorte, salida: [number, number]): Promise<Blob> {
  const ancho = Math.max(1, Math.min(salida[0], Math.round(r.w)))
  const alto = Math.max(1, Math.round(ancho * salida[1] / salida[0]))
  const c = document.createElement('canvas')
  c.width = ancho; c.height = alto
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('No se pudo procesar la imagen.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img.fuente, r.x, r.y, r.w, r.h, 0, 0, ancho, alto)
  const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/webp', 0.85))
  if (!blob) throw new Error('No se pudo procesar la imagen.')
  return blob
}

/** Dibuja la parte elegida en un canvas chico (la vista previa del celular). */
const VistaRecorte = ({ img, r, className }: { img: Imagen; r: Recorte; className?: string }) => {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.max(1, Math.round(c.clientWidth * dpr))
    c.height = Math.max(1, Math.round(c.clientHeight * dpr))
    const ctx = c.getContext('2d')
    if (!ctx) return
    const k = img.vista.width / img.w
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.drawImage(img.vista, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, c.width, c.height)
  })
  return <canvas ref={ref} aria-hidden="true" className={cn('block', className)} />
}

export interface ActualesVista {
  portada: string | null
  logo: string | null
  /** La foto de quien se edita (si es del equipo). */
  equipo: string | null
  nombre: string
  color: string
}

export const AjustarImagen = ({ tipo, archivo, quien, actuales, onCancelar, onGuardar }: {
  tipo: TipoImagen
  archivo: File
  /** Nombre de la persona (foto del equipo): "Ajustar la foto de Lucho". */
  quien?: string
  actuales: ActualesVista
  onCancelar: () => void
  /** Sube la imagen recortada. Si falla, el error se muestra en el modal (no se cierra). */
  onGuardar: (img: Blob) => Promise<void>
}) => {
  const t = TIPOS[tipo]
  const [img, setImg] = useState<Imagen | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1) // 1 = cubre el marco justo
  const [centro, setCentro] = useState({ x: 0, y: 0 }) // punto de la imagen en el centro del marco
  const [guardando, setGuardando] = useState(false)
  const [caja, setCaja] = useState({ w: 580, h: 380 })
  const escenario = useRef<HTMLDivElement>(null)
  const lienzo = useRef<HTMLCanvasElement>(null)

  // El marco entra en el escenario (si la ventana es chica, se achica).
  const kMarco = Math.min(1, (caja.w - 40) / t.marco[0], (caja.h - 40) / t.marco[1])
  const fw = t.marco[0] * kMarco, fh = t.marco[1] * kMarco
  const zMin = img ? Math.max(fw / img.w, fh / img.h) : 1
  const z = zMin * zoom

  const ajustar = useCallback((c: { x: number; y: number }, zz: number, im: Imagen | null = img) => {
    if (!im) return c
    const mw = fw / zz / 2, mh = fh / zz / 2
    return { x: Math.min(im.w - mw, Math.max(mw, c.x)), y: Math.min(im.h - mh, Math.max(mh, c.y)) }
  }, [img, fw, fh])

  const centrar = (im: Imagen | null = img) => { if (!im) return; setZoom(1); setCentro({ x: im.w / 2, y: im.h / 2 }) }

  const abrir = async (a: Blob) => {
    setError(null)
    try { const im = await cargarImagen(a); setImg(im); centrar(im) }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo abrir esa imagen.') }
  }
  useEffect(() => { void abrir(archivo) }, [archivo]) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = escenario.current
    if (!el) return
    const ro = new ResizeObserver(() => setCaja({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const recorte: Recorte | null = img ? (() => {
    const c = ajustar(centro, z)
    const w = fw / z, h = fh / z
    return { x: c.x - w / 2, y: c.y - h / 2, w, h }
  })() : null
  const chica = !!recorte && recorte.w < t.salida[0] - 0.5

  // El escenario: la imagen entera con el punto elegido en el centro.
  useLayoutEffect(() => {
    const c = lienzo.current
    if (!c || !img || !recorte) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(caja.w * dpr); c.height = Math.round(caja.h * dpr)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, caja.w, caja.h)
    const cx = recorte.x + recorte.w / 2, cy = recorte.y + recorte.h / 2
    ctx.drawImage(img.vista, caja.w / 2 - cx * z, caja.h / 2 - cy * z, img.w * z, img.h * z)
  })

  const mover = (dx: number, dy: number) => setCentro(c => ajustar({ x: c.x - dx / z, y: c.y - dy / z }, z))
  const cambiarZoom = (nuevo: number) => {
    const f = Math.min(ZOOM_MAX, Math.max(1, nuevo))
    setZoom(f)
    setCentro(c => ajustar(c, zMin * f))
  }

  // Arrastrar con mouse o dedo; con dos dedos, pellizcar acerca o aleja.
  const punteros = useRef(new Map<number, { x: number; y: number }>())
  const pellizco = useRef<number | null>(null)
  const distancia = () => { const [a, b] = [...punteros.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y) }
  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    punteros.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    pellizco.current = punteros.current.size === 2 ? distancia() : null
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const antes = punteros.current.get(e.pointerId)
    if (!antes) return
    punteros.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (punteros.current.size === 2 && pellizco.current) {
      const d = distancia()
      cambiarZoom(zoom * d / pellizco.current)
      pellizco.current = d
    } else if (punteros.current.size === 1) {
      mover(e.clientX - antes.x, e.clientY - antes.y)
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    punteros.current.delete(e.pointerId)
    pellizco.current = punteros.current.size === 2 ? distancia() : null
  }

  // La ruedita (listener propio: el de React es pasivo y no puede frenar el scroll).
  const zoomRef = useRef(cambiarZoom)
  zoomRef.current = cambiarZoom
  const zoomActual = useRef(zoom)
  zoomActual.current = zoom
  useEffect(() => {
    const el = escenario.current
    if (!el) return
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomRef.current(zoomActual.current * Math.exp(-e.deltaY * 0.0015)) }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    const paso = e.shiftKey ? PASO_FLECHA * 4 : PASO_FLECHA
    const d: Record<string, [number, number]> = { ArrowLeft: [paso, 0], ArrowRight: [-paso, 0], ArrowUp: [0, paso], ArrowDown: [0, -paso] }
    if (d[e.key]) { e.preventDefault(); mover(...d[e.key]) }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); cambiarZoom(zoom + 0.1) }
    else if (e.key === '-') { e.preventDefault(); cambiarZoom(zoom - 0.1) }
  }

  const girar = () => {
    if (!img) return
    const fuente = copia(img.fuente, img.w, img.h, true)
    const im = { fuente, vista: armarVista(fuente), w: fuente.width, h: fuente.height }
    setImg(im); centrar(im)
  }

  const otraFoto = async () => {
    const a = await pedirImagen()
    if (a) await abrir(a)
  }

  const guardar = async () => {
    if (!img || !recorte || guardando) return
    setGuardando(true); setError(null)
    try { await onGuardar(await recortar(img, recorte, t.salida)) }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo subir la imagen.') }
    finally { setGuardando(false) }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !guardando) onCancelar() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [guardando, onCancelar])

  const titulo = tipo === 'equipo' && quien ? `la foto de ${quien}` : t.titulo
  const resaltar = 'outline outline-2 outline-offset-2 outline-acento'

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/45 p-6 animate-overlay-in">
      <div role="dialog" aria-modal="true" aria-label={`Ajustar ${titulo}`}
        className="flex max-h-[94vh] w-[880px] max-w-full flex-col gap-5 overflow-y-auto rounded-[22px] bg-fondo p-7 text-texto shadow-lg animate-modal-in">
        <div className="flex flex-col gap-1">
          <h2 className="text-[30px] font-semibold leading-none tracking-tight">Ajustar {titulo}</h2>
          <span className="text-[13.5px] text-texto-2">Arrastrá la imagen para elegir qué parte se ve. Con la barra la acercás o la alejás.</span>
        </div>

        <div className="flex items-stretch gap-6">
          <div ref={escenario} tabIndex={0} role="application" aria-label="Encuadre: arrastrá o usá las flechas para mover, la ruedita o + y − para acercar"
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown}
            className="relative h-[380px] min-w-0 flex-1 cursor-grab touch-none select-none overflow-hidden rounded-panel bg-black outline-none focus-visible:ring-2 focus-visible:ring-acento active:cursor-grabbing">
            <canvas ref={lienzo} aria-hidden="true" className="absolute inset-0 h-full w-full" />
            {img && (
              <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 shadow-[0_0_0_9999px_rgba(0,0,0,0.62)] outline outline-2 outline-white"
                style={{ width: fw, height: fh, borderRadius: t.radio }} />
            )}
            {!img && !error && <span className="absolute inset-0 flex items-center justify-center text-[13px] text-white/70">Abriendo la imagen…</span>}
            <span className="pointer-events-none absolute bottom-3 left-3.5 inline-flex items-center gap-1.5 rounded-pastilla bg-black/70 px-2.5 py-1.5 text-[12.5px] text-white">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></svg>
              Arrastrá para mover
            </span>
          </div>

          <div className="flex w-[220px] shrink-0 flex-col gap-2.5">
            <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-texto-2">Así se ve en el celular</span>
            <div className="overflow-hidden rounded-[18px] border border-borde bg-superficie">
              <div className={cn('relative h-[104px] bg-superficie-suave', tipo === 'portada' && 'ring-[3px] ring-inset ring-acento')}>
                {tipo === 'portada' && img && recorte ? <VistaRecorte img={img} r={recorte} className="h-full w-full" />
                  : actuales.portada && <img src={actuales.portada} alt="" className="h-full w-full object-cover" />}
              </div>
              <div className="-mt-[18px] flex flex-col gap-1.5 px-3 pb-3.5">
                <div className={cn('relative h-11 w-11 overflow-hidden rounded-[11px] border-[3px] border-superficie', tipo === 'logo' && resaltar)}
                  style={{ backgroundColor: actuales.color }}>
                  {tipo === 'logo' && img && recorte ? <VistaRecorte img={img} r={recorte} className="h-full w-full" />
                    : actuales.logo && <img src={actuales.logo} alt="" className="h-full w-full object-cover" />}
                </div>
                <b className="truncate text-[17px] font-semibold">{actuales.nombre}</b>
                <div className="flex gap-1.5">
                  <span className={cn('h-[34px] w-[34px] overflow-hidden rounded-full bg-superficie-suave', tipo === 'equipo' && resaltar)}>
                    {tipo === 'equipo' && img && recorte ? <VistaRecorte img={img} r={recorte} className="h-full w-full" />
                      : actuales.equipo && <img src={actuales.equipo} alt="" className="h-full w-full object-cover" />}
                  </span>
                  <span className="h-[34px] w-[34px] rounded-full bg-superficie-suave" />
                  <span className="h-[34px] w-[34px] rounded-full bg-superficie-suave" />
                </div>
              </div>
            </div>
            <span className="text-[12.5px] leading-[1.45] text-texto-2">{t.ayuda}</span>
            {chica && <span role="status" className="rounded-control bg-alerta-suave px-2.5 py-1.5 text-[12.5px] text-alerta">La imagen es chica: puede verse borrosa.</span>}
          </div>
        </div>

        <div className="flex items-center gap-3.5">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="text-texto-2"><circle cx="11" cy="11" r="7" /><path d="M8 11h6M20 20l-4-4" /></svg>
          <label className="flex flex-1">
            <span className="sr-only">Acercar</span>
            <input type="range" min={100} max={ZOOM_MAX * 100} value={Math.round(zoom * 100)} disabled={!img}
              onChange={e => cambiarZoom(Number(e.target.value) / 100)} className="w-full accent-acento" />
          </label>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="text-texto-2"><circle cx="11" cy="11" r="7" /><path d="M8 11h6M11 8v6M20 20l-4-4" /></svg>
          <button type="button" disabled={!img} onClick={() => centrar()}
            className="min-h-10 rounded-control border border-borde-fuerte bg-superficie px-3.5 text-[13px] font-semibold disabled:opacity-40">Centrar</button>
          <button type="button" disabled={!img} onClick={girar} aria-label="Girar 90°" title="Girar 90°"
            className="inline-flex h-10 w-10 items-center justify-center rounded-control border border-borde-fuerte bg-superficie disabled:opacity-40">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
          </button>
        </div>

        {error && <p role="alert" className="rounded-control bg-alerta-suave px-3 py-2 text-[13px] text-alerta">{error}</p>}

        <div className="flex items-center justify-between gap-3 border-t border-borde pt-4">
          <span className="text-[12.5px] text-texto-2">Se guarda en WebP, achicada para que cargue rápido. La original no se modifica.</span>
          <div className="flex shrink-0 gap-2.5">
            <button type="button" disabled={guardando} onClick={() => void otraFoto()}
              className="min-h-11 rounded-[12px] border border-borde-fuerte bg-superficie px-[18px] text-[14px] font-semibold disabled:opacity-40">Elegir otra foto</button>
            <button type="button" disabled={guardando} onClick={onCancelar}
              className="min-h-11 rounded-[12px] px-[18px] text-[14px] font-semibold text-texto-2 hover:text-texto disabled:opacity-40">Cancelar</button>
            <button type="button" disabled={!img || guardando} onClick={() => void guardar()}
              className="min-h-11 rounded-[12px] bg-acento px-[22px] text-[14px] font-bold text-texto hover:bg-acento-hover disabled:opacity-40">
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
