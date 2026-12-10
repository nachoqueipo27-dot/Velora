// Reservas online (reservas.velorasistema.com.ar): cálculo de horarios libres, seña y link "Mi turno".
// Hora de Argentina fija (UTC-3, sin horario de verano). La PC publica las jornadas ya calculadas
// (horario - descansos - ausencias - bloqueos - feriados) y los horarios ocupados por sus turnos;
// acá se restan además los turnos pedidos por internet que siguen activos.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { aMonto, cuentaConToken, mpFetch } from './mp.ts'

export const SITIO_RESERVAS = 'https://reservas.velorasistema.com.ar'
const OFFSET = '-03:00'
const MS_MIN = 60_000

export interface Config {
  anticipacion_dias: number; minimo_horas: number; cancelar_horas: number
  devolver_auto: boolean; minutos_pago: number; cualquiera: boolean; franja_min: number
}

export function config(c: unknown): Config {
  const x = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
  const n = (v: unknown, def: number, min: number, max: number) => {
    const k = Number(v)
    return Number.isFinite(k) ? Math.min(max, Math.max(min, Math.round(k))) : def
  }
  return {
    anticipacion_dias: n(x.anticipacion_dias, 30, 1, 90),
    minimo_horas: n(x.minimo_horas, 2, 0, 72),
    cancelar_horas: n(x.cancelar_horas, 24, 0, 168),
    devolver_auto: x.devolver_auto !== false,
    minutos_pago: n(x.minutos_pago, 15, 10, 60),
    cualquiera: x.cualquiera !== false,
    franja_min: [5, 10, 15, 20, 30, 60].includes(Number(x.franja_min)) ? Number(x.franja_min) : 15,
  }
}

// ── Fechas (Argentina) ──────────────────────────────────────────────────────
export const FECHA = /^\d{4}-\d{2}-\d{2}$/
const dos = (n: number) => String(n).padStart(2, '0')
export const instante = (fecha: string, min: number) =>
  new Date(`${fecha}T${dos(Math.floor(min / 60))}:${dos(min % 60)}:00${OFFSET}`)
/** 'YYYY-MM-DD' en Argentina de un instante. */
export const fechaAR = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10)
export const minutoAR = (d: Date) => { const x = new Date(d.getTime() - 3 * 3_600_000); return x.getUTCHours() * 60 + x.getUTCMinutes() }
export const sumarDias = (fecha: string, n: number) => fechaAR(new Date(instante(fecha, 12 * 60).getTime() + n * 86_400_000))
export const horaTexto = (min: number) => `${dos(Math.floor(min / 60))}:${dos(min % 60)}`

// ── Seña ────────────────────────────────────────────────────────────────────
export interface Servicio {
  uid: string; nombre: string; categoria: string | null; descripcion: string | null; duracion_min: number
  preparacion_min: number; precio: number; sena_tipo: string; sena_valor: number; popular: boolean; orden: number
}
export function senaDe(s: Servicio): number {
  const precio = Number(s.precio) || 0
  if (s.sena_tipo === 'total') return precio
  if (s.sena_tipo === 'pct') return Math.round((precio * Math.min(100, Number(s.sena_valor) || 0)) / 100)
  if (s.sena_tipo === 'fijo') return Math.min(precio || Infinity, Math.round(Number(s.sena_valor) || 0))
  return 0
}

// ── Token del link "Mi turno" ───────────────────────────────────────────────
export function nuevoToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function hashToken(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('velora-turno:' + t)))
  return Array.from(h, x => x.toString(16).padStart(2, '0')).join('')
}

// ── Horarios libres ─────────────────────────────────────────────────────────
export interface Profesional { uid: string; nombre: string; rol: string | null; foto_url: string | null; orden: number; servicios: string[] }
interface Datos {
  jornadas: { profesional_uid: string; fecha: string; desde_min: number; hasta_min: number }[]
  ocupado: { profesional_uid: string; inicio: number; fin: number }[]
}
export interface Hueco { fecha: string; min: number; hora: string; inicio: string; profesional_uid: string }

