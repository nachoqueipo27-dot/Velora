import { create } from 'zustand'
import { getDb } from '../../db'
import { llamarConLicencia } from '../licencia'
import { uidsDe } from '../uids'
import { puede } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { sonarDingDing } from '../pantalla/sonido'
import { leerInfoCajas } from '../miCaja'
import { esMultilocal } from '../alcance'
import { fichajeActivo, fechaLocal } from '../empleados/fichaje'
import { ErrorReservas, esPublicador, mensajeError } from '../agenda/reservasOnline'
import { leerPlano, type MesaPlano, type Plano } from './plano'
import { conSalon, leerConfigGastronomia } from './config'
import { moduloPrendido } from '../modulos'
import { cambiarGuardadoCarta, completarCarta, estadoCarta, leerGuardadoCarta, type ConfigCarta, type Turno } from './cartaOnline'
import { avisoComandas, imprimirComandas, nombreEstacion, sectoresDe, estacionDePlato, type DatosComanda, type EstacionComanda, type PlatoComanda, type ResultadoComandas } from './comandas'
import { cuidandoPorciones } from './porciones'
import { desfaseDe, nivelDe, relojComanda, segundosDesde, type ComandaCarta } from './cronometro'

// El salón en vivo (55): lo que pasa en las mesas durante el servicio.
//  - Supabase (carta-pc) es el que sabe: sesiones (mesas abiertas), rondas (lo que pide cada mesa),
//    avisos (llamar al mozo, la cuenta, se abrió desde el QR…) y pagos. Esta PC trae lo que cambió
//    con `traer` (su cursor, en la configuración carta_online) y guarda su copia en carta_sesiones,
//    carta_rondas, carta_avisos y carta_pagos (no viajan: cada caja trae lo suyo).
//  - Cuándo: con la carta activa, cada 60 s; con El salón o Pedidos de la carta abiertos, cada 20 s;
//    y al sonar el timbre (timbre.ts), enseguida (1 s para juntar varios).
//  - Lo nuevo (rondas por confirmar, avisos, llamados) suena y queda en el estado para las pantallas
//    y el cartel "Llaman al mozo". La primera vez (cursor 0) no suena ni imprime nada viejo.
//  - Comandas: al confirmar una ronda (la PC que confirma). Con "va directo a la cocina", las rondas
//    llegan ya confirmadas: las imprime una sola vez la PC que publica (esPublicador), solo las de
//    los últimos 15 minutos.
//  - 58: también trae las comandas (una por ronda y estación, con sus horas) a carta_comandas, con el
//    mismo cursor, y la hora del servidor (`ahora`): el desfase con esta PC lo usan todos los
//    cronómetros. Comandas en vivo cuenta como pantalla abierta (20 s) y al sonar el timbre trae igual.
// Lo puro (estado de cada mesa, cuenta, demoras, comanda) está arriba: lo prueba probar-salon.ts.

// ── Lo que manda Supabase ────────────────────────────────────────────────────

export type EstadoSesion = 'abierta' | 'cuenta' | 'pagada' | 'cerrada'
export type EstadoRonda = 'enviada' | 'en_cocina' | 'servida' | 'rechazada'
export type TipoAviso = 'mozo' | 'cuenta' | 'abrio' | 'llegamos' | 'pagar_en_mesa' | 'pagada'
export type EstadoAviso = 'nuevo' | 'avisado' | 'atendido' | 'mas_tarde'

export interface MesaRef { uid: string; numero: string; salon_uid: string | null }

export interface SesionCarta {
  id: string
  mesa_id: string
  estado: EstadoSesion
  abierta_por: 'pc' | 'qr'
  personas: number | null
  mozo_uid: string | null
  mozo: string | null
  observaciones: string | null
  venta_uid: string | null
  abierta_en: string
  cerrada_en: string | null
  mesas: MesaRef | null
  mesa_comensales: { id: string | number; nombre: string | null }[] | null
}

export interface OpcionItem { grupo?: string | null; nombre: string; precio?: number; sacar?: boolean }

export interface ItemRonda {
  id: number
  comensal_id: string | number | null
  producto_uid: string | null
  nombre: string
  opciones: OpcionItem[] | null
  observacion: string | null
  /** 58: el uid de la estación por la que sale (vacío = cocina). */
  sector: string | null
  cantidad: number
  /** Lo que pidió la mesa, si el mozo lo cambió. */
  pedida: number | null
  /** Precio por unidad, con las opciones (centavos). */
  precio: number
  total: number
}

export interface RondaCarta {
  id: string
  sesion_id: string
  numero: number
  estado: EstadoRonda
  observaciones: string | null
  mensaje: string | null
  motivo: string | null
  enviada_en: string | null
  confirmada_en: string | null
  servida_en: string | null
  mesa_items: ItemRonda[] | null
}

export interface AvisoCarta {
  id: number
  mesa_id: string | null
  sesion_id: string | null
  comensal_id: string | number | null
  tipo: TipoAviso
  motivo: string | null
  estado: EstadoAviso
  a_quien: string | null
  creado_en: string
  atendido_en?: string | null
  mesas: MesaRef | null
}

export interface PagoCarta {
  id: string
  sesion_id: string
  comensal_id: string | number | null
  nombre: string | null
  modo: string | null
  partes: number | null
  /** Lo que paga de la cuenta (centavos), sin la propina. */
  monto: number
  propina: number
  total: number
  medio: 'mp' | 'mesa'
  estado: 'pendiente' | 'pagado' | 'cancelado'
  mp_payment_id: string | null
  creado_en: string
  pagado_en: string | null
}

export interface RespuestaTraer {
  sesiones?: SesionCarta[]
  rondas?: RondaCarta[]
  avisos?: AvisoCarta[]
  pagos?: PagoCarta[]
  /** 58: las comandas que cambiaron (una por ronda y estación). */
  comandas?: ComandaCarta[]
  /** 58: la hora del servidor. */
  ahora?: string
  cursor_nuevo: number
  hay_mas: boolean
}

// ── Llamadas a carta-pc ─────────────────────────────────────────────────────

async function pedir<T = Record<string, unknown>>(accion: string, datos: Record<string, unknown> = {}): Promise<T> {
  const r = await llamarConLicencia('carta-pc', { accion, ...datos }, { esperaMs: 30_000 })
  if (!r.ok) throw new ErrorReservas(r.error ?? 'error', 'mesa')
  return r as T
}

const remoto = {
  traer: (cursor: number) => pedir<RespuestaTraer>('traer', { cursor }),
  abrir: (d: { mesa_uid: string; personas?: number | null; mozo_uid?: string | null; mozo?: string | null }) => pedir<{ sesion: string }>('mesa_abrir', d),
  cerrar: (mesa_uid: string, venta_uid?: string | null) => pedir<{ cerrada: boolean }>('mesa_cerrar', { mesa_uid, venta_uid: venta_uid ?? null }),
  confirmar: (id: string) => pedir('ronda_confirmar', { id }),
  cambiar: (id: string, items: { id: number; cantidad: number }[], mensaje: string | null) => pedir('ronda_cambiar', { id, items, mensaje }),
  rechazar: (id: string, motivo: string) => pedir('ronda_rechazar', { id, motivo }),
  servida: (id: string) => pedir('ronda_servida', { id }),
  aviso: (id: number, estado: 'avisado' | 'atendido' | 'mas_tarde', a_quien?: string | null) => pedir('aviso', { id, estado, a_quien: a_quien ?? null }),
  pago: (id: string, estado: 'pagado' | 'cancelado') => pedir('pago', { id, estado }),
  comandaListo: (id: string) => pedir('comanda_listo', { id }),
  comandaServida: (id: string) => pedir('comanda_servida', { id }),
}

