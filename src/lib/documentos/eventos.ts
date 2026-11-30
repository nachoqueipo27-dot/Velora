import { getDb } from '../../db'
import { useSessionStore } from '../../store/sessionStore'
import { sincronizarPronto } from '../../sync/motor'

// Historial de cada documento (42b, tabla documentos_eventos): emitido, impreso, reimpreso, enviado
// por WhatsApp o guardado en PDF. Se anota desde donde se imprime, se manda o se guarda cada
// documento (ticket, factura, presupuesto, OT, remito, recibo, consentimiento y sueltos) y viaja a
// las otras PCs (multi-local). Nunca frena lo que se estaba haciendo.

export type TipoDoc = 'factura' | 'presupuesto' | 'ot' | 'remito' | 'recibo' | 'consentimiento' | 'ticket' | 'suelto'
export type EventoDoc = 'emitido' | 'impreso' | 'reimpreso' | 'enviado_whatsapp' | 'guardado_pdf'

export const TEXTO_EVENTO: Record<EventoDoc, string> = {
  emitido: 'Emitido', impreso: 'Impreso', reimpreso: 'Reimpreso', enviado_whatsapp: 'Enviado por WhatsApp', guardado_pdf: 'Guardado como PDF',
}

export async function registrarEventoDoc(tipo: TipoDoc, documentoId: number | null | undefined, evento: EventoDoc, detalle?: string | null): Promise<void> {
  if (!documentoId || !Number.isInteger(documentoId)) return
  try {
    const db = await getDb()
    await db.execute('INSERT INTO documentos_eventos (tipo, documento_id, evento, detalle, usuario, fecha) VALUES (?, ?, ?, ?, ?, ?)',
      [tipo, documentoId, evento, detalle?.slice(0, 200) ?? null, useSessionStore.getState().usuario?.nombre ?? null, new Date().toISOString()])
    sincronizarPronto()
  } catch (e) { console.error('documentos: evento', e) }
}

export interface EventoHistorial { id: number; evento: EventoDoc; detalle: string | null; usuario: string | null; fecha: string; localId: string | null; caja: string | null }

export async function historialDoc(tipo: TipoDoc, documentoId: number): Promise<EventoHistorial[]> {
  const db = await getDb()
  const f = await db.select<any[]>('SELECT * FROM documentos_eventos WHERE tipo = ? AND documento_id = ? ORDER BY fecha, id', [tipo, documentoId])
  return f.map(r => ({ id: r.id, evento: r.evento, detalle: r.detalle ?? null, usuario: r.usuario ?? null, fecha: r.fecha, localId: r.local_id ?? null, caja: r.dispositivo_uid ?? null }))
}
