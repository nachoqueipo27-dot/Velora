import { useEffect } from 'react'
import { create } from 'zustand'
import { getDb } from '../db'
import { ESTA_PC } from '../sync/esquema'
import { useSyncStore } from '../sync/motor'
import { MI_LOCAL } from './miCaja'
import { EVENTO_REFRESCAR } from './refrescar'
import { useNavigationStore } from '../store/navigationStore'
import { useOTStore } from '../store/otStore'
import { useRecepcionStore } from '../store/recepcionStore'

// Números rojos del menú (42d): lo que está esperando algo.
//  - Recepción: recepciones abiertas (se empezaron a controlar y no se confirmaron) de este local.
//  - Órdenes de trabajo: las finalizadas, listas para entregar (las de este local o sin local).
// Se vuelven a contar con cada cambio de las OT o de las recepciones, al cambiar de pantalla, con
// cada ciclo de sincronización, con F5 y cada pocos segundos (un cambio en otra PC aparece solo).

export interface AvisosMenu { recepcion: number; ot: number }

export async function contarAvisosMenu(): Promise<AvisosMenu> {
  const db = await getDb()
  const n = async (sql: string) => Number((await db.select<{ n: number }[]>(sql))[0]?.n ?? 0)
  const miLocal = `COALESCE(${MI_LOCAL}, '${ESTA_PC}')`
  const [recepcion, ot] = await Promise.all([
    n(`SELECT COUNT(*) AS n FROM recepciones WHERE estado = 'abierta' AND COALESCE(local_id, '${ESTA_PC}') = ${miLocal}`),
    n(`SELECT COUNT(*) AS n FROM ordenes_trabajo WHERE estado = 'finalizado' AND (local_origen IS NULL OR local_origen = ${miLocal})`),
  ])
  return { recepcion, ot }
}

export const useAvisosMenu = create<AvisosMenu>(() => ({ recepcion: 0, ot: 0 }))

const CADA_MS = 15000

/** Mantiene los números al día mientras el menú está montado (y `activo`). */
export function useCargarAvisosMenu(activo: boolean): void {
  const modulo = useNavigationStore(s => s.activeModule)
  const ultimaSync = useSyncStore(s => s.ultimaSync)
  useEffect(() => {
    if (!activo) return
    let vivo = true
    const leer = () => { void contarAvisosMenu().then(a => { if (vivo) useAvisosMenu.setState(a) }).catch(e => console.error('avisos del menú', e)) }
    let espera: ReturnType<typeof setTimeout> | null = null
    const pronto = () => { if (espera) clearTimeout(espera); espera = setTimeout(leer, 300) }
    leer()
    const t = setInterval(leer, CADA_MS)
    window.addEventListener(EVENTO_REFRESCAR, leer)
    const sinOT = useOTStore.subscribe(pronto)
    const sinRecepcion = useRecepcionStore.subscribe(pronto)
    return () => {
      vivo = false; clearInterval(t); if (espera) clearTimeout(espera)
      window.removeEventListener(EVENTO_REFRESCAR, leer); sinOT(); sinRecepcion()
    }
  }, [activo, modulo, ultimaSync])
}