/** El texto de un error de carta-pc para mostrar. */
export function mensajeSalon(e: unknown): string {
  if (e instanceof ErrorReservas && e.codigo === 'no_disponible') return 'Eso ya cambió (lo hizo otra caja o la mesa). Se actualizó la pantalla.'
  if (e instanceof ErrorReservas && e.codigo === 'no_encontrado') return 'No se encontró en la carta online: puede que la mesa ya no esté en el plano.'
  return e instanceof Error ? e.message : mensajeError(undefined)
}

// ── Lo puro: cuenta, estado de cada mesa, demoras, textos ────────────────────

const centavos = (n: unknown) => Math.max(0, Math.round(Number(n) || 0))

/** Los platos que cuentan: de rondas no rechazadas, con cantidad mayor a 0. */
export const itemsQueCuentan = (rondas: RondaCarta[]) =>
  rondas.filter(r => r.estado !== 'rechazada').flatMap(r => (r.mesa_items ?? []).filter(i => Number(i.cantidad) > 0).map(i => ({ ronda: r, item: i })))

export const importeItem = (i: Pick<ItemRonda, 'precio' | 'cantidad'>) => centavos(i.precio) * Math.max(0, Math.round(Number(i.cantidad) || 0))

export interface CuentaMesa {
  total: number
  /** Pagado (pagos `pagado`, sin la propina). */
  pagado: number
  /** Pagado con Mercado Pago desde el celular (sin la propina). */
  pagadoMp: number
  propinas: number
  falta: number
}

export function cuentaDeSesion(rondas: RondaCarta[], pagos: PagoCarta[]): CuentaMesa {
  const total = itemsQueCuentan(rondas).reduce((t, x) => t + importeItem(x.item), 0)
  const pagados = pagos.filter(p => p.estado === 'pagado')
  const pagado = pagados.reduce((t, p) => t + centavos(p.monto), 0)
  const pagadoMp = pagados.filter(p => p.medio === 'mp').reduce((t, p) => t + centavos(p.monto), 0)
  const propinas = pagados.filter(p => p.medio === 'mp').reduce((t, p) => t + centavos(p.propina), 0)
  return { total, pagado, pagadoMp, propinas, falta: Math.max(0, total - pagado) }
}

/** Libre, abierta, pidió la cuenta, llama al mozo, pagada online (falta la venta) o por limpiar. */
export type EstadoMesaSalon = 'libre' | 'abierta' | 'cuenta' | 'llama' | 'pagada' | 'limpiar'

export interface Foto {
  sesiones: SesionCarta[]
  rondas: RondaCarta[]
  avisos: AvisoCarta[]
  pagos: PagoCarta[]
  /** 58: las comandas de esas sesiones (una por ronda y estación). */
  comandas: ComandaCarta[]
  /** Sesiones (id) que ya tienen venta en Velora (de esta PC o de otra caja). */
  conVenta: Set<string>
  /** Sesiones cerradas cuya mesa ya se limpió. */
  limpias: Set<string>
}

export const FOTO_VACIA: Foto = { sesiones: [], rondas: [], avisos: [], pagos: [], comandas: [], conVenta: new Set(), limpias: new Set() }

export interface InfoMesa {
  estado: EstadoMesaSalon
  /** La sesión abierta (o la pagada online que falta registrar). */
  sesion: SesionCarta | null
  /** Debajo del número: "4 · Juan", "Pidió la cuenta", "Llama: hielo"… */
  sub: string
  /** El llamado al mozo pendiente (titila). */
  llamado: AvisoCarta | null
}

/** Una mesa cerrada queda "por limpiar" hasta que alguien la marca, como mucho 8 horas. */
const LIMPIAR_HORAS = 8
const pendiente = (a: AvisoCarta) => a.estado === 'nuevo' || a.estado === 'mas_tarde'

/** ¿La sesión se pagó toda online y todavía no tiene su venta en Velora? */
export function faltaRegistrar(s: SesionCarta, f: Foto): boolean {
  if (f.conVenta.has(s.id) || s.venta_uid) return false
  if (s.estado === 'pagada') return true
  return s.estado === 'cerrada' && f.avisos.some(a => a.sesion_id === s.id && a.tipo === 'pagada' && a.estado !== 'atendido')
}

export function infoMesa(m: Pick<MesaPlano, 'uid' | 'personas'>, f: Foto, ahora = Date.now()): InfoMesa {
  const deLaMesa = f.sesiones.filter(s => s.mesas?.uid === m.uid).sort((a, b) => Date.parse(b.abierta_en) - Date.parse(a.abierta_en))
  const activa = deLaMesa.find(s => s.estado !== 'cerrada' && !(s.estado === 'pagada' && f.conVenta.has(s.id)))
  const avisosDe = (s: SesionCarta) => f.avisos.filter(a => a.sesion_id === s.id)
  if (activa) {
    if (faltaRegistrar(activa, f)) return { estado: 'pagada', sesion: activa, sub: 'Pagada online', llamado: null }
    const av = avisosDe(activa)
    const llamado = av.filter(a => a.tipo === 'mozo' && pendiente(a)).sort((a, b) => Date.parse(a.creado_en) - Date.parse(b.creado_en))[0] ?? null
    if (llamado) return { estado: 'llama', sesion: activa, sub: llamado.motivo ? `Llama: ${llamado.motivo.toLowerCase()}` : '¡Llama!', llamado }
    if (activa.estado === 'cuenta' || av.some(a => a.tipo === 'cuenta' && pendiente(a))) return { estado: 'cuenta', sesion: activa, sub: 'Pidió la cuenta', llamado: null }
    const personas = activa.personas ?? (activa.mesa_comensales?.length || null)
    const sub = [personas ? String(personas) : null, activa.mozo?.split(' ')[0] ?? null].filter(Boolean).join(' · ') || 'Abierta'
    return { estado: 'abierta', sesion: activa, sub, llamado: null }
  }
  const pagada = deLaMesa.find(s => faltaRegistrar(s, f))
  if (pagada) return { estado: 'pagada', sesion: pagada, sub: 'Pagada online', llamado: null }
  const ultima = deLaMesa[0]
  if (ultima && !f.limpias.has(ultima.id)) {
    const cerro = Date.parse(ultima.cerrada_en ?? ultima.abierta_en)
    if (ahora - cerro < LIMPIAR_HORAS * 3_600_000) return { estado: 'limpiar', sesion: null, sub: 'Por limpiar', llamado: null }
  }
  return { estado: 'libre', sesion: null, sub: `${m.personas}p`, llamado: null }
}

/**
 * Rondas demoradas (58: en rojo, con los tiempos de Estaciones), con sus minutos: `enviada` desde que
 * la mandaron (tiempos.confirmar); `en_cocina`, la comanda más atrasada en su estación o lista sin
 * llevar (sin comandas todavía, cuenta como Cocina desde que se confirmó).
 */