/** Jornadas, ocupados de la PC y reservas activas de un rango de fechas (una lectura por tabla). */
export async function cargarDatos(db: SupabaseClient, localId: string, pros: string[], desde: string, hasta: string, excluir?: string): Promise<Datos> {
  const t0 = instante(desde, 0).toISOString(), t1 = instante(sumarDias(hasta, 1), 0).toISOString()
  const ahora = new Date().toISOString()
  const [j, o, r] = await Promise.all([
    db.from('reservas_jornadas').select('profesional_uid, fecha, desde_min, hasta_min').eq('local_id', localId)
      .in('profesional_uid', pros).gte('fecha', desde).lte('fecha', hasta),
    db.from('reservas_ocupado').select('profesional_uid, inicio, fin').eq('local_id', localId)
      .in('profesional_uid', pros).lt('inicio', t1).gt('fin', t0),
    db.from('reservas').select('id, profesional_uid, inicio, fin, estado, retiene_hasta').eq('local_id', localId)
      .in('profesional_uid', pros).in('estado', ['esperando_pago', 'confirmada']).lt('inicio', t1).gt('fin', t0),
  ])
  if (j.error) throw j.error
  if (o.error) throw o.error
  if (r.error) throw r.error
  const ocupado = [
    ...(o.data ?? []).map(x => ({ profesional_uid: x.profesional_uid, inicio: Date.parse(x.inicio), fin: Date.parse(x.fin) })),
    ...(r.data ?? [])
      .filter(x => x.id !== excluir && (x.estado === 'confirmada' || !x.retiene_hasta || x.retiene_hasta > ahora))
      .map(x => ({ profesional_uid: x.profesional_uid, inicio: Date.parse(x.inicio), fin: Date.parse(x.fin) })),
  ]
  return { jornadas: (j.data ?? []) as Datos['jornadas'], ocupado }
}

/**
 * Horarios libres de un día para un servicio. `pros` ya viene filtrado (los que hacen el servicio,
 * en orden). Con varios profesionales ("cualquiera disponible"), cada hora queda con el primero libre.
 */
export function huecosDelDia(d: Datos, pros: Profesional[], s: Servicio, fecha: string, c: Config, ahora = Date.now()): Hueco[] {
  const dur = (s.duracion_min + s.preparacion_min) * MS_MIN
  const minimo = ahora + c.minimo_horas * 3_600_000
  const ultimo = sumarDias(fechaAR(new Date(ahora)), c.anticipacion_dias)
  if (fecha > ultimo) return []
  const porHora = new Map<number, Hueco>()
  for (const p of pros) {
    const ventanas = d.jornadas.filter(j => j.profesional_uid === p.uid && j.fecha === fecha)
    if (!ventanas.length) continue
    const ocup = d.ocupado.filter(o => o.profesional_uid === p.uid)
    for (const v of ventanas) {
      const cand = new Set<number>([v.desde_min])
      for (let m = Math.ceil(v.desde_min / c.franja_min) * c.franja_min; m < v.hasta_min; m += c.franja_min) cand.add(m)
      for (const o of ocup) if (fechaAR(new Date(o.fin)) === fecha) cand.add(minutoAR(new Date(o.fin)))
      for (const m of [...cand].sort((a, b) => a - b)) {
        if (m < v.desde_min || porHora.has(m)) continue
        const ini = instante(fecha, m).getTime(), fin = ini + dur
        if (fin > instante(fecha, v.hasta_min).getTime() || ini < minimo) continue
        if (ocup.some(o => o.inicio < fin && o.fin > ini)) continue
        porHora.set(m, { fecha, min: m, hora: horaTexto(m), inicio: new Date(ini).toISOString(), profesional_uid: p.uid })
      }
    }
  }
  return [...porHora.values()].sort((a, b) => a.min - b.min)
}

