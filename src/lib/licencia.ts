import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'
import { getVersion } from '@tauri-apps/api/app'
import { appDataDir, join } from '@tauri-apps/api/path'
import { readFile, writeFile, exists, remove } from '@tauri-apps/plugin-fs'
import { verifyAsync } from '@noble/ed25519'
import { getDb } from '../db'
import { URL_FUNCIONES } from './funcionesNube'
import { carpetaDatosPrueba } from '../db/carpetaPrueba'
import { linkWhatsApp } from './whatsapp'
import { MAX_DISPOSITIVOS, mensajeLimite } from './vincular'

// Licencia de Velora: una licencia = una PC.
// - Se activa una sola vez con internet (Edge Function `activar` en Supabase) y se recibe un
//   token firmado con Ed25519. La app lo verifica con la clave pública de abajo: después
//   funciona sin conexión para siempre.
// - El token se guarda en <datos de la app>/licencia.dat y en `configuracion`. Si se restaura
//   un backup de otra PC, el archivo de esta PC sigue valiendo (y al revés).
// - Con internet, como mucho una vez cada 7 días, se valida en segundo plano (`validar`): trae
//   el soporte al día y avisa si la licencia se revocó, se suspendió o se desvinculó.
// - Soporte vencido: la app sigue funcionando, solo no instala actualizaciones.
// Nada de esto va a localStorage.

/** Clave pública Ed25519 (la privada vive fuera del repo y en los secretos de Supabase). */
const CLAVE_PUBLICA_HEX = '20a90e4fd87dc10dbc80283a7c75ef54f7b9dd48bc896423aa08252f6fb993f4'

export const DIAS_GRACIA = 30
const VALIDAR_CADA_MS = 7 * 24 * 60 * 60 * 1000
const REVISAR_CADA_MS = 6 * 60 * 60 * 1000
const ESPERA_RED_MS = 15000

const ARCHIVO = 'licencia.dat'
const K = {
  token: 'licencia_token',
  clave: 'licencia_clave',
  ultimaValidacion: 'licencia_ultima_validacion',
  config: 'licencia_config_publica',
  // Fecha ISO de la primera apertura sin licencia (instalaciones con datos), o 'usada' cuando
  // ya se activó alguna vez: desde ahí, sin token se pide activar directamente.
  gracia: 'licencia_gracia_desde',
  bloqueo: 'licencia_bloqueo',
} as const

// ── Tipos ────────────────────────────────────────────────────────────────────

export interface ContenidoToken {
  v: 1
  licencia_id: number
  /** Últimos 4 caracteres de la clave. */
  clave_final: string
  comercio: string
  id_equipo: string
  /** 'YYYY-MM-DD' o null. */
  soporte_hasta: string | null
  /** Plan (desde 3.6.0). Los tokens anteriores no lo traen: una PC. */
  plan?: 'multilocal' | 'una_pc'
  max_equipos?: number
  emitido: string
}

/** Un local de una licencia multi-local (desde 3.6.0). */
export interface LocalLicencia { id: string; nombre: string; direccion: string | null }

/** Resultado de activar: con multi-local, falta elegir el local antes de entrar. */
export type ResultadoActivar =
  | { ok: true; multilocal: false }
  | { ok: true; multilocal: true; locales: LocalLicencia[]; localId: string | null; alias: string | null }
  | { ok: false; mensaje: string }

export interface ConfigPublica {
  alias_pago: string
  titular_pago: string
  whatsapp_soporte: string
}

export type MotivoActivar = 'nueva' | 'gracia-vencida' | 'otra-pc' | 'desvinculada'
export type MotivoBloqueo = 'revocada' | 'suspendida'

export type EstadoLicencia =
  | { tipo: 'activa'; datos: ContenidoToken }
  | { tipo: 'gracia'; diasRestantes: number }
  | { tipo: 'activar'; motivo: MotivoActivar }
  | { tipo: 'bloqueada'; motivo: MotivoBloqueo }

