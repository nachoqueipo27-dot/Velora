// Modo capturas de la Ayuda (44). SOLO EN DESARROLLO: lo carga main.tsx con `npm run capturas`
// (import.meta.env.DEV y VITE_CAPTURAS). En el build de release no se empaqueta.
//
// La app abre la base de demostración (VELORA_DATOS_DIR) con una licencia de demostración y Mercado
// Pago simulado (sin internet ni Supabase). Por cada entrada de contenido/capturas.ts: entra con el
// usuario que corresponde, va a la pantalla, la prepara, espera a que no haya cargas ni animaciones,
// saca la captura de la ventana (la de Rust de Soporte) y le pasa a scripts/capturas/correr.mjs qué
// recortar y qué marcar. Entre una entrada y otra recarga la página: cada captura arranca limpia.
import { join } from '@tauri-apps/api/path'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { simularLicencia } from '../../lib/licencia'
import { URL_FUNCIONES } from '../../lib/funcionesNube'
import { capturarVentana } from '../../lib/documentos/archivos'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useSyncStore } from '../../sync/motor'
import { usePantallaStore } from '../../lib/pantalla/monitores'
import { useAyudaStore, irARuta } from './store'
import { CAPTURAS, idCaptura, USUARIOS, type Captura, type Herramientas, type Objetivo } from './contenido/capturas'

const SERVIDOR = `http://127.0.0.1:${import.meta.env.VITE_CAPTURAS_PUERTO}`
const fetchReal = window.fetch.bind(window)
let enVuelo = 0
/** En qué anda (si una entrada se traba, el orquestador lo dice). */
let etapa = 'arrancando'
/** Planillas inventadas para los importadores: ruta simulada → contenido. */
const planillas = new Map<string, Uint8Array>()

