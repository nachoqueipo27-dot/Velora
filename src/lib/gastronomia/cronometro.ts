import type { ConfigCarta, EstacionCarta, Limites } from './cartaOnline'
import type { ItemRonda, RondaCarta } from './salon'
import { estacionDePlato } from './comandas'

// Los cronómetros de Comandas en vivo y de El salón (58), puros (los prueba probar-comandas.ts).
//  - Una comanda es una ronda en una estación (Supabase, mesa_comandas): esperando (la ronda todavía
//    no se confirmó), en_estacion (salió la comanda), listo (avisaron que salió), servido (en la
//    mesa) o rechazada.
//  - Cada etapa tiene su reloj: la ronda esperando que el mozo la confirme (tiempos.confirmar), en la
//    estación (los minutos de esa estación) y lista esperando que la lleven (tiempos.llevar). Verde a
//    tiempo; amarillo desde `amarillo` minutos; rojo desde `rojo` minutos (los bordes, incluidos).
//  - Todos cuentan con la hora del servidor: `ahora` = Date.now() + desfase (lo da `traer`).

export type EstadoComanda = 'esperando' | 'en_estacion' | 'listo' | 'servido' | 'rechazada'

export interface ComandaCarta {
  id: string
  sesion_id: string
  ronda_id: string
  /** El uid de la estación. */
  estacion: string
  estado: EstadoComanda
  pedida_en: string | null
  en_estacion_desde: string | null
  listo_en: string | null
  servido_en: string | null
}

/** 0 verde (a tiempo), 1 amarillo, 2 rojo. */
export type Nivel = 0 | 1 | 2

export const nivelDe = (seg: number, lim: Limites): Nivel => (seg >= lim.rojo * 60 ? 2 : seg >= lim.amarillo * 60 ? 1 : 0)

/** "07:05"; con más de una hora sigue en minutos ("75:10"). */
export function mmss(seg: number): string {
  const s = Math.max(0, Math.floor(seg))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Segundos desde una hora ISO hasta `ahora` (ms), nunca negativo. */
export const segundosDesde = (iso: string | null | undefined, ahora: number): number => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) ? Math.max(0, Math.floor((ahora - t) / 1000)) : 0
}

/**
 * El desfase entre el reloj del servidor y el de esta PC (ms): la hora que mandó el servidor menos
 * la hora de la PC a mitad de la llamada. null si la hora no se entiende.
 */
export function desfaseDe(ahoraServidor: string | null | undefined, antes: number, despues: number): number | null {
  const t = ahoraServidor ? Date.parse(ahoraServidor) : NaN
  if (!Number.isFinite(t)) return null
  return Math.round(t - (antes + despues) / 2)
}

/** Cuándo empezó el día de la carta (05:00 de hoy, o de ayer si todavía no son las 5). */
export function inicioDelDia(ahora: number): number {
  const d = new Date(ahora - 5 * 3_600_000)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 5).getTime()
}

const limitesDeEstacion = (uid: string, estaciones: EstacionCarta[]): Limites =>
  estaciones.find(e => e.uid === uid) ?? estaciones.find(e => e.uid === 'cocina') ?? { amarillo: 20, rojo: 30 }

// ── El reloj de cada etapa ──────────────────────────────────────────────────

export type Etapa = 'confirmar' | 'estacion' | 'listo'

export interface Reloj {
  etapa: Etapa
  /** Desde cuándo corre (ISO). */
  desde: string | null
  seg: number
  lim: Limites
  nivel: Nivel
  /** La estación (en `estacion` y `listo`). */
  estacion: string | null
  rondaId: string
}

type Tiempos = Pick<ConfigCarta, 'estaciones' | 'tiempos'>

/** El reloj de una comanda en la estación o lista para llevar (las demás no tienen reloj). */
export function relojComanda(c: ComandaCarta, cfg: Tiempos, ahora: number): Reloj | null {
  const estacion = cfg.estaciones.some(e => e.uid === c.estacion) ? c.estacion : 'cocina'
  if (c.estado === 'en_estacion') {
    const desde = c.en_estacion_desde ?? c.pedida_en
    const lim = limitesDeEstacion(estacion, cfg.estaciones)
    const seg = segundosDesde(desde, ahora)
    return { etapa: 'estacion', desde, seg, lim, nivel: nivelDe(seg, lim), estacion, rondaId: c.ronda_id }
  }
  if (c.estado === 'listo') {
    const desde = c.listo_en ?? c.en_estacion_desde
    const seg = segundosDesde(desde, ahora)
    return { etapa: 'listo', desde, seg, lim: cfg.tiempos.llevar, nivel: nivelDe(seg, cfg.tiempos.llevar), estacion, rondaId: c.ronda_id }
  }
  return null
}