interface LicenciaStore {
  estado: EstadoLicencia | null
  config: ConfigPublica
  /** En período de gracia, el dueño abrió la pantalla de Activación desde la barra. */
  mostrarActivacion: boolean
  setMostrarActivacion: (v: boolean) => void
}

const CONFIG_VACIA: ConfigPublica = { alias_pago: '', titular_pago: '', whatsapp_soporte: '' }

export const useLicenciaStore = create<LicenciaStore>()(set => ({
  estado: null,
  config: CONFIG_VACIA,
  mostrarActivacion: false,
  setMostrarActivacion: v => set({ mostrarActivacion: v }),
}))

const setEstado = (estado: EstadoLicencia) => useLicenciaStore.setState({ estado, mostrarActivacion: false })

// Solo en desarrollo (44, `npm run capturas`): una licencia de demostración que no está firmada y
// funciones de la nube simuladas (Mercado Pago "conectado"), sin internet ni Supabase. En el build
// de release import.meta.env.DEV es false: no hay forma de prenderla.
let simulada: ContenidoToken | null = null
export function simularLicencia(datos: ContenidoToken): void {
  if (import.meta.env.DEV) simulada = datos
}

// ── Esta PC ──────────────────────────────────────────────────────────────────

let idEquipoCache: Promise<string> | null = null
/** sha256("velora:" + id de la máquina), calculado en Rust. */
export function obtenerIdEquipo(): Promise<string> {
  idEquipoCache ??= invoke<string>('id_equipo').catch(e => { idEquipoCache = null; throw e })
  return idEquipoCache
}

/** Código corto para mostrar y dictar a soporte: 4F2A-91C0-7D3E. */
export const codigoVisible = (idEquipo: string) =>
  (idEquipo.slice(0, 12).toUpperCase().match(/.{4}/g) ?? []).join('-')

export async function obtenerNombreEquipo(): Promise<string> {
  try { return (await invoke<string>('nombre_equipo')).trim() } catch { return '' }
}

function sistemaOperativo(): string {
  const ua = navigator.userAgent
  return /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Otro'
}

// ── Formatos ─────────────────────────────────────────────────────────────────

const ALFABETO = /[^A-HJ-NP-Z2-9]/g // sin 0, O, 1 ni I (igual que en Supabase)
const FORMATO_CLAVE = /^VLRA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/

/** Lo que escribe la persona → VLRA-XXXX-XXXX-XXXX (parcial mientras escribe). */
export function formatearClave(entrada: string): string {
  let s = entrada.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (s.startsWith('VLRA')) s = s.slice(4)
  // 0, O, 1 e I no existen en las claves: se descartan al escribir.
  s = s.replace(ALFABETO, '').slice(0, 12)
  const grupos = s.match(/.{1,4}/g) ?? []
  return ['VLRA', ...grupos].join('-')
}

export const claveCompleta = (clave: string) => FORMATO_CLAVE.test(clave)

/** Fecha local de hoy, 'YYYY-MM-DD'. */
function hoyIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' → '31/12/2026'. */
export const fechaCorta = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')

export function linkWhatsAppSoporte(numero: string, texto = 'Hola, te escribo por mi licencia de Velora.'): string | null {
  return linkWhatsApp(numero, texto)
}

// ── Token ────────────────────────────────────────────────────────────────────

const hexABytes = (h: string) => Uint8Array.from(h.match(/../g)!.map(b => parseInt(b, 16)))
function base64urlABytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0))
}

/** Contenido del token si la firma es válida y es de esta PC; si no, null. */
export async function verificarToken(token: string, idEquipo: string): Promise<ContenidoToken | null> {
  try {
    const [tramo, firma, sobra] = token.split('.')
    if (!tramo || !firma || sobra !== undefined) return null
    const ok = await verifyAsync(base64urlABytes(firma), new TextEncoder().encode(tramo), hexABytes(CLAVE_PUBLICA_HEX))
    if (!ok) return null
    const c = JSON.parse(new TextDecoder().decode(base64urlABytes(tramo))) as ContenidoToken
    return c.v === 1 && c.id_equipo === idEquipo ? c : null
  } catch {
    return null
  }
}