const pausa = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const dosCuadros = () => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
const avisar = (ruta: string, cuerpo: unknown) =>
  fetchReal(`${SERVIDOR}${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }).catch(() => null)
const log = (texto: string) => void avisar('/log', { texto })

// ── Funciones de la nube simuladas (Mercado Pago conectado, sin internet) ───
const CUENTA_MP = { conectada: true, nickname: 'LAESQUINA.DEMO', email: 'cobros@laesquina.example.com', alias: 'la.esquina.demo', sucursal: true }
function respuestaSimulada(funcion: string, cuerpo: Record<string, unknown>): Record<string, unknown> {
  switch (funcion) {
    case 'mp-estado-cuenta': return { ok: true, ...CUENTA_MP, conectado_en: '2026-09-21T12:00:00.000Z' }
    case 'mp-crear-qr': return {
      ok: true, order_id: 'DEMO-ORDEN-1', vence: new Date(Date.now() + 10 * 60000).toISOString(),
      // Texto de un QR de cobro inventado: no lleva a ninguna cuenta.
      qr_data: '00020101021243650016COM.MERCADOLIBRE02013063638f1192a-5fd1-4180-a180-8bcae3556bc35204000053030325802AR5925LA ESQUINA DEMO6009ROSARIO62070503***6304DEMO',
    }
    case 'mp-estado-qr': case 'mp-cancelar-qr': return { ok: true, estado: 'created', pagado: 0 }
    case 'mp-transferencias': return { ok: true, transferencias: [] }
    case 'mp-esperas': return { ok: true, otras: 0 }
    case 'mp-sin-venta': return { ok: true, cobros: [] }
    case 'mp-link-pago': return cuerpo.accion === 'crear' ? { ok: true, preferencia_id: 'DEMO', link: 'https://example.com/pago-demo', vence: new Date(Date.now() + 3600000).toISOString() } : { ok: true, pagado: false }
    default: return { ok: false, error: 'sin_conexion' }
  }
}

const IPC = 'http://ipc.localhost/'
function respuestaIpc(datos: unknown, binario = false): Response {
  return new Response(binario ? (datos as Uint8Array).slice().buffer : JSON.stringify(datos), {
    status: 200, headers: { 'Tauri-Response': 'ok', 'Content-Type': binario ? 'application/octet-stream' : 'application/json' },
  })
}

function instalarSimulaciones() {
  // Todo pedido a Supabase lo contesta la simulación. La IPC de Tauri (consultas a la base, Rust)
  // también viaja por fetch a ipc.localhost: se cuenta para saber cuándo terminó de cargar, y
  // «Elegir el archivo» devuelve la planilla preparada (el diálogo de Windows no se puede tocar).
  window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
    enVuelo++
    try {
      if (url.startsWith(URL_FUNCIONES)) {
        const funcion = url.slice(URL_FUNCIONES.length + 1).split('?')[0]
        let cuerpo: Record<string, unknown> = {}
        try { cuerpo = JSON.parse(String(init?.body ?? '{}')) } catch { /* sin cuerpo */ }
        await pausa(60)
        return new Response(JSON.stringify(respuestaSimulada(funcion, cuerpo)), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.startsWith(IPC) && planillas.size) {
        const cmd = decodeURIComponent(url.slice(IPC.length).split('?')[0])
        let args: Record<string, unknown> = {}
        try { args = typeof init?.body === 'string' ? JSON.parse(init.body) : {} } catch { /* binario */ }
        if (cmd === 'plugin:dialog|open') {
          const rutas = [...planillas.keys()]
          return respuestaIpc((args.options as { multiple?: boolean } | undefined)?.multiple ? rutas : rutas[0])
        }
        if (cmd === 'plugin:fs|read_file' && planillas.has(String(args.path))) return respuestaIpc(planillas.get(String(args.path)), true)
      }
      return await fetchReal(entrada, init)
    } finally { enVuelo-- }
  }
  // Si algo falla, que se entere el orquestador (la consola de la app no se ve).
  window.addEventListener('error', e => log(`error: ${e.message}`))
  window.addEventListener('unhandledrejection', e => log(`promesa rechazada: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`))
}

/** La hora de la demostración (la misma con que se armó la base): el reloj de la app corre desde ahí. */
function usarRelojDeDemostracion() {
  const ahora = Date.parse(String(import.meta.env.VITE_CAPTURAS_AHORA ?? ''))
  if (!Number.isFinite(ahora)) return
  const DateReal = Date
  const desfase = ahora - DateReal.now()
  class DateDemo extends DateReal {
    constructor(...a: unknown[]) {
      if (a.length === 0) super(DateReal.now() + desfase)
      else super(...(a as [string]))
    }
    static now() { return DateReal.now() + desfase }
  }
  window.Date = DateDemo as DateConstructor
}

/** Antes de dibujar la app: licencia de demostración, nube simulada, tema claro y sin animaciones. */
export async function prepararModoCapturas(): Promise<void> {
  try { await preparar() } catch (e) { log(`no arrancó el modo capturas: ${e instanceof Error ? e.stack ?? e.message : String(e)}`); throw e }
}

async function preparar(): Promise<void> {
  usarRelojDeDemostracion()
  simularLicencia({
    v: 1, licencia_id: 0, clave_final: 'DEMO', comercio: 'Almacén y Peluquería La Esquina', id_equipo: 'demo',
    soporte_hasta: new Date(Date.now() + 320 * 86400000).toISOString().slice(0, 10), plan: 'multilocal', max_equipos: 4, emitido: new Date(Date.now() - 90 * 86400000).toISOString(),
  })
  instalarSimulaciones()
  localStorage.setItem('velora-theme', JSON.stringify({ state: { theme: 'light' }, version: 0 }))
  // Las capturas van con el menú completo (aunque en esta PC haya quedado contraído).
  localStorage.setItem('velora-menu-contraido', '0')
  const estilo = document.createElement('style')
  estilo.textContent = '*, *::before, *::after { transition: none !important; animation-duration: 0s !important; animation-delay: 0s !important; caret-color: transparent !important; }'
  document.head.appendChild(estilo)
  // ARCA contra el simulador (como en las pruebas): nada sale a internet.
  await import('../../../scripts/sync/arcaSimulada')
}

// ── Herramientas para preparar cada pantalla ────────────────────────────────

const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }

function buscar(o: Objetivo): HTMLElement | null {
  if (typeof o === 'string') return [...document.querySelectorAll<HTMLElement>(`[data-ayuda="${o}"]`)].find(visible) ?? null
  if ('css' in o) return [...document.querySelectorAll<HTMLElement>(o.css)].filter(visible)[o.n ?? 0] ?? null
  // Por texto: el elemento más chico (botón, opción, pestaña…) que lo contiene.
  const raiz = o.en ? document.querySelector(o.en) ?? document.body : document.body
  const quiere = o.texto.toLowerCase()
  const candidatos = [...raiz.querySelectorAll<HTMLElement>(o.rol === 'cualquiera' ? '*' : 'button, a, [role="button"], [role="tab"], [role="option"], label, li, tr, input[type="button"]')]
    .filter(el => visible(el) && (el.innerText || el.getAttribute('aria-label') || '').toLowerCase().replace(/\s+/g, ' ').includes(quiere))
  // El más corto; a igual texto, el que se toca (un botón antes que la fila o el <li> que lo contiene).
  const tocable = (el: HTMLElement) => (el.matches('button, a, [role="button"], [role="tab"], [role="option"], input') ? 0 : 1)
  candidatos.sort((a, b) => (a.innerText?.length ?? 0) - (b.innerText?.length ?? 0) || tocable(a) - tocable(b))
  const el = candidatos[0] ?? null
  if (el && tocable(el)) {
    const adentro = [...el.querySelectorAll<HTMLElement>('button, a, [role="button"]')].find(b => visible(b) && b.innerText.toLowerCase().replace(/\s+/g, ' ').includes(quiere))
    if (adentro) return adentro
  }
  return el
}

const describir = (o: Objetivo) => (typeof o === 'string' ? `data-ayuda="${o}"` : 'css' in o ? o.css : `«${o.texto}»`)

async function esperar(o: Objetivo, ms = 10000): Promise<HTMLElement> {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    const el = buscar(o)
    if (el) return el
    await pausa(120)
  }
  throw new Error(`no apareció ${describir(o)}`)
}

/** Espera a que no queden consultas ni pedidos en curso, ni carteles de "Cargando", y la pantalla quede quieta. */
async function quieto(maxMs = 15000): Promise<void> {
  const t0 = performance.now()
  let ultimo = performance.now()
  const obs = new MutationObserver(() => { ultimo = performance.now() })
  obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  try {
    while (performance.now() - t0 < maxMs) {
      await pausa(100)
      const cargando = enVuelo > 0 || /Cargando…|Cargando\.\.\./.test(document.body.innerText) || [...document.querySelectorAll('[aria-busy="true"]')].some(visible)
      if (!cargando && performance.now() - ultimo > 700) break
    }
  } finally { obs.disconnect() }
  await document.fonts.ready
  await dosCuadros()
}

function asignar(el: HTMLElement, valor: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, valor)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}

const H: Herramientas = {
  ir: async (ruta) => { irARuta(ruta); await pausa(300); await quieto() },
  clic: async (o) => { const el = await esperar(o); el.scrollIntoView({ block: 'nearest' }); el.click(); await pausa(250); await quieto() },
  escribir: async (o, valor) => {
    const el = await esperar(o)
    const campo = (el.matches('input, textarea, select') ? el : el.querySelector('input, textarea, select')) as HTMLElement | null
    if (!campo) throw new Error(`${describir(o)} no es un campo`)
    campo.focus(); asignar(campo, valor); await pausa(200); await quieto()
  },
  tecla: async (key, mod = {}) => {
    const destino = (document.activeElement as HTMLElement | null) ?? document.body
    destino.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mod }))
    destino.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true, ...mod }))
    await pausa(250); await quieto()
  },
  esperar: async (o, ms) => { const el = await esperar(o, ms); await quieto(); return el },
  ver: async (o) => { const el = await esperar(o); el.scrollIntoView({ block: 'center' }); await pausa(200); await quieto() },
  pausa,
  quieto: () => quieto(),
  archivo: (nombre, bytes) => { planillas.set('C:\\Demo\\' + nombre, bytes) },
}

// ── La corrida ──────────────────────────────────────────────────────────────

async function entrarComo(usuario: Captura['usuario']) {
  const u = USUARIOS[usuario ?? 'duena']
  const actual = useAuthGlobalStore.getState().usuario
  if (actual?.dni === u.dni && !useAuthGlobalStore.getState().bloqueado) return
  // Lo mismo que hace la pantalla de bloqueo después de confirmar el PIN.
  const r = await useAuthGlobalStore.getState().entrar(u.dni)
  if (!r.ok) throw new Error(`no pudo entrar ${u.dni}: ${r.mensaje}`)
}

function rect(o: Objetivo | undefined): { x: number; y: number; w: number; h: number } | null {
  if (!o) return null
  const el = buscar(o)
  if (!el) throw new Error(`no está ${describir(o)} para ${'recortar o marcar'}`)
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

/** La captura necesita la ventana a la vista: si quedó minimizada, se vuelve a mostrar (y queda adelante). */
async function ventanaALaVista() {
  const w = getCurrentWindow()
  try {
    await w.setAlwaysOnTop(true)
    if (await w.isMinimized()) { await w.unminimize(); await w.show(); await pausa(900); await quieto() }
  } catch (e) { log(`ventana: ${e instanceof Error ? e.message : String(e)}`) }
}

async function hacer(c: Captura, carpeta: string) {
  etapa = 'ventana'
  await ventanaALaVista()
  etapa = 'entrando'
  await entrarComo(c.usuario)
  // Que se vea "Sincronizado" (la licencia de demostración no sincroniza de verdad).
  useSyncStore.setState({ fase: 'ok', ultimaSync: new Date(Date.now() - 40000).toISOString(), pendientes: 0, error: null })
  useAyudaStore.setState({ panel: false, tour: null })
  // El aviso «Se conectó una pantalla» (los monitores de esta PC) no va en las capturas.
  usePantallaStore.setState({ nueva: null })
  await quieto()
  etapa = `yendo a ${c.ruta}`
  await H.ir(c.ruta)
  etapa = 'preparando'
  if (c.preparar) await c.preparar(H)
  etapa = 'esperando que quede quieta'
  await quieto()
  etapa = 'capturando'
  const recorte = !c.recorte || c.recorte === 'pantalla' ? null : rect(c.recorte)
  const resalte = rect(c.resaltar)
  const archivo = await join(carpeta, `${idCaptura(c)}.png`)
  await ventanaALaVista()
  usePantallaStore.setState({ nueva: null })
  await dosCuadros()
  await capturarVentana(archivo)
  await avisar('/captura', { id: idCaptura(c), archivo, recorte, resalte, dpr: window.devicePixelRatio })
}

export async function correrCapturas(): Promise<void> {
  let estado: { guia: string | null; hechas: string[]; crudas: string }
  try { estado = await (await fetchReal(`${SERVIDOR}/estado`)).json() } catch { console.error('capturas: no responde el orquestador'); return }
  const lista = CAPTURAS.filter(c => !estado.guia || c.guia === estado.guia)
  const sigue = lista.find(c => !estado.hechas.includes(idCaptura(c)))
  if (!sigue) {
    if (!lista.length) log(`no hay capturas para la guía «${estado.guia}»`)
    await avisar('/fin', { todas: CAPTURAS.map(idCaptura) })
    return
  }
  const vigia = setInterval(() => log(`${idCaptura(sigue)} sigue en: ${etapa} (${enVuelo} pedidos en curso)`), 20000)
  // Esperar a que la app termine de abrir (licencia y base).
  etapa = 'esperando que abra la app'
  await pausa(800)
  await quieto(20000)
  try { await hacer(sigue, estado.crudas) } catch (e) {
    // La pantalla de ese momento, para ver qué faltó (no va a la Ayuda).
    let archivo: string | null = null
    try { archivo = await join(estado.crudas, `${idCaptura(sigue)}-error.png`); await capturarVentana(archivo) } catch { archivo = null }
    await avisar('/error', { id: idCaptura(sigue), mensaje: e instanceof Error ? e.message : String(e), archivo })
  }
  clearInterval(vigia)
  // La siguiente, con la página limpia.
  location.reload()
}