/** El reloj de una ronda que espera que el mozo la confirme. */
export function relojConfirmar(r: Pick<RondaCarta, 'id' | 'estado' | 'enviada_en'>, cfg: Tiempos, ahora: number): Reloj | null {
  if (r.estado !== 'enviada') return null
  const seg = segundosDesde(r.enviada_en, ahora)
  return { etapa: 'confirmar', desde: r.enviada_en, seg, lim: cfg.tiempos.confirmar, nivel: nivelDe(seg, cfg.tiempos.confirmar), estacion: null, rondaId: r.id }
}

/** El más atrasado: el de nivel más alto; si empatan, el que más pasó de su límite rojo. */
export function masAtrasado(relojes: Reloj[]): Reloj | null {
  let m: Reloj | null = null
  for (const r of relojes) {
    if (!m || r.nivel > m.nivel || (r.nivel === m.nivel && r.seg / Math.max(1, r.lim.rojo) > m.seg / Math.max(1, m.lim.rojo))) m = r
  }
  return m
}

/**
 * El reloj de una mesa (El salón): su ronda más atrasada, esperando confirmar, en una estación o
 * lista para llevar. Una ronda en la cocina que todavía no tiene comandas cuenta como Cocina.
 */
export function relojDeMesa(sesionId: string, rondas: RondaCarta[], comandas: ComandaCarta[], cfg: Tiempos, ahora: number): Reloj | null {
  const relojes: Reloj[] = []
  for (const r of rondas) {
    if (r.sesion_id !== sesionId) continue
    const conf = relojConfirmar(r, cfg, ahora)
    if (conf) relojes.push(conf)
    if (r.estado === 'en_cocina' && !comandas.some(c => c.ronda_id === r.id)) {
      relojes.push(relojComanda({ id: r.id, sesion_id: r.sesion_id, ronda_id: r.id, estacion: 'cocina', estado: 'en_estacion', pedida_en: r.enviada_en, en_estacion_desde: r.confirmada_en ?? r.enviada_en, listo_en: null, servido_en: null }, cfg, ahora)!)
    }
  }
  for (const c of comandas) {
    if (c.sesion_id !== sesionId) continue
    const r = relojComanda(c, cfg, ahora)
    if (r) relojes.push(r)
  }
  return masAtrasado(relojes)
}

// ── Las tarjetas ────────────────────────────────────────────────────────────

/** Los platos de una ronda que salen por una estación (con cantidad). */
export const platosDeEstacion = (r: RondaCarta | undefined, uid: string, estaciones: EstacionCarta[]): ItemRonda[] =>
  (r?.mesa_items ?? []).filter(i => Number(i.cantidad) > 0 && estacionDePlato(i.sector, estaciones) === uid)

/** Primero las listas para llevar (la que más espera arriba); después, la más atrasada arriba. */
export function ordenarTarjetas<T extends { reloj: Reloj }>(lista: T[]): T[] {
  const peso = (x: T) => (x.reloj.etapa === 'listo' ? 1 : 0)
  return [...lista].sort((a, b) => peso(b) - peso(a) || b.reloj.nivel - a.reloj.nivel || b.reloj.seg - a.reloj.seg)
}

// ── Promedios de hoy ────────────────────────────────────────────────────────

export interface Promedio {
  /** El uid de la estación; null = del pedido a la mesa. */
  uid: string | null
  /** Segundos (redondeado); null si todavía no hay ninguno. */
  seg: number | null
  /** Platos (estaciones) o rondas (del pedido a la mesa). */
  n: number
}

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN)