// ── Guardado ─────────────────────────────────────────────────────────────────

interface Guardado { clave: string; token: string }

async function rutaArchivo() { return join((await carpetaDatosPrueba()) ?? await appDataDir(), ARCHIVO) }

async function leerConfig(clave: string): Promise<string | null> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [clave])
  return f[0]?.valor ?? null
}

async function escribirConfig(valores: Record<string, string>): Promise<void> {
  const db = await getDb()
  for (const [clave, valor] of Object.entries(valores)) {
    await db.execute(
      `INSERT INTO configuracion (clave, valor) VALUES (?, ?)
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
      [clave, valor]
    )
  }
}

async function borrarConfig(claves: string[]): Promise<void> {
  const db = await getDb()
  await db.execute(`DELETE FROM configuracion WHERE clave IN (${claves.map(() => '?').join(', ')})`, claves)
}

/** Los guardados que haya (archivo y base), sin verificar. */
async function leerGuardados(): Promise<Guardado[]> {
  const lista: Guardado[] = []
  try {
    const ruta = await rutaArchivo()
    if (await exists(ruta)) {
      const g = JSON.parse(new TextDecoder().decode(await readFile(ruta))) as Guardado
      if (g?.token && g?.clave) lista.push(g)
    }
  } catch (e) {
    console.error('licencia: no se pudo leer licencia.dat', e)
  }
  try {
    const [token, clave] = [await leerConfig(K.token), await leerConfig(K.clave)]
    if (token && clave) lista.push({ token, clave })
  } catch (e) {
    console.error('licencia: no se pudo leer configuracion', e)
  }
  return lista
}

async function guardarLicencia(g: Guardado): Promise<void> {
  await writeFile(await rutaArchivo(), new TextEncoder().encode(JSON.stringify(g)))
  await escribirConfig({ [K.token]: g.token, [K.clave]: g.clave, [K.gracia]: 'usada' })
}

async function borrarLicencia(): Promise<void> {
  try {
    const ruta = await rutaArchivo()
    if (await exists(ruta)) await remove(ruta)
  } catch (e) {
    console.error('licencia: no se pudo borrar licencia.dat', e)
  }
  await borrarConfig([K.token, K.clave, K.ultimaValidacion])
  await escribirConfig({ [K.gracia]: 'usada' })
}

async function guardarConfigPublica(config: unknown): Promise<void> {
  if (!config || typeof config !== 'object') return
  const c = { ...CONFIG_VACIA, ...(config as Partial<ConfigPublica>) }
  useLicenciaStore.setState({ config: c })
  try { await escribirConfig({ [K.config]: JSON.stringify(c) }) } catch (e) { console.error('licencia: config', e) }
}

async function cargarConfigPublica(): Promise<void> {
  try {
    const v = await leerConfig(K.config)
    if (v) useLicenciaStore.setState({ config: { ...CONFIG_VACIA, ...JSON.parse(v) } })
  } catch { /* sin datos de pago guardados todavía */ }
}

/** El guardado válido para esta PC (y la clave), o null. */
async function guardadoValido(idEquipo: string | null): Promise<{ g: Guardado; datos: ContenidoToken } | null> {
  if (!idEquipo) return null
  for (const g of await leerGuardados()) {
    const datos = await verificarToken(g.token, idEquipo)
    if (datos) return { g, datos }
  }
  return null
}

// ── Al arrancar ──────────────────────────────────────────────────────────────

/**
 * Decide qué pasa al abrir Velora, antes del login.
 * `hayDatos`: la instalación ya tenía usuarios o datos (cliente que actualiza).
 */
export async function evaluarLicencia(hayDatos: boolean): Promise<EstadoLicencia> {
  if (import.meta.env.DEV && simulada) {
    const estado: EstadoLicencia = { tipo: 'activa', datos: simulada }
    setEstado(estado)
    return estado
  }
  await cargarConfigPublica()
  let idEquipo: string | null = null
  try { idEquipo = await obtenerIdEquipo() } catch (e) { console.error('licencia: id_equipo', e) }

  const guardados = await leerGuardados()
  const valido = await guardadoValido(idEquipo)

  if (valido) {
    // Reescribe los dos lugares: si uno faltaba (backup restaurado, archivo borrado), vuelve.
    await guardarLicencia(valido.g).catch(e => console.error('licencia: resguardo', e))
    // Revocada o suspendida en la última validación: sigue bloqueada (aunque esté sin internet)
    // hasta que una validación nueva diga que está activa.
    const bloqueo = await leerConfig(K.bloqueo).catch(() => null)
    const estado: EstadoLicencia = bloqueo === 'revocada' || bloqueo === 'suspendida'
      ? { tipo: 'bloqueada', motivo: bloqueo }
      : { tipo: 'activa', datos: valido.datos }
    setEstado(estado)
    return estado
  }

  let estado: EstadoLicencia
  if (guardados.length > 0) {
    // Hay token pero no es de esta PC (carpeta copiada de otra computadora) o está dañado.
    estado = { tipo: 'activar', motivo: 'otra-pc' }
  } else if (!hayDatos) {
    estado = { tipo: 'activar', motivo: 'nueva' }
  } else {
    estado = await estadoDeGracia()
  }
  setEstado(estado)
  return estado
}

async function estadoDeGracia(): Promise<EstadoLicencia> {
  const desde = await leerConfig(K.gracia)
  if (desde === 'usada') return { tipo: 'activar', motivo: 'desvinculada' }
  let inicio = desde ? new Date(desde) : null
  if (!inicio || isNaN(inicio.getTime())) {
    inicio = new Date()
    await escribirConfig({ [K.gracia]: inicio.toISOString() })
  }
  const pasados = Math.floor((Date.now() - inicio.getTime()) / 86400000)
  const diasRestantes = DIAS_GRACIA - Math.max(0, pasados)
  return diasRestantes > 0 ? { tipo: 'gracia', diasRestantes } : { tipo: 'activar', motivo: 'gracia-vencida' }
}

// ── Llamadas a Supabase ──────────────────────────────────────────────────────

type Respuesta = Record<string, unknown> & { ok?: boolean; error?: string }

interface OpcionesLlamada { esperaMs?: number; keepalive?: boolean }

async function llamar(funcion: string, cuerpo: Record<string, unknown>, op: OpcionesLlamada = {}): Promise<Respuesta> {
  const control = new AbortController()
  const espera = setTimeout(() => control.abort(), op.esperaMs ?? ESPERA_RED_MS)
  try {
    const r = await fetch(`${URL_FUNCIONES}/${funcion}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: control.signal,
      keepalive: op.keepalive,
    })
    try {
      return await r.json() as Respuesta
    } catch {
      return { ok: false, error: 'error_interno' }
    }
  } catch {
    return { ok: false, error: 'sin_conexion' }
  } finally {
    clearTimeout(espera)
  }
}

