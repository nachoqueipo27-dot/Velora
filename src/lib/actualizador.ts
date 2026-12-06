import { create } from 'zustand'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { relaunch } from '@tauri-apps/plugin-process'
import { getVersion } from '@tauri-apps/api/app'
import { getDb } from '../db'
import { credencialesLicencia, llamarConLicencia, soporteVigente } from './licencia'
import { realizarBackup } from './backup'

// Actualizaciones de Velora (41).
//  - Las busca la Edge Function `actualizaciones` (endpoint en src-tauri/tauri.conf.json): solo
//    las licencias con el soporte al día reciben versiones; el instalador está en un bucket privado
//    y llega con un link que vence en 1 h. Las PCs de antes de este cambio siguen mirando el
//    latest.json de GitHub (la primera versión con esto se publica también ahí).
//  - Apenas hay una versión, se descarga en segundo plano. Se instala en silencio (NSIS quiet,
//    instalación del usuario: sin ventanas ni permiso de administrador) según la preferencia:
//      tranquilo  al cerrar Velora, al abrirla otro día (antes de usar la caja) o después del
//                 cierre de caja (de fábrica)
//      cerrar     al cerrar Velora
//      noche      entre las 3 y las 5, con la app abierta y sin uso hace más de 30 min
//      preguntar  solo con "Instalar ahora"
//  - Nunca con productos en el carrito, una venta en espera recién guardada, un cobro de Mercado
//    Pago esperando o una sincronización a medias. Antes de instalar, un backup: si falla, no se
//    instala y se avisa.
//  - Las novedades se guardan al descargar; después de instalar, al abrir, se muestran una vez.
// En desarrollo (`tauri dev`) no busca, para no instalar un release sobre el código local.

/** Cada cuánto se vuelve a buscar con la app abierta. */
export const INTERVALO_BUSQUEDA_MS = 6 * 60 * 60 * 1000
const MINUTOS_ESPERA_RECIENTE = 10
const MINUTOS_SIN_USO_NOCHE = 30

import { CLAVE_ESTADO_ACTUALIZACION, CLAVE_MODO_ACTUALIZACION, MODOS, MODO_FABRICA, type ModoInstalacion } from './actualizadorConfig'
export { CLAVE_ESTADO_ACTUALIZACION, CLAVE_MODO_ACTUALIZACION, MODOS, MODO_FABRICA, type ModoInstalacion }

/** Roles que instalan o cambian la preferencia (el dueño y el encargado; el resto ve el estado). */
const ROLES_QUE_ACTUALIZAN = ['admin_master', 'admin', 'administrador', 'encargado', 'encargada', 'supervisor']
export function puedeActualizar(u: { rol?: string | null; esAdminGeneral?: boolean } | null | undefined): boolean {
  return !!u && (!!u.esAdminGeneral || ROLES_QUE_ACTUALIZAN.includes((u.rol ?? '').trim().toLowerCase()))
}

/** Una novedad de una versión (versiones.notas en Supabase). */
export interface Novedad { tipo: 'Nuevo' | 'Mejora' | 'Arreglo'; titulo: string; detalle?: string }
export interface VersionInfo { version: string; notas: Novedad[]; fecha: string | null }


/** Lo que se recuerda en esta PC (configuracion, nunca viaja). */
interface Guardado {
  /** Descargada y esperando el momento de instalar (desde qué día se sabe). */
  pendiente?: VersionInfo & { detectada: string } | null
  /** Recién instalada: el modal de novedades se muestra una vez al abrir. */
  instalada?: VersionInfo & { mostrada: boolean } | null
  /** Las novedades de las versiones que pasaron por esta PC (para "Novedades de tu versión"). */
  historial?: VersionInfo[]
  ultimaBusqueda?: string | null
  ultimoBackup?: string | null
  /** 45: desde cuándo está instalada esta versión ("Instalada el …" del Inicio). */
  instaladaDesde?: { version: string; desde: string } | null
  /** 45: la versión cuyas novedades ya se vieron en el Inicio (apaga el punto del menú). */
  notasVistas?: string | null
}

export type Momento = 'manual' | 'cierre_app' | 'apertura' | 'cierre_caja' | 'noche'

export interface Contexto {
  /** Productos en el carrito del punto de venta. */
  carrito: number
  /** Minutos desde la última venta puesta en espera (null si no hay). */
  esperaHaceMin: number | null
  /** Un cobro de Mercado Pago (QR o transferencia) esperando. */
  cobroMP: boolean
  /** La sincronización multi-local está a medias. */
  sincronizando: boolean
  ahora: Date
  /** Minutos sin tocar la PC. */
  sinUsoMin: number
}