/** Cuándo pidió la mesa y cuándo se sirvió una ronda (con sus comandas), o null. */
function pedidoYServido(r: RondaCarta, comandas: ComandaCarta[]): { pedida: number; servida: number } | null {
  if (r.estado !== 'servida') return null
  const cs = comandas.filter(c => c.ronda_id === r.id && c.estado !== 'rechazada')
  const pedidas = cs.map(c => ms(c.pedida_en)).filter(Number.isFinite)
  const pedida = pedidas.length ? Math.min(...pedidas) : ms(r.enviada_en)
  const servidas = cs.map(c => ms(c.servido_en)).filter(Number.isFinite)
  const servida = Number.isFinite(ms(r.servida_en)) ? ms(r.servida_en) : servidas.length ? Math.max(...servidas) : NaN
  return Number.isFinite(pedida) && Number.isFinite(servida) && servida >= pedida ? { pedida, servida } : null
}

/**
 * Los promedios de hoy (desde `desde`, ms): uno por estación, de que salió la comanda hasta que
 * estuvo lista (o servida, si nadie tocó Listo), con la cantidad de platos; y "Del pedido a la
 * mesa", de que la mesa pidió hasta que se sirvió la ronda, con la cantidad de rondas.
 */
export function promediosDeHoy(comandas: ComandaCarta[], rondas: RondaCarta[], estaciones: EstacionCarta[], desde: number): { estaciones: Promedio[]; mesa: Promedio } {
  const porRonda = new Map(rondas.map(r => [r.id, r]))
  const lista = estaciones.map(e => {
    let total = 0, veces = 0, platos = 0
    for (const c of comandas) {
      if (c.estado === 'rechazada' || (estaciones.some(x => x.uid === c.estacion) ? c.estacion : 'cocina') !== e.uid) continue
      const ini = ms(c.en_estacion_desde), fin = ms(c.listo_en ?? c.servido_en)
      if (!Number.isFinite(ini) || !Number.isFinite(fin) || fin < ini || ini < desde) continue
      total += fin - ini; veces++
      const r = porRonda.get(c.ronda_id)
      platos += r ? platosDeEstacion(r, e.uid, estaciones).reduce((t, i) => t + Number(i.cantidad), 0) || 1 : 1
    }
    return { uid: e.uid, seg: veces ? Math.round(total / veces / 1000) : null, n: platos }
  })
  let total = 0, n = 0
  for (const r of rondas) {
    const x = pedidoYServido(r, comandas)
    if (!x || x.servida < desde) continue
    total += x.servida - x.pedida; n++
  }
  return { estaciones: lista, mesa: { uid: null, seg: n ? Math.round(total / n / 1000) : null, n } }
}

// ── Servidas recién ─────────────────────────────────────────────────────────

export interface Servida {
  ronda: RondaCarta
  /** Cuándo se sirvió (ISO). */
  en: string
  /** Del pedido a la mesa, en minutos. */
  min: number
  /** Con el amarillo y el rojo de la estación más lenta de la ronda. */
  nivel: Nivel
  /** "Cocina y Barra". */
  estaciones: string
  /** "2× Vacío, 2× Gaseosa". */
  platos: string
}

const yLista = (n: string[]) => (n.length <= 1 ? n[0] ?? '' : `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`)

/** Las últimas rondas servidas de hoy (la más nueva primero), con cuánto tardaron en llegar. */
export function servidasRecien(rondas: RondaCarta[], comandas: ComandaCarta[], estaciones: EstacionCarta[], desde: number, max = 5): Servida[] {
  const out: { s: Servida; t: number }[] = []
  for (const r of rondas) {
    const x = pedidoYServido(r, comandas)
    if (!x || x.servida < desde) continue
    const uids = [...new Set(comandas.filter(c => c.ronda_id === r.id && c.estado !== 'rechazada').map(c => (estaciones.some(e => e.uid === c.estacion) ? c.estacion : 'cocina')))]
    const usadas = uids.length ? uids : ['cocina']
    const lenta = usadas.map(u => limitesDeEstacion(u, estaciones)).sort((a, b) => b.rojo - a.rojo || b.amarillo - a.amarillo)[0]
    const min = Math.round((x.servida - x.pedida) / 60_000)
    const nombres = estaciones.filter(e => usadas.includes(e.uid)).map(e => e.nombre)
    out.push({
      t: x.servida,
      s: {
        ronda: r, en: new Date(x.servida).toISOString(), min, nivel: nivelDe(min * 60, lenta),
        estaciones: yLista(nombres),
        platos: (r.mesa_items ?? []).filter(i => Number(i.cantidad) > 0).map(i => `${Number(i.cantidad)}× ${i.nombre}`).join(', '),
      },
    })
  }
  return out.sort((a, b) => b.t - a.t).slice(0, max).map(x => x.s)
}
