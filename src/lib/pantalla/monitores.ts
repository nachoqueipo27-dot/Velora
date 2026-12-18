import { useEffect } from 'react'
import { create } from 'zustand'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'
import { appDataDir, join } from '@tauri-apps/api/path'
import { currentMonitor } from '@tauri-apps/api/window'
import { open } from '@tauri-apps/plugin-dialog'
import { copyFile, exists, mkdir, remove } from '@tauri-apps/plugin-fs'
import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { moduloPrendido } from '../modulos'
import {
  CARPETA_PANTALLA, CONFIG_POR_DEFECTO, EV_AUDIO, EV_CONFIG, EV_DEMO, EV_DESCONECTADA, EV_ERROR_ARCHIVO, EV_PEDIR, EV_PEDIR_AUDIO, EV_PROBAR_SONIDO,
  OPCIONES_POR_DEFECTO, etiquetaVentana, type ArchivoPantalla, type ConfigPantalla, type EstadoAudio, type MonitorInfo, type OpcionesMonitor,
} from './tipos'

// Pantalla externa (desde 3.3.0), del lado de la ventana del cajero:
//  - lee los monitores cada 5 s (y al abrir), abre o cierra la ventana de cada monitor en uso;
//  - avisa cuando se conecta una pantalla que no está configurada;
//  - guarda la configuración (por monitor: nombre del sistema + resolución) y se la manda a las
//    ventanas externas, junto con la carpeta de videos e imágenes.
// La pantalla del cajero es la del monitor donde está la ventana de Velora (nunca se usa para
// Pagos ni Videos).

export { CARPETA_PANTALLA } from './tipos'
const CLAVE = 'pantalla_externa'
const CADA_MS = 5000
export const EXTENSIONES_VIDEO = ['mp4', 'webm']
export const EXTENSIONES_IMAGEN = ['jpg', 'jpeg', 'png', 'webp']

const claveDe = (m: { name: string | null; size: { width: number; height: number } }) => `${m.name ?? ''}|${m.size.width}x${m.size.height}`

function sana(c: Partial<ConfigPantalla> | null): ConfigPantalla {
  const t = { ...CONFIG_POR_DEFECTO, ...(c ?? {}) }
  const monitores: Record<string, OpcionesMonitor> = {}
  for (const [k, o] of Object.entries(t.monitores ?? {})) monitores[k] = { ...OPCIONES_POR_DEFECTO, ...o }
  return {
    monitores,
    volumen: Number.isFinite(t.volumen) ? Math.max(0, Math.min(100, Math.round(t.volumen))) : 60,
    silencio: t.silencio === true,
    segundosImagen: Number.isInteger(t.segundosImagen) && t.segundosImagen >= 2 && t.segundosImagen <= 120 ? t.segundosImagen : 8,
    archivos: Array.isArray(t.archivos) ? t.archivos.filter(a => a && typeof a.archivo === 'string') : [],
    predeterminadas: t.predeterminadas && typeof t.predeterminadas === 'object' ? { ...OPCIONES_POR_DEFECTO, ...t.predeterminadas } : null,
  }
}

async function leerConfig(): Promise<ConfigPantalla> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  try { return sana(f[0] ? JSON.parse(f[0].valor) : null) } catch { return sana(null) }
}

async function guardarConfig(c: ConfigPantalla): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE, JSON.stringify(c)])
}

export const carpetaPantalla = async () => join(await appDataDir(), CARPETA_PANTALLA)

/** URL para mostrar un archivo de la pantalla (protocolo de archivos de Tauri). */
export const urlArchivo = (carpeta: string, a: Pick<ArchivoPantalla, 'archivo'>) =>
  convertFileSrc(`${carpeta}${carpeta.includes('\\') ? '\\' : '/'}${a.archivo}`)

/** Numeración para mostrar: 1 = la del cajero; las demás de izquierda a derecha. */
export function numerar(monitores: MonitorInfo[]): (MonitorInfo & { numero: number })[] {
  const orden = [...monitores].sort((a, b) => (a.principal === b.principal ? a.x - b.x || a.y - b.y : a.principal ? -1 : 1))
  return orden.map((m, i) => ({ ...m, numero: i + 1 }))
}

async function emitirConfig(c: ConfigPantalla) {
  await emit(EV_CONFIG, { ...c, carpeta: await carpetaPantalla() })
}

/** Abre las ventanas de los monitores en uso y cierra las que ya no se usan. */
async function sincronizar(monitores: MonitorInfo[], c: ConfigPantalla) {
  const abiertas = new Set(await invoke<string[]>('pantallas_abiertas'))
  for (const m of monitores) {
    const etiqueta = etiquetaVentana(m.clave)
    const quiere = moduloPrendido('doble') && !m.principal && (c.monitores[m.clave]?.uso ?? 'off') !== 'off'
    if (quiere && !abiertas.has(etiqueta)) {
      await invoke('abrir_pantalla', { etiqueta, monitor: m.clave, ruta: `/pantalla/externa?monitor=${encodeURIComponent(m.clave)}` })
    } else if (!quiere && abiertas.has(etiqueta)) {
      await invoke('cerrar_pantalla', { etiqueta })
    }
  }
}

