// Carta online (carta.velorasistema.com.ar): configuración, horarios, precio de un plato con sus opciones,
// la cuenta de una mesa y sus pagos con Mercado Pago.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { buscarPago, fechaAR } from './catalogo.ts'

export const SITIO_CARTA = 'https://carta.velorasistema.com.ar'
type DB = SupabaseClient

const num = (v: unknown, def: number, min: number, max: number) => {
  const k = Number(v)
  return Number.isFinite(k) ? Math.min(max, Math.max(min, k)) : def
}
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
const si = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def)

export interface Horario { dias: number[]; desde: string; hasta: string }
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/
export function horarios(v: unknown): Horario[] {
  if (!Array.isArray(v)) return []
  return v.slice(0, 20).map(h => {
    const o = obj(h)
    const dias = Array.isArray(o.dias) ? [...new Set(o.dias.map(Number).filter(d => Number.isInteger(d) && d >= 1 && d <= 7))] : []
    return { dias, desde: String(o.desde ?? ''), hasta: String(o.hasta ?? '') }
  }).filter(h => h.dias.length && HORA.test(h.desde) && HORA.test(h.hasta))
}
/** Sin horarios = siempre. Días 1 (lunes) a 7 (domingo), hora de Argentina; "20:00 a 02:00" cruza la medianoche. */
export function abiertoAhora(hs: Horario[], ahora = new Date()): boolean {
  if (!hs.length) return true
  const ar = new Date(ahora.getTime() - 3 * 3_600_000)
  const dia = ar.getUTCDay() || 7
  const ayer = dia === 1 ? 7 : dia - 1
  const hhmm = ar.toISOString().slice(11, 16)
  return hs.some(h => h.desde <= h.hasta
    ? h.dias.includes(dia) && hhmm >= h.desde && hhmm < h.hasta
    : (h.dias.includes(dia) && hhmm >= h.desde) || (h.dias.includes(ayer) && hhmm < h.hasta))
}

/** Para mostrar "Cierra 23:30" o "Abrimos mañana 20 h". `abre.en_dias`: 0 hoy, 1 mañana… */
export function estadoHorario(hs: Horario[], ahora = new Date()): { abierto: boolean; cierra: string | null; abre: { dia: number; hora: string; en_dias: number } | null } {
  if (!hs.length) return { abierto: true, cierra: null, abre: null }
  const ar = new Date(ahora.getTime() - 3 * 3_600_000)
  const dia = ar.getUTCDay() || 7
  const ayer = dia === 1 ? 7 : dia - 1
  const hhmm = ar.toISOString().slice(11, 16)
  const actual = hs.find(h => h.desde <= h.hasta
    ? h.dias.includes(dia) && hhmm >= h.desde && hhmm < h.hasta
    : (h.dias.includes(dia) && hhmm >= h.desde) || (h.dias.includes(ayer) && hhmm < h.hasta))
  if (actual) return { abierto: true, cierra: actual.hasta, abre: null }
  for (let n = 0; n <= 7; n++) {
    const d = ((dia - 1 + n) % 7) + 1
    const hoy = hs.filter(h => h.dias.includes(d) && (n > 0 || h.desde > hhmm)).map(h => h.desde).sort()
    if (hoy.length) return { abierto: false, cierra: null, abre: { dia: d, hora: hoy[0], en_dias: n } }
  }
  return { abierto: false, cierra: null, abre: null }
}

