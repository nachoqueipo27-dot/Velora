import { getDb } from '../db'
import { exigirEditar } from './permisos'
import { registrarActividad } from './registrarActividad'
import { CLAVE_DIAS_AVISO, DIAS_AVISO_POR_DEFECTO, diasEntre, hoyIso, type Lote, type LoteConProducto } from './lotesCarga'

// Lotes y vencimientos de los productos con trazabilidad 'lote'.
//  - Nacen al confirmar una recepción o un ingreso de stock (uno por cada lote cargado).
//  - Al vender se descuenta del que vence primero (los sin vencimiento, al final). Si un lote
//    no alcanza sigue con el siguiente; si no hay lotes con stock (stock cargado antes de
//    esto), se vende igual y no se toca ningún lote.
//  - Una devolución vuelve al lote más reciente del producto.
//  - Los ajustes manuales de stock no tocan los lotes.

type Db = Awaited<ReturnType<typeof getDb>>

export * from './lotesCarga'

// ─── Venta y devolución ──────────────────────────────────────────────────────

/**
 * Descuenta `cantidad` de los lotes del producto, del que vence primero en adelante.
 * Devuelve los códigos tocados ("A12, B07") para el movimiento, o null si no había lotes con stock.
 */
export async function descontarDeLotes(db: Db, productoId: number, cantidad: number): Promise<string | null> {
  if (!(cantidad > 0)) return null
  const lotes = await db.select<{ id: number; codigo: string | null; cantidad_actual: number }[]>(
    `SELECT id, codigo, cantidad_actual FROM lotes
     WHERE producto_id = ? AND cantidad_actual > 0
     ORDER BY vencimiento IS NULL, vencimiento, id`, [productoId])
  if (lotes.length === 0) return null
  let falta = cantidad
  const codigos: string[] = []
  for (const l of lotes) {
    if (falta <= 1e-9) break
    const toma = Math.min(falta, l.cantidad_actual)
    await db.execute('UPDATE lotes SET cantidad_actual = ? WHERE id = ?', [Math.round((l.cantidad_actual - toma) * 1000) / 1000, l.id])
    falta -= toma
    codigos.push(l.codigo?.trim() || `#${l.id}`)
  }
  return codigos.join(', ')
}

/** Devuelve `cantidad` al lote más reciente del producto. null si el producto no tiene lotes. */
export async function devolverALote(db: Db, productoId: number, cantidad: number): Promise<string | null> {
  if (!(cantidad > 0)) return null
  const lote = await db.select<{ id: number; codigo: string | null }[]>(
    'SELECT id, codigo FROM lotes WHERE producto_id = ? ORDER BY id DESC LIMIT 1', [productoId])
  if (!lote[0]) return null
  await db.execute('UPDATE lotes SET cantidad_actual = cantidad_actual + ? WHERE id = ?', [cantidad, lote[0].id])
  return lote[0].codigo?.trim() || `#${lote[0].id}`
}

// ─── Consultas ───────────────────────────────────────────────────────────────

const mapLote = (r: any): Lote => ({
  id: r.id, productoId: r.producto_id, codigo: r.codigo ?? '', vencimiento: r.vencimiento ?? null,
  cantidadInicial: r.cantidad_inicial ?? 0, cantidadActual: r.cantidad_actual ?? 0,
  recepcionId: r.recepcion_id ?? null, creadoEn: r.creado_en,
})

/** Lotes de un producto (los que tienen stock primero, por vencimiento). */
export async function lotesDeProducto(productoId: number): Promise<Lote[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT * FROM lotes WHERE producto_id = ?
     ORDER BY cantidad_actual <= 0, vencimiento IS NULL, vencimiento, id`, [productoId])
  return filas.map(mapLote)
}

export async function leerDiasAviso(): Promise<number> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_DIAS_AVISO])
  const n = Number(f[0]?.valor)
  return Number.isInteger(n) && n >= 0 ? n : DIAS_AVISO_POR_DEFECTO
}

export async function guardarDiasAviso(dias: number): Promise<void> {
  exigirEditar('configuracion')
  if (!Number.isInteger(dias) || dias < 0 || dias > 365) throw new Error('Elegí entre 0 y 365 días.')
  const db = await getDb()
  await db.execute(
    `INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [CLAVE_DIAS_AVISO, String(dias)])
}

/** Lotes con stock que vencen dentro del aviso (por vencer) o que ya vencieron. */
export async function lotesPorVencer(): Promise<{ porVencer: LoteConProducto[]; vencidos: LoteConProducto[]; dias: number }> {
  const dias = await leerDiasAviso()
  const hoy = hoyIso()
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT l.*, p.nombre AS producto_nombre, p.unidad_medida
     FROM lotes l JOIN productos p ON p.id = l.producto_id
     WHERE l.cantidad_actual > 0 AND l.vencimiento IS NOT NULL AND p.activo = 1
     ORDER BY l.vencimiento, p.nombre`)
  const todos = filas.map(r => ({
    ...mapLote(r), productoNombre: r.producto_nombre, unidadMedida: r.unidad_medida ?? 'unidad',
    dias: diasEntre(hoy, r.vencimiento),
  }))
  return {
    vencidos: todos.filter(l => l.dias < 0),
    porVencer: todos.filter(l => l.dias >= 0 && l.dias <= dias),
    dias,
  }
}

/**
 * "Dar de baja" un lote vencido: saca su stock del producto con un ajuste
 * (motivo "Vencido · Lote X") y deja el lote en 0.
 */
export async function darDeBajaLote(loteId: number): Promise<void> {
  exigirEditar('inventario')
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT l.*, p.nombre AS producto_nombre, p.stock FROM lotes l JOIN productos p ON p.id = l.producto_id WHERE l.id = ?`, [loteId])
  const l = filas[0]
  if (!l) throw new Error('No se encontró el lote.')
  const cantidad = l.cantidad_actual ?? 0
  if (!(cantidad > 0)) return
  const nombreLote = l.codigo?.trim() || `#${l.id}`
  const nuevoStock = Math.max(0, Math.round(((l.stock ?? 0) - cantidad) * 1000) / 1000)
  const ahora = new Date().toISOString()
  // Un ajuste guarda el stock que queda (como "Ajustar stock" → fijar valor). Va en un solo
  // execute para que lote, stock y movimiento cambien juntos.
  if (!Number.isInteger(l.id) || !Number.isInteger(l.producto_id) || !Number.isFinite(nuevoStock)) throw new Error('Lote inválido.')
  const motivo = `Vencido · Lote ${nombreLote}`.replace(/'/g, "''")
  await db.execute([
    'BEGIN;',
    `UPDATE lotes SET cantidad_actual = 0 WHERE id = ${l.id};`,
    `UPDATE productos SET stock = ${nuevoStock}, actualizado_en = '${ahora}' WHERE id = ${l.producto_id};`,
    `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, referencia_id, lote, fecha, creado_en)
       VALUES (${l.producto_id}, 'ajuste', ${nuevoStock}, '${motivo}', ${l.id}, ${l.codigo?.trim() ? `'${String(l.codigo).trim().replace(/'/g, "''")}'` : 'NULL'}, '${ahora}', '${ahora}');`,
    'COMMIT;',
  ].join('\n')).catch(async e => {
    try { await db.execute('ROLLBACK') } catch { /* la transacción quedó en otra conexión */ }
    throw e
  })
  await registrarActividad({
    modulo: 'Inventario', accion: 'Dio de baja un lote vencido', entidadTipo: 'lote', entidadId: l.id,
    detalle: `${l.producto_nombre} · Lote ${nombreLote} · ${cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })} dados de baja`,
  })
}
