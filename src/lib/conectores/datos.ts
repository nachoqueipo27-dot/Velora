import { getDb } from '../../db'
import { ESTA_PC } from '../../sync/esquema'
import { OPCIONES_FABRICA, TIPOS_CONECTOR, type Conector, type EstadoConector, type OpcionesConector, type TipoConector, type Vinculo } from './tipos'

// Conectores (42): lectura y escritura de la configuración, los vínculos y la actividad.

type Base = Awaited<ReturnType<typeof getDb>>

const json = <T,>(s: string | null, defecto: T): T => { try { return s ? { ...defecto as object, ...JSON.parse(s) } as T : defecto } catch { return defecto } }
const lista = (s: string | null): string[] | null => { try { const v = s ? JSON.parse(s) : null; return Array.isArray(v) && v.length ? v.map(String) : null } catch { return null } }

const mapConector = (r: any): Conector => ({
  id: r.id, tipo: r.tipo, cuenta: r.cuenta ?? null, cuentaUrl: r.cuenta_url ?? null, estado: r.estado as EstadoConector,
  opciones: json<OpcionesConector>(r.opciones, OPCIONES_FABRICA), localesStock: lista(r.locales_stock),
  stockSeguridad: Number(r.stock_seguridad ?? 0), pcProcesa: r.pc_procesa ?? null, confirmadoEn: r.confirmado_en ?? null, ultimaSync: r.ultima_sync ?? null,
})

const vacio = (tipo: TipoConector): Conector => ({
  id: 0, tipo, cuenta: null, cuentaUrl: null, estado: 'sin_conectar', opciones: OPCIONES_FABRICA, localesStock: null,
  stockSeguridad: 0, pcProcesa: null, confirmadoEn: null, ultimaSync: null,
})

export async function leerConector(tipo: TipoConector, db?: Base): Promise<Conector> {
  const d = db ?? await getDb()
  const [r] = await d.select<any[]>('SELECT * FROM conectores WHERE tipo = ?', [tipo])
  return r ? mapConector(r) : vacio(tipo)
}

export async function leerConectores(): Promise<Conector[]> {
  return Promise.all(TIPOS_CONECTOR.map(t => leerConector(t)))
}

export interface CambiosConector {
  cuenta?: string | null; cuentaUrl?: string | null; estado?: EstadoConector; opciones?: OpcionesConector
  localesStock?: string[] | null; stockSeguridad?: number; pcProcesa?: string | null; confirmadoEn?: string | null; ultimaSync?: string | null
}

/** Crea o actualiza el conector (una fila por plataforma). */
export async function guardarConector(tipo: TipoConector, c: CambiosConector): Promise<Conector> {
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute(`INSERT INTO conectores (tipo, creado_en, actualizado_en) VALUES (?, ?, ?) ON CONFLICT(tipo) DO NOTHING`, [tipo, ahora, ahora])
  const sets: string[] = [], vals: unknown[] = []
  const poner = (col: string, v: unknown) => { sets.push(`${col} = ?`); vals.push(v) }
  if (c.cuenta !== undefined) poner('cuenta', c.cuenta)
  if (c.cuentaUrl !== undefined) poner('cuenta_url', c.cuentaUrl)
  if (c.estado !== undefined) poner('estado', c.estado)
  if (c.opciones !== undefined) poner('opciones', JSON.stringify(c.opciones))
  if (c.localesStock !== undefined) poner('locales_stock', c.localesStock?.length ? JSON.stringify(c.localesStock) : null)
  if (c.stockSeguridad !== undefined) {
    if (!Number.isFinite(c.stockSeguridad) || c.stockSeguridad < 0) throw new Error('El stock de seguridad tiene que ser 0 o más.')
    poner('stock_seguridad', c.stockSeguridad)
  }
  if (c.pcProcesa !== undefined) poner('pc_procesa', c.pcProcesa)
  if (c.confirmadoEn !== undefined) poner('confirmado_en', c.confirmadoEn)
  if (c.ultimaSync !== undefined) poner('ultima_sync', c.ultimaSync)
  poner('actualizado_en', ahora)
  await db.execute(`UPDATE conectores SET ${sets.join(', ')} WHERE tipo = ?`, [...vals, tipo])
  return leerConector(tipo, db)
}

/** Esta PC: su dispositivo_uid y su local ('local' con 1 PC). */
export async function estaPc(db?: Base): Promise<{ dispositivoUid: string; localId: string }> {
  const d = db ?? await getDb()
  const [e] = await d.select<{ dispositivo_uid: string; local_id: string }[]>('SELECT dispositivo_uid, local_id FROM _sync_estado WHERE id = 1')
  return { dispositivoUid: e?.dispositivo_uid ?? ESTA_PC, localId: e?.local_id ?? ESTA_PC }
}

/** ¿Procesa esta PC el conector? Con 1 PC, siempre; con multi-local, la elegida. */
export async function procesaEstaPc(c: Conector, db?: Base): Promise<boolean> {
  const yo = await estaPc(db)
  if (yo.dispositivoUid === ESTA_PC) return true
  return c.pcProcesa === yo.dispositivoUid
}

// ── Actividad reciente (solo en la PC que procesa) ───────────────────────────

export type TipoActividad = 'venta' | 'stock' | 'pausa' | 'error' | 'info'