export function demoradas(rondas: RondaCarta[], cfg: Pick<ConfigCarta, 'estaciones' | 'tiempos'>, comandas: ComandaCarta[] = [], ahora = Date.now()): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rondas) {
    if (r.estado === 'enviada') {
      const seg = segundosDesde(r.enviada_en, ahora)
      if (r.enviada_en && nivelDe(seg, cfg.tiempos.confirmar) === 2) m.set(r.id, Math.floor(seg / 60))
    } else if (r.estado === 'en_cocina') {
      const cs = comandas.filter(c => c.ronda_id === r.id)
      const relojes = cs.length
        ? cs.map(c => relojComanda(c, cfg, ahora)).filter(x => x !== null)
        : [relojComanda({ id: r.id, sesion_id: r.sesion_id, ronda_id: r.id, estacion: 'cocina', estado: 'en_estacion', pedida_en: r.enviada_en, en_estacion_desde: r.confirmada_en ?? r.enviada_en, listo_en: null, servido_en: null }, cfg, ahora)!]
      const rojos = relojes.filter(x => x.nivel === 2)
      if (rojos.length) m.set(r.id, Math.floor(Math.max(...rojos.map(x => x.seg)) / 60))
    }
  }
  return m
}

/** "Juan", "Juan y Pedro", "Ana, Juan y Pedro". */
export function listaNombres(n: string[]): string {
  if (n.length <= 1) return n[0] ?? ''
  return `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`
}

