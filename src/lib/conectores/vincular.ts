import { getDb } from '../../db'
import { ejecutarScript, textoSql } from '../finanzas/sql'
import { sqlRespaldarStock } from '../../sync/stock'
import { sincronizarPronto } from '../../sync/motor'
import { exigirEditar } from '../permisos'
import { cuentasRemotas, leerCatalogo } from './api'
import { estaPc, guardarConector, leerConector } from './datos'
import { localesDelConector, stockDelProducto } from './stockOnline'
import { NOMBRE_CONECTOR, type FilaCatalogo, type MotivoRevisar, type TipoConector } from './tipos'

// Conectores (42): vincular lo que hay online con los productos de Velora.
//  1. Por SKU (contra el SKU o los códigos del producto) y, si no hay, por código de barras.
//  2. Lo que no se vincula, los packs y combos sin conjunto y lo que tiene otro stock online van
//     a "Para revisar": se vinculan a mano, se crea el producto en Velora o se ignoran.
//  3. NADA se publica hasta "Confirmar y empezar a sincronizar".
// Lo que el comercio ya decidió (vinculado o ignorado) no se pisa al volver a leer.

type Base = Awaited<ReturnType<typeof getDb>>

export type Tono = 'ok' | 'alerta' | 'info'
export interface ResultadoFila { nombre: string; detalle: string; ref: string; tono: Tono }
export interface ResumenVinculacion { leidos: number; vinculados: number; sinCodigo: number; stockDistinto: number; packs: number; pausados: number }

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()
const num = (n: number | null) => (n === null || n === undefined || !Number.isFinite(n) ? 'NULL' : String(n))

interface Indice {
  porSku: Map<string, number>
  porCodigo: Map<string, { productoId: number; unidades: number }>
  tipo: Map<number, string>
}

async function indice(db: Base): Promise<Indice> {
  const productos = await db.select<{ id: number; tipo: string; codigo_sku: string | null; codigo_barras: string | null }[]>(
    `SELECT id, tipo, codigo_sku, codigo_barras FROM productos WHERE COALESCE(activo, 1) = 1 AND tipo <> 'libre'`)
  const codigos = await db.select<{ producto_id: number; codigo: string; tipo: string; unidades_por_pack: number | null }[]>('SELECT producto_id, codigo, tipo, unidades_por_pack FROM productos_codigos')
  const porSku = new Map<string, number>(), porCodigo = new Map<string, { productoId: number; unidades: number }>(), tipo = new Map<number, string>()
  for (const p of productos) {
    tipo.set(p.id, p.tipo)
    if (norm(p.codigo_sku)) porSku.set(norm(p.codigo_sku), p.id)
    if (norm(p.codigo_barras)) porCodigo.set(norm(p.codigo_barras), { productoId: p.id, unidades: 1 })
  }
  for (const c of codigos) {
    if (!tipo.has(c.producto_id)) continue
    porCodigo.set(norm(c.codigo), { productoId: c.producto_id, unidades: c.tipo === 'pack' && (c.unidades_por_pack ?? 1) > 1 ? Number(c.unidades_por_pack) : 1 })
  }
  return { porSku, porCodigo, tipo }
}

/** Busca el producto: SKU (contra SKU y códigos) y después código de barras (contra códigos y SKU). */
function buscar(ix: Indice, f: FilaCatalogo): { productoId: number; unidades: number; como: 'sku' | 'codigo' } | null {
  const sku = norm(f.sku), cod = norm(f.codigo)
  if (sku) {
    const p = ix.porSku.get(sku)
    if (p) return { productoId: p, unidades: 1, como: 'sku' }
    const c = ix.porCodigo.get(sku)
    if (c) return { ...c, como: 'sku' }
  }
  if (cod) {
    const c = ix.porCodigo.get(cod)
    if (c) return { ...c, como: 'codigo' }
    const p = ix.porSku.get(cod)
    if (p) return { productoId: p, unidades: 1, como: 'codigo' }
  }
  return null
}

/**
 * Vincula una página del catálogo. Devuelve una línea por fila (para la carga en pantalla) y suma
 * al resumen.
 */