/** Por qué no se puede instalar ahora (null = se puede). */
export function motivoParaEsperar(c: Contexto): string | null {
  if (c.carrito > 0) return 'Hay una venta en curso en el punto de venta.'
  if (c.esperaHaceMin !== null && c.esperaHaceMin < MINUTOS_ESPERA_RECIENTE) return 'Hay una venta en espera recién guardada.'
  if (c.cobroMP) return 'Hay un cobro de Mercado Pago esperando.'
  if (c.sincronizando) return 'Se está sincronizando con los otros locales.'
  return null
}

/** ¿Este momento instala, con esta preferencia? (además, motivoParaEsperar tiene que dar null). */
export function tocaInstalar(modo: ModoInstalacion, momento: Momento, c: Pick<Contexto, 'ahora' | 'sinUsoMin'>): boolean {
  switch (momento) {
    case 'manual': return true
    case 'cierre_app': return modo === 'tranquilo' || modo === 'cerrar'
    case 'apertura': case 'cierre_caja': return modo === 'tranquilo'
    case 'noche': { const h = c.ahora.getHours(); return modo === 'noche' && h >= 3 && h < 5 && c.sinUsoMin >= MINUTOS_SIN_USO_NOCHE }
  }
}

// ── Lo que está pasando ─────────────────────────────────────────────────────

export type FaseActualizacion = 'inicio' | 'al_dia' | 'buscando' | 'descargando' | 'lista' | 'instalando' | 'vencido' | 'error'

interface EstadoActualizacion {
  fase: FaseActualizacion
  instalada: string
  proxima: VersionInfo | null
  /** Bytes bajados y total (null si el servidor no lo dice). */
  progreso: { bajado: number; total: number | null } | null
  modo: ModoInstalacion
  ultimaBusqueda: string | null
  ultimoBackup: string | null
  /** El motivo de la última vez que no se pudo instalar ("Hay una venta en curso…"). */
  espera: string | null
  error: string | null
  /** Al abrir otro día: se está instalando antes de usar la caja (pantalla de espera). */
  bloqueando: boolean
  /** El modal de novedades después de actualizar. */
  novedades: VersionInfo | null
  /** 45: desde cuándo está instalada la versión (ISO) y qué novedades ya se vieron en el Inicio. */
  instaladaEn: string | null
  notasVistas: string | null
}

export const useActualizacion = create<EstadoActualizacion>(() => ({
  fase: 'inicio', instalada: '', proxima: null, progreso: null, modo: MODO_FABRICA, ultimaBusqueda: null, ultimoBackup: null,
  espera: null, error: null, bloqueando: false, novedades: null, instaladaEn: null, notasVistas: null,
}))
const set = (p: Partial<EstadoActualizacion>) => useActualizacion.setState(p)

let update: Update | null = null
let buscando: Promise<void> | null = null
let ultimoUso = Date.now()
const ocupaciones = new Set<string>()

/** Un cobro de Mercado Pago u otra espera que no se puede cortar (lo marca la pantalla que espera). */
export function marcarOcupado(clave: string, ocupado: boolean): void {
  if (ocupado) ocupaciones.add(clave); else ocupaciones.delete(clave)
}
/** La PC se está usando (teclado o mouse). */
export const marcarUso = () => { ultimoUso = Date.now() }

const fechaLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

async function leerGuardado(): Promise<Guardado> {
  try {
    const db = await getDb()
    const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_ESTADO_ACTUALIZACION])
    return f[0] ? JSON.parse(f[0].valor) as Guardado : {}
  } catch { return {} }
}
async function guardar(cambio: Partial<Guardado>): Promise<void> {
  const db = await getDb()
  const nuevo = { ...(await leerGuardado()), ...cambio }
  await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE_ESTADO_ACTUALIZACION, JSON.stringify(nuevo)])
}

export async function leerModo(): Promise<ModoInstalacion> {
  try {
    const db = await getDb()
    const v = (await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_MODO_ACTUALIZACION]))[0]?.valor
    return MODOS.some(m => m.id === v) ? v as ModoInstalacion : MODO_FABRICA
  } catch { return MODO_FABRICA }
}
export async function cambiarModo(modo: ModoInstalacion): Promise<void> {
  const db = await getDb()
  await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE_MODO_ACTUALIZACION, modo])
  set({ modo })
}

