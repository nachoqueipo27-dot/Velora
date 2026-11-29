// Número de caja de cada PC de una licencia multi-local (desde 3.8.0): 1 a 9, único entre las PCs
// vinculadas (índice dispositivos_nro_caja). Se asigna el primero libre al elegir el local (y en el
// primer sync de las PCs que ya tenían local); se libera al desvincular.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const MAX_NRO_CAJA = 9

/** Devuelve el número de la PC (asignándole el primero libre si no tenía). null si no hay lugar. */
export async function asegurarNroCaja(db: SupabaseClient, licenciaId: number, dispositivoId: number): Promise<number | null> {
  for (let intento = 0; intento < 3; intento++) {
    const { data, error } = await db.from('dispositivos').select('id, nro_caja').eq('licencia_id', licenciaId).is('desvinculado_en', null)
    if (error) throw error
    const yo = (data ?? []).find(d => d.id === dispositivoId)
    if (!yo) return null
    if (yo.nro_caja) return yo.nro_caja
    const usados = new Set((data ?? []).filter(d => d.id !== dispositivoId && d.nro_caja).map(d => d.nro_caja))
    let libre: number | null = null
    for (let n = 1; n <= MAX_NRO_CAJA; n++) if (!usados.has(n)) { libre = n; break }
    if (libre === null) return null
    const { error: e2 } = await db.from('dispositivos').update({ nro_caja: libre }).eq('id', dispositivoId).is('nro_caja', null)
    if (!e2) return libre
    if (e2.code !== '23505') throw e2 // otra PC tomó ese número a la vez: se vuelve a intentar
  }
  return null
}

/** Cambia el número de una PC; si otra lo tenía, intercambian. */
export async function cambiarNroCaja(db: SupabaseClient, licenciaId: number, dispositivoId: number, nuevo: number): Promise<void> {
  const { data, error } = await db.from('dispositivos').select('id, nro_caja').eq('licencia_id', licenciaId).is('desvinculado_en', null)
  if (error) throw error
  const yo = (data ?? []).find(d => d.id === dispositivoId)
  if (!yo || yo.nro_caja === nuevo) return
  const otro = (data ?? []).find(d => d.id !== dispositivoId && d.nro_caja === nuevo)
  const paso = async (id: number, nro: number | null) => {
    const { error: e } = await db.from('dispositivos').update({ nro_caja: nro }).eq('id', id)
    if (e) throw e
  }
  await paso(dispositivoId, null)
  if (otro) await paso(otro.id, yo.nro_caja ?? null)
  await paso(dispositivoId, nuevo)
}
