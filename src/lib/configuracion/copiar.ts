import { AJUSTES, CATALOGO, ajuste, entradaDe, type Ajuste, type EntradaCatalogo } from './catalogo'
import { ejecutarScript, textoSql } from '../finanzas/sql'
import { leerModoAnimaciones, guardarModoAnimaciones, type ModoAnimaciones } from '../animaciones'
import { useThemeStore } from '../../store/themeStore'
import type { OpcionesMonitor } from '../pantalla/tipos'

// Copiar la configuración de otra PC (38b). Puro sobre la base que se le pasa (la app usa la de
// siempre; las pruebas, una de node:sqlite):
//   leerFoto        la foto de la configuración de esta PC (solo los ajustes del catálogo)
//   prepararCopia   compara la foto de otra PC con esta y arma lo que hay que resolver acá
//   cambiosDe       los cambios "antes → después", con lo que se eligió para adaptar
//   aplicarCopia    guarda una copia de lo actual y aplica todo en una transacción (con el PIN del dueño)
//   deshacerCopia   vuelve a lo que había antes de la última copia (hasta 7 días)
//   fotoParaPublicar / marcarPublicada   qué subir y cuándo (lo usa publicar.ts)

export interface BaseConfig {
  select: <T>(sql: string, params?: unknown[]) => Promise<T>
  execute: (sql: string, params?: unknown[]) => Promise<unknown>
}

/** Un monitor de la PC (para elegir dónde va la pantalla externa). */
export interface MonitorFoto { clave: string; nombre?: string; x: number; y: number; ancho: number; alto: number; principal: boolean }

export interface FotoConfig {
  v: 1
  /** Versión de Velora que la armó. */
  version: string
  creada: string
  /** Local de la PC que la armó (para la dirección del ticket con otro local). */
  localId: string | null
  /** id del ajuste → valor. */
  valores: Record<string, unknown>
  monitores: MonitorFoto[]
}

/** Lo que se sabe de esta PC para adaptar. */
export interface ContextoPC {
  localId: string | null
  locales: { id: string; nombre: string; direccion: string | null }[]
  impresoras: string[]
  monitores: MonitorFoto[]
  existeCarpeta: (ruta: string) => Promise<boolean>
  /** Nombres de los parlantes de esta PC (38c), si alguna pantalla ya los informó; null = no se sabe. */
  salidasAudio?: string[] | null
}

const CLAVE_PREVIA = 'config_copia_previa'
const CLAVE_PUBLICADA = 'config_publicada'
export const DIAS_DESHACER = 7

// ── Valores ──────────────────────────────────────────────────────────────────

/** JSON con las claves ordenadas: para comparar y para la huella. */
export function estable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(estable).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${estable(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v ?? null)
}
const iguales = (a: unknown, b: unknown) => estable(a) === estable(b)
const parsear = (s: string | null | undefined): unknown => { if (s == null) return null; try { return JSON.parse(s) } catch { return null } }
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})

// localStorage: con la función de cada uno (así se aplica en la pantalla, no solo se guarda).
const enVentana = () => typeof window !== 'undefined' && typeof document !== 'undefined'
const LOCAL: Record<string, { leer: () => unknown; escribir: (v: unknown) => void }> = {
  tema: {
    leer: () => useThemeStore.getState().theme,
    escribir: v => { const t = v === 'dark' ? 'dark' : 'light'; if (enVentana()) useThemeStore.getState().setTheme(t); else useThemeStore.setState({ theme: t }) },
  },
  animaciones: {
    leer: () => leerModoAnimaciones(),
    escribir: v => {
      const m: ModoAnimaciones = v === 'windows' || v === 'reducidas' ? v : 'siempre'
      if (enVentana()) guardarModoAnimaciones(m)
      else try { localStorage.setItem('velora-animaciones', m) } catch { /* sin almacenamiento */ }
    },
  },
}

interface Lectura { config: Map<string, string>; pdf: Map<string, { bloques: string; actualizado_en: string | null }> }