/** Lo de afuera que decide si es un momento tranquilo (lo completa la app, para no importar sus stores acá). */
let leerContextoApp: () => Promise<Omit<Contexto, 'cobroMP' | 'ahora' | 'sinUsoMin'>> = async () => ({ carrito: 0, esperaHaceMin: null, sincronizando: false })
export function configurarContexto(f: typeof leerContextoApp) { leerContextoApp = f }
export async function contextoActual(): Promise<Contexto> {
  return { ...(await leerContextoApp()), cobroMP: ocupaciones.size > 0, ahora: new Date(), sinUsoMin: (Date.now() - ultimoUso) / 60000 }
}

/** Novedades de un texto plano ("Nuevo: …") por si la versión llegó sin las notas estructuradas. */
function novedadesDe(body: string | undefined): Novedad[] {
  return (body ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = /^(Nuevo|Mejora|Arreglo):\s*(.+)$/.exec(l)
    return m ? { tipo: m[1] as Novedad['tipo'], titulo: m[2] } : { tipo: 'Mejora' as const, titulo: l }
  })
}

/** El último backup previo a una actualización (el de antes de instalar o el del arranque con versión nueva). */
async function ultimoBackupAntes(): Promise<string | null> {
  try {
    const db = await getDb()
    return (await db.select<{ f: string | null }[]>(`SELECT MAX(creado_en) AS f FROM backups WHERE tipo IN ('antes_de_actualizar', 'pre_actualizacion')`))[0]?.f ?? null
  } catch { return null }
}

/** Al abrir Velora: la versión instalada, la preferencia y, si se acaba de actualizar, las novedades. */
export async function iniciarActualizaciones(): Promise<void> {
  const [instalada, modo, g] = [await getVersion().catch(() => ''), await leerModo(), await leerGuardado()]
  set({ instalada, modo, ultimaBusqueda: g.ultimaBusqueda ?? null, ultimoBackup: g.ultimoBackup ?? await ultimoBackupAntes(), notasVistas: g.notasVistas ?? null })
  // 45: desde cuándo está esta versión (la primera vez que abre con ella; si se instaló con Velora,
  // el backup de antes de instalar es el momento más exacto).
  if (instalada && g.instaladaDesde?.version !== instalada) {
    const desde = g.instalada?.version === instalada && g.ultimoBackup ? g.ultimoBackup : new Date().toISOString()
    await guardar({ instaladaDesde: { version: instalada, desde } })
    set({ instaladaEn: desde })
  } else set({ instaladaEn: g.instaladaDesde?.desde ?? null })
  if (g.instalada && !g.instalada.mostrada && g.instalada.version === instalada) {
    set({ novedades: g.instalada })
    await guardar({ instalada: { ...g.instalada, mostrada: true }, pendiente: null })
  } else if (g.pendiente && g.pendiente.version === instalada) {
    await guardar({ pendiente: null }) // se instaló por otro camino
  }
  // Se descargó otro día y no se llegó a instalar: con "momento tranquilo", antes de usar la caja.
  const otroDia = !!g.pendiente && g.pendiente.version !== instalada && g.pendiente.detectada < fechaLocal()
  await buscarActualizacion({ apertura: otroDia && modo === 'tranquilo' })
}

/**
 * Busca (y descarga) la versión nueva. Sin internet o ante un error, no molesta: queda para la
 * próxima búsqueda. `apertura`: al terminar de bajarla, la instala (pantalla de espera).
 */
