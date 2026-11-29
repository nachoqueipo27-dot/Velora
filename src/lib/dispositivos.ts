import { direccionCompleta, type DireccionMP } from './mercadopago'
import { useEffect, useRef } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { getDb } from '../db'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { credencialesLicencia, esMultilocal, llamarConLicencia, marcarDesvinculada, type LocalLicencia } from './licencia'
import { URL_FUNCIONES } from './funcionesNube'
import { deMiCaja } from './miCaja'

// Multi-local (1 de 4, desde 3.6.0): presencia de cada PC y Configuración → Dispositivos.
// Todo pasa por las Edge Functions `presencia` y `dispositivos` con el token de licencia.
// Del usuario se manda solo nombre y rol (nunca DNI ni PIN); de las ventas, solo cuántas y el total del día.

export interface Dispositivo {
  id: number
  id_equipo: string
  nombre_equipo: string | null
  alias: string | null
  sistema: string | null
  version_app: string | null
  activado_en: string
  ultimo_contacto: string | null
  /** Última sincronización de datos (3.7.0). */
  ultima_sync: string | null
  local_id: string | null
  usuario_actual: string | null
  rol_actual: string | null
  sesion_desde: string | null
  ultimo_usuario: string | null
  ultimo_rol: string | null
  ultima_actividad: string | null
  ventas_hoy: number | null
  total_hoy_centavos: number | null
  /** Número de caja (3.8.0): numera las ventas de esa PC ("Caja 2 · N.º 000142"). */
  nro_caja?: number | null
  /** Cuándo subió la foto de su configuración (38b), o null. */
  config_en?: string | null
  en_linea: boolean
  es_esta: boolean
}

export interface ListaDispositivos {
  licencia: { clave_final: string; max_equipos: number }
  locales: (LocalLicencia & { creado_en?: string })[]
  dispositivos: Dispositivo[]
  /** Cuándo se leyó (para "Mostrando lo último que se vio"). */
  leido: string
}

export class ErrorDispositivos extends Error {
  constructor(public codigo: string) { super(mensajeDispositivos(codigo)) }
}

export function mensajeDispositivos(codigo: string | undefined): string {
  switch (codigo) {
    case 'sin_conexion': return 'Sin conexión a internet.'
    case 'desvinculado': return 'Esta PC ya no está vinculada a la licencia.'
    case 'licencia_invalida': return 'Esta PC no tiene una licencia activa.'
    case 'no_multilocal': return 'Tu licencia es para 1 computadora.'
    case 'local_con_equipos': return 'Ese local tiene computadoras: pasalas a otro local antes de archivarlo.'
    case 'es_esta_pc': return 'No se puede desvincular esta PC desde acá: usá «Pasar la licencia a otra PC» en Licencia y soporte.'
    case 'no_encontrado': return 'No se encontró: puede que otra PC lo haya cambiado. Refrescá la lista.'
    case 'datos_invalidos': return 'Faltan datos o hay alguno mal escrito.'
    case 'pin_incorrecto': return 'El DNI o el PIN del dueño no coinciden.'
    case 'pin_bloqueado': return 'Demasiados PIN incorrectos: esperá 5 minutos.'
    case 'sin_datos_dueno': return 'Todavía no se sincronizaron los datos del dueño. Probá en unos segundos.'
    default: return 'No se pudo completar. Probá de nuevo.'
  }
}

async function pedir<T = Record<string, unknown>>(cuerpo: Record<string, unknown>): Promise<T> {
  const r = await llamarConLicencia('dispositivos', cuerpo)
  if (!r.ok) {
    if (r.error === 'desvinculado') await marcarDesvinculada()
    throw new ErrorDispositivos(r.error ?? 'error_interno')
  }
  return r as unknown as T
}

// Lo último que se vio, para mostrar sin internet.
const CLAVE_CACHE = 'dispositivos_cache'

export async function listarDispositivos(): Promise<ListaDispositivos> {
  const r = await pedir<Omit<ListaDispositivos, 'leido'>>({ accion: 'listar' })
  const lista: ListaDispositivos = { licencia: r.licencia, locales: r.locales, dispositivos: r.dispositivos, leido: new Date().toISOString() }
  try {
    const db = await getDb()
    await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_CACHE, JSON.stringify(lista)])
  } catch (e) { console.error('dispositivos: cache', e) }
  return lista
}

export async function ultimaListaVista(): Promise<ListaDispositivos | null> {
  try {
    const db = await getDb()
    const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_CACHE])
    return f[0] ? JSON.parse(f[0].valor) as ListaDispositivos : null
  } catch { return null }
}

export const renombrarDispositivo = (id: number, alias: string) => pedir({ accion: 'renombrar', id, alias })
/** Cambia el número de caja de una PC (si otra lo tenía, intercambian). */
export const cambiarNroCaja = (id: number, nro: number) => pedir({ accion: 'nro_caja', id, nro_caja: nro })
// Desde 3.7.0 piden el DNI y el PIN del dueño (los verifica también el servidor).
export interface PinDueno { dni: string; pin: string }
export const cambiarLocal = (id: number, localId: string, p: PinDueno) => pedir({ accion: 'cambiar_local', id, local_id: localId, ...p })
export const desvincularDispositivo = (id: number, p: PinDueno) => pedir({ accion: 'desvincular', id, ...p })
// 3.9.0: con la dirección de Mercado Pago (opcional; solo se manda completa).
export const crearLocal = (nombre: string, direccion: string, mp?: DireccionMP | null) =>
  pedir<{ local: LocalLicencia }>({ accion: 'crear_local', nombre, direccion, ...(mp && direccionCompleta(mp) ? { direccion_mp: mp } : {}) })