/** Mensaje en español para cada código de error de las Edge Functions. */
export function traducirError(codigo: string | undefined, extra: Respuesta = {}): string {
  switch (codigo) {
    case 'clave_invalida':
      return 'Esa clave no existe. Revisala: son 12 letras y números después de VLRA.'
    case 'licencia_revocada':
      return 'Esta licencia fue dada de baja. Escribinos por WhatsApp para resolverlo.'
    case 'licencia_suspendida':
      return 'Esta licencia está suspendida. Escribinos por WhatsApp para reactivarla.'
    case 'limite_equipos':
      // 46: toda licencia incluye hasta 4 dispositivos.
      if (extra.multilocal || Number(extra.max_equipos) > 1) return mensajeLimite(Number(extra.max_equipos) || MAX_DISPOSITIVOS)
      return `Esta clave ya está activada en otra PC (${String(extra.equipo_actual || 'otra PC')}). Para usarla acá, primero pasala desde esa PC en Configuración → Licencia, o escribinos.`
    case 'demasiados_intentos':
      return 'Hubo demasiados intentos con errores. Esperá una hora y probá de nuevo.'
    case 'sin_conexion':
      return 'No hay conexión a internet. Conectate y probá de nuevo: solo hace falta esta vez.'
    default:
      return 'No se pudo completar. Probá de nuevo en un rato y, si sigue, escribinos.'
  }
}