export function buscarActualizacion(o: { apertura?: boolean } = {}): Promise<void> {
  if (buscando) return buscando
  buscando = (async () => {
    if (import.meta.env.DEV) { set({ fase: 'al_dia' }); return }
    const fase = useActualizacion.getState().fase
    if (fase === 'descargando' || fase === 'instalando') return
    if (fase === 'lista' && update) { if (o.apertura) await intentarInstalar('apertura'); return }
    set({ fase: 'buscando', error: null })
    const ahora = new Date().toISOString()
    try {
      if (!soporteVigente()) {
        // Sin soporte: no se instala nada, pero se muestra qué versión hay (si se sabe).
        const e = await estadoServidor().catch(() => null)
        set({ fase: 'vencido', proxima: e?.disponible ?? null, ultimaBusqueda: ahora })
        await guardar({ ultimaBusqueda: ahora })
        return
      }
      const c = await credencialesLicencia()
      if (!c) { set({ fase: 'al_dia', ultimaBusqueda: ahora }); return }
      update = await check({ headers: { 'x-velora-token': c.token, 'x-velora-equipo': c.id_equipo }, timeout: 30000 })
      await guardar({ ultimaBusqueda: ahora })
      set({ ultimaBusqueda: ahora })
      if (!update) { set({ fase: 'al_dia', proxima: null }); return }
      // Las notas completas (con tipo y detalle) vienen del estado; si no, del texto del actualizador.
      const e = await estadoServidor().catch(() => null)
      const info: VersionInfo = e?.disponible?.version === update.version ? e.disponible : { version: update.version, notas: novedadesDe(update.body), fecha: update.date ?? null }
      const g = await leerGuardado()
      await guardar({ pendiente: { ...info, detectada: g.pendiente?.version === info.version ? g.pendiente.detectada : fechaLocal() } })
      set({ fase: 'descargando', proxima: info, progreso: { bajado: 0, total: null }, bloqueando: !!o.apertura })
      let bajado = 0
      await update.download(ev => {
        if (ev.event === 'Started') set({ progreso: { bajado: 0, total: ev.data.contentLength ?? null } })
        else if (ev.event === 'Progress') { bajado += ev.data.chunkLength; set({ progreso: { bajado, total: useActualizacion.getState().progreso?.total ?? null } }) }
      })
      set({ fase: 'lista', progreso: null })
      if (o.apertura) await intentarInstalar('apertura')
    } catch (e) {
      console.error('actualizaciones', e)
      update = null
      set({ fase: 'error', error: 'No se pudo buscar o bajar la actualización. Se vuelve a intentar más tarde.', bloqueando: false, progreso: null })
    } finally {
      if (useActualizacion.getState().fase !== 'instalando') set({ bloqueando: false })
    }
  })().finally(() => { buscando = null })
  return buscando
}

/**
 * Instala la versión ya descargada si este momento corresponde y está tranquilo. Devuelve true si
 * arrancó la instalación (en Windows la app se cierra sola y, salvo al cerrar, vuelve a abrirse).
 */
export async function intentarInstalar(momento: Momento): Promise<boolean> {
  const s = useActualizacion.getState()
  if (s.fase !== 'lista' || !update) return false
  const ctx = await contextoActual()
  if (!tocaInstalar(s.modo, momento, ctx)) return false
  const motivo = motivoParaEsperar(ctx)
  if (motivo) { set({ espera: motivo }); return false }
  set({ fase: 'instalando', espera: null, bloqueando: momento === 'apertura' })
  // Antes de instalar, el backup: si falla, no se instala.
  if (!(await realizarBackup('antes_de_actualizar'))) {
    set({ fase: 'lista', error: 'No se pudo hacer el backup antes de actualizar: la versión nueva no se instaló.', bloqueando: false })
    return false
  }
  const ahora = new Date().toISOString()
  const g = await leerGuardado()
  const info = s.proxima ?? { version: update.version, notas: novedadesDe(update.body), fecha: update.date ?? null }
  await guardar({
    ultimoBackup: ahora,
    instalada: { ...info, mostrada: false },
    historial: [info, ...(g.historial ?? []).filter(h => h.version !== info.version)].slice(0, 12),
  })
  try {
    await update.install({ restartAfterInstall: momento !== 'cierre_app' })
    // En Windows no se llega acá (el instalador cierra la app); en otros sistemas, se reinicia.
    if (momento !== 'cierre_app') await relaunch()
    return true
  } catch (e) {
    console.error('instalar actualización', e)
    await guardar({ instalada: null })
    set({ fase: 'error', error: 'No se pudo instalar la actualización. Se vuelve a intentar más tarde.', bloqueando: false })
    return false
  }
}

// ── El estado en el servidor (para la pantalla) ─────────────────────────────

export interface EstadoServidor { soporteVigente: boolean; soporteHasta: string | null; disponible: VersionInfo | null; versiones: VersionInfo[] }

export async function estadoServidor(): Promise<EstadoServidor | null> {
  const r = await llamarConLicencia('actualizaciones', { current_version: useActualizacion.getState().instalada || await getVersion().catch(() => '') })
  if (!r.ok) return null
  const disp = r.disponible as VersionInfo | null
  return {
    soporteVigente: r.soporte_vigente === true, soporteHasta: (r.soporte_hasta as string | null) ?? null,
    disponible: disp ? { version: disp.version, notas: disp.notas ?? [], fecha: disp.fecha ?? null } : null,
    versiones: ((r.versiones as VersionInfo[] | undefined) ?? []).map(v => ({ version: v.version, notas: v.notas ?? [], fecha: v.fecha ?? null })),
  }
}