// ── Local público ───────────────────────────────────────────────────────────
export interface Local {
  id: string; licencia_id: number; slug: string; nombre: string; nombre_publico: string | null; direccion: string | null
  logo_url: string | null; portada_url: string | null; color: string | null; whatsapp: string | null
  horario_texto: string | null; reservas_activas: boolean; reservas_config: unknown
}

/** El local por su dirección, solo si tiene las reservas activas y la licencia al día. */
export async function localPorSlug(db: SupabaseClient, slug: string): Promise<Local | null> {
  const { data, error } = await db.from('locales')
    .select('id, licencia_id, slug, nombre, nombre_publico, direccion, logo_url, portada_url, color, whatsapp, horario_texto, reservas_activas, reservas_config, archivado_en, licencias(estado, tipo, vence)')
    .eq('slug', slug).maybeSingle()
  if (error) throw error
  if (!data || data.archivado_en || !data.reservas_activas) return null
  const lic = data.licencias as unknown as { estado: string; tipo: string | null; vence: string | null } | null
  if (!lic || lic.estado !== 'activa') return null
  if (lic.tipo === 'mensual' && lic.vence && lic.vence < fechaAR(new Date())) return null
  return data as unknown as Local
}

export async function localPorId(db: SupabaseClient, id: string): Promise<Local | null> {
  const { data, error } = await db.from('locales')
    .select('id, licencia_id, slug, nombre, nombre_publico, direccion, logo_url, portada_url, color, whatsapp, horario_texto, reservas_activas, reservas_config')
    .eq('id', id).maybeSingle()
  if (error) throw error
  return data as Local | null
}

// ── Pago de la seña ─────────────────────────────────────────────────────────
interface ReservaPago {
  id: string; estado: string; sena_estado: string; mp_ref: string | null; retiene_hasta: string | null; local_id: string
}

/** ¿Se pagó la seña? Mira primero lo que anotó el webhook y, si no, le pregunta a Mercado Pago. */
async function buscarPago(db: SupabaseClient, licenciaId: number, ref: string): Promise<string | null> {
  const { data } = await db.from('mp_cobros').select('payment_id').eq('licencia_id', licenciaId).eq('tipo', 'link')
    .eq('venta_ref', ref).not('payment_id', 'is', null).limit(1).maybeSingle()
  if (data?.payment_id) return String(data.payment_id)
  const cc = await cuentaConToken(db, { licenciaId })
  if (!cc) return null
  const q = new URLSearchParams({ external_reference: `sena-${ref}`, status: 'approved', limit: '5' })
  const r = await mpFetch<any>(cc.token, `/v1/payments/search?${q}`)
  const p = (r?.results ?? []).find((x: any) => x?.status === 'approved')
  return p ? String(p.id) : null
}

/** Pone al día una reserva que espera el pago: la confirma si se pagó o la vence si pasó el tiempo. */
export async function resolverPago(db: SupabaseClient, licenciaId: number, r: ReservaPago): Promise<string> {
  if (r.estado !== 'esperando_pago' || !r.mp_ref) return r.estado
  let pago: string | null = null
  try { pago = await buscarPago(db, licenciaId, r.mp_ref) } catch (e) { console.error('buscarPago', e) }
  if (pago) {
    await db.from('reservas').update({ estado: 'confirmada', sena_estado: 'pagada', mp_payment_id: pago, retiene_hasta: null })
      .eq('id', r.id).eq('estado', 'esperando_pago')
    await db.from('mp_cobros').update({ uso: 'sena_reserva', payment_id: pago, estado: 'processed', actualizado: new Date().toISOString() })
      .eq('licencia_id', licenciaId).eq('tipo', 'link').eq('venta_ref', r.mp_ref)
    return 'confirmada'
  }
  if (r.retiene_hasta && Date.parse(r.retiene_hasta) < Date.now()) {
    await db.from('reservas').update({ estado: 'vencida', sena_estado: 'no', cancelada_por: 'sistema', cancelada_en: new Date().toISOString() })
      .eq('id', r.id).eq('estado', 'esperando_pago')
    return 'vencida'
  }
  return 'esperando_pago'
}