/** Trae el WhatsApp de soporte y los datos de pago (para la pantalla de Activación). */
export async function actualizarConfigPublica(): Promise<void> {
  const r = await llamar('validar', { solo_config: true })
  if (r.ok) await guardarConfigPublica(r.config)
}

export async function activarLicencia(claveEscrita: string): Promise<ResultadoActivar> {
  const clave = formatearClave(claveEscrita)
  if (!claveCompleta(clave)) return { ok: false, mensaje: 'Completá la clave: VLRA y 12 letras y números.' }
  let idEquipo: string
  try {
    idEquipo = await obtenerIdEquipo()
  } catch {
    return { ok: false, mensaje: 'No se pudo leer el código de esta PC. Cerrá Velora, volvé a abrirla y probá de nuevo.' }
  }
  let version = ''
  try { version = await getVersion() } catch { /* sin versión */ }

  const r = await llamar('activar', {
    clave, id_equipo: idEquipo, nombre_equipo: await obtenerNombreEquipo(),
    sistema: sistemaOperativo(), version_app: version,
  })
  if (r.config) await guardarConfigPublica(r.config)
  if (!r.ok || typeof r.token !== 'string') return { ok: false, mensaje: traducirError(r.error, r) }

  const datos = await verificarToken(r.token, idEquipo)
  if (!datos) return { ok: false, mensaje: traducirError('error_interno') }
  await guardarLicencia({ clave, token: r.token })
  await escribirConfig({ [K.ultimaValidacion]: new Date().toISOString(), [K.bloqueo]: '' })
  // Multi-local: la pantalla pregunta en qué local está esta PC y después llama a terminarActivacion.
  if (datos.plan === 'multilocal' || r.multilocal === true) {
    activacionPendiente = datos
    return {
      ok: true, multilocal: true, locales: Array.isArray(r.locales) ? r.locales as LocalLicencia[] : [],
      localId: typeof r.local_id === 'string' ? r.local_id : null, alias: typeof r.alias === 'string' ? r.alias : null,
    }
  }
  setEstado({ tipo: 'activa', datos })
  return { ok: true, multilocal: false }
}

let activacionPendiente: ContenidoToken | null = null

/** Después del paso "¿En qué local está esta computadora?" (o si se saltea): entra a Velora. */
export function terminarActivacion(): void {
  if (activacionPendiente) setEstado({ tipo: 'activa', datos: activacionPendiente })
  activacionPendiente = null
}

/** Supabase dice que esta PC ya no está vinculada (la desvincularon desde otra PC): vuelve a Activación. Los datos no se tocan. */
export async function marcarDesvinculada(): Promise<void> {
  await borrarLicencia()
  setEstado({ tipo: 'activar', motivo: 'desvinculada' })
}

export type ResultadoValidacion = 'activa' | 'bloqueada' | 'desvinculada' | 'sin_conexion' | 'omitida' | 'error'

/**
 * Valida contra Supabase. Sin `forzar`, solo si pasaron 7 días desde la última.
 * Sin internet no cambia nada.
 */
