import { getDb } from '../../db'
import { tokens } from '../tokens'
import { guardarConfigGastronomia, leerConfigGastronomia } from './config'
import { ESTACIONES_FABRICA, UID_ESTACION, completarCarta, leerGuardadoCarta, type ConfigCarta, type EstacionCarta } from './cartaOnline'

// Estaciones (58, Estaciones.dc.html): por dónde sale cada plato (Cocina, Barra y las que arme el dueño).
//  - Las estaciones con sus tiempos, los otros tiempos y lo que ve el cliente van en carta_config
//    (Supabase): las comparten todas las PCs, la web del celular y las comandas de Supabase.
//  - La impresora y el color de cada estación son de ESTA PC (clave gastronomia_comandas). La de antes
//    ({ cocina, barra }, del 55) se pasa sola a Cocina y Barra la primera vez que se lee.
//  - Cada categoría sale por una sola estación (config de gastronomía, clave `categorias`). La primera
//    vez se arma desde el sector que tenían los productos: la estación de la mayoría; sin productos, Cocina.
// Lo puro (armar el mapa, la estación de un plato, el formato viejo) lo prueba probar-comandas.ts.

export const CLAVE_COMANDAS = 'gastronomia_comandas'

/** Lo de cada estación que es de esta PC. */
export interface EstacionesPC {
  /** uid de la estación → nombre de la impresora (null = sin impresora, solo se ve en Comandas en vivo). */
  impresoras: Record<string, string | null>
  /** uid → color (punto de la estación en Comandas en vivo y en Estaciones). */
  colores: Record<string, string>
}

/** Lo guardado en esta PC, con el formato de antes pasado a Cocina y Barra. */
export function estacionesPCDe(v: unknown): { pc: EstacionesPC; vieja: boolean } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const texto = (x: unknown) => (typeof x === 'string' && x.trim() ? x : null)
  if (o.impresoras && typeof o.impresoras === 'object') {
    const imp = o.impresoras as Record<string, unknown>
    const col = (o.colores && typeof o.colores === 'object' ? o.colores : {}) as Record<string, unknown>
    return {
      pc: {
        impresoras: Object.fromEntries(Object.entries(imp).map(([k, x]) => [k, texto(x)])),
        colores: Object.fromEntries(Object.entries(col).filter(([, x]) => typeof x === 'string' && /^#[0-9A-Fa-f]{6}$/.test(x as string)) as [string, string][]),
      },
      vieja: false,
    }
  }
  // 55: { cocina, barra } → las impresoras de Cocina y Barra.
  const vieja = 'cocina' in o || 'barra' in o
  return { pc: { impresoras: { cocina: texto(o.cocina), barra: texto(o.barra) }, colores: {} }, vieja }
}

export async function leerEstacionesPC(): Promise<EstacionesPC> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_COMANDAS])
  let crudo: unknown = null
  try { crudo = f[0] ? JSON.parse(f[0].valor) : null } catch { crudo = null }
  const { pc, vieja } = estacionesPCDe(crudo)
  if (vieja) await guardarEstacionesPC(pc)
  return pc
}

export async function guardarEstacionesPC(pc: EstacionesPC): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
    [CLAVE_COMANDAS, JSON.stringify({ impresoras: pc.impresoras, colores: pc.colores })])
}

/** El color de una estación en esta PC (Cocina terracota, Barra azul; las otras, por orden). */
export function colorEstacion(uid: string, pc: Pick<EstacionesPC, 'colores'> | null, lista: Pick<EstacionCarta, 'uid'>[] = []): string {
  const propio = pc?.colores[uid]
  if (propio) return propio
  if (uid === 'cocina') return tokens.estaciones.cocina
  if (uid === 'barra') return tokens.estaciones.barra
  const i = Math.max(0, lista.filter(e => e.uid !== 'cocina' && e.uid !== 'barra').findIndex(e => e.uid === uid))
  return tokens.estaciones.otras[i % tokens.estaciones.otras.length]
}

