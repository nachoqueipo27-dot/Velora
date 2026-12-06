import { create } from 'zustand'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { getDb } from '../db'
import { leerInfoCajas, type InfoCajas } from './miCaja'
import { localesDelStock, useCompartirStore } from './compartir'

// El alcance de Finanzas, Reportes, Caja (cierre del mes) e Inicio (multi-local, desde 3.9.0): de
// qué se ven los números. Una sola fuente de verdad:
//  - { tipo: 'todos' }                  todos los locales de la licencia;
//  - { tipo: 'local', localId }         un local (todas sus cajas);
//  - { tipo: 'caja', dispositivoUid }   una caja.
// Se traduce a un WHERE sobre local_id y dispositivo_uid de las filas de alcance 'dispositivo'
// (ventas, cobros, movimientos, cierres…). Las de alcance 'licencia' (por cobrar, cuentas,
// clientes…) no se filtran, salvo los gastos y pagos con local (localImputado).
//  - El dueño elige. Encargado y Cajero ven solo SU local: el selector no aparece y el filtro se
//    fuerza también acá, en la consulta (filtroAlcance), no solo en la pantalla.
//  - Se recuerda por pantalla. Por defecto, el local de esta PC; en un local "Casa" o sin ventas,
//    "Todos los locales".
//  - Con licencia de 1 PC el alcance es siempre "todos" y el filtro es "1": nada cambia.

export type Alcance = { tipo: 'todos' } | { tipo: 'local'; localId: string } | { tipo: 'caja'; dispositivoUid: string; localId: string }
// 46: Inventario y Clientes, cuando el stock o los clientes están separados entre locales.
export type Pantalla = 'finanzas' | 'reportes' | 'caja' | 'inicio' | 'agenda' | 'inventario' | 'clientes'

const TODOS: Alcance = { tipo: 'todos' }
const ID = /^[0-9a-z-]{4,80}$/i
const lit = (s: string) => { if (!ID.test(s)) throw new Error('Alcance inválido.'); return `'${s}'` }
const clave = (p: Pantalla) => `velora.alcance.${p}`

interface EstadoAlcance {
  info: InfoCajas | null
  /** Lo que eligió el dueño en cada pantalla (null: el de por defecto). */
  elegido: Partial<Record<Pantalla, Alcance>>
  porDefecto: Alcance
  cargar: () => Promise<InfoCajas>
  elegir: (p: Pantalla, a: Alcance) => void
}

const esDueno = () => useAuthGlobalStore.getState().usuario?.esAdminGeneral ?? false
export const esMultilocal = (info: InfoCajas | null) => !!info && info.yo !== 'local' && info.locales.length > 0
/** 39d: la PC está en un local "Casa" (la del dueño, sin caja): en la Agenda elige el local cualquiera. */
export const esPcDeCasa = (info: InfoCajas | null) => esMultilocal(info) && /\bcasa\b/i.test(info!.locales.find(l => l.id === info!.localId)?.nombre ?? '')