export async function validarLicencia(forzar = false): Promise<ResultadoValidacion> {
  let idEquipo: string
  try { idEquipo = await obtenerIdEquipo() } catch { return 'error' }
  const valido = await guardadoValido(idEquipo)
  if (!valido) return 'omitida'

  if (!forzar) {
    const ultima = await leerConfig(K.ultimaValidacion).catch(() => null)
    if (ultima && Date.now() - new Date(ultima).getTime() < VALIDAR_CADA_MS) return 'omitida'
  }

  let version = ''
  try { version = await getVersion() } catch { /* sin versión */ }
  const r = await llamar('validar', { clave: valido.g.clave, id_equipo: idEquipo, version_app: version })
  if (r.error === 'sin_conexion') return 'sin_conexion'
  if (r.config) await guardarConfigPublica(r.config)

  if (r.ok && r.estado === 'activa' && typeof r.token === 'string') {
    const datos = await verificarToken(r.token, idEquipo)
    if (!datos) return 'error'
    await guardarLicencia({ clave: valido.g.clave, token: r.token })
    await escribirConfig({ [K.ultimaValidacion]: new Date().toISOString(), [K.bloqueo]: '' })
    setEstado({ tipo: 'activa', datos })
    return 'activa'
  }
  if (r.ok && (r.estado === 'revocada' || r.estado === 'suspendida')) {
    await escribirConfig({ [K.bloqueo]: r.estado, [K.ultimaValidacion]: new Date().toISOString() })
    setEstado({ tipo: 'bloqueada', motivo: r.estado })
    return 'bloqueada'
  }
  if ((r.ok && r.estado === 'desvinculado') || r.error === 'clave_invalida') {
    await borrarLicencia()
    setEstado({ tipo: 'activar', motivo: 'desvinculada' })
    return 'desvinculada'
  }
  return 'error'
}

/** Valida al abrir y cada 6 horas (cada validación real, como mucho una vez cada 7 días). */
export function iniciarValidacionPeriodica(): () => void {
  if (import.meta.env.DEV) return () => {}
  const revisar = () => { validarLicencia().catch(e => console.error('validarLicencia', e)) }
  revisar()
  const id = setInterval(revisar, REVISAR_CADA_MS)
  return () => clearInterval(id)
}

/** "Pasar la licencia a otra PC": libera esta PC en Supabase y borra el token local. */
export async function desvincularEstaPC(): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  let idEquipo: string
  try { idEquipo = await obtenerIdEquipo() } catch { return { ok: false, mensaje: traducirError('error_interno') } }
  const valido = await guardadoValido(idEquipo)
  if (!valido) return { ok: false, mensaje: 'Esta PC no tiene una licencia activa.' }
  const r = await llamar('desvincular', { clave: valido.g.clave, id_equipo: idEquipo })
  if (!r.ok) {
    return { ok: false, mensaje: r.error === 'sin_conexion'
      ? 'Para pasar la licencia hace falta internet. Conectate y probá de nuevo.'
      : traducirError(r.error, r) }
  }
  await borrarLicencia()
  setEstado({ tipo: 'activar', motivo: 'desvinculada' })
  return { ok: true }
}

// ── Para el resto de la app ──────────────────────────────────────────────────

/** ¿El soporte está al día? (Actualizaciones; más adelante integraciones y base de códigos.) */
export function soporteVigente(): boolean {
  const e = useLicenciaStore.getState().estado
  return e?.tipo === 'activa' && !!e.datos.soporte_hasta && e.datos.soporte_hasta >= hoyIso()
}

/** ¿Licencia multi-local (hasta 4 PCs)? Lo dice el token. */
export function esMultilocal(): boolean {
  return datosLicencia()?.plan === 'multilocal'
}

/** Datos de la licencia activa, o null. */
export function datosLicencia(): ContenidoToken | null {
  const e = useLicenciaStore.getState().estado
  return e?.tipo === 'activa' ? e.datos : null
}