export async function vincularFilas(tipo: TipoConector, filas: FilaCatalogo[], resumen: ResumenVinculacion): Promise<ResultadoFila[]> {
  const db = await getDb()
  const c = await leerConector(tipo, db)
  const locales = await localesDelConector(c, db)
  const ix = await indice(db)
  const ahora = new Date().toISOString()
  const existentes = new Map((await db.select<{ externo: string; variante: string; estado: string; como: string | null }[]>(
    'SELECT externo, variante, estado, como FROM vinculos_online WHERE conector = ?', [tipo])).map(v => [`${v.externo}|${v.variante}`, v]))
  const script: string[] = []
  const lineas: ResultadoFila[] = []
  const ref = (f: FilaCatalogo) => f.sku ?? f.codigo ?? (tipo === 'mercadolibre' ? f.externo : `${NOMBRE_CONECTOR[tipo].slice(0, 2).toUpperCase()}-${f.variante || f.externo}`)
  for (const f of filas) {
    resumen.leidos++
    if (f.estado === 'pausado') resumen.pausados++
    const ya = existentes.get(`${f.externo}|${f.variante}`)
    // Lo que el comercio ya decidió no se toca: solo se actualizan los datos de la publicación.
    const decidido = ya && (ya.estado === 'vinculado' || ya.estado === 'ignorado' || ya.como === 'manual')
    let estado: 'vinculado' | 'revisar' = 'revisar', motivo: MotivoRevisar | null = null, productoId: number | null = null, como: string | null = null, unidades = 1
    let linea: ResultadoFila
    const m = decidido ? null : buscar(ix, f)
    if (decidido) {
      linea = { nombre: f.nombre, detalle: ya!.estado === 'ignorado' ? 'ignorado' : 'ya estaba vinculado', ref: ref(f), tono: 'info' }
    } else if (!m) {
      motivo = f.sku || f.codigo ? 'no_encontrado' : 'sin_codigo'
      resumen.sinCodigo++
      linea = { nombre: f.nombre, detalle: motivo === 'sin_codigo' ? 'sin código: revisar' : 'el código no está en Velora: revisar', ref: ref(f), tono: 'alerta' }
    } else {
      productoId = m.productoId; como = m.como; unidades = m.unidades
      const esConjunto = ix.tipo.get(m.productoId) === 'conjunto'
      const stockVelora = await stockDelProducto(m.productoId, locales, db)
      if (f.pack && !esConjunto && unidades === 1) {
        motivo = 'pack'
        resumen.packs++
        linea = { nombre: f.nombre, detalle: tipo === 'mercadolibre' ? 'combo o pack: revisar componentes' : 'pack: revisar unidades', ref: ref(f), tono: 'alerta' }
      } else if (!f.full && f.stock !== null && stockVelora !== null && Math.floor(stockVelora / unidades + 1e-9) !== f.stock) {
        motivo = 'stock_distinto'
        resumen.stockDistinto++
        linea = { nombre: f.nombre, detalle: `stock distinto: ${fmt(Math.floor(stockVelora / unidades + 1e-9))} en Velora, ${fmt(f.stock)} online`, ref: ref(f), tono: 'alerta' }
      } else {
        estado = 'vinculado'
        resumen.vinculados++
        linea = {
          nombre: f.nombre, ref: ref(f), tono: f.estado === 'pausado' ? 'info' : 'ok',
          detalle: f.full ? 'Full: solo registra ventas' : unidades > 1 ? `pack: descuenta ${fmt(unidades)} unidades` : esConjunto ? 'combo: descuenta sus componentes'
            : f.estado === 'pausado' ? `${tipo === 'mercadolibre' ? 'publicación pausada' : 'producto oculto'}, vinculado` : `vinculado por ${como === 'sku' ? 'SKU' : 'código'}`,
        }
      }
    }
    lineas.push(linea)
    const datosPublicacion = `nombre_externo = excluded.nombre_externo, sku = excluded.sku, codigo = excluded.codigo, url = excluded.url,
      stock_online = excluded.stock_online, precio_online = excluded.precio_online, estado_online = excluded.estado_online, es_full = excluded.es_full,
      actualizado_en = excluded.actualizado_en`
    script.push(`INSERT INTO vinculos_online (conector, externo, variante, producto_id, nombre_externo, sku, codigo, url, estado, motivo, como, unidades, es_full,
        stock_online, precio_online, estado_online, creado_en, actualizado_en)
      VALUES (${textoSql(tipo)}, ${textoSql(f.externo)}, ${textoSql(f.variante)}, ${num(productoId)}, ${textoSql(f.nombre)}, ${textoSql(f.sku)}, ${textoSql(f.codigo)},
        ${textoSql(f.url)}, ${textoSql(estado)}, ${textoSql(motivo)}, ${textoSql(como)}, ${num(unidades)}, ${f.full ? 1 : 0}, ${num(f.stock)}, ${num(f.precio)},
        ${textoSql(f.estado)}, '${ahora}', '${ahora}')
      ON CONFLICT(conector, externo, variante) DO UPDATE SET ${datosPublicacion}${decidido ? '' : `, producto_id = excluded.producto_id, estado = excluded.estado,
        motivo = excluded.motivo, como = excluded.como, unidades = excluded.unidades`};`)
  }
  if (script.length) await ejecutarScript(db, script)
  return lineas
}