/** El turno de la carta que corre ahora (los que cruzan la medianoche cuentan desde el día que empiezan). */
export function turnoAhora(turnos: Turno[], ahora = new Date()): Turno | null {
  const dia = ((ahora.getDay() + 6) % 7) + 1 // 1 = lunes
  const ayer = dia === 1 ? 7 : dia - 1
  const hhmm = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`
  for (const t of turnos) {
    if (t.desde < t.hasta) { if (t.dias.includes(dia) && hhmm >= t.desde && hhmm < t.hasta) return t }
    else if ((t.dias.includes(dia) && hhmm >= t.desde) || (t.dias.includes(ayer) && hhmm < t.hasta)) return t
  }
  return null
}

export const horaCorta = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''

export function haceCuanto(iso: string | null | undefined, ahora = Date.now()): string {
  if (!iso) return ''
  const s = Math.max(0, Math.round((ahora - Date.parse(iso)) / 1000))
  if (s < 60) return `hace ${s} s`
  const min = Math.round(s / 60)
  if (min < 60) return `hace ${min} min`
  return `hace ${Math.round(min / 60)} h`
}

/** Quién pidió cada plato: el nombre del comensal (o "Sin nombre"). */
export function nombreComensal(s: SesionCarta | undefined, id: ItemRonda['comensal_id']): string {
  if (id == null) return 'La mesa'
  return s?.mesa_comensales?.find(c => String(c.id) === String(id))?.nombre?.trim() || 'Sin nombre'
}

/** Cuántas cosas: la suma de cantidades (las que quedaron en 0 no cuentan). */
export const cosasDe = (r: RondaCarta) => (r.mesa_items ?? []).reduce((t, i) => t + Math.max(0, Number(i.cantidad) || 0), 0)
export const totalRonda = (r: RondaCarta) => (r.mesa_items ?? []).reduce((t, i) => t + importeItem(i), 0)

/** Los datos de la comanda de una ronda (con los nombres del plano). */
export function datosComanda(r: RondaCarta, s: SesionCarta | undefined, salon: string | null, reimpresion = false): DatosComanda {
  const platos: PlatoComanda[] = (r.mesa_items ?? []).map(i => ({
    cantidad: Math.max(0, Number(i.cantidad) || 0), nombre: i.nombre,
    opciones: (i.opciones ?? []).map(o => ({ nombre: o.nombre, sacar: !!o.sacar })),
    observacion: i.observacion, sector: i.sector || null,
  }))
  return {
    mesa: s?.mesas?.numero ?? '?', salon, ronda: r.numero, hora: horaCorta(r.confirmada_en ?? r.enviada_en ?? new Date().toISOString()),
    mozo: s?.mozo ?? null, observacionMesa: r.observaciones, platos, reimpresion,
  }
}

/** Una fila de "Lo último de los pedidos": una ronda o un aviso. */
export interface FilaFeed {
  clave: string
  en: string
  salonUid: string | null
  mesa: string
  texto: string
  estado: string
  tono: 'acento' | 'error' | 'alerta' | 'info' | 'ok' | 'neutro'
  /** Demorada (rojo). */
  demora: boolean
  /** La ronda, para "Ver". */
  ronda: RondaCarta | null
}

const quienes = (r: RondaCarta, s: SesionCarta | undefined) => {
  const n = [...new Set((r.mesa_items ?? []).filter(i => Number(i.cantidad) > 0).map(i => nombreComensal(s, i.comensal_id)))]
    .filter(x => x !== 'La mesa' && x !== 'Sin nombre')
  return n.length ? ` (${listaNombres(n)})` : ''
}
const cosas = (n: number) => `${n} ${n === 1 ? 'cosa' : 'cosas'}`

/** Lo último que pasó en las mesas, lo más nuevo primero (con `conDemoras`, las demoras en rojo). */
export function filasFeed(f: Foto, cfg: Pick<ConfigCarta, 'estaciones' | 'tiempos'>, conDemoras = true, ahora = Date.now()): FilaFeed[] {
  const dem = conDemoras ? demoradas(f.rondas, cfg, f.comandas, ahora) : new Map<string, number>()
  const sesion = (id: string | null) => f.sesiones.find(s => s.id === id)
  const filas: FilaFeed[] = []
  for (const r of f.rondas) {
    const s = sesion(r.sesion_id)
    const base = { salonUid: s?.mesas?.salon_uid ?? null, mesa: s?.mesas?.numero ?? '?', ronda: r }
    const min = dem.get(r.id)
    if (r.estado === 'enviada') filas.push({ ...base, clave: `r${r.id}`, en: r.enviada_en ?? '', texto: `Envió la ronda ${r.numero} · ${cosas(cosasDe(r))}${quienes(r, s)}`, estado: min != null ? `Espera hace ${min} min` : 'Por confirmar', tono: min != null ? 'error' : 'acento', demora: min != null })
    else if (r.estado === 'en_cocina') filas.push({ ...base, clave: `r${r.id}`, en: r.confirmada_en ?? r.enviada_en ?? '', texto: min != null ? `Ronda ${r.numero} · lleva ${min} min sin llegar a la mesa` : `Ronda ${r.numero} confirmada · salió en ${textoSectores(r, undefined, cfg.estaciones)}${r.mensaje ? ' · lo cambió el mozo' : ''}`, estado: min != null ? 'Demorado' : 'En la cocina', tono: min != null ? 'error' : 'info', demora: min != null })
    else if (r.estado === 'servida') filas.push({ ...base, clave: `r${r.id}`, en: r.servida_en ?? r.enviada_en ?? '', texto: `Ronda ${r.numero} entregada en la mesa`, estado: 'Listo', tono: 'ok', demora: false })
    else filas.push({ ...base, clave: `r${r.id}`, en: r.enviada_en ?? '', texto: `Ronda ${r.numero} rechazada${r.motivo ? ` · ${r.motivo}` : ''}`, estado: 'Rechazada', tono: 'neutro', demora: false })
  }
  for (const a of f.avisos) {
    const s = sesion(a.sesion_id)
    const base = { clave: `a${a.id}`, en: a.creado_en, salonUid: a.mesas?.salon_uid ?? null, mesa: a.mesas?.numero ?? '?', demora: false, ronda: null }
    const hecho = a.estado === 'atendido'
    switch (a.tipo) {
      case 'mozo': filas.push({ ...base, texto: `Llamó al mozo${a.motivo ? ` · ${a.motivo.toLowerCase()}` : ''}`, estado: hecho ? 'Atendido' : a.estado === 'avisado' ? `Va ${a.a_quien ?? 'un mozo'}` : 'Sin atender', tono: hecho || a.estado === 'avisado' ? 'ok' : 'error' }); break
      case 'abrio': filas.push({ ...base, texto: `Se abrió desde el QR${s?.personas ? ` · ${s.personas} personas` : ''}${s?.mesa_comensales?.[0]?.nombre ? ` (${s.mesa_comensales[0].nombre})` : ''}`, estado: 'Mesa abierta', tono: 'acento' }); break
      case 'llegamos': filas.push({ ...base, texto: 'Avisaron que se sentaron', estado: hecho ? 'Atendido' : 'Abrir la mesa', tono: hecho ? 'ok' : 'acento' }); break
      case 'cuenta': filas.push({ ...base, texto: 'Pidió la cuenta', estado: 'Cuenta', tono: 'alerta' }); break
      case 'pagar_en_mesa': filas.push({ ...base, texto: 'Pidió la cuenta · paga en la mesa', estado: 'Cuenta', tono: 'alerta' }); break
      case 'pagada': filas.push({ ...base, texto: 'Pagó todo con Mercado Pago', estado: f.conVenta.has(a.sesion_id ?? '') ? 'Registrada' : 'Falta la venta', tono: f.conVenta.has(a.sesion_id ?? '') ? 'ok' : 'alerta' }); break
    }
  }
  return filas.sort((x, y) => (y.en || '').localeCompare(x.en || ''))
}

// ── La copia de esta PC ──────────────────────────────────────────────────────

const parsear = <T>(datos: string): T | null => { try { return JSON.parse(datos) as T } catch { return null } }

/** Los mozos disponibles: con fichaje, los que ficharon hoy y no salieron; si no, todos los mozos. */
export async function mozosDisponibles(): Promise<{ id: number; nombre: string; uid: string | null }[]> {
  const db = await getDb()
  const mozos = await db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM empleados WHERE activo = 1 AND mozo = 1 ORDER BY nombre COLLATE NOCASE')
  let lista = mozos
  if (mozos.length && await fichajeActivo()) {
    const f = await db.select<{ empleado_id: number }[]>(`SELECT DISTINCT empleado_id FROM fichajes WHERE fecha = ? AND entrada IS NOT NULL AND salida IS NULL`, [fechaLocal()])
    const fichados = new Set(f.map(x => x.empleado_id))
    const presentes = mozos.filter(m => fichados.has(m.id))
    // Si nadie fichó (no usan el PIN para entrar), se ofrecen todos.
    if (presentes.length) lista = presentes
  }
  const uids = await uidsDe(db, 'empleados', lista.map(m => m.id)).catch(() => [] as (string | null)[])
  return lista.map((m, i) => ({ ...m, uid: uids[i] ?? null }))
}

/** Lo que muestran El salón y Pedidos de la carta: lo abierto y lo de las últimas 16 horas. */
export async function leerFoto(): Promise<Foto> {
  const db = await getDb()
  const desde = new Date(Date.now() - 16 * 3_600_000).toISOString()
  const ss = await db.select<{ datos: string; limpia: number | null }[]>(
    `SELECT datos, limpia FROM carta_sesiones WHERE estado <> 'cerrada' OR COALESCE(cerrada_en, abierta_en) >= ? ORDER BY abierta_en`, [desde])
  const sesiones = ss.flatMap(f => { const s = parsear<SesionCarta>(f.datos); return s ? [s] : [] })
  const ids = sesiones.map(s => s.id)
  const marcas = ids.map(() => '?').join(', ')
  const rondas = ids.length ? (await db.select<{ datos: string }[]>(`SELECT datos FROM carta_rondas WHERE sesion_id IN (${marcas}) ORDER BY enviada_en`, ids))
    .flatMap(f => { const r = parsear<RondaCarta>(f.datos); return r ? [r] : [] }) : []
  const pagos = ids.length ? (await db.select<{ datos: string }[]>(`SELECT datos FROM carta_pagos WHERE sesion_id IN (${marcas})`, ids))
    .flatMap(f => { const p = parsear<PagoCarta>(f.datos); return p ? [p] : [] }) : []
  const avisos = (await db.select<{ datos: string }[]>(`SELECT datos FROM carta_avisos WHERE estado <> 'atendido' OR creado_en >= ? ORDER BY creado_en`, [desde]))
    .flatMap(f => { const a = parsear<AvisoCarta>(f.datos); return a ? [a] : [] })
  const comandas = ids.length ? (await db.select<{ datos: string }[]>(`SELECT datos FROM carta_comandas WHERE sesion_id IN (${marcas}) ORDER BY pedida_en`, ids))
    .flatMap(f => { const c = parsear<ComandaCarta>(f.datos); return c ? [c] : [] }) : []
  const conVenta = new Set<string>()
  if (ids.length) {
    for (const v of await db.select<{ s: string }[]>(`SELECT carta_sesion_id AS s FROM ventas_pos WHERE carta_sesion_id IN (${marcas})`, ids)) conVenta.add(v.s)
  }
  const limpias = new Set(ss.flatMap(f => { const s = parsear<SesionCarta>(f.datos); return s && f.limpia ? [s.id] : [] }))
  return { sesiones, rondas, avisos, pagos, comandas, conVenta, limpias }
}

export interface Novedades {
  /** Rondas que llegaron para confirmar. */
  rondas: RondaCarta[]
  /** Rondas que llegaron ya en la cocina (mozo_confirma apagado). */
  directas: RondaCarta[]
  avisos: AvisoCarta[]
}

/** Guarda lo que trajo `traer`. Devuelve lo nuevo (para sonar y avisar). */
export async function aplicarTraer(r: RespuestaTraer): Promise<Novedades> {
  const db = await getDb()
  const nov: Novedades = { rondas: [], directas: [], avisos: [] }
  for (const s of r.sesiones ?? []) {
    await db.execute(
      `INSERT INTO carta_sesiones (id, mesa_uid, estado, datos, abierta_en, cerrada_en) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET mesa_uid = excluded.mesa_uid, estado = excluded.estado, datos = excluded.datos, abierta_en = excluded.abierta_en, cerrada_en = excluded.cerrada_en`,
      [s.id, s.mesas?.uid ?? null, s.estado, JSON.stringify(s), s.abierta_en, s.cerrada_en])
  }
  for (const x of r.rondas ?? []) {
    const [ya] = await db.select<{ estado: string }[]>('SELECT estado FROM carta_rondas WHERE id = ?', [x.id])
    await db.execute(
      `INSERT INTO carta_rondas (id, sesion_id, estado, datos, enviada_en) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET sesion_id = excluded.sesion_id, estado = excluded.estado, datos = excluded.datos, enviada_en = excluded.enviada_en`,
      [x.id, x.sesion_id, x.estado, JSON.stringify(x), x.enviada_en])
    if (!ya && x.estado === 'enviada') nov.rondas.push(x)
    if (!ya && x.estado === 'en_cocina') nov.directas.push(x)
  }
  for (const a of r.avisos ?? []) {
    const [ya] = await db.select<{ estado: string }[]>('SELECT estado FROM carta_avisos WHERE id = ?', [a.id])
    await db.execute(
      `INSERT INTO carta_avisos (id, sesion_id, mesa_uid, tipo, estado, datos, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET sesion_id = excluded.sesion_id, mesa_uid = excluded.mesa_uid, tipo = excluded.tipo, estado = excluded.estado, datos = excluded.datos`,
      [a.id, a.sesion_id, a.mesas?.uid ?? null, a.tipo, a.estado, JSON.stringify(a), a.creado_en])
    if (!ya && a.estado === 'nuevo') nov.avisos.push(a)
  }
  for (const p of r.pagos ?? []) {
    await db.execute(
      `INSERT INTO carta_pagos (id, sesion_id, estado, medio, datos) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET sesion_id = excluded.sesion_id, estado = excluded.estado, medio = excluded.medio, datos = excluded.datos`,
      [p.id, p.sesion_id, p.estado, p.medio, JSON.stringify(p)])
  }
  for (const c of r.comandas ?? []) await guardarCopiaComanda(c)
  return nov
}

async function guardarCopiaComanda(c: ComandaCarta): Promise<void> {
  const db = await getDb()
  await db.execute(
    `INSERT INTO carta_comandas (id, sesion_id, ronda_id, estacion, estado, datos, pedida_en) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET sesion_id = excluded.sesion_id, ronda_id = excluded.ronda_id, estacion = excluded.estacion, estado = excluded.estado, datos = excluded.datos, pedida_en = excluded.pedida_en`,
    [c.id, c.sesion_id, c.ronda_id, c.estacion, c.estado, JSON.stringify(c), c.pedida_en])
}

/** Borra la copia de las sesiones cerradas hace más de 30 días (como Supabase). */
export async function limpiarViejas(ahora = Date.now()): Promise<void> {
  const db = await getDb()
  const tope = new Date(ahora - 30 * 86_400_000).toISOString()
  const viejas = await db.select<{ id: string }[]>(`SELECT id FROM carta_sesiones WHERE estado = 'cerrada' AND COALESCE(cerrada_en, abierta_en) < ?`, [tope])
  for (const v of viejas) {
    await db.execute('DELETE FROM carta_rondas WHERE sesion_id = ?', [v.id])
    await db.execute('DELETE FROM carta_pagos WHERE sesion_id = ?', [v.id])
    await db.execute('DELETE FROM carta_avisos WHERE sesion_id = ?', [v.id])
    await db.execute('DELETE FROM carta_comandas WHERE sesion_id = ?', [v.id])
    await db.execute('DELETE FROM carta_sesiones WHERE id = ?', [v.id])
  }
  await db.execute(`DELETE FROM carta_avisos WHERE sesion_id IS NULL AND creado_en < ?`, [tope])
}

// ── Estado para las pantallas, el menú y el cartel ───────────────────────────

export interface EventoSalon { salonUid: string | null; titulo: string; detalle: string }

export const useSalon = create<{
  /** Sube con cada cambio: las pantallas vuelven a leer. */
  version: number
  /** Rondas por confirmar (el número del menú). */
  porConfirmar: number
  /** Recibiendo: la carta está activa. */
  activa: boolean
  config: ConfigCarta
  /** Pantallas abiertas que piden traer cada 20 s. */
  mirando: number
  error: string | null
  /** Llamados al mozo que esperan respuesta, en fila (el cartel muestra el primero). */
  llamados: AvisoCarta[]
  /** "Más tarde": el cartel no muestra ese llamado hasta esa hora (ms; 2 minutos después). */
  masTarde: Record<number, number>
  /** Lo último que pasó (para el aviso "En Patio · no lo estás viendo"). */
  ultimo: (EventoSalon & { n: number }) | null
  /** 58: la hora del servidor menos la de esta PC (ms). Los cronómetros cuentan con Date.now() + desfase. */
  desfase: number
  /** 58: el timbre (Realtime) está conectado: "En vivo"; si no, el sondeo de 20 s. */
  timbre: boolean
}>(() => ({ version: 0, porConfirmar: 0, activa: false, config: completarCarta(null), mirando: 0, error: null, llamados: [], masTarde: {}, ultimo: null, desfase: 0, timbre: false }))

/** La hora del servidor (ms), para los cronómetros: no depende del reloj de la PC. */
export const ahoraServidor = () => Date.now() + useSalon.getState().desfase

const cambio = () => useSalon.setState(s => ({ version: s.version + 1 }))

async function recontar(): Promise<void> {
  const db = await getDb()
  const [f] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM carta_rondas r JOIN carta_sesiones s ON s.id = r.sesion_id
    WHERE r.estado = 'enviada' AND s.estado <> 'cerrada'`)
  const avisos = (await db.select<{ datos: string }[]>(`SELECT datos FROM carta_avisos WHERE tipo = 'mozo' AND estado IN ('nuevo', 'mas_tarde') ORDER BY creado_en`))
    .flatMap(x => { const a = parsear<AvisoCarta>(x.datos); return a ? [a] : [] })
  useSalon.setState({ porConfirmar: Number(f?.n ?? 0), llamados: avisos })
}