export const useAlcanceStore = create<EstadoAlcance>((set, get) => ({
  info: null,
  elegido: {},
  porDefecto: TODOS,
  cargar: async () => {
    const info = await leerInfoCajas()
    let porDefecto: Alcance = TODOS
    if (esMultilocal(info)) {
      const mio = info.locales.find(l => l.id === info.localId)
      // Un local "Casa" o sin ventas (la PC de la casa del dueño): Todos los locales.
      const db = await getDb()
      const ventas = (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM cobros_caja WHERE local_id = ?', [info.localId]))[0]?.n ?? 0
      if (mio && !/\bcasa\b/i.test(mio.nombre) && ventas > 0) porDefecto = { tipo: 'local', localId: mio.id }
    }
    const elegido: Partial<Record<Pantalla, Alcance>> = {}
    for (const p of ['finanzas', 'reportes', 'caja', 'inicio', 'agenda', 'inventario', 'clientes'] as Pantalla[]) {
      try { const v = JSON.parse(localStorage.getItem(clave(p)) ?? 'null'); if (v && valido(v, info)) elegido[p] = v } catch { /* nada guardado */ }
    }
    set({ info, porDefecto, elegido })
    return info
  },
  elegir: (p, a) => {
    try { localStorage.setItem(clave(p), JSON.stringify(a)) } catch { /* sin almacenamiento */ }
    set({ elegido: { ...get().elegido, [p]: a } })
  },
}))

function valido(a: Alcance, info: InfoCajas): boolean {
  if (a.tipo === 'todos') return true
  if (!info.locales.some(l => l.id === a.localId)) return false
  return a.tipo === 'local' || info.cajas.some(c => c.equipo === a.dispositivoUid)
}

/**
 * El alcance que se usa de verdad: con 1 PC siempre "todos"; si no es el dueño, siempre su local
 * (o una caja de su local); si no, lo elegido o el de por defecto.
 */
export function alcanceEfectivo(p: Pantalla, s = useAlcanceStore.getState()): Alcance {
  const info = s.info
  if (!esMultilocal(info)) return TODOS
  const pedido = s.elegido[p] ?? s.porDefecto
  if (esDueno() || (p === 'agenda' && esPcDeCasa(info))) return pedido
  const mio = info!.localId
  if (pedido.tipo === 'caja' && pedido.localId === mio) return pedido
  return { tipo: 'local', localId: mio }
}

/** ¿Puede elegir el alcance? Solo el dueño, con multi-local (en la Agenda, también una PC de "Casa"). */
export const puedeElegirAlcance = (s = useAlcanceStore.getState(), p?: Pantalla) => esMultilocal(s.info) && (esDueno() || (p === 'agenda' && esPcDeCasa(s.info)))

/** Condición SQL de un alcance sobre una tabla de alcance 'dispositivo' (alias opcional). */
export function sqlAlcance(a: Alcance, alias = ''): string {
  const p = alias ? `${alias}.` : ''
  if (a.tipo === 'todos') return '1'
  if (a.tipo === 'local') return `${p}local_id = ${lit(a.localId)}`
  return `${p}dispositivo_uid = ${lit(a.dispositivoUid)}`
}

/** La condición SQL del alcance de una pantalla (forzada por rol). Carga lo que sabe de las cajas si hace falta. */
export async function filtroAlcance(p: Pantalla, alias = ''): Promise<string> {
  if (!useAlcanceStore.getState().info) await useAlcanceStore.getState().cargar()
  return sqlAlcance(alcanceEfectivo(p), alias)
}

/**
 * Local al que se imputa un movimiento de Finanzas (alias f): el de la caja que lo hizo, salvo los
 * gastos (pueden ser de otro local o generales) y los pagos a proveedores (generales si no dicen
 * local). NULL = gasto general de la licencia (no se reparte entre locales).
 */
export const sqlLocalImputado = (f = 'f') => `(CASE ${f}.origen
  WHEN 'gasto' THEN (SELECT CASE WHEN g.local_gasto = 'general' THEN NULL ELSE COALESCE(g.local_gasto, g.local_id) END FROM gastos_operativos g WHERE g.id = ${f}.origen_id)
  WHEN 'pago_proveedor' THEN (SELECT x.local_gasto FROM pagos_proveedor x WHERE x.id = ${f}.origen_id)
  ELSE ${f}.local_id END)`

/** Condición SQL del alcance sobre movimientos_fin (gastos y pagos por su local imputado). */
export function sqlAlcanceMovimientos(a: Alcance, f = 'f'): string {
  if (a.tipo === 'todos') return '1'
  if (a.tipo === 'caja') return `${f}.dispositivo_uid = ${lit(a.dispositivoUid)}`
  return `${sqlLocalImputado(f)} = ${lit(a.localId)}`
}

/** "Todos los locales", "Local Centro" o "Local Centro · Caja 2" (para encabezados y PDF). */
export function etiquetaAlcance(a: Alcance, info: InfoCajas | null): string {
  if (a.tipo === 'todos' || !info) return 'Todos los locales'
  const local = info.locales.find(l => l.id === a.localId)?.nombre ?? 'Local'
  if (a.tipo === 'local') return local
  const c = info.cajas.find(x => x.equipo === a.dispositivoUid)
  return `${local} · ${c?.nroCaja ? `Caja ${c.nroCaja}` : c?.nombre ?? 'Caja'}`
}

/** Para el encabezado de un PDF o Excel: el alcance de la pantalla, o null con 1 PC. */
export function alcanceParaEncabezado(p: Pantalla): string | null {
  const s = useAlcanceStore.getState()
  return esMultilocal(s.info) ? etiquetaAlcance(alcanceEfectivo(p, s), s.info) : null
}

/** Condición SQL del alcance sobre gastos_operativos (por su local imputado; NULL = general). */
export function sqlAlcanceGastos(a: Alcance, alias = ''): string {
  const p = alias ? `${alias}.` : ''
  if (a.tipo === 'todos') return '1'
  if (a.tipo === 'caja') return `${p}dispositivo_uid = ${lit(a.dispositivoUid)}`
  return `(CASE WHEN ${p}local_gasto = 'general' THEN NULL ELSE COALESCE(${p}local_gasto, ${p}local_id) END) = ${lit(a.localId)}`
}

export async function filtroGastos(p: Pantalla, alias = ''): Promise<string> {
  if (!useAlcanceStore.getState().info) await useAlcanceStore.getState().cargar()
  return sqlAlcanceGastos(alcanceEfectivo(p), alias)
}

/**
 * Stock de un producto en el alcance (alias de productos): con 1 PC (o sin stock por local) la
 * columna stock de siempre; con multi-local, la suma de stock_locales de los locales del alcance
 * (46: con los que comparten stock con ese local).
 */
export async function stockEnAlcance(p: Pantalla, alias = 'productos'): Promise<string> {
  const s = useAlcanceStore.getState().info ? useAlcanceStore.getState() : (await useAlcanceStore.getState().cargar(), useAlcanceStore.getState())
  if (!esMultilocal(s.info) || !s.info!.stockPorLocal) return `${alias}.stock`
  const a = alcanceEfectivo(p, s)
  if (a.tipo === 'todos') return `COALESCE((SELECT SUM(sl.cantidad) FROM stock_locales sl WHERE sl.producto_id = ${alias}.id), 0)`
  // 46: si el local comparte el stock con otros, es la suma de todos ellos (un solo stock).
  if (!useCompartirStore.getState().cargado) await useCompartirStore.getState().cargar()
  const grupo = localesDelStock(a.localId, s.info!.locales.map(l => l.id))
  return `COALESCE((SELECT SUM(sl.cantidad) FROM stock_locales sl WHERE sl.producto_id = ${alias}.id AND sl.local_id IN (${grupo.map(lit).join(', ')})), 0)`
}