async function leerBase(db: BaseConfig): Promise<Lectura> {
  const c = await db.select<{ clave: string; valor: string }[]>('SELECT clave, valor FROM configuracion')
  const p = await db.select<{ tipo: string; bloques: string; actualizado_en: string | null }[]>('SELECT tipo, bloques, actualizado_en FROM configuracion_pdf')
  return { config: new Map(c.map(f => [f.clave, f.valor])), pdf: new Map(p.map(f => [f.tipo, { bloques: f.bloques, actualizado_en: f.actualizado_en }])) }
}

function valorDe(e: EntradaCatalogo, a: Ajuste, l: Lectura): unknown {
  if (e.fuente === 'localStorage') return LOCAL[a.id]?.leer() ?? null
  if (e.fuente === 'configuracion_pdf') return parsear(l.pdf.get(e.clave)?.bloques)
  const crudo = l.config.get(e.clave)
  if (e.formato === 'json') return { ...objeto(e.porDefecto), ...objeto(parsear(crudo)) }[a.campo!] ?? null
  return crudo ?? (e.porDefecto as string | undefined) ?? null
}

/** Los valores actuales de todos los ajustes de esta PC. */
export async function valoresActuales(db: BaseConfig): Promise<Record<string, unknown>> {
  const l = await leerBase(db)
  const v: Record<string, unknown> = {}
  for (const e of CATALOGO) for (const a of e.ajustes ?? []) v[a.id] = valorDe(e, a, l)
  return v
}

/** La foto de la configuración de esta PC: solo lo que el catálogo copia o adapta. */
export async function leerFoto(db: BaseConfig, extra: { version: string; localId: string | null; monitores: MonitorFoto[] }): Promise<FotoConfig> {
  return { v: 1, version: extra.version, creada: new Date().toISOString(), localId: extra.localId, valores: await valoresActuales(db), monitores: extra.monitores }
}

// ── Preparar: comparar y ver qué hay que resolver ────────────────────────────

export interface Cambio { ajuste: Ajuste; antes: unknown; despues: unknown; nota?: string }

/** Algo para elegir en el paso "Adaptar a esta PC". */
export interface Eleccion {
  id: string
  titulo: string
  ayuda: string
  opciones: { valor: string; texto: string }[]
  porDefecto: string
}

export interface Preparacion {
  foto: FotoConfig
  actual: Record<string, unknown>
  /** Ajustes de la otra PC que esta versión no conoce (se ignoran). */
  desconocidos: string[]
  elecciones: Eleccion[]
  /** Lo que se resolvió solo (para mostrar). */
  resueltas: string[]
  /** Lo que no se pudo adaptar (se avisa). */
  avisos: string[]
  // Internos de la adaptación.
  impresoraAuto: string | null
  monitoresAuto: Record<string, string>
  sinSegundaPantalla: boolean
  carpetasOk: boolean
  direccionDeEsteLocal: { nombre: string; direccion: string | null } | null
  /** Parlantes de esta PC (38c) para adaptar la salida de audio de cada pantalla; null = no se sabe. */
  salidasAudio: string[] | null
}

export const DEJAR = 'dejar'
export const NO_USAR = 'no'
const ordenMonitores = (l: MonitorFoto[]) => l.filter(m => !m.principal).sort((a, b) => a.x - b.x || a.y - b.y)
const resolucion = (clave: string) => clave.split('|')[1] ?? ''
const usoDe = (o: OpcionesMonitor) => (o.uso === 'pagos' ? 'Pagos' : 'Videos')