/** Abre o cierra una pantalla que mira el salón (trae cada 20 s mientras haya alguna). */
export function mirarSalon(): () => void {
  useSalon.setState(s => ({ mirando: s.mirando + 1 }))
  void traerSalon()
  return () => useSalon.setState(s => ({ mirando: Math.max(0, s.mirando - 1) }))
}

// ── Traer ───────────────────────────────────────────────────────────────────

let enCurso: Promise<void> | null = null
let otraVez = false

/** Trae lo nuevo (una vez a la vez; si piden de nuevo mientras trae, vuelve a traer al terminar). */
export function traerSalon(): Promise<void> {
  if (enCurso) { otraVez = true; return enCurso }
  enCurso = (async () => {
    do { otraVez = false; await traer() } while (otraVez)
  })().finally(() => { enCurso = null })
  return enCurso
}

/** El salón corre con la función Gastronomía y el modo "Salón con mesas" (lo mira iniciarSalon). */
let habilitado = false

async function traer(): Promise<void> {
  const g = await leerGuardadoCarta()
  const activa = habilitado && g.activa
  useSalon.setState({ activa, config: completarCarta(g.local?.carta_config) })
  if (!activa) { await recontar(); return }
  let cursor = g.cursor ?? 0
  const inicial = cursor === 0
  const todas: Novedades = { rondas: [], directas: [], avisos: [] }
  try {
    for (let vuelta = 0; vuelta < 50; vuelta++) {
      const antes = Date.now()
      const r = await remoto.traer(cursor)
      const desfase = desfaseDe(r.ahora, antes, Date.now())
      if (desfase !== null) useSalon.setState({ desfase })
      // 61: lo que pidieron las mesas gasta las porciones contadas.
      const n = r.rondas?.length ? await cuidandoPorciones(() => aplicarTraer(r)) : await aplicarTraer(r)
      todas.rondas.push(...n.rondas); todas.directas.push(...n.directas); todas.avisos.push(...n.avisos)
      const nuevo = Number(r.cursor_nuevo)
      const avanzo = Number.isFinite(nuevo) && nuevo > cursor
      if (avanzo) {
        cursor = nuevo
        await cambiarGuardadoCarta(c => ({ ...c, cursor }))
      }
      if (!r.hay_mas || !avanzo) break
    }
    useSalon.setState({ error: null })
  } catch (e) {
    useSalon.setState({ error: mensajeSalon(e) })
  }
  const db = await getDb()
  if (inicial) {
    // La primera vez: lo viejo no suena ni se imprime, y las mesas cerradas no quedan "por limpiar"
    // (58: si solo se volvió a traer todo para las comandas, las que estaban por limpiar siguen así).
    await db.execute(`UPDATE carta_rondas SET impresa = 1`)
    if (!g.recargar) await db.execute(`UPDATE carta_sesiones SET limpia = 1 WHERE estado = 'cerrada'`)
    if (g.recargar && cursor > 0) await cambiarGuardadoCarta(c => ({ ...c, recargar: false }))
  } else {
    await despuesDeTraer(todas)
  }
  await recontar()
  cambio()
}

