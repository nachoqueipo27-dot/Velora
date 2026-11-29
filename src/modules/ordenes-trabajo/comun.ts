import { conCaja } from '../../lib/numeracion'
import { getDb } from '../../db'
import { ESTADOS_OT, type EstadoOT } from '../../types/ordenesTrabajo'

// Piezas compartidas de Órdenes de trabajo (OT.dc.html).

export const numeroOT = (n: number) => `#${conCaja(n, 4)}` // "#2-0015" con multi-local
export const etiquetaEstadoOT = (e: EstadoOT) => ESTADOS_OT.find(x => x.value === e)?.label ?? e

/** "Marta Giménez" → "MG" (el círculo del técnico en las tarjetas). */
export const iniciales = (nombre: string | null) =>
  (nombre ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('') || '—'

export interface PasoEstadoOT { fecha: string; estado: EstadoOT | null; texto: string; usuario: string }

/**
 * Historial de estados de una OT, sacado del historial de actividad (cada cambio de estado ya
 * se registra ahí con el estado anterior y el nuevo). El primero es la creación.
 */
export async function historialEstadosOT(otId: number, creada: { fecha: string; por: string }): Promise<PasoEstadoOT[]> {
  const db = await getDb()
  const filas = await db.select<{ accion: string; campo_nuevo: string | null; detalle: string | null; usuario: string; fecha: string }[]>(
    `SELECT accion, campo_nuevo, detalle, usuario, fecha FROM historial_actividad
      WHERE entidad_tipo = 'ot' AND entidad_id = ? ORDER BY fecha, id`, [otId])
  const pasos: PasoEstadoOT[] = [{ fecha: creada.fecha, estado: 'recepcion', texto: 'Creada', usuario: creada.por }]
  for (const f of filas) {
    if (f.accion === 'Creó una OT') continue
    let estado: EstadoOT | null = null
    try { estado = (JSON.parse(f.campo_nuevo ?? '{}') as { estado?: EstadoOT }).estado ?? null } catch { /* sin estado */ }
    if (f.accion === 'Canceló una OT') estado = 'cancelado'
    if (!estado) continue
    const motivo = f.accion === 'Canceló una OT' && f.detalle?.includes(' · ') ? ` · ${f.detalle.split(' · ').slice(1).join(' · ')}` : ''
    pasos.push({ fecha: f.fecha, estado, texto: `${etiquetaEstadoOT(estado)}${motivo}`, usuario: f.usuario })
  }
  return pasos
}

const DIA_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

/** Días de hoy a la fecha 'YYYY-MM-DD' (negativo = ya pasó), en fechas locales. */
export function diasHasta(fecha: string): number {
  const [y, m, d] = fecha.split('-').map(Number)
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  return Math.round((new Date(y, m - 1, d).getTime() - hoy.getTime()) / 86400000)
}

/**
 * "Entrega: jue 28/11" de una OT con entrega comprometida (null si no tiene). En ámbar si es
 * hoy o mañana; en error si ya pasó y no se entregó.
 */
export function entregaDe(o: { fechaEntrega: string | null; estado: string }): { texto: string; tono: 'normal' | 'alerta' | 'error' } | null {
  if (!o.fechaEntrega) return null
  const [y, m, d] = o.fechaEntrega.split('-').map(Number)
  const f = new Date(y, m - 1, d)
  const texto = `Entrega: ${DIA_CORTO[f.getDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`
  if (o.estado === 'entregado' || o.estado === 'cancelado') return { texto, tono: 'normal' }
  const dias = diasHasta(o.fechaEntrega)
  return { texto, tono: dias < 0 ? 'error' : dias <= 1 ? 'alerta' : 'normal' }
}

export const COLOR_TONO = { normal: 'text-texto-2', alerta: 'text-alerta', error: 'text-error' } as const