export async function prepararCopia(db: BaseConfig, foto: FotoConfig, ctx: ContextoPC): Promise<Preparacion> {
  const actual = await valoresActuales(db)
  const desconocidos = Object.keys(foto.valores ?? {}).filter(id => !ajuste(id))
  const elecciones: Eleccion[] = []
  const resueltas: string[] = []
  const avisos: string[] = []
  const v = foto.valores ?? {}

  // Impresora: la del mismo nombre; si no, se elige de las de esta PC o se deja la que tiene.
  let impresoraAuto: string | null = null
  const impOrigen = typeof v['ticket_config.impresora'] === 'string' ? v['ticket_config.impresora'] as string : null
  if (impOrigen) {
    if (ctx.impresoras.includes(impOrigen)) {
      impresoraAuto = impOrigen
      resueltas.push(`Impresora de tickets: se usa «${impOrigen}», que también está en esta PC.`)
    } else {
      const tengo = typeof actual['ticket_config.impresora'] === 'string' ? actual['ticket_config.impresora'] as string : null
      elecciones.push({
        id: 'impresora', titulo: 'Impresora de tickets',
        ayuda: `La otra PC imprime en «${impOrigen}», que no está en esta. El ancho del papel, la página de códigos y las demás opciones de la impresora vienen con la que elijas.`
          + (ctx.impresoras.length ? '' : ' Esta PC no tiene impresoras instaladas.'),
        opciones: [...ctx.impresoras.map(i => ({ valor: i, texto: i })), { valor: DEJAR, texto: tengo ? `Dejar la que tengo («${tengo}»)` : 'Dejar la que tengo (sin elegir)' }],
        porDefecto: DEJAR,
      })
    }
  }

  // Pantalla externa: la misma pantalla, o la de la misma posición, o la de la misma resolución.
  const mapaOrigen = objeto(v['pantalla_externa.monitores']) as Record<string, OpcionesMonitor>
  const principalOrigen = new Set(foto.monitores.filter(m => m.principal).map(m => m.clave))
  const enUsoOrigen = Object.entries(mapaOrigen).filter(([k, o]) => o?.uso && o.uso !== 'off' && !principalOrigen.has(k)).map(([k]) => k)
  const extrasOrigen = ordenMonitores(foto.monitores)
  const extras = ordenMonitores(ctx.monitores)
  const monitoresAuto: Record<string, string> = {}
  const sinSegundaPantalla = enUsoOrigen.length > 0 && extras.length === 0
  if (sinSegundaPantalla) {
    resueltas.push('No hay una segunda pantalla conectada: se guardan sus preferencias y la pantalla queda apagada.')
  } else if (enUsoOrigen.length) {
    const libres = new Set(extras.map(m => m.clave))
    const asignar = (k: string, destino: string, como: string) => { monitoresAuto[k] = destino; libres.delete(destino); resueltas.push(`Pantalla de ${usoDe(mapaOrigen[k])}: ${como}.`) }
    for (const k of enUsoOrigen) {
      const idx = extrasOrigen.findIndex(m => m.clave === k)
      const pos = idx >= 0 ? extras[idx] : undefined
      const misma = extras.find(m => m.clave === k && libres.has(m.clave))
      const res = extras.find(m => libres.has(m.clave) && `${m.ancho}x${m.alto}` === resolucion(k))
      if (misma) asignar(k, misma.clave, 'va a la misma pantalla')
      else if (pos && libres.has(pos.clave)) asignar(k, pos.clave, `va a la pantalla ${idx + 2}, en la misma posición`)
      else if (res) asignar(k, res.clave, `va a la pantalla de la misma resolución (${resolucion(k)})`)
    }
    for (const k of enUsoOrigen.filter(x => !monitoresAuto[x])) {
      const opciones = extras.filter(m => libres.has(m.clave))
      elecciones.push({
        id: `monitor:${k}`, titulo: `Pantalla de ${usoDe(mapaOrigen[k])}`,
        ayuda: `En la otra PC está en «${k.split('|')[0] || 'Pantalla'}» (${resolucion(k)}). ¿En qué pantalla de esta PC va?`,
        opciones: [...opciones.map(m => ({ valor: m.clave, texto: `${m.nombre || m.clave.split('|')[0] || 'Pantalla'} (${m.ancho}×${m.alto})` })), { valor: NO_USAR, texto: 'No usarla' }],
        porDefecto: opciones[0]?.clave ?? NO_USAR,
      })
    }
  }

  // Carpeta de backups: solo si existe en esta PC.
  const carpetas = (Array.isArray(v['backup.destinos']) ? v['backup.destinos'] as unknown[] : []).filter((d): d is string => typeof d === 'string' && !!d.trim())
  let carpetasOk = true
  for (const c of carpetas) {
    if (!(await ctx.existeCarpeta(c).catch(() => false))) {
      carpetasOk = false
      avisos.push(`La carpeta de backup «${c}» no existe en esta PC: queda la que tenía.`)
      break
    }
  }

  // Locales distintos: la dirección del ticket es la del local de esta PC.
  let direccionDeEsteLocal: Preparacion['direccionDeEsteLocal'] = null
  if (foto.localId && ctx.localId && foto.localId !== ctx.localId) {
    const l = ctx.locales.find(x => x.id === ctx.localId)
    direccionDeEsteLocal = { nombre: l?.nombre ?? 'este local', direccion: l?.direccion?.trim() || null }
    resueltas.push(`Son de locales distintos: en el ticket quedan la dirección${direccionDeEsteLocal.direccion ? ` de ${direccionDeEsteLocal.nombre}` : ' que tenía'} y el teléfono de esta PC.`)
  }

  // Salida de audio (38c): la del mismo nombre si esta PC la tiene; si no, la predeterminada.
  const salidasAudio = ctx.salidasAudio ?? null
  const conSalida = [...enUsoOrigen.map(k => mapaOrigen[k])].filter(o => o?.salidaAudio?.nombre)
  for (const o of conSalida) {
    const n = o.salidaAudio!.nombre
    if (salidasAudio === null) resueltas.push(`Salida de audio «${n}»: se busca por nombre en esta PC; si no está, suena por la predeterminada de Windows.`)
    else if (salidasAudio.includes(n)) resueltas.push(`Salida de audio: se usa «${n}», que también está en esta PC.`)
    else avisos.push(`El parlante «${n}» no está en esta PC: la pantalla suena por la salida predeterminada de Windows.`)
  }

  return { foto, actual, desconocidos, elecciones, resueltas, avisos, impresoraAuto, monitoresAuto, sinSegundaPantalla, carpetasOk, direccionDeEsteLocal, salidasAudio }
}