export const renombrarLocal = (localId: string, nombre: string, direccion: string, mp?: DireccionMP | null) =>
  pedir({ accion: 'renombrar_local', local_id: localId, nombre, direccion, ...(mp && direccionCompleta(mp) ? { direccion_mp: mp } : {}) })
export const archivarLocal = (localId: string, p: PinDueno) => pedir({ accion: 'archivar_local', local_id: localId, ...p })

/** La última foto de la configuración que subió otra PC de la licencia (38b). */
export const leerConfigDe = (id: number) =>
  pedir<{ datos: import('./configuracion/copiar').FotoConfig; version_app: string | null; actualizado_en: string }>({ accion: 'leer_config', id })

/** Paso de la activación: el local de esta PC (uno existente o uno nuevo) y su nombre. */
export function elegirLocalDeEstaPC(datos: { localId: string } | { nuevo: { nombre: string; direccion: string; direccion_mp?: DireccionMP } }, alias: string) {
  return pedir({ accion: 'este_equipo', alias, ...('localId' in datos ? { local_id: datos.localId } : { local: datos.nuevo }) })
}

// ── Presencia ────────────────────────────────────────────────────────────────

const LATIDO_MS = 60_000
const ESPERA_MS = 5000

/** Ventas de hoy en esta PC (solo cuántas y el total). */
async function ventasDeHoy(): Promise<{ n: number; total: number }> {
  const d = new Date()
  const desde = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString()
  const db = await getDb()
  const f = await db.select<{ n: number; t: number | null }[]>(`SELECT COUNT(*) AS n, SUM(total_final) AS t FROM ventas_pos WHERE fecha >= ? AND ${deMiCaja()}`, [desde])
  return { n: f[0]?.n ?? 0, total: f[0]?.t ?? 0 }
}

let version = ''
let sesionDesde: { dni: string; desde: string } | null = null
let enviando = false

/** Un latido. Nunca lanza ni frena la caja: sin internet, se prueba en el siguiente. */
export async function enviarPresencia(saliendo = false): Promise<void> {
  if (!esMultilocal() || (enviando && !saliendo)) return
  enviando = true
  try {
    const { usuario, bloqueado } = useAuthGlobalStore.getState()
    const activo = usuario && !bloqueado ? usuario : null
    if (activo && sesionDesde?.dni !== activo.dni) sesionDesde = { dni: activo.dni, desde: new Date().toISOString() }
    if (!activo) sesionDesde = null
    if (!version) version = await getVersion().catch(() => '')
    const ventas = await ventasDeHoy().catch(() => ({ n: 0, total: 0 }))
    const r = await llamarConLicencia('presencia', {
      usuario: activo?.nombre ?? '', rol: activo ? (activo.esAdminGeneral ? 'Dueño' : activo.rol) : '',
      sesion_desde: sesionDesde?.desde ?? null, ventas_hoy: ventas.n, total_hoy_centavos: ventas.total,
      version_app: version, saliendo,
    }, { esperaMs: ESPERA_MS, keepalive: saliendo })
    if (!r.ok && r.error === 'desvinculado') await marcarDesvinculada()
  } catch (e) {
    console.error('presencia', e)
  } finally {
    enviando = false
  }
}

/**
 * Montado una vez (con la licencia activa): latido cada 60 s, uno al entrar o salir un usuario
 * y al bloquear, y uno al cerrar Velora. Solo con licencia multi-local.
 */
export function usePresencia(activa: boolean): void {
  const usuario = useAuthGlobalStore(s => s.usuario?.dni ?? null)
  const bloqueado = useAuthGlobalStore(s => s.bloqueado)
  const primero = useRef(true)
  useEffect(() => {
    if (!activa || !esMultilocal()) return
    void enviarPresencia()
    const t = setInterval(() => void enviarPresencia(), LATIDO_MS)
    // Al cerrar Velora: best-effort, sin frenar el cierre (keepalive, sin esperar respuesta). Si no
    // llega, la PC igual pasa a "sin conexión" a los 2 minutos.
    let cred: { token: string; id_equipo: string } | null = null
    void credencialesLicencia().then(c => { cred = c })
    const alCerrar = () => {
      if (!cred) return
      try {
        void fetch(`${URL_FUNCIONES}/presencia`, {
          method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ ...cred, usuario: '', saliendo: true, version_app: version }),
        }).catch(() => {})
      } catch { /* cerrando */ }
    }
    window.addEventListener('pagehide', alCerrar)
    window.addEventListener('beforeunload', alCerrar)
    return () => { clearInterval(t); window.removeEventListener('pagehide', alCerrar); window.removeEventListener('beforeunload', alCerrar) }
  }, [activa])
  useEffect(() => {
    if (primero.current) { primero.current = false; return }
    if (activa) void enviarPresencia()
  }, [usuario, bloqueado, activa])
}