export type Division = 'todo' | 'iguales' | 'lo_suyo' | 'monto'
export interface Estacion { uid: string; nombre: string; amarillo: number; rojo: number }
export interface Limites { amarillo: number; rojo: number }
export interface ConfigCarta {
  mesas: { cliente_abre: boolean; pedir_nombre: boolean }
  horarios: Horario[]; ver_fuera_horario: boolean
  pedidos: { activo: boolean; mozo_confirma: boolean; observaciones: boolean; sugerencias: boolean
    agotados: 'mostrar' | 'ocultar'; otra_igual: boolean; dietas: boolean; ingles: boolean }
  demoras: { ronda_min: number; cocina_min: number }
  estaciones: Estacion[]
  tiempos: { confirmar: Limites; llevar: Limites }
  cliente: { cronometro: boolean; aviso_demora: boolean }
  mozo: { activo: boolean; a_quien: 'mesa' | 'cualquiera'; motivos: string[] }
  llevar: { activo: boolean; minutos: number }
  cuenta: {
    activa: boolean; modos: Record<Division, boolean>; de_entrada: Division
    propina: { opciones: number[]; sugerida: number | null; otro: boolean; destino: 'mozo' | 'turno' }
    pagos: { mp: boolean; mesa: boolean }; liberar_sola: boolean; resena_url: string | null
  }
}
export function configCarta(c: unknown): ConfigCarta {
  const x = obj(c), m = obj(x.mesas), p = obj(x.pedidos), d = obj(x.demoras), z = obj(x.mozo), l = obj(x.llevar)
  const cu = obj(x.cuenta), mo = obj(cu.modos), pr = obj(cu.propina), pg = obj(cu.pagos)
  const modos: Record<Division, boolean> = { todo: si(mo.todo, true), iguales: si(mo.iguales, true), lo_suyo: si(mo.lo_suyo, true), monto: si(mo.monto, false) }
  if (!Object.values(modos).some(Boolean)) modos.todo = true          // tiene que quedar al menos una
  const entrada = String(cu.de_entrada) as Division
  const opciones = Array.isArray(pr.opciones) ? [...new Set(pr.opciones.map(Number).filter(n => Number.isFinite(n) && n >= 0 && n <= 50))].slice(0, 5) : [0, 10, 15]
  const sugerida = pr.sugerida == null ? 10 : Number(pr.sugerida)
  const resena = typeof cu.resena_url === 'string' && /^https:\/\/[^\s]{5,300}$/.test(cu.resena_url) ? cu.resena_url : null
  const estaciones: Estacion[] = Array.isArray(x.estaciones) ? x.estaciones.slice(0, 20).map(v => {
    const e = obj(v)
    const uid = String(e.uid ?? '').trim().slice(0, 40)
    const amarillo = num(e.amarillo, 15, 1, 240)
    return { uid, nombre: String(e.nombre ?? '').trim().slice(0, 30) || uid, amarillo, rojo: Math.max(amarillo, num(e.rojo, 25, 1, 240)) }
  }).filter(e => /^[A-Za-z0-9_.:-]{1,40}$/.test(e.uid)) : []
  if (!estaciones.some(e => e.uid === 'cocina')) estaciones.unshift({ uid: 'cocina', nombre: 'Cocina', amarillo: 20, rojo: 30 })
  if (!estaciones.some(e => e.uid === 'barra')) estaciones.splice(1, 0, { uid: 'barra', nombre: 'Barra', amarillo: 5, rojo: 10 })
  const limites = (v: unknown, am: number, ro: number): Limites => {
    const o = obj(v), amarillo = num(o.amarillo, am, 1, 120)
    return { amarillo, rojo: Math.max(amarillo, num(o.rojo, ro, 1, 180)) }
  }
  const ti = obj(x.tiempos), cl = obj(x.cliente)
  const motivos = Array.isArray(z.motivos) ? z.motivos.map(v => String(v).trim().slice(0, 40)).filter(Boolean).slice(0, 8) : []
  return {
    mesas: { cliente_abre: si(m.cliente_abre, false), pedir_nombre: si(m.pedir_nombre, true) },
    horarios: horarios(x.horarios), ver_fuera_horario: si(x.ver_fuera_horario, true),
    pedidos: {
      activo: si(p.activo, true), mozo_confirma: si(p.mozo_confirma, true), observaciones: si(p.observaciones, true),
      sugerencias: si(p.sugerencias, true), agotados: p.agotados === 'ocultar' ? 'ocultar' : 'mostrar', otra_igual: si(p.otra_igual, true),
      dietas: si(p.dietas, true), ingles: si(p.ingles, false),
    },
    demoras: { ronda_min: num(d.ronda_min, 5, 1, 60), cocina_min: num(d.cocina_min, 25, 5, 180) },
    estaciones,
    tiempos: { confirmar: limites(ti.confirmar, 3, 5), llevar: limites(ti.llevar, 3, 5) },
    cliente: { cronometro: si(cl.cronometro, true), aviso_demora: si(cl.aviso_demora, true) },
    mozo: { activo: si(z.activo, true), a_quien: z.a_quien === 'cualquiera' ? 'cualquiera' : 'mesa',
      motivos: motivos.length ? motivos : ['Hielo', 'Servilletas', 'Cubiertos', 'Otra cosa'] },
    llevar: { activo: si(l.activo, false), minutos: num(l.minutos, 30, 5, 240) },
    cuenta: {
      activa: si(cu.activa, true), modos, de_entrada: modos[entrada] ? entrada : (Object.keys(modos) as Division[]).find(k => modos[k])!,
      propina: { opciones: opciones.length ? opciones : [0], sugerida: opciones.includes(sugerida) ? sugerida : null, otro: si(pr.otro, true),
        destino: pr.destino === 'turno' ? 'turno' : 'mozo' },
      pagos: { mp: si(pg.mp, true), mesa: si(pg.mesa, true) }, liberar_sola: si(cu.liberar_sola, true), resena_url: resena,
    },
  }
}

