import { getDb } from '../../db'
import { LOCAL_ORIGEN } from '../miCaja'
import { anotarEnFicha, responsableActual } from './index'
import { DEF } from './plantillas'
import type { Mensaje } from './mensajes'

// Registro de los avisos (39): cada uno que se abrió en WhatsApp ('enviado') o que se sacó de la
// bandeja ('descartado') queda en avisos_whatsapp. Lo enviado a un cliente también queda en sus
// comunicaciones ("WhatsApp · OT lista para retirar"), que se ven en su ficha.

type QueAviso = Pick<Mensaje, 'tipo' | 'refId' | 'periodo' | 'clienteId' | 'proveedorId'>

const oyentes = new Set<() => void>()
/** Para que la bandeja y el contador de Inicio se actualicen después de cada registro. */
export function alRegistrar(f: () => void): () => void { oyentes.add(f); return () => { oyentes.delete(f) } }

/** `sinWhatsApp`: "Ya lo avisé" (se le avisó por otro lado): queda como enviado, sin el texto. */
export async function registrarAviso(m: QueAviso, estado: 'enviado' | 'descartado', texto: string | null, sinWhatsApp = false): Promise<void> {
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute(
    `INSERT INTO avisos_whatsapp (tipo, ref_id, periodo, cliente_id, proveedor_id, estado, texto, local_aviso, responsable, fecha)
     VALUES (?, ?, ?, ?, ?, ?, ?, ${LOCAL_ORIGEN}, ?, ?)`,
    [m.tipo, m.refId, m.periodo, m.clienteId, m.proveedorId, estado, estado === 'enviado' && !sinWhatsApp ? texto : null, responsableActual(), ahora])
  if (estado === 'enviado') await anotarEnFicha(m.clienteId, DEF[m.tipo].resumen, sinWhatsApp ? 'Avisado por otro medio' : 'WhatsApp')
  for (const f of oyentes) { try { f() } catch { /* nada */ } }
}

/** Cuándo se mandó por última vez ese aviso (null si nunca). */
export async function ultimoEnvio(tipo: Mensaje['tipo'], refId: number): Promise<string | null> {
  const db = await getDb()
  const f = await db.select<{ fecha: string | null }[]>(
    `SELECT MAX(fecha) AS fecha FROM avisos_whatsapp WHERE tipo = ? AND ref_id = ? AND estado = 'enviado'`, [tipo, refId])
  return f[0]?.fecha ?? null
}