/**
 * Sonido de una pantalla copiada (38c): con o sin sonido y el volumen se copian; la salida de audio
 * se adapta: el id es de la otra PC (se busca por nombre), y si esta PC no tiene ese parlante,
 * queda la predeterminada.
 */
function adaptarSonido(o: OpcionesMonitor, salidas: string[] | null): OpcionesMonitor {
  const n = o.salidaAudio?.nombre
  if (!n) return { ...o, salidaAudio: null }
  if (salidas !== null && !salidas.includes(n)) return { ...o, salidaAudio: null }
  return { ...o, salidaAudio: { id: '', nombre: n } }
}

const CON_IMPRESORA = ['ticket_config.ancho', 'ticket_config.pagina', 'ticket_config.qrNativo', 'ticket_config.modo', 'ticket_config.cajon']

/** Todos los cambios (solo lo que es distinto), con lo elegido en "Adaptar a esta PC". */
export function cambiosDe(p: Preparacion, elegidas: Record<string, string> = {}): Cambio[] {
  const v = p.foto.valores ?? {}
  const out: Cambio[] = []
  const poner = (id: string, despues: unknown, nota?: string) => {
    const a = ajuste(id)
    if (a && (a.valido?.(despues) ?? true) && !iguales(p.actual[id], despues)) out.push({ ajuste: a, antes: p.actual[id] ?? null, despues, nota })
  }
  for (const a of AJUSTES) if (a.destino === 'copiar' && a.id in v) poner(a.id, v[a.id])

  // Datos del negocio: dirección y teléfono.
  if (p.direccionDeEsteLocal) {
    const d = p.direccionDeEsteLocal
    if (d.direccion) poner('datos_negocio.direccion', d.direccion, `Es la de ${d.nombre}, el local de esta PC`)
  } else {
    if ('datos_negocio.direccion' in v) poner('datos_negocio.direccion', v['datos_negocio.direccion'])
    if ('datos_negocio.telefono' in v) poner('datos_negocio.telefono', v['datos_negocio.telefono'])
  }

  // Impresora y lo que viene con ella.
  const impOrigen = typeof v['ticket_config.impresora'] === 'string' ? v['ticket_config.impresora'] as string : null
  if (impOrigen) {
    const elegida = p.impresoraAuto ?? elegidas.impresora ?? p.elecciones.find(e => e.id === 'impresora')?.porDefecto ?? DEJAR
    if (elegida !== DEJAR) {
      poner('ticket_config.impresora', elegida, elegida === impOrigen ? undefined : `En la otra PC: «${impOrigen}»`)
      for (const id of CON_IMPRESORA) if (id in v) poner(id, v[id])
    }
  }

  // Pantalla externa.
  const mapaOrigen = objeto(v['pantalla_externa.monitores']) as Record<string, OpcionesMonitor>
  if (p.sinSegundaPantalla) {
    const primera = Object.values(mapaOrigen).find(o => o?.uso && o.uso !== 'off')
    if (primera) poner('pantalla_externa.predeterminadas', { ...adaptarSonido(primera, p.salidasAudio), uso: 'off' }, 'No hay una segunda pantalla conectada: queda apagada')
  } else {
    const nuevo: Record<string, OpcionesMonitor> = { ...(objeto(p.actual['pantalla_externa.monitores']) as Record<string, OpcionesMonitor>) }
    let cambio = false
    for (const [k, o] of Object.entries(mapaOrigen)) {
      if (!o?.uso || o.uso === 'off') continue
      const destino = p.monitoresAuto[k] ?? elegidas[`monitor:${k}`] ?? p.elecciones.find(e => e.id === `monitor:${k}`)?.porDefecto
      if (destino && destino !== NO_USAR) { nuevo[destino] = adaptarSonido(o, p.salidasAudio); cambio = true }
    }
    if (cambio) poner('pantalla_externa.monitores', nuevo)
  }

  // Carpetas de backup.
  if (p.carpetasOk && 'backup.destinos' in v) poner('backup.destinos', v['backup.destinos'])
  return out
}