export interface LocalCarta {
  id: string; licencia_id: number; slug: string; nombre: string; nombre_publico: string | null; direccion: string | null
  logo_url: string | null; portada_url: string | null; carta_portada_url: string | null; color: string | null
  whatsapp: string | null; horario_texto: string | null; carta_activa: boolean; carta_config: unknown
}
const CAMPOS = 'id, licencia_id, slug, nombre, nombre_publico, direccion, logo_url, portada_url, carta_portada_url, color, whatsapp, horario_texto, carta_activa, carta_config'

export async function localCartaPorSlug(db: DB, slug: string): Promise<LocalCarta | null> {
  const { data, error } = await db.from('locales').select(`${CAMPOS}, archivado_en, licencias(estado, tipo, vence)`).eq('slug', slug).maybeSingle()
  if (error) throw error
  return data && localVigente(data) ? data as unknown as LocalCarta : null
}
export async function localCartaPorId(db: DB, id: string): Promise<LocalCarta | null> {
  const { data, error } = await db.from('locales').select(`${CAMPOS}, archivado_en, licencias(estado, tipo, vence)`).eq('id', id).maybeSingle()
  if (error) throw error
  return data && localVigente(data) ? data as unknown as LocalCarta : null
}
function localVigente(d: Record<string, unknown>): boolean {
  if (d.archivado_en || !d.carta_activa) return false
  const lic = d.licencias as { estado: string; tipo: string | null; vence: string | null } | null
  if (!lic || lic.estado !== 'activa') return false
  return !(lic.tipo === 'mensual' && lic.vence && lic.vence < fechaAR(new Date()))
}
export function fichaCarta(l: LocalCarta) {
  return {
    slug: l.slug, nombre: l.nombre_publico || l.nombre, direccion: l.direccion, logo_url: l.logo_url,
    portada_url: l.carta_portada_url || l.portada_url, color: l.color, whatsapp: l.whatsapp, horario_texto: l.horario_texto,
  }
}

// ── Precio de un plato con sus opciones (siempre en el servidor) ──
export interface Grupo { uid: string; nombre: string; nombre_en: string | null; tipo: 'elegir' | 'agregar' | 'sacar'; minimo: number; maximo: number; orden: number }
export interface Opcion { uid: string; grupo_uid: string; nombre: string; nombre_en: string | null; precio: number; agotado: boolean; orden: number }
export interface Plato {
  uid: string; nombre: string; nombre_en: string | null; precio: number; categoria_uid: string | null; sector: string | null
  grupos: string[]; agotado: boolean; en_carta: boolean
}
export interface OpcionElegida { grupo: string; nombre: string; precio: number; sacar?: boolean }

export async function modificadores(db: DB, localId: string, gruposUid?: string[]) {
  let qg = db.from('online_mod_grupos').select('*').eq('local_id', localId)
  let qo = db.from('online_mod_opciones').select('*').eq('local_id', localId)
  if (gruposUid) { qg = qg.in('uid', gruposUid); qo = qo.in('grupo_uid', gruposUid) }
  const [{ data: g, error: e1 }, { data: o, error: e2 }] = await Promise.all([qg.order('orden'), qo.order('orden')])
  if (e1) throw e1
  if (e2) throw e2
  return { grupos: (g ?? []) as Grupo[], opciones: ((o ?? []) as Opcion[]).map(x => ({ ...x, precio: Number(x.precio) })) }
}