/** Lo que se hace con lo nuevo: sonar, avisar, imprimir lo que llega directo y cerrar llamados viejos. */
async function despuesDeTraer(n: Novedades): Promise<void> {
  const f = await leerFoto()
  const plano = await leerPlano().catch(() => null)
  const salonDe = (uid: string | null | undefined) => plano?.salones.find(s => s.uid === uid)?.nombre ?? null
  const sesionDe = (id: string | null) => f.sesiones.find(s => s.id === id)

  // Un llamado ya "avisado" se da por atendido cuando la mesa envía otra cosa.
  const deSesiones = new Set([...n.rondas, ...n.directas].map(r => r.sesion_id).concat(n.avisos.map(a => a.sesion_id ?? '')))
  for (const a of f.avisos) {
    if (a.tipo === 'mozo' && a.estado === 'avisado' && a.sesion_id && deSesiones.has(a.sesion_id) && !n.avisos.some(x => x.id === a.id)) {
      await marcarAviso(a, 'atendido').catch(e => console.error('salón: llamado atendido', e))
    }
  }
  // Mesa pagada que ya tiene su venta: el aviso no hace falta.
  for (const a of n.avisos) if (a.tipo === 'pagada' && a.sesion_id && f.conVenta.has(a.sesion_id)) await marcarAviso(a, 'atendido').catch(() => {})

  // Con "va directo a la cocina": la comanda sale una sola vez, en la PC que publica. (Con el mozo
  // confirmando, una ronda que llega ya en la cocina la confirmó otra caja, que la imprimió.)
  const directo = !useSalon.getState().config.pedidos.mozo_confirma
  if (!directo) n.directas = []
  if (n.directas.length && await esPublicador()) {
    const db = await getDb()
    for (const r of n.directas) {
      const reciente = r.enviada_en && Date.now() - Date.parse(r.enviada_en) < 15 * 60_000
      const [ya] = await db.select<{ impresa: number }[]>('SELECT impresa FROM carta_rondas WHERE id = ?', [r.id])
      if (!reciente || ya?.impresa) continue
      await db.execute('UPDATE carta_rondas SET impresa = 1 WHERE id = ?', [r.id])
      const s = sesionDe(r.sesion_id)
      const res = await imprimirComandas(datosComanda(r, s, salonDe(s?.mesas?.salon_uid)))
      const aviso = avisoComandas(res)
      if (aviso) useSalon.setState({ error: aviso })
    }
  }

  // Sonido y aviso (solo para quien ve Gastronomía).
  if (!puede('gastronomia', 'ver')) return
  const eventos: EventoSalon[] = []
  for (const r of n.rondas) {
    const s = sesionDe(r.sesion_id)
    eventos.push({ salonUid: s?.mesas?.salon_uid ?? null, titulo: `Mesa ${s?.mesas?.numero ?? '?'} · Envió la ronda ${r.numero}`, detalle: `${cosasDe(r)} ${cosasDe(r) === 1 ? 'cosa' : 'cosas'} · por confirmar` })
  }
  for (const r of n.directas) {
    const s = sesionDe(r.sesion_id)
    eventos.push({ salonUid: s?.mesas?.salon_uid ?? null, titulo: `Mesa ${s?.mesas?.numero ?? '?'} · Envió la ronda ${r.numero}`, detalle: `${cosasDe(r)} ${cosasDe(r) === 1 ? 'cosa' : 'cosas'} · va directo a la cocina` })
  }
  for (const a of n.avisos) {
    if (a.tipo === 'mozo') continue // tiene su cartel
    eventos.push({ salonUid: a.mesas?.salon_uid ?? null, titulo: `Mesa ${a.mesas?.numero ?? '?'} · ${tituloAviso(a)}`, detalle: detalleAviso(a, sesionDe(a.sesion_id)) })
  }
  if (eventos.length) sonarDingDing(70) // los llamados al mozo suenan con su cartel
  if (eventos.length) useSalon.setState(s => ({ ultimo: { ...eventos[eventos.length - 1], n: (s.ultimo?.n ?? 0) + 1 } }))
}

export function tituloAviso(a: AvisoCarta): string {
  switch (a.tipo) {
    case 'mozo': return 'Llama al mozo'
    case 'cuenta': return 'Pidió la cuenta'
    case 'abrio': return 'Se abrió desde el QR'
    case 'llegamos': return 'Llegaron a la mesa'
    case 'pagar_en_mesa': return 'Paga en la mesa'
    case 'pagada': return 'Mesa pagada'
  }
}

export function detalleAviso(a: AvisoCarta, s: SesionCarta | undefined): string {
  switch (a.tipo) {
    case 'mozo': return a.motivo ? `Para qué: ${a.motivo}` : 'Que venga a la mesa'
    case 'cuenta': return 'Llevá la cuenta, o la pagan desde el celular.'
    case 'abrio': {
      const quien = s?.mesa_comensales?.[0]?.nombre
      return `${s?.personas ? `${s.personas} personas · ` : ''}${quien ? `la abrió ${quien}. ` : ''}Asignala o pasá a saludar.`
    }
    case 'llegamos': return 'Avisaron que se sentaron: abrí la mesa.'
    case 'pagar_en_mesa': return 'Llevá la cuenta y el posnet o el QR.'
    case 'pagada': return 'Pagaron todo con Mercado Pago: falta registrar la venta.'
  }
}

/** El botón de cada aviso en El salón. */
export const BOTON_AVISO: Record<TipoAviso, string> = {
  mozo: 'Atender', cuenta: 'Cobrar la mesa', abrio: 'Asignar mozo', llegamos: 'Abrir mesa', pagar_en_mesa: 'Ver', pagada: 'Registrar venta',
}