/** Las novedades guardadas en esta PC (por si no hay internet). */
export async function historialLocal(): Promise<VersionInfo[]> {
  return (await leerGuardado()).historial ?? []
}

export const cerrarNovedades = () => set({ novedades: null })

// ── Inicio → Actualizaciones (45) ───────────────────────────────────────────

type ParaTarjeta = Pick<EstadoActualizacion, 'fase' | 'instalada' | 'proxima' | 'instaladaEn'>
const hayVersionNueva = (s: Pick<EstadoActualizacion, 'fase' | 'proxima'>) =>
  !!s.proxima && ['descargando', 'lista', 'instalando', 'vencido'].includes(s.fase)

/** De qué versión son las novedades que muestra el Inicio: la nueva, o la instalada si está al día. */
export const versionDeLasNotas = (s: Pick<EstadoActualizacion, 'fase' | 'proxima' | 'instalada'>) =>
  (hayVersionNueva(s) ? s.proxima!.version : s.instalada) || null

/** El punto terracota de "Inicio" en el menú: hay una versión nueva o novedades sin ver. */
export const hayNovedadSinVer = (s: Pick<EstadoActualizacion, 'fase' | 'proxima' | 'instalada' | 'notasVistas'>) => {
  const v = versionDeLasNotas(s)
  return !!v && v !== s.notasVistas
}

/** Al abrir el Inicio: las novedades quedan vistas (se apaga el punto del menú). */
export async function marcarNotasVistas(): Promise<void> {
  const v = versionDeLasNotas(useActualizacion.getState())
  if (!v || v === useActualizacion.getState().notasVistas) return
  set({ notasVistas: v })
  await guardar({ notasVistas: v }).catch(e => console.error('actualizaciones: notas vistas', e))
}

const fechaLarga = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })

export interface TarjetaActualizacion {
  hayNueva: boolean
  chip: string
  titulo: string
  sub: string
  cambiosTitulo: string
  /** Se puede instalar ya (descargada); el botón además pide puedeActualizar(). */
  lista: boolean
}

/** Los dos estados del diseño (Inicio.dc.html, prop `actualizacion`): "hay nueva" y "al día". */
export function tarjetaActualizacion(s: ParaTarjeta): TarjetaActualizacion {
  if (hayVersionNueva(s)) {
    const v = s.proxima!.version
    const sub = s.fase === 'vencido' ? `Tenés la ${s.instalada || '—'} · renová el soporte para instalarla`
      : s.fase === 'descargando' ? `Tenés la ${s.instalada || '—'} · se está descargando`
      : `Tenés la ${s.instalada || '—'} · se instala en 1 minuto, sin perder datos`
    return { hayNueva: true, chip: 'Nueva versión', titulo: s.fase === 'descargando' ? `Velora ${v} se está bajando` : `Velora ${v} está lista`, sub, cambiosTitulo: `QUÉ TRAE LA ${v}`, lista: s.fase === 'lista' }
  }
  return {
    hayNueva: false, chip: 'Estás al día', titulo: `Velora ${s.instalada || '—'}`,
    sub: s.instaladaEn ? `Instalada el ${fechaLarga(s.instaladaEn)}` : 'La versión instalada',
    cambiosTitulo: 'LO NUEVO DE ESTA VERSIÓN', lista: false,
  }
}

/** "Actualizar ahora" (el mismo flujo que Configuración → Actualizar sistema): null si arrancó, o el motivo. */
export async function instalarAhora(): Promise<string | null> {
  if (await intentarInstalar('manual')) return null
  const s = useActualizacion.getState()
  return s.espera ?? s.error ?? 'Ahora no se puede instalar.'
}

/** Solo para las pruebas (scripts/sync/probar-actualizaciones.ts): una versión "ya descargada". */
export const _paraPruebas = {
  ponerDescargada(u: Pick<Update, 'version' | 'body' | 'date' | 'install'>, info: VersionInfo) {
    update = u as Update
    set({ fase: 'lista', proxima: info, error: null, espera: null })
  },
  /** Al día (sin versión nueva). */
  ponerAlDia(instalada: string, instaladaEn: string | null) {
    update = null
    set({ fase: 'al_dia', proxima: null, instalada, instaladaEn, error: null, espera: null })
  },
}