const fmt = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 })

/**
 * Después de autorizar: trae la cuenta del servidor y deja el conector "vinculando" (si ya estaba
 * activo, sigue activo). null si la cuenta todavía no aparece (el comercio no terminó de autorizar).
 */
export async function prepararConector(tipo: TipoConector): Promise<boolean> {
  const cuenta = (await cuentasRemotas()).find(x => x.tipo === tipo)
  if (!cuenta) return false
  const c = await leerConector(tipo)
  await guardarConector(tipo, { cuenta: cuenta.nombre ?? NOMBRE_CONECTOR[tipo], cuentaUrl: cuenta.url, estado: c.estado === 'activo' ? 'activo' : 'vinculando' })
  return true
}

export interface AvanceCarga { leidos: number; total: number; lineas: ResultadoFila[]; resumen: ResumenVinculacion }

/** Lee todo el catálogo, página por página, y lo vincula. `cancelado` corta entre páginas. */
export async function leerYVincular(tipo: TipoConector, alAvanzar?: (a: AvanceCarga) => void, cancelado?: () => boolean): Promise<ResumenVinculacion> {
  const resumen: ResumenVinculacion = { leidos: 0, vinculados: 0, sinCodigo: 0, stockDistinto: 0, packs: 0, pausados: 0 }
  let cursor: string | null = null
  do {
    if (cancelado?.()) break
    const pagina: { filas: FilaCatalogo[]; cursor: string | null; total: number } = await leerCatalogo(tipo, cursor)
    const lineas = await vincularFilas(tipo, pagina.filas, resumen)
    alAvanzar?.({ leidos: resumen.leidos, total: Math.max(pagina.total, resumen.leidos), lineas, resumen: { ...resumen } })
    cursor = pagina.cursor
  } while (cursor)
  return resumen
}

// ── Lo que hace el comercio en "Para revisar" ────────────────────────────────

async function encolarProducto(db: Base, productoId: number) {
  const ahora = new Date().toISOString()
  await db.execute(`INSERT OR IGNORE INTO conectores_cola (producto_id, motivo, desde, cambio_en) VALUES (?, 'vinculo', ?, ?)`, [productoId, ahora, ahora])
}

/** Vincula a mano (unidades: un pack de 3 descuenta 3). Si el conector ya está activo, publica. */
export async function vincularManual(vinculoId: number, productoId: number, unidades = 1): Promise<void> {
  exigirEditar('configuracion')
  if (!Number.isFinite(unidades) || unidades <= 0) throw new Error('Las unidades tienen que ser más que 0.')
  const db = await getDb()
  await db.execute(`UPDATE vinculos_online SET producto_id = ?, unidades = ?, estado = 'vinculado', motivo = NULL, como = 'manual', actualizado_en = ? WHERE id = ?`,
    [productoId, unidades, new Date().toISOString(), vinculoId])
  const [v] = await db.select<{ conector: TipoConector }[]>('SELECT conector FROM vinculos_online WHERE id = ?', [vinculoId])
  if (v && (await leerConector(v.conector, db)).estado === 'activo') await encolarProducto(db, productoId)
  sincronizarPronto()
}