/** Valida lo elegido. `falta` es el grupo obligatorio sin elegir (en la web "tiembla"). */
export async function precioPlato(db: DB, localId: string, p: Plato, elegidas: unknown): Promise<
  { ok: true; precio: number; opciones: OpcionElegida[] } | { ok: false; error: 'agotado' | 'opciones'; falta?: string }> {
  if (p.agotado) return { ok: false, error: 'agotado' }
  const ids = Array.isArray(elegidas) ? [...new Set(elegidas.map(v => String(v).slice(0, 64)))].slice(0, 30) : []
  const { grupos, opciones } = p.grupos.length ? await modificadores(db, localId, p.grupos) : { grupos: [], opciones: [] }
  const porId = new Map(opciones.map(o => [o.uid, o]))
  if (ids.some(id => !porId.has(id))) return { ok: false, error: 'opciones' }
  const salida: OpcionElegida[] = []
  let precio = Number(p.precio)
  for (const g of grupos.sort((a, b) => a.orden - b.orden)) {
    const elegidasG = ids.map(id => porId.get(id)!).filter(o => o.grupo_uid === g.uid)
    if (elegidasG.length < g.minimo) return { ok: false, error: 'opciones', falta: g.uid }
    if (elegidasG.length > Math.max(g.maximo, g.minimo)) return { ok: false, error: 'opciones', falta: g.uid }
    for (const o of elegidasG) {
      if (o.agotado) return { ok: false, error: 'agotado' }
      const cobra = g.tipo === 'sacar' ? 0 : o.precio
      precio += cobra
      salida.push({ grupo: g.nombre, nombre: o.nombre, precio: cobra, ...(g.tipo === 'sacar' ? { sacar: true } : {}) })
    }
  }
  return { ok: true, precio, opciones: salida }
}

// ── La cuenta de una mesa ──
export interface ItemCuenta {
  id: number; ronda: number; comensal_id: string | null; nombre: string; opciones: OpcionElegida[]; cantidad: number; precio: number; total: number
}
export interface Cuenta {
  items: ItemCuenta[]; total: number; pagado: number; en_proceso: number; falta: number
  por_persona: { comensal_id: string | null; nombre: string; total: number; pagado: number }[]
}
/** Cuenta lo enviado (no la ronda sin enviar ni lo rechazado) y lo pagado. */
export async function cuentaMesa(db: DB, sesionId: string): Promise<Cuenta> {
  const [{ data: rs, error: e1 }, { data: cs }, { data: ps, error: e3 }] = await Promise.all([
    db.from('mesa_rondas').select('id, numero, estado, mesa_items(id, comensal_id, nombre, opciones, cantidad, precio, total)').eq('sesion_id', sesionId),
    db.from('mesa_comensales').select('id, nombre').eq('sesion_id', sesionId),
    db.from('mesa_pagos').select('comensal_id, monto, estado, medio, vence').eq('sesion_id', sesionId).neq('estado', 'cancelado'),
  ])
  if (e1) throw e1
  if (e3) throw e3
  const items: ItemCuenta[] = []
  for (const r of rs ?? []) {
    if (r.estado === 'abierta' || r.estado === 'rechazada') continue
    for (const i of (r.mesa_items ?? []) as Record<string, unknown>[]) {
      if (Number(i.cantidad) <= 0) continue
      items.push({ id: Number(i.id), ronda: r.numero, comensal_id: i.comensal_id as string | null, nombre: String(i.nombre),
        opciones: (i.opciones ?? []) as OpcionElegida[], cantidad: Number(i.cantidad), precio: Number(i.precio), total: Number(i.total) })
    }
  }
  items.sort((a, b) => a.ronda - b.ronda || a.id - b.id)
  const total = items.reduce((t, i) => t + i.total, 0)
  const ahora = Date.now()
  const pagado = (ps ?? []).filter(p => p.estado === 'pagado').reduce((t, p) => t + Number(p.monto), 0)
  const en_proceso = (ps ?? []).filter(p => p.estado === 'pendiente' && (p.medio === 'mesa' || !p.vence || Date.parse(p.vence) > ahora))
    .reduce((t, p) => t + Number(p.monto), 0)
  const nombres = new Map((cs ?? []).map(c => [c.id, c.nombre]))
  const personas = new Map<string, { comensal_id: string | null; nombre: string; total: number; pagado: number }>()
  for (const i of items) {
    const k = i.comensal_id ?? ''
    const p = personas.get(k) ?? { comensal_id: i.comensal_id, nombre: i.comensal_id ? nombres.get(i.comensal_id) ?? 'Alguien' : 'La mesa', total: 0, pagado: 0 }
    p.total += i.total
    personas.set(k, p)
  }
  for (const p of (ps ?? []).filter(p => p.estado === 'pagado')) {
    const k = p.comensal_id ?? ''
    const x = personas.get(k) ?? { comensal_id: p.comensal_id, nombre: p.comensal_id ? nombres.get(p.comensal_id) ?? 'Alguien' : 'La mesa', total: 0, pagado: 0 }
    x.pagado += Number(p.monto)
    personas.set(k, x)
  }
  return { items, total, pagado, en_proceso, falta: Math.max(0, total - pagado), por_persona: [...personas.values()] }
}