/** Un uid corto para una estación nueva (no cambia aunque se renombre). */
export function nuevoUidEstacion(existentes: string[]): string {
  for (;;) {
    const uid = `e-${Math.random().toString(36).slice(2, 8)}`
    if (UID_ESTACION.test(uid) && !existentes.includes(uid)) return uid
  }
}

// ── Categoría → estación (puro) ─────────────────────────────────────────────

/**
 * La primera vez: cada categoría va a la estación que tienen la mayoría de sus productos (su
 * `sector`; vacío = cocina). Si empatan, la que viene primero en la lista de estaciones. Sin
 * productos, Cocina. Un sector que no es una estación cuenta como Cocina.
 */
export function armarCategoriasEstacion(categorias: number[], productos: { categoria_id: number | null; sector: string | null }[], uids: string[]): Record<string, string> {
  const valida = (s: string | null) => (s && uids.includes(s) ? s : 'cocina')
  const m: Record<string, string> = {}
  for (const c of categorias) {
    const cuenta = new Map<string, number>()
    for (const p of productos) if (p.categoria_id === c) cuenta.set(valida(p.sector), (cuenta.get(valida(p.sector)) ?? 0) + 1)
    let mejor = 'cocina', n = 0
    for (const u of uids) { const k = cuenta.get(u) ?? 0; if (k > n) { mejor = u; n = k } }
    m[String(c)] = mejor
  }
  return m
}

/** La estación de un plato: la de su categoría; sin categoría o con una estación que ya no existe, Cocina. */
export function estacionDeCategoria(mapa: Record<string, string> | null, categoriaId: number | null | undefined, uids: string[]): string {
  if (categoriaId == null) return 'cocina'
  const u = mapa?.[String(categoriaId)]
  return u && uids.includes(u) ? u : 'cocina'
}

/** Una categoría pasa a una estación: sale de la que la tenía. Devuelve el mapa nuevo y de dónde salió. */
export function moverCategoria(mapa: Record<string, string>, categoriaId: number, uid: string): { mapa: Record<string, string>; antes: string | null } {
  const antes = mapa[String(categoriaId)] ?? null
  return { mapa: { ...mapa, [String(categoriaId)]: uid }, antes: antes === uid ? null : antes }
}

// ── Leer ────────────────────────────────────────────────────────────────────

/** La configuración de la carta que conoce esta PC (con las estaciones y los tiempos, completa). */
export async function configCartaLocal(): Promise<ConfigCarta> {
  const g = await leerGuardadoCarta()
  return completarCarta(g.local?.carta_config)
}

/** Las estaciones vigentes (de la carta; sin carta todavía, las de fábrica). */
export async function leerEstaciones(): Promise<EstacionCarta[]> {
  const c = await configCartaLocal().catch(() => null)
  return c?.estaciones ?? ESTACIONES_FABRICA.map(e => ({ ...e }))
}

/** El mapa categoría → estación; la primera vez lo arma desde los productos y lo guarda. */
export async function leerCategoriasEstacion(uids?: string[]): Promise<Record<string, string>> {
  const cfg = await leerConfigGastronomia()
  if (cfg.categorias) return cfg.categorias
  const lista = uids ?? (await leerEstaciones()).map(e => e.uid)
  const db = await getDb()
  const cats = await db.select<{ id: number }[]>('SELECT id FROM categorias')
  const prods = await db.select<{ categoria_id: number | null; sector: string | null }[]>(
    `SELECT categoria_id, sector FROM productos WHERE categoria_id IS NOT NULL AND COALESCE(activo, 1) = 1`)
  const mapa = armarCategoriasEstacion(cats.map(c => c.id), prods, lista)
  await guardarConfigGastronomia({ categorias: mapa })
  return mapa
}

/** Para publicar: la estación (uid) de cada categoría. */
export async function estacionesDeCategorias(): Promise<(categoriaId: number | null | undefined) => string> {
  const uids = (await leerEstaciones()).map(e => e.uid)
  const mapa = await leerCategoriasEstacion(uids)
  return id => estacionDeCategoria(mapa, id, uids)
}