/** Resuelve todas las reservas de un local que esperan el pago y ya pasaron su tiempo. */
export async function vencerPendientes(db: SupabaseClient, local: { id: string; licencia_id: number }): Promise<void> {
  const { data } = await db.from('reservas').select('id, estado, sena_estado, mp_ref, retiene_hasta, local_id')
    .eq('local_id', local.id).eq('estado', 'esperando_pago').lt('retiene_hasta', new Date().toISOString()).limit(50)
  for (const r of data ?? []) await resolverPago(db, local.licencia_id, r as ReservaPago)
}

/** Link de pago de Mercado Pago (cuenta del comercio) para la seña de una reserva. */
export async function crearLinkSena(db: SupabaseClient, o: {
  licenciaId: number; ref: string; monto: number; titulo: string; vence: string; volverA: string
}): Promise<string> {
  const cc = await cuentaConToken(db, { licenciaId: o.licenciaId })
  if (!cc) throw new Error('sin_mp')
  const pref = await mpFetch<any>(cc.token, '/checkout/preferences', {
    method: 'POST', idempotencia: crypto.randomUUID(),
    body: JSON.stringify({
      items: [{ id: o.ref, title: o.titulo.slice(0, 120), quantity: 1, unit_price: Number(aMonto(o.monto)), currency_id: 'ARS' }],
      external_reference: `sena-${o.ref}`,
      expires: true, expiration_date_from: new Date().toISOString(), expiration_date_to: o.vence,
      notification_url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/mp-webhook?source_news=webhooks`,
      back_urls: { success: o.volverA, pending: o.volverA, failure: o.volverA },
      auto_return: 'approved',
      payment_methods: { installments: 1 },
    }),
  })
  const link = pref?.init_point
  if (!pref?.id || !link) throw new Error('La preferencia no trajo el link')
  const { error } = await db.from('mp_cobros').insert({
    licencia_id: o.licenciaId, tipo: 'link', preferencia_id: String(pref.id), monto: o.monto, estado: 'created', venta_ref: o.ref, vence: o.vence,
  })
  if (error) throw error
  return link
}

/** El link de pago de una reserva que todavía espera el pago (para volver a pagar). */
export async function linkPendiente(db: SupabaseClient, licenciaId: number, ref: string): Promise<string | null> {
  const { data } = await db.from('mp_cobros').select('preferencia_id').eq('licencia_id', licenciaId).eq('tipo', 'link')
    .eq('venta_ref', ref).order('id', { ascending: false }).limit(1).maybeSingle()
  if (!data?.preferencia_id) return null
  const cc = await cuentaConToken(db, { licenciaId })
  if (!cc) return null
  const p = await mpFetch<any>(cc.token, `/checkout/preferences/${encodeURIComponent(data.preferencia_id)}`)
  return p?.init_point ?? null
}

/** Devuelve la seña entera (cancelación a tiempo). */
export async function devolverSena(db: SupabaseClient, licenciaId: number, ref: string): Promise<boolean> {
  const { data: fila } = await db.from('mp_cobros').select('id, monto, reintegrado, payment_id').eq('licencia_id', licenciaId)
    .eq('tipo', 'link').eq('venta_ref', ref).not('payment_id', 'is', null).limit(1).maybeSingle()
  if (!fila?.payment_id) return false
  const cc = await cuentaConToken(db, { licenciaId })
  if (!cc) return false
  const falta = Number(fila.monto) - Number(fila.reintegrado ?? 0)
  if (falta > 0) {
    await mpFetch(cc.token, `/v1/payments/${fila.payment_id}/refunds`, { method: 'POST', idempotencia: `devolver-${ref}`, body: '{}' })
  }
  await db.from('mp_cobros').update({ reintegrado: fila.monto, estado: 'refunded', actualizado: new Date().toISOString() }).eq('id', fila.id)
  return true
}