export async function anotar(conector: TipoConector, tipo: TipoActividad, texto: string, db?: Base): Promise<void> {
  const d = db ?? await getDb()
  await d.execute('INSERT INTO conectores_actividad (conector, tipo, texto, creado_en) VALUES (?, ?, ?, ?)', [conector, tipo, texto, new Date().toISOString()])
  await d.execute('DELETE FROM conectores_actividad WHERE conector = ? AND id NOT IN (SELECT id FROM conectores_actividad WHERE conector = ? ORDER BY id DESC LIMIT 300)', [conector, conector])
}

export async function actividad(conector: TipoConector, limite = 12): Promise<{ id: number; tipo: TipoActividad; texto: string; creadoEn: string }[]> {
  const db = await getDb()
  const f = await db.select<any[]>('SELECT * FROM conectores_actividad WHERE conector = ? ORDER BY id DESC LIMIT ?', [conector, limite])
  return f.map(r => ({ id: r.id, tipo: r.tipo, texto: r.texto, creadoEn: r.creado_en }))
}

// ── Vínculos ─────────────────────────────────────────────────────────────────

export const mapVinculo = (r: any): Vinculo => ({
  id: r.id, conector: r.conector, externo: r.externo, variante: r.variante ?? '', productoId: r.producto_id ?? null, productoNombre: r.producto_nombre ?? null,
  nombreExterno: r.nombre_externo ?? '', sku: r.sku ?? null, codigo: r.codigo ?? null, url: r.url ?? null, estado: r.estado, motivo: r.motivo ?? null,
  como: r.como ?? null, unidades: Number(r.unidades ?? 1), esFull: r.es_full === 1, stockOnline: r.stock_online ?? null,
  estadoOnline: r.estado_online ?? null, pausado: r.pausado === 1, stockPublicado: r.stock_publicado ?? null,
})

export async function vinculos(conector: TipoConector, estado?: 'vinculado' | 'revisar' | 'ignorado'): Promise<Vinculo[]> {
  const db = await getDb()
  const f = await db.select<any[]>(
    `SELECT v.*, p.nombre AS producto_nombre FROM vinculos_online v LEFT JOIN productos p ON p.id = v.producto_id
      WHERE v.conector = ? ${estado ? 'AND v.estado = ?' : ''} ORDER BY v.nombre_externo, v.id`, estado ? [conector, estado] : [conector])
  return f.map(mapVinculo)
}

export async function vinculosDeProducto(productoId: number): Promise<Vinculo[]> {
  const db = await getDb()
  const f = await db.select<any[]>(`SELECT v.*, p.nombre AS producto_nombre FROM vinculos_online v LEFT JOIN productos p ON p.id = v.producto_id
    WHERE v.producto_id = ? AND v.estado = 'vinculado' ORDER BY v.conector`, [productoId])
  return f.map(mapVinculo)
}

/** Stock de seguridad online propio del producto (null = el del conector). Se vuelve a publicar. */
export async function guardarSeguridadProducto(productoId: number, valor: number | null): Promise<void> {
  if (valor !== null && (!Number.isFinite(valor) || valor < 0)) throw new Error('El stock de seguridad tiene que ser 0 o más.')
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute('UPDATE productos SET stock_seguridad_online = ?, actualizado_en = ? WHERE id = ?', [valor, ahora, productoId])
  await db.execute(`INSERT OR IGNORE INTO conectores_cola (producto_id, motivo, desde, cambio_en) VALUES (?, 'seguridad', ?, ?)`, [productoId, ahora, ahora])
  await db.execute(`INSERT OR IGNORE INTO conectores_cola (producto_id, motivo, desde, cambio_en) SELECT conjunto_id, 'seguridad', ?, ? FROM conjunto_componentes WHERE componente_id = ?`, [ahora, ahora, productoId])
}

export async function seguridadProducto(productoId: number): Promise<number | null> {
  const db = await getDb()
  const [r] = await db.select<{ s: number | null }[]>('SELECT stock_seguridad_online AS s FROM productos WHERE id = ?', [productoId])
  return r?.s ?? null
}

/** Los 4 números de la pantalla del conector. */
export async function resumenConector(conector: TipoConector): Promise<{ vinculados: number; total: number; revisar: number; ventasHoy: number; totalHoy: number; pausados: number; packs: number }> {
  const db = await getDb()
  const [v] = await db.select<any[]>(
    `SELECT SUM(CASE WHEN estado = 'vinculado' THEN 1 ELSE 0 END) AS vinculados, COUNT(*) AS total,
            SUM(CASE WHEN estado = 'revisar' THEN 1 ELSE 0 END) AS revisar,
            SUM(CASE WHEN estado = 'revisar' AND motivo = 'pack' THEN 1 ELSE 0 END) AS packs,
            SUM(CASE WHEN estado = 'vinculado' AND (pausado = 1 OR estado_online = 'pausado') THEN 1 ELSE 0 END) AS pausados
       FROM vinculos_online WHERE conector = ?`, [conector])
  const hoy = new Date()
  const desde = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).toISOString()
  const [h] = await db.select<any[]>(`SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS t FROM ventas_online WHERE conector = ? AND estado = 'registrada' AND creado_en >= ?`, [conector, desde])
  return {
    vinculados: v?.vinculados ?? 0, total: v?.total ?? 0, revisar: v?.revisar ?? 0, packs: v?.packs ?? 0, pausados: v?.pausados ?? 0,
    ventasHoy: h?.n ?? 0, totalHoy: h?.t ?? 0,
  }
}