interface PantallaStore {
  config: ConfigPantalla
  cargada: boolean
  monitores: MonitorInfo[]
  /** "Se conectó una pantalla. ¿Configurarla?" */
  nueva: MonitorInfo | null
  descartadas: string[]
  /** Lo que cuenta cada ventana externa de su sonido (38c), por clave del monitor. */
  audio: Record<string, EstadoAudio>
  cargar: () => Promise<void>
  /** Lee los monitores y abre/cierra las ventanas. */
  refrescar: () => Promise<void>
  cambiar: (f: (c: ConfigPantalla) => ConfigPantalla) => Promise<void>
  opciones: (clave: string, cambios: Partial<OpcionesMonitor>) => Promise<void>
  descartarAviso: () => void
}

export const usePantallaStore = create<PantallaStore>((set, get) => ({
  config: CONFIG_POR_DEFECTO,
  cargada: false,
  monitores: [],
  nueva: null,
  descartadas: [],
  audio: {},
  cargar: async () => {
    const config = await leerConfig()
    set({ config, cargada: true })
    await emitirConfig(config)
  },
  refrescar: async () => {
    if (!get().cargada) await get().cargar()
    let lista = await invoke<MonitorInfo[]>('listar_monitores')
    // La del cajero: el monitor donde está la ventana de Velora (si no se sabe, la principal de Windows).
    try {
      const actual = await currentMonitor()
      if (actual) { const c = claveDe(actual); if (lista.some(m => m.clave === c)) lista = lista.map(m => ({ ...m, principal: m.clave === c })) }
    } catch { /* queda la principal de Windows */ }
    const { config, descartadas, nueva } = get()
    // 59: con Doble pantalla sacada no se abre ninguna ventana ni se avisa de un monitor nuevo.
    const sinConfigurar = !moduloPrendido('doble') ? undefined : lista.find(m => !m.principal && !config.monitores[m.clave] && !descartadas.includes(m.clave))
    set({ monitores: lista, nueva: nueva && lista.some(m => m.clave === nueva.clave) ? nueva : sinConfigurar ?? null })
    await sincronizar(lista, config)
  },
  cambiar: async (f) => {
    exigirEditar('configuracion')
    const config = sana(f(get().config))
    await guardarConfig(config)
    set({ config })
    await emitirConfig(config)
    await sincronizar(get().monitores, config)
  },
  opciones: async (clave, cambios) => {
    await get().cambiar(c => ({ ...c, monitores: { ...c.monitores, [clave]: { ...OPCIONES_POR_DEFECTO, ...(c.monitores[clave] ?? c.predeterminadas ?? {}), ...cambios } } }))
    if (get().nueva?.clave === clave) set({ nueva: null })
  },
  descartarAviso: () => set(s => ({ descartadas: s.nueva ? [...s.descartadas, s.nueva.clave] : s.descartadas, nueva: null })),
}))

/** En la ventana del cajero (Layout): revisa los monitores cada 5 s y atiende a las externas. */
export function usePantallasExternas(activo: boolean) {
  useEffect(() => {
    if (!activo) return
    const revisar = () => { void usePantallaStore.getState().refrescar().catch(e => console.error('pantalla externa', e)) }
    revisar()
    const t = setInterval(revisar, CADA_MS)
    const quitar: Promise<() => void>[] = [
      // Una ventana externa que recién abre pide la configuración (el estado lo manda el emisor).
      listen(EV_PEDIR, () => { void emitirConfig(usePantallaStore.getState().config) }),
      listen(EV_DESCONECTADA, revisar),
      // 38c: los parlantes que ve cada pantalla y cuál usa (para Configuración → Pantalla externa).
      listen<EstadoAudio>(EV_AUDIO, e => usePantallaStore.setState(s => ({ audio: { ...s.audio, [e.payload.clave]: e.payload } }))),
      // Un archivo que no se pudo reproducir: se marca para avisarlo en la configuración.
      listen<{ archivo: string }>(EV_ERROR_ARCHIVO, e => {
        const { config } = usePantallaStore.getState()
        const a = config.archivos.find(x => x.archivo === e.payload.archivo)
        if (!a || a.error) return
        const nuevo = { ...config, archivos: config.archivos.map(x => (x === a ? { ...x, error: 'No se pudo reproducir: se saltea.' } : x)) }
        usePantallaStore.setState({ config: nuevo })
        void guardarConfig(nuevo).then(() => emitirConfig(nuevo))
      }),
    ]
    // Si la del cajero se recargó, las externas vuelven a contar su sonido.
    void Promise.all(quitar).then(() => emit(EV_PEDIR_AUDIO)).catch(() => {})
    return () => { clearInterval(t); quitar.forEach(p => void p.then(f => f())) }
  }, [activo])
}

