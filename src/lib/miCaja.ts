import { getDb } from '../db'
import { ESTA_PC } from '../sync/esquema'

// Multi-local (desde 3.8.0): cada fila de alcance 'dispositivo' (ventas, cobros, gastos, aperturas,
// cierres, fichajes, movimientos de stock…) guarda de qué caja (dispositivo_uid) y de qué local
// (local_id) es. "Mi caja" son las de esta PC y "mi local" las del local de esta PC.
// Con licencia de 1 PC todas dicen 'local', igual que _sync_estado: los filtros no cambian nada.

/** dispositivo_uid de esta PC (subconsulta SQL). */
export const MI_CAJA = '(SELECT dispositivo_uid FROM _sync_estado WHERE id = 1)'
/** local_id de esta PC (subconsulta SQL). */
export const MI_LOCAL = '(SELECT local_id FROM _sync_estado WHERE id = 1)'

/**
 * Para las filas de la licencia que recuerdan dónde se cargaron (39: OT, presupuestos y citas, por
 * los avisos de cada local): el local de esta PC, o NULL con 1 PC (subconsulta SQL).
 */
export const LOCAL_ORIGEN = `(SELECT NULLIF(local_id, '${ESTA_PC}') FROM _sync_estado WHERE id = 1)`

/** Condición SQL "es de esta caja" (alias opcional de la tabla). */
export const deMiCaja = (alias = '') => `${alias ? `${alias}.` : ''}dispositivo_uid = ${MI_CAJA}`

export interface CajaDeLicencia { equipo: string; nroCaja: number | null; localId: string | null; nombre: string | null }
export interface LocalDeLicencia { id: string; nombre: string; direccion: string | null }

export interface InfoCajas {
  /** dispositivo_uid de esta PC ('local' con 1 PC). */
  yo: string
  localId: string
  /** Número de caja de esta PC (1 a 4), solo con multi-local. */
  nroCaja: number | null
  cajas: CajaDeLicencia[]
  locales: LocalDeLicencia[]
  /** El stock ya sale de los movimientos de cada local (multi-local, después del stock inicial). */
  stockPorLocal: boolean
}

const parsear = <T,>(s: string | null): T[] => { try { const v = s ? JSON.parse(s) : []; return Array.isArray(v) ? v : [] } catch { return [] } }

/** Lo que esta PC sabe de las cajas y los locales de la licencia (lo trae la sincronización). */
export async function leerInfoCajas(): Promise<InfoCajas> {
  const db = await getDb()
  const f = (await db.select<{ dispositivo_uid: string; local_id: string; nro_caja: number | null; cajas: string | null; locales: string | null; stock_inicial: number }[]>(
    'SELECT dispositivo_uid, local_id, nro_caja, cajas, locales, stock_inicial FROM _sync_estado WHERE id = 1'))[0]
  return {
    yo: f?.dispositivo_uid ?? ESTA_PC,
    localId: f?.local_id ?? ESTA_PC,
    nroCaja: f?.nro_caja ?? null,
    cajas: parsear<{ equipo: string; nro_caja: number | null; local_id: string | null; nombre: string | null }>(f?.cajas ?? null)
      .map(c => ({ equipo: c.equipo, nroCaja: c.nro_caja ?? null, localId: c.local_id ?? null, nombre: c.nombre ?? null })),
    locales: parsear<LocalDeLicencia>(f?.locales ?? null),
    stockPorLocal: f?.stock_inicial === 1,
  }
}

export const nombreLocal = (info: InfoCajas, localId: string | null | undefined) =>
  info.locales.find(l => l.id === localId)?.nombre ?? null

/**
 * "Caja 2 · Local Norte" para una fila de otra caja (null si es de esta caja o con 1 PC).
 * `caja`: el número guardado en la fila (ventas), si lo tiene.
 */
export function etiquetaDeOtraCaja(info: InfoCajas, fila: { dispositivoUid: string | null; localId: string | null; caja?: number | null }): string | null {
  if (!fila.dispositivoUid || fila.dispositivoUid === info.yo || fila.dispositivoUid === ESTA_PC) return null
  const c = info.cajas.find(x => x.equipo === fila.dispositivoUid)
  const nro = fila.caja ?? c?.nroCaja ?? null
  const local = nombreLocal(info, fila.localId ?? c?.localId)
  return [nro ? `Caja ${nro}` : 'Otra caja', local].filter(Boolean).join(' · ')
}