// ── Arrancar ────────────────────────────────────────────────────────────────

/**
 * Arranca el salón (App, con la licencia activa): mira en Supabase si la carta está activa y su
 * timbre, trae lo nuevo, y después cada 60 s (20 s con las pantallas abiertas) y al sonar el timbre.
 */
export function iniciarSalon(): () => void {
  let vivo = true
  let pararTimbre: (() => void) | null = null
  let canal: string | null = null
  let junta: ReturnType<typeof setTimeout> | null = null
  const alSonar = () => {
    if (junta) return
    junta = setTimeout(() => { junta = null; void traerSalon() }, 1_000)
  }
  const refrescar = async () => {
    habilitado = (moduloPrendido('salon') || moduloPrendido('carta')) && conSalon(await leerConfigGastronomia())
    if (!habilitado) { useSalon.setState({ activa: false, timbre: false }); pararTimbre?.(); pararTimbre = null; canal = null; return }
    const g = await leerGuardadoCarta()
    // Con 1 PC solo se activa desde esta PC; con varias, otra PC la pudo prender.
    if (!g.activa && !esMultilocal(await leerInfoCajas())) { useSalon.setState({ activa: false }); return }
    const { local, timbre } = await estadoCarta()
    const n = await cambiarGuardadoCarta(k => ({ ...k, local, activa: local.carta_activa, timbre }))
    useSalon.setState({ activa: n.activa, config: completarCarta(local.carta_config) })
    if (!vivo) return
    const quiere = n.activa && timbre ? timbre.canal : null
    if (quiere !== canal) {
      pararTimbre?.(); pararTimbre = null; canal = quiere
      useSalon.setState({ timbre: false })
      if (quiere && timbre) {
        const { conectarTimbre } = await import('./timbre')
        if (vivo) pararTimbre = conectarTimbre(timbre.canal, timbre.evento, alSonar, conectado => useSalon.setState({ timbre: conectado }))
      }
    }
  }
  void (async () => {
    await refrescar().catch(e => useSalon.setState({ error: mensajeSalon(e) }))
    await limpiarViejas().catch(() => {})
    if (vivo) await traerSalon()
  })()
  let ultimo = Date.now()
  const t = setInterval(() => {
    const cada = useSalon.getState().mirando > 0 ? 20_000 : 60_000
    if (Date.now() - ultimo < cada - 500) return
    ultimo = Date.now()
    void traerSalon()
  }, 5_000)
  const t2 = setInterval(() => { void refrescar().catch(() => {}) }, 5 * 60_000)
  return () => { vivo = false; clearInterval(t); clearInterval(t2); if (junta) clearTimeout(junta); pararTimbre?.(); useSalon.setState({ timbre: false }) }
}

// ── Acciones ────────────────────────────────────────────────────────────────

async function guardarCopiaRonda(r: RondaCarta, impresa?: boolean): Promise<void> {
  const db = await getDb()
  await db.execute(`UPDATE carta_rondas SET estado = ?, datos = ?${impresa ? ', impresa = 1' : ''} WHERE id = ?`, [r.estado, JSON.stringify(r), r.id])
}
async function guardarCopiaAviso(a: AvisoCarta): Promise<void> {
  const db = await getDb()
  await db.execute('UPDATE carta_avisos SET estado = ?, datos = ? WHERE id = ?', [a.estado, JSON.stringify(a), a.id])
}

/** Abre una mesa (o le asigna mozo y personas a una abierta desde el QR). */
export async function abrirMesa(m: { uid: string; numero: string }, personas: number | null, mozo: { nombre: string; uid: string | null } | null): Promise<void> {
  await remoto.abrir({ mesa_uid: m.uid, personas, mozo_uid: mozo?.uid ?? null, mozo: mozo?.nombre ?? null })
  await registrarActividad({ modulo: 'Gastronomía', accion: 'Abrió una mesa', detalle: `Mesa ${m.numero}${personas ? ` · ${personas} personas` : ''}${mozo ? ` · ${mozo.nombre}` : ''}` })
  await traerSalon()
}

/** Cierra la mesa sin venta (pidió el permiso de anular ventas antes). */
export async function cerrarSinCobrar(m: { uid: string; numero: string }, autorizo: string): Promise<void> {
  await remoto.cerrar(m.uid, null)
  await registrarActividad({ modulo: 'Gastronomía', accion: 'Cerró una mesa sin cobrar', detalle: `Mesa ${m.numero} · autorizó ${autorizo}` })
  await traerSalon()
}

/** "Mesa limpia": la mesa vuelve a libre. */
export async function marcarLimpia(mesaUid: string): Promise<void> {
  const db = await getDb()
  await db.execute(`UPDATE carta_sesiones SET limpia = 1 WHERE mesa_uid = ? AND estado = 'cerrada'`, [mesaUid])
  cambio()
}

export async function marcarAviso(a: AvisoCarta, estado: 'avisado' | 'atendido' | 'mas_tarde', aQuien?: string | null): Promise<void> {
  await remoto.aviso(a.id, estado, aQuien ?? a.a_quien ?? null)
  await guardarCopiaAviso({ ...a, estado, a_quien: aQuien ?? a.a_quien ?? null })
  if (estado === 'mas_tarde') useSalon.setState(s => ({ masTarde: { ...s.masTarde, [a.id]: Date.now() + 2 * 60_000 } }))
  await recontar()
  cambio()
}

/** Las comandas de la ronda (con los nombres del plano); marca la ronda como impresa. */
async function imprimirRonda(r: RondaCarta, reimpresion = false): Promise<ResultadoComandas> {
  const f = await leerFoto()
  const s = f.sesiones.find(x => x.id === r.sesion_id)
  const plano = await leerPlano().catch(() => null)
  const salon = plano?.salones.find(x => x.uid === s?.mesas?.salon_uid)?.nombre ?? null
  return imprimirComandas(datosComanda(r, s, salon, reimpresion))
}

export async function confirmarRonda(r: RondaCarta): Promise<ResultadoComandas> {
  await remoto.confirmar(r.id)
  const nueva: RondaCarta = { ...r, estado: 'en_cocina', confirmada_en: new Date().toISOString() }
  await cuidandoPorciones(() => guardarCopiaRonda(nueva, true))
  const res = await imprimirRonda(nueva)
  await recontar(); cambio()
  void traerSalon() // 58: enseguida, para ver las comandas nuevas
  return res
}

export async function cambiarRonda(r: RondaCarta, cantidades: Map<number, number>, mensaje: string | null): Promise<ResultadoComandas> {
  const items = (r.mesa_items ?? []).map(i => ({ id: i.id, cantidad: cantidades.get(i.id) ?? i.cantidad }))
  await remoto.cambiar(r.id, items, mensaje?.trim() || null)
  const nueva: RondaCarta = {
    ...r, estado: 'en_cocina', confirmada_en: r.confirmada_en ?? new Date().toISOString(), mensaje: mensaje?.trim() || null,
    mesa_items: (r.mesa_items ?? []).map(i => {
      const q = cantidades.get(i.id) ?? i.cantidad
      return q === i.cantidad ? i : { ...i, cantidad: q, total: centavos(i.precio) * q, pedida: i.pedida ?? i.cantidad }
    }),
  }
  await cuidandoPorciones(() => guardarCopiaRonda(nueva, true))
  const res = await imprimirRonda(nueva)
  await recontar(); cambio()
  void traerSalon() // 58: enseguida, para ver las comandas nuevas
  return res
}