/** Busca en Mercado Pago los pagos pendientes de la mesa y, si ya está todo pagado, la marca. */
export async function resolverPagosMesa(db: DB, local: LocalCarta, sesion: { id: string; mesa_id: string; estado: string }): Promise<string> {
  const { data: pend } = await db.from('mesa_pagos').select('id, mp_ref, vence').eq('sesion_id', sesion.id).eq('estado', 'pendiente').eq('medio', 'mp').limit(20)
  for (const p of pend ?? []) {
    if (!p.mp_ref) continue
    let pago: string | null = null
    try { pago = await buscarPago(db, local.licencia_id, p.mp_ref) } catch (e) { console.error('buscarPago', e) }
    if (pago) {
      await db.from('mesa_pagos').update({ estado: 'pagado', mp_payment_id: pago, pagado_en: new Date().toISOString() }).eq('id', p.id).eq('estado', 'pendiente')
      await db.from('mp_cobros').update({ uso: 'mesa', payment_id: pago, estado: 'processed', actualizado: new Date().toISOString() })
        .eq('licencia_id', local.licencia_id).eq('tipo', 'link').eq('venta_ref', p.mp_ref)
    } else if (p.vence && Date.parse(p.vence) < Date.now()) {
      await db.from('mesa_pagos').update({ estado: 'cancelado' }).eq('id', p.id).eq('estado', 'pendiente')
    }
  }
  return await marcarSiPagada(db, local, sesion)
}
export async function marcarSiPagada(db: DB, local: LocalCarta, sesion: { id: string; mesa_id: string; estado: string }): Promise<string> {
  if (sesion.estado === 'pagada' || sesion.estado === 'cerrada') return sesion.estado
  const c = await cuentaMesa(db, sesion.id)
  if (c.total <= 0 || c.falta > 0) return sesion.estado
  const { data: abierta } = await db.from('mesa_rondas').select('id, mesa_items(id)').eq('sesion_id', sesion.id).eq('estado', 'abierta').maybeSingle()
  if (abierta && (abierta.mesa_items ?? []).length) return sesion.estado      // todavía hay algo sin enviar
  const cfg = configCarta(local.carta_config)
  const estado = cfg.cuenta.liberar_sola ? 'cerrada' : 'pagada'
  const { data } = await db.from('mesa_sesiones').update({ estado, ...(estado === 'cerrada' ? { cerrada_en: new Date().toISOString() } : {}) })
    .eq('id', sesion.id).in('estado', ['abierta', 'cuenta']).select('id')
  if (data?.length) {
    await db.from('mesa_avisos').insert({ local_id: local.id, mesa_id: sesion.mesa_id, sesion_id: sesion.id, tipo: 'pagada' })
  }
  return estado
}