/** "Probar sonido" (38c): un tono corto en esa pantalla, por la salida que tiene elegida. */
export const probarSonidoPantalla = (clave: string) => emit(EV_PROBAR_SONIDO, { clave })

// ── Acciones de la configuración ────────────────────────────────────────────

export async function identificarPantallas(): Promise<void> {
  const lista = numerar(usePantallaStore.getState().monitores).map(m => ({ clave: m.clave, numero: m.numero }))
  await invoke('identificar_pantallas', { lista })
}

/** "Probar con una venta de ejemplo" en una pantalla de Pagos. */
export const probarPantalla = (clave: string) => emit(EV_DEMO, { clave })

/** Lee duración y si se puede reproducir (en esta ventana, con el mismo motor que las externas). */
function probarArchivo(url: string, tipo: ArchivoPantalla['tipo']): Promise<{ duracion: number | null; error: string | null }> {
  return new Promise(ok => {
    const fin = (r: { duracion: number | null; error: string | null }) => { clearTimeout(t); ok(r) }
    const t = setTimeout(() => fin({ duracion: null, error: 'No se pudo abrir el archivo.' }), 10_000)
    if (tipo === 'imagen') {
      const img = new Image()
      img.onload = () => fin({ duracion: null, error: null })
      img.onerror = () => fin({ duracion: null, error: 'La imagen no se puede mostrar.' })
      img.src = url
      return
    }
    const v = document.createElement('video')
    v.preload = 'metadata'; v.muted = true
    v.onloadedmetadata = () => fin(v.videoWidth > 0
      ? { duracion: Number.isFinite(v.duration) ? Math.round(v.duration) : null, error: null }
      : { duracion: null, error: 'El video no tiene imagen que se pueda mostrar (usá MP4 H.264 o WebM).' })
    v.onerror = () => fin({ duracion: null, error: 'Formato no compatible: usá MP4 (H.264) o WebM.' })
    v.src = url
  })
}

/** Elige videos o imágenes, los copia a <datos de la app>/pantalla/ y los suma al final de la lista. */
export async function agregarArchivos(): Promise<{ agregados: number; errores: string[] }> {
  exigirEditar('configuracion')
  const r = await open({
    multiple: true, title: 'Elegí videos o imágenes para la pantalla',
    filters: [{ name: 'Videos e imágenes', extensions: [...EXTENSIONES_VIDEO, ...EXTENSIONES_IMAGEN] }],
  })
  const rutas = !r ? [] : Array.isArray(r) ? r : [r]
  if (!rutas.length) return { agregados: 0, errores: [] }
  const carpeta = await carpetaPantalla()
  await mkdir(carpeta, { recursive: true })
  const nuevos: ArchivoPantalla[] = []
  const errores: string[] = []
  for (const [i, origen] of rutas.entries()) {
    const nombre = origen.split(/[\\/]/).pop() ?? 'archivo'
    const ext = (nombre.split('.').pop() ?? '').toLowerCase()
    const tipo = EXTENSIONES_VIDEO.includes(ext) ? 'video' : EXTENSIONES_IMAGEN.includes(ext) ? 'imagen' : null
    if (!tipo) { errores.push(`${nombre}: solo MP4, WebM, JPG, PNG o WebP`); continue }
    try {
      const archivo = `${Date.now()}-${i}-${nombre.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 40) || 'archivo'}.${ext}`
      await copyFile(origen, await join(carpeta, archivo))
      const prueba = await probarArchivo(urlArchivo(carpeta, { archivo }), tipo)
      nuevos.push({ archivo, nombre, tipo, ...prueba })
      if (prueba.error) errores.push(`${nombre}: ${prueba.error}`)
    } catch (e) {
      console.error('pantalla: copiar', origen, e)
      errores.push(`${nombre}: no se pudo copiar`)
    }
  }
  if (nuevos.length) await usePantallaStore.getState().cambiar(c => ({ ...c, archivos: [...c.archivos, ...nuevos] }))
  return { agregados: nuevos.length, errores }
}

export async function quitarArchivo(a: ArchivoPantalla): Promise<void> {
  await usePantallaStore.getState().cambiar(c => ({ ...c, archivos: c.archivos.filter(x => x.archivo !== a.archivo) }))
  try {
    const ruta = await join(await carpetaPantalla(), a.archivo)
    if (await exists(ruta)) await remove(ruta)
  } catch (e) { console.error('pantalla: borrar', e) }
}

export async function moverArchivo(i: number, paso: -1 | 1): Promise<void> {
  await usePantallaStore.getState().cambiar(c => {
    const lista = [...c.archivos]
    const j = i + paso
    if (j < 0 || j >= lista.length) return c
    ;[lista[i], lista[j]] = [lista[j], lista[i]]
    return { ...c, archivos: lista }
  })
}
