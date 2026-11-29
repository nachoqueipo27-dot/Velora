// Multi-local (desde 3.6.0): verificación de la PC que llama a presencia y dispositivos.
// Token de licencia firmado (Ed25519) + id_equipo igual al del token + licencia activa + PC
// todavía vinculada. No pide el soporte al día (la presencia y los dispositivos son de la licencia).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { normalizarEquipo, responder } from './licencias.ts'

// La misma clave pública que la app usa para verificar los tokens.
const CLAVE_PUBLICA_HEX = '20a90e4fd87dc10dbc80283a7c75ef54f7b9dd48bc896423aa08252f6fb993f4'

const hexABytes = (h: string) => Uint8Array.from(h.match(/../g)!.map(b => parseInt(b, 16)))
function b64urlABytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0))
}
let clavePublica: Promise<CryptoKey> | null = null
const publica = () => (clavePublica ??= crypto.subtle.importKey('raw', hexABytes(CLAVE_PUBLICA_HEX), { name: 'Ed25519' }, false, ['verify']))

export type ErrorEquipo = 'licencia_invalida' | 'desvinculado' | 'no_multilocal' | 'datos_invalidos' | 'no_encontrado' | 'local_con_equipos' | 'es_esta_pc'

const ESTADO: Record<ErrorEquipo, number> = {
  licencia_invalida: 401, desvinculado: 403, no_multilocal: 409, datos_invalidos: 400, no_encontrado: 404, local_con_equipos: 409, es_esta_pc: 409,
}

export const errorEquipo = (error: ErrorEquipo, extra: Record<string, unknown> = {}) =>
  responder({ ok: false, error, ...extra }, ESTADO[error])

export interface Equipo {
  licenciaId: number
  idEquipo: string
  dispositivoId: number
  multilocal: boolean
  maxEquipos: number
  claveFinal: string
}

export async function verificarEquipo(db: SupabaseClient, cuerpo: Record<string, unknown> | null): Promise<Equipo | Response> {
  const idEquipo = normalizarEquipo(cuerpo?.id_equipo)
  const token = typeof cuerpo?.token === 'string' ? cuerpo.token : ''
  const [tramo, firma, sobra] = token.split('.')
  if (!idEquipo || !tramo || !firma || sobra !== undefined) return errorEquipo('licencia_invalida')
  let contenido: { v?: number; licencia_id?: number; id_equipo?: string; tipo?: string }
  try {
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, await publica(), b64urlABytes(firma), new TextEncoder().encode(tramo))
    if (!ok) return errorEquipo('licencia_invalida')
    contenido = JSON.parse(new TextDecoder().decode(b64urlABytes(tramo)))
  } catch { return errorEquipo('licencia_invalida') }
  // `tipo` lo llevan los tokens de desbloqueo: no sirven acá.
  if (contenido.v !== 1 || contenido.tipo || contenido.id_equipo !== idEquipo || typeof contenido.licencia_id !== 'number') return errorEquipo('licencia_invalida')

  const { data: lic, error } = await db.from('licencias').select('id, clave, estado, tipo, max_equipos').eq('id', contenido.licencia_id).maybeSingle()
  if (error) throw error
  if (!lic || lic.estado !== 'activa') return errorEquipo('licencia_invalida')
  const { data: disp, error: e2 } = await db.from('dispositivos').select('id').eq('licencia_id', lic.id).eq('id_equipo', idEquipo)
    .is('desvinculado_en', null).limit(1).maybeSingle()
  if (e2) throw e2
  if (!disp) return errorEquipo('desvinculado')
  return {
    licenciaId: lic.id, idEquipo, dispositivoId: disp.id, multilocal: lic.tipo === 'multilocal',
    maxEquipos: lic.max_equipos ?? 1, claveFinal: String(lic.clave).slice(-4),
  }
}
