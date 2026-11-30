import { exists, readDir, remove, stat } from '@tauri-apps/plugin-fs'
import { appDataDir, join } from '@tauri-apps/api/path'
import type Database from '@tauri-apps/plugin-sql'

// Retención de backups: cada backup copia también adjuntos/, así que no pueden acumularse.
//  - Automáticos: se conservan los últimos 5.
//  - Previos a una actualización: los últimos 3 (cada uno son las dos bases + sus adjuntos), los del
//    arranque con versión nueva y los que se hacen justo antes de instalar (41).
//  - Manuales y previos a restaurar: nunca se borran solos.
// Solo se borra lo que está dentro de <datos de la app>/backups (nunca una carpeta elegida a mano).
// No importa ../db (lo usa también el respaldo previo a la actualización, antes de abrir la base).

export const CONSERVAR = { automatico: 5, pre_actualizacion: 3, antes_de_actualizar: 3 } as const

const normal = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

async function carpetaBackups(): Promise<string> {
  return join(await appDataDir(), 'backups')
}

/** Lo que ocupa en disco un respaldo previo a actualizar: …_velora.db / …_velora_master.db (+ -wal, -shm) y …_adjuntos. */
function archivosPreActualizacion(ruta: string): string[] {
  const prefijo = ruta.replace(/_velora(_master)?\.db$/i, '')
  const bases = [`${prefijo}_velora.db`, `${prefijo}_velora_master.db`]
  return [...bases.flatMap(b => [b, `${b}-wal`, `${b}-shm`]), `${prefijo}_adjuntos`]
}

async function borrar(ruta: string, dentroDe: string): Promise<void> {
  if (!normal(ruta).startsWith(normal(dentroDe) + '/')) return // fuera de backups/: no se toca
  if (!(await exists(ruta))) return
  const info = await stat(ruta)
  await remove(ruta, info.isDirectory ? { recursive: true } : undefined)
}

/**
 * Borra los backups automáticos y previos a actualización que sobran (archivos y filas de
 * `backups`). Un fallo no corta nada: se reintenta la próxima vez.
 */
export async function aplicarRetencion(db: Database): Promise<void> {
  try {
    const dentroDe = await carpetaBackups()
    for (const [tipo, conservar] of Object.entries(CONSERVAR)) {
      const filas = await db.select<{ id: number; ruta: string }[]>(
        'SELECT id, ruta FROM backups WHERE tipo = ? ORDER BY creado_en DESC, id DESC', [tipo])
      // Un respaldo previo a actualizar tiene una fila por base: se agrupan por su prefijo.
      const grupos = new Map<string, { ids: number[]; rutas: string[] }>()
      for (const f of filas) {
        const clave = tipo === 'pre_actualizacion' ? f.ruta.replace(/_velora(_master)?\.db$/i, '') : f.ruta
        const g = grupos.get(clave) ?? { ids: [], rutas: [] }
        g.ids.push(f.id); g.rutas.push(f.ruta)
        grupos.set(clave, g)
      }
      for (const g of [...grupos.values()].slice(conservar)) {
        try {
          const archivos = tipo === 'pre_actualizacion' ? [...new Set(g.rutas.flatMap(archivosPreActualizacion))] : g.rutas
          for (const a of archivos) await borrar(a, dentroDe)
          await db.execute(`DELETE FROM backups WHERE id IN (${g.ids.map(() => '?').join(', ')})`, g.ids)
        } catch (e) {
          console.error('retención de backups', g.rutas, e)
        }
      }
    }
  } catch (e) {
    console.error('retención de backups', e)
  }
}

async function tamano(ruta: string): Promise<number> {
  const info = await stat(ruta)
  if (!info.isDirectory) return info.size
  let total = 0
  for (const e of await readDir(ruta)) total += await tamano(await join(ruta, e.name))
  return total
}

/** Bytes que ocupan los backups de <datos de la app>/backups (automáticos, previos a actualizar y a restaurar). */
export async function espacioDeBackups(): Promise<number> {
  const carpeta = await carpetaBackups()
  if (!(await exists(carpeta))) return 0
  return tamano(carpeta)
}