export async function ignorarVinculo(vinculoId: number): Promise<void> {
  exigirEditar('configuracion')
  const db = await getDb()
  await db.execute(`UPDATE vinculos_online SET estado = 'ignorado', actualizado_en = ? WHERE id = ?`, [new Date().toISOString(), vinculoId])
  sincronizarPronto()
}

/** Acepta los "stock distinto": al confirmar, online queda el stock de Velora. */
export async function aceptarStockDistinto(tipo: TipoConector): Promise<number> {
  exigirEditar('configuracion')
  const db = await getDb()
  const [n] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM vinculos_online WHERE conector = ? AND estado = 'revisar' AND motivo = 'stock_distinto' AND producto_id IS NOT NULL`, [tipo])
  await db.execute(`UPDATE vinculos_online SET estado = 'vinculado', motivo = NULL, actualizado_en = ? WHERE conector = ? AND estado = 'revisar' AND motivo = 'stock_distinto' AND producto_id IS NOT NULL`,
    [new Date().toISOString(), tipo])
  sincronizarPronto()
  return n?.n ?? 0
}

/**
 * Crea el producto en Velora con lo que tiene la publicación (nombre, precio, SKU, código y el stock
 * que hay online, para no pausarla al confirmar) y lo vincula.
 */
export async function crearProductoDesde(vinculoId: number): Promise<number> {
  exigirEditar('inventario', 'configuracion')
  const db = await getDb()
  const [v] = await db.select<any[]>('SELECT * FROM vinculos_online WHERE id = ?', [vinculoId])
  if (!v) throw new Error('No se encontró la publicación.')
  const ahora = new Date().toISOString()
  const nombre = String(v.nombre_externo ?? 'Producto online').slice(0, 200)
  const stock = Math.max(0, Number(v.stock_online ?? 0))
  const ya = v.codigo ? (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM productos_codigos WHERE codigo = ?', [v.codigo]))[0]?.n ?? 0 : 0
  const nuevo = `(SELECT MAX(id) FROM productos WHERE creado_en = '${ahora}' AND nombre = ${textoSql(nombre)})`
  await ejecutarScript(db, [
    `INSERT INTO productos (nombre, tipo, precio, codigo_sku, stock, creado_en, actualizado_en)
       VALUES (${textoSql(nombre)}, 'simple', ${Number.isInteger(v.precio_online) ? v.precio_online : 0}, ${textoSql(v.sku)}, ${num(stock)}, '${ahora}', '${ahora}');`,
    ...(v.codigo && !ya ? [`INSERT INTO productos_codigos (producto_id, codigo, tipo, creado_en) VALUES (${nuevo}, ${textoSql(v.codigo)}, 'unidad', '${ahora}');`] : []),
    sqlRespaldarStock(nuevo, 'Alta desde la tienda online', ahora),
    `UPDATE vinculos_online SET producto_id = ${nuevo}, estado = 'vinculado', motivo = NULL, como = 'manual', unidades = 1, actualizado_en = '${ahora}' WHERE id = ${Number(vinculoId)};`,
  ])
  const [p] = await db.select<{ id: number }[]>(`SELECT ${nuevo} AS id`)
  sincronizarPronto()
  return p.id
}

/**
 * "Confirmar y empezar a sincronizar": desde acá Velora publica el stock (y el precio, si está
 * prendido) y registra las ventas. Esta PC procesa, salvo que el dueño elija otra.
 */
export async function confirmarVinculacion(tipo: TipoConector): Promise<void> {
  exigirEditar('configuracion')
  const db = await getDb()
  const c = await leerConector(tipo, db)
  const yo = await estaPc(db)
  const ahora = new Date().toISOString()
  await guardarConector(tipo, { estado: 'activo', confirmadoEn: ahora, pcProcesa: c.pcProcesa ?? yo.dispositivoUid })
  await db.execute(`INSERT OR IGNORE INTO conectores_cola (producto_id, motivo, desde, cambio_en)
    SELECT DISTINCT producto_id, 'inicio', ?, ? FROM vinculos_online WHERE conector = ? AND estado = 'vinculado' AND producto_id IS NOT NULL`, [ahora, ahora, tipo])
  sincronizarPronto()
}