export async function rechazarRonda(r: RondaCarta, motivo: string): Promise<void> {
  const m = motivo.trim()
  if (!m) throw new Error('Elegí o escribí por qué no se puede.')
  await remoto.rechazar(r.id, m)
  await guardarCopiaRonda({ ...r, estado: 'rechazada', motivo: m })
  await recontar(); cambio()
  void traerSalon()
}

/** Las estaciones de la ronda que todavía no tocaron Listo (uid). */
export const sinListo = (r: RondaCarta, comandas: ComandaCarta[]): string[] =>
  comandas.filter(c => c.ronda_id === r.id && (c.estado === 'esperando' || c.estado === 'en_estacion')).map(c => c.estacion)

/** 61: lo que se pregunta siempre antes de «Ya está en la mesa» (Pedidos de la carta → Más). */
export const confirmarServida = (ronda: number) => `¿La ronda ${ronda} ya está en la mesa? Se marcan como servidas todas sus estaciones.`

/** "Ya está en la mesa": la ronda entera, con todas sus estaciones. Queda en el historial quién lo tocó. */
export async function rondaServida(r: RondaCarta, mesa: string, faltaban: string[] = []): Promise<void> {
  await remoto.servida(r.id)
  await guardarCopiaRonda({ ...r, estado: 'servida', servida_en: new Date(ahoraServidor()).toISOString() })
  await registrarActividad({ modulo: 'Gastronomía', accion: 'Marcó una ronda en la mesa', detalle: `Mesa ${mesa} · Ronda ${r.numero}${faltaban.length ? ` · sin Listo en ${listaNombres(faltaban)}` : ''}` })
  cambio()
  void traerSalon()
}

/**
 * 58: "Listo" (desde en_estacion) y "En la mesa" (desde en_estacion o listo) de una comanda. Responde
 * al instante: la copia de esta PC cambia antes de llamar a Supabase; si falla, vuelve como estaba y
 * lanza. Después trae (la ronda pasa sola a servida cuando todas sus comandas están en la mesa).
 */
export async function marcarComanda(c: ComandaCarta, que: 'listo' | 'servido'): Promise<void> {
  const ahora = new Date(ahoraServidor()).toISOString()
  const nueva: ComandaCarta = que === 'listo'
    ? { ...c, estado: 'listo', listo_en: ahora }
    : { ...c, estado: 'servido', servido_en: ahora, listo_en: c.listo_en ?? ahora }
  await guardarCopiaComanda(nueva)
  cambio()
  try {
    await (que === 'listo' ? remoto.comandaListo(c.id) : remoto.comandaServida(c.id))
  } catch (e) {
    await guardarCopiaComanda(c)
    cambio()
    void traerSalon()
    throw e
  }
  void traerSalon()
}

export const reimprimirRonda = (r: RondaCarta) => imprimirRonda(r, true)

/** Las estaciones de una ronda, para "Al confirmar sale la comanda en: Cocina (2) y Barra (1)". */
export function textoSectores(r: RondaCarta, cantidades?: Map<number, number>, estaciones?: EstacionComanda[]): string {
  const n = new Map<string, number>()
  for (const i of r.mesa_items ?? []) {
    const u = estacionDePlato(i.sector, estaciones)
    n.set(u, (n.get(u) ?? 0) + (cantidades?.get(i.id) ?? Math.max(0, Number(i.cantidad) || 0)))
  }
  const platos: PlatoComanda[] = (r.mesa_items ?? []).map(i => ({ cantidad: cantidades?.get(i.id) ?? i.cantidad, nombre: i.nombre, opciones: [], observacion: null, sector: i.sector }))
  return listaNombres(sectoresDe(platos, estaciones).map(u => `${nombreEstacion(u, estaciones)} (${n.get(u) ?? 0})`))
}

// ── Cobrar la mesa (lo llama el punto de venta) ─────────────────────────────

/** La sesión con sus rondas y pagos, leídos de la copia de esta PC. */
export async function leerSesion(id: string): Promise<{ sesion: SesionCarta; rondas: RondaCarta[]; pagos: PagoCarta[]; salon: string | null } | null> {
  const db = await getDb()
  const [s] = await db.select<{ datos: string }[]>('SELECT datos FROM carta_sesiones WHERE id = ?', [id])
  const sesion = s ? parsear<SesionCarta>(s.datos) : null
  if (!sesion) return null
  const rondas = (await db.select<{ datos: string }[]>('SELECT datos FROM carta_rondas WHERE sesion_id = ? ORDER BY enviada_en', [id])).flatMap(f => { const r = parsear<RondaCarta>(f.datos); return r ? [r] : [] })
  const pagos = (await db.select<{ datos: string }[]>('SELECT datos FROM carta_pagos WHERE sesion_id = ?', [id])).flatMap(f => { const p = parsear<PagoCarta>(f.datos); return p ? [p] : [] })
  const plano: Plano | null = await leerPlano().catch(() => null)
  return { sesion, rondas, pagos, salon: plano?.salones.find(x => x.uid === sesion.mesas?.salon_uid)?.nombre ?? null }
}

/**
 * Después de confirmar la venta de la mesa (posStore): los "pago en la mesa" pendientes quedan
 * pagados (el celular lo ve), la sesión se cierra con su venta y la mesa queda por limpiar. Sin
 * internet, la venta igual queda hecha; la mesa se cierra desde El salón.
 */
export async function despuesDeCobrarMesa(sesionId: string, mesaUid: string, ventaId: number): Promise<void> {
  const db = await getDb()
  try {
    const pend = await db.select<{ id: string }[]>(`SELECT id FROM carta_pagos WHERE sesion_id = ? AND medio = 'mesa' AND estado = 'pendiente'`, [sesionId])
    for (const p of pend) await remoto.pago(p.id, 'pagado').catch(e => console.error('salón: pago en la mesa', e))
    const [uid] = await uidsDe(db, 'ventas_pos', [ventaId])
    await remoto.cerrar(mesaUid, uid ?? null)
    // Si Supabase ya la había cerrado sola (pagada online), el aviso "Mesa pagada" queda atendido.
    const avisos = await db.select<{ datos: string }[]>(`SELECT datos FROM carta_avisos WHERE sesion_id = ? AND estado <> 'atendido'`, [sesionId])
    for (const f of avisos) { const a = parsear<AvisoCarta>(f.datos); if (a) await marcarAviso(a, 'atendido').catch(() => {}) }
  } catch (e) { console.error('salón: cerrar la mesa cobrada', e) }
  await traerSalon()
}

/** Para la ronda del detalle: la sesión y el salón. */
export function contexto(f: Foto, plano: Plano | null, sesionId: string) {
  const s = f.sesiones.find(x => x.id === sesionId)
  return { sesion: s, salon: plano?.salones.find(x => x.uid === s?.mesas?.salon_uid)?.nombre ?? null }
}