// ── Código de desbloqueo (dueño que olvidó su contraseña) ────────────────────

/** Número de solicitud que el dueño le pasa a soporte (6 números, nuevo cada vez). */
export function nuevaSolicitud(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000
  return String(n).padStart(6, '0')
}

/** Clave de la licencia de esta PC (para que soporte la encuentre), o null. */
export async function claveDeEstaPC(): Promise<string | null> {
  try { return (await guardadoValido(await obtenerIdEquipo()))?.g.clave ?? null } catch { return null }
}

/**
 * Canjea el código de 8 números en la Edge Function `desbloquear`. Hace falta internet y la
 * licencia activa en esta PC. Responde ok solo si la firma de Supabase lo confirma.
 */
export async function canjearCodigoDesbloqueo(codigo: string, solicitud: string): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  let idEquipo: string
  try { idEquipo = await obtenerIdEquipo() } catch { return { ok: false, mensaje: traducirError('error_interno') } }
  const valido = await guardadoValido(idEquipo)
  if (!valido) return { ok: false, mensaje: 'Esta PC no tiene una licencia activa: el código de soporte solo funciona con la licencia activada. Escribinos por WhatsApp.' }
  const r = await llamar('desbloquear', { clave: valido.g.clave, id_equipo: idEquipo, codigo: codigo.replace(/\D/g, ''), solicitud })
  if (!r.ok) {
    if (r.error === 'sin_conexion') return { ok: false, mensaje: 'Sin internet no se puede validar el código. Conectá la PC a internet y probá de nuevo.' }
    if (r.error === 'codigo_invalido') return { ok: false, mensaje: 'Ese código no es válido: ya se usó, pasó más de una hora o es de otra solicitud. Pedí uno nuevo.' }
    return { ok: false, mensaje: traducirError(r.error, r) }
  }
  const c = typeof r.token === 'string' ? await verificarToken(r.token, idEquipo) as (ContenidoToken & { tipo?: string; solicitud?: string | null; emitido?: string }) | null : null
  const reciente = c?.emitido ? Math.abs(Date.now() - new Date(c.emitido).getTime()) < 10 * 60 * 1000 : false
  if (!c || c.tipo !== 'desbloqueo' || c.solicitud !== solicitud || !reciente) return { ok: false, mensaje: traducirError('error_interno') }
  return { ok: true }
}

// ── Pedidos con la licencia (Mercado Pago, desde 3.0.0) ──────────────────────

/**
 * Llama a una Edge Function con el token de licencia firmado y el id de esta PC (así Supabase
 * sabe de qué comercio es). Sin licencia activa responde { ok: false, error: 'licencia_invalida' }.
 */
/** Token y id de esta PC (para un envío que no puede esperar, como al cerrar Velora). */
export async function credencialesLicencia(): Promise<{ token: string; id_equipo: string } | null> {
  if (import.meta.env.DEV && simulada) return { token: 'demo', id_equipo: 'demo' }
  try {
    const idEquipo = await obtenerIdEquipo()
    const valido = await guardadoValido(idEquipo)
    return valido ? { token: valido.g.token, id_equipo: idEquipo } : null
  } catch { return null }
}

export async function llamarConLicencia(funcion: string, cuerpo: Record<string, unknown> = {}, op: OpcionesLlamada = {}): Promise<Respuesta> {
  // Modo capturas (solo desarrollo): sin token; la respuesta la da el fetch simulado.
  if (import.meta.env.DEV && simulada) return llamar(funcion, { ...cuerpo, token: 'demo', id_equipo: 'demo' }, op)
  let idEquipo: string
  try { idEquipo = await obtenerIdEquipo() } catch { return { ok: false, error: 'licencia_invalida' } }
  const valido = await guardadoValido(idEquipo)
  if (!valido) return { ok: false, error: 'licencia_invalida' }
  return llamar(funcion, { ...cuerpo, token: valido.g.token, id_equipo: idEquipo }, op)
}