// ── Aplicar y deshacer ───────────────────────────────────────────────────────

interface CopiaPrevia {
  origen: string
  en: string
  /** clave → valor crudo de antes (null = no estaba). */
  config: Record<string, string | null>
  pdf: Record<string, { bloques: string; actualizado_en: string | null } | null>
  local: Record<string, unknown>
}

const upsert = (clave: string, valor: string) =>
  `INSERT INTO configuracion (clave, valor) VALUES (${textoSql(clave)}, ${textoSql(valor)}) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor;`
const upsertPdf = (tipo: string, bloques: string, en: string | null) =>
  `INSERT INTO configuracion_pdf (tipo, bloques, actualizado_en) VALUES (${textoSql(tipo)}, ${textoSql(bloques)}, ${textoSql(en)})
   ON CONFLICT(tipo) DO UPDATE SET bloques = excluded.bloques, actualizado_en = excluded.actualizado_en;`

export class ErrorCopia extends Error {}

/**
 * Aplica los cambios elegidos: antes guarda una copia de lo que había (para "Deshacer") y todo va
 * en una transacción (o se copia todo o nada). Sin el PIN del dueño correcto no toca nada.
 */
export async function aplicarCopia(db: BaseConfig, cambios: Cambio[], o: {
  origen: string; dni: string; pin: string; verificar: (dni: string, pin: string) => Promise<boolean>
}): Promise<void> {
  if (!o.dni || !o.pin || !(await o.verificar(o.dni, o.pin).catch(() => false))) throw new ErrorCopia('El PIN del dueño no es correcto: no se copió nada.')
  if (!cambios.length) return
  const l = await leerBase(db)
  const previa: CopiaPrevia = { origen: o.origen, en: new Date().toISOString(), config: {}, pdf: {}, local: {} }
  const nuevosConfig = new Map<string, Record<string, unknown> | string>()
  const nuevosPdf = new Map<string, string>()
  const locales: [string, unknown][] = []
  for (const c of cambios) {
    const e = entradaDe(c.ajuste.id)
    if (!e || e.destino === 'nunca') continue
    if (e.fuente === 'localStorage') { previa.local[c.ajuste.id] = LOCAL[c.ajuste.id]?.leer() ?? null; locales.push([c.ajuste.id, c.despues]); continue }
    if (e.fuente === 'configuracion_pdf') {
      if (!(e.clave in previa.pdf)) previa.pdf[e.clave] = l.pdf.get(e.clave) ?? null
      nuevosPdf.set(e.clave, JSON.stringify(c.despues ?? []))
      continue
    }
    if (e.fuente !== 'configuracion') continue
    if (!(e.clave in previa.config)) previa.config[e.clave] = l.config.get(e.clave) ?? null
    if (e.formato === 'json') {
      const base = (nuevosConfig.get(e.clave) as Record<string, unknown> | undefined) ?? objeto(parsear(l.config.get(e.clave)))
      nuevosConfig.set(e.clave, { ...base, [c.ajuste.campo!]: c.despues })
    } else {
      nuevosConfig.set(e.clave, String(c.despues ?? ''))
    }
  }
  const ahora = new Date().toISOString()
  const s: string[] = []
  for (const [clave, valor] of nuevosConfig) s.push(upsert(clave, typeof valor === 'string' ? valor : JSON.stringify(valor)))
  for (const [tipo, bloques] of nuevosPdf) s.push(upsertPdf(tipo, bloques, ahora))
  s.push(upsert(CLAVE_PREVIA, JSON.stringify(previa)))
  await ejecutarScript(db, s)
  for (const [id, valor] of locales) { try { LOCAL[id]?.escribir(valor) } catch (e) { console.error('config: localStorage', id, e) } }
}

