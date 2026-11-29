import { invoke } from '@tauri-apps/api/core'
import { getVersion } from '@tauri-apps/api/app'
import { getDb } from '../../db'
import { esDueno } from '../../db/master'
import { verificarPin } from '../../db/pin'
import { esMultilocal, llamarConLicencia } from '../licencia'
import { leerInfoCajas } from '../miCaja'
import { listarImpresoras } from '../ticket/impresora'
import { usePantallaStore } from '../pantalla/monitores'
import { useNegocioStore } from '../../store/negocioStore'
import { useConfigStore } from '../../store/configStore'
import { useTicketStore } from '../ticket/config'
import { useEscaneoStore } from '../../store/escaneoStore'
import { useEtiquetasStore } from '../../store/etiquetasStore'
import { useSeguridadStore } from '../seguridad'
import { useCodigosStore } from '../codigosCompartidos'
import { useMPStore } from '../mercadopago'
import { useConfigAvisosStore } from '../whatsapp/plantillas'
import { fotoParaPublicar, leerFoto, marcarPublicada, type ContextoPC, type MonitorFoto } from './copiar'

// Copiar la configuración de otra PC (38b), dentro de la app: lo que sabe de esta PC, la foto que
// sube cada PC (solo con multi-local) y recargar los stores después de copiar o deshacer.

/** Los monitores de esta PC (los que ya leyó la pantalla externa; si no, los lee). */
async function monitoresDeEstaPC(): Promise<MonitorFoto[]> {
  let lista = usePantallaStore.getState().monitores
  if (!lista.length) { try { await usePantallaStore.getState().refrescar() } catch { /* sin monitores */ } lista = usePantallaStore.getState().monitores }
  return lista.map(m => ({ clave: m.clave, nombre: m.nombre, x: m.x, y: m.y, ancho: m.ancho, alto: m.alto, principal: m.principal }))
}

/** Los parlantes que informaron las pantallas de esta PC (38c); null si ninguna lo hizo todavía. */
function salidasDeEstaPC(): string[] | null {
  const estados = Object.values(usePantallaStore.getState().audio).filter(e => e.conNombres)
  return estados.length ? [...new Set(estados.flatMap(e => e.salidas.map(x => x.nombre)))] : null
}

export async function contextoDeEstaPC(): Promise<ContextoPC> {
  const info = await leerInfoCajas()
  return {
    localId: info.localId,
    locales: info.locales,
    impresoras: await listarImpresoras().catch(() => []),
    monitores: await monitoresDeEstaPC(),
    existeCarpeta: ruta => invoke<boolean>('existe_carpeta', { ruta }).catch(() => false),
    salidasAudio: salidasDeEstaPC(),
  }
}

/** El DNI y PIN son del dueño (para aplicar la copia; el diálogo ya lo pidió). */
export async function esPinDelDueno(dni: string, pin: string): Promise<boolean> {
  if (!(await esDueno(dni))) return false
  return (await verificarPin(dni, pin)).ok
}

// ── Publicar ─────────────────────────────────────────────────────────────────

const CADA_MS = 60_000
let ultimo = 0
let publicando = false

/**
 * Sube la foto de la configuración de esta PC si cambió algo (o pasó un día). Solo multi-local.
 * Lo llama el ciclo de sincronización: a lo sumo un chequeo por minuto. Nunca lanza.
 */
export async function publicarConfig(forzar = false): Promise<void> {
  if (!esMultilocal() || publicando || (!forzar && Date.now() - ultimo < CADA_MS)) return
  publicando = true
  ultimo = Date.now()
  try {
    const db = await getDb()
    const info = await leerInfoCajas()
    const foto = await leerFoto(db, { version: await getVersion().catch(() => ''), localId: info.localId, monitores: await monitoresDeEstaPC() })
    const subir = await fotoParaPublicar(db, foto, forzar)
    if (!subir) return
    const r = await llamarConLicencia('dispositivos', { accion: 'subir_config', datos: subir.foto, version_app: subir.foto.version }, { esperaMs: 20_000 })
    if (r.ok) await marcarPublicada(db, subir.huella)
  } catch (e) {
    console.error('config: publicar', e)
  } finally {
    publicando = false
  }
}

// ── Recargar ─────────────────────────────────────────────────────────────────

/** Después de copiar o deshacer: los stores leen la configuración nueva (sin reiniciar). */
export async function recargarConfiguracion(): Promise<void> {
  const cargas: [string, () => Promise<unknown>][] = [
    ['negocio', () => useNegocioStore.getState().cargar()],
    ['config', () => useConfigStore.getState().cargarTodo()],
    ['ticket', () => useTicketStore.getState().cargar()],
    ['escaneo', () => useEscaneoStore.getState().cargar()],
    ['etiquetas', () => useEtiquetasStore.getState().cargar()],
    ['pantalla', async () => { await usePantallaStore.getState().cargar(); await usePantallaStore.getState().refrescar() }],
    ['seguridad', () => useSeguridadStore.getState().cargar()],
    ['codigos', () => useCodigosStore.getState().cargar()],
    ['mercadopago', () => useMPStore.getState().cargar()],
    ['avisos', () => useConfigAvisosStore.getState().cargar()],
  ]
  for (const [n, f] of cargas) { try { await f() } catch (e) { console.error('config: recargar', n, e) } }
  void publicarConfig(true)
}