/** La última copia que se puede deshacer (hasta 7 días), o null. */
export async function copiaParaDeshacer(db: BaseConfig): Promise<{ origen: string; en: string } | null> {
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_PREVIA])
  const p = objeto(parsear(f[0]?.valor)) as Partial<CopiaPrevia>
  if (!p.en || !p.origen) return null
  if (Date.now() - Date.parse(p.en) > DIAS_DESHACER * 86400000) return null
  return { origen: p.origen, en: p.en }
}

/** Vuelve exactamente a lo que había antes de la última copia (en una transacción). */
export async function deshacerCopia(db: BaseConfig): Promise<boolean> {
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_PREVIA])
  const p = parsear(f[0]?.valor) as CopiaPrevia | null
  if (!p?.config) return false
  const s: string[] = []
  for (const [clave, valor] of Object.entries(p.config)) s.push(valor === null ? `DELETE FROM configuracion WHERE clave = ${textoSql(clave)};` : upsert(clave, valor))
  for (const [tipo, fila] of Object.entries(p.pdf ?? {})) s.push(fila === null ? `DELETE FROM configuracion_pdf WHERE tipo = ${textoSql(tipo)};` : upsertPdf(tipo, fila.bloques, fila.actualizado_en))
  s.push(`DELETE FROM configuracion WHERE clave = ${textoSql(CLAVE_PREVIA)};`)
  await ejecutarScript(db, s)
  for (const [id, valor] of Object.entries(p.local ?? {})) { try { LOCAL[id]?.escribir(valor) } catch (e) { console.error('config: localStorage', id, e) } }
  return true
}

// ── Publicar (la foto de esta PC en Supabase) ────────────────────────────────

const UN_DIA = 24 * 60 * 60 * 1000

async function huella(foto: FotoConfig): Promise<string> {
  const texto = estable({ version: foto.version, localId: foto.localId, valores: foto.valores, monitores: foto.monitores })
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)))
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
}

/** La foto para subir si cambió algo desde la última vez o pasó un día; si no, null. */
export async function fotoParaPublicar(db: BaseConfig, foto: FotoConfig, forzar = false): Promise<{ foto: FotoConfig; huella: string } | null> {
  const h = await huella(foto)
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_PUBLICADA])
  const prev = objeto(parsear(f[0]?.valor)) as { huella?: string; en?: string }
  if (!forzar && prev.huella === h && prev.en && Date.now() - Date.parse(prev.en) < UN_DIA) return null
  return { foto, huella: h }
}

export async function marcarPublicada(db: BaseConfig, h: string): Promise<void> {
  await db.execute(upsert(CLAVE_PUBLICADA, JSON.stringify({ huella: h, en: new Date().toISOString() })).replace(/;$/, ''))
}
