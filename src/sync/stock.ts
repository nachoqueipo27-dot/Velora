import { ejecutar, type BaseSync } from './disparadores'

// Stock por local (multi-local, desde 3.8.0).
//  - El stock de un producto en un local es la suma de `delta` de sus movimientos con ese local_id.
//  - productos.stock queda como caché del local de esta PC: con multi-local se rehace desde los
//    movimientos (los propios y los que bajan de otra caja del mismo local), nunca se pisa a mano.
//    Desde la 46, si el local comparte el stock con otros, la caché es la suma de todos ellos.
//  - stock_locales (solo en esta PC) guarda el stock de cada producto en cada local, para la vista
//    «Todos los locales» sin sumar los movimientos cada vez.
//  - Antes de eso, una vez: el "Stock inicial" respalda con un movimiento lo que ya había
//    (_sync_estado.stock_inicial = 1). Hasta entonces, y siempre con 1 PC, el stock cambia como
//    antes (una venta no lo baja de 0) y el movimiento guarda cuánto cambió de verdad.
// Todo es SQL: va dentro de los scripts de cada pantalla, en la misma transacción.

const MI_LOCAL = '(SELECT local_id FROM _sync_estado WHERE id = 1)'
/** El stock ya sale de los movimientos (multi-local, con el stock inicial hecho). */
export const STOCK_POR_MOVIMIENTOS = '((SELECT stock_inicial FROM _sync_estado WHERE id = 1) = 1)'

/**
 * Cómo cambia el stock: sumar, restar o dejarlo en un valor (ajuste). `comoAntes`: con 1 PC, el
 * valor exacto en que queda (si la pantalla ya lo calculaba así; con multi-local se resta).
 */
export type CambioStock = { suma: number } | { resta: number; comoAntes?: number } | { fija: number }

const num = (n: number) => { if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error('Cantidad inválida.'); return String(n) }
const pidSql = (p: number | string) => (typeof p === 'number' ? (Number.isInteger(p) ? String(p) : (() => { throw new Error('Producto inválido.') })()) : p)
const actual = (pid: string) => `COALESCE((SELECT stock FROM productos WHERE id = ${pid}), 0)`

/**
 * 46: los locales cuyo stock es el de esta PC (condición sobre m.local_id): el suyo y, si comparte
 * el stock (locales_compartir, módulo 'stock'), los de todos los locales que también lo comparten
 * (un solo stock). Sin filas, cada local cuenta el suyo (como desde 3.8.0).
 */
const STOCK_COMUN = `SELECT lc.local_ref FROM locales_compartir lc WHERE lc.modulo = 'stock' AND lc.compartido = 1`
export const sqlLocalesDelStock = (col = 'm.local_id') =>
  `(${col} = ${MI_LOCAL} OR (${MI_LOCAL} IN (${STOCK_COMUN}) AND ${col} IN (${STOCK_COMUN})))`

/** Suma de los movimientos de un producto en el local de esta PC (y los que comparten stock con él). */
export const sumaDelLocal = (pid: string) => `COALESCE((SELECT SUM(m.delta) FROM movimientos_stock m WHERE m.producto_id = ${pid} AND ${sqlLocalesDelStock()}), 0)`
/** Solo los movimientos de este local (stock_locales guarda lo de cada local, aunque compartan stock). */
const sumaSoloDelLocal = (pid: string) => `COALESCE((SELECT SUM(m.delta) FROM movimientos_stock m WHERE m.producto_id = ${pid} AND m.local_id = ${MI_LOCAL}), 0)`

/** El stock que queda como siempre (1 PC): restar no baja de 0. */
function comoAntes(c: CambioStock, base: string): string {
  if ('suma' in c) return `${base} + ${num(c.suma)}`
  if ('resta' in c) return c.comoAntes !== undefined ? num(c.comoAntes) : `MAX(0, ${base} - ${num(c.resta)})`
  return num(c.fija)
}

/** delta (con signo) del movimiento. Va ANTES de actualizar el stock (lee el de antes). */
export function sqlDelta(producto: number | string, c: CambioStock): string {
  const pid = pidSql(producto)
  if ('suma' in c) return num(c.suma)
  // Multi-local: puede quedar negativo (dos cajas vendieron la última unidad); no se bloquea.
  if ('resta' in c) return `(CASE WHEN ${STOCK_POR_MOVIMIENTOS} THEN -${num(c.resta)} ELSE ${comoAntes(c, actual(pid))} - ${actual(pid)} END)`
  return `(${num(c.fija)} - ${actual(pid)})`
}

/**
 * Actualiza el stock del producto DESPUÉS de su movimiento: con multi-local, la suma de los
 * movimientos de este local (y su fila de stock_locales); si no, como siempre.
 */
export function sqlActualizarStock(producto: number | string, c: CambioStock, ahora: string): string[] {
  const pid = pidSql(producto)
  return [
    `UPDATE productos SET stock = CASE WHEN ${STOCK_POR_MOVIMIENTOS} THEN ${sumaDelLocal('productos.id')} ELSE ${comoAntes(c, 'COALESCE(stock, 0)')} END,
       actualizado_en = '${ahora}' WHERE id = ${pid};`,
    `INSERT INTO stock_locales (producto_id, local_id, cantidad) SELECT ${pid}, ${MI_LOCAL}, ${sumaSoloDelLocal(pid)} WHERE ${STOCK_POR_MOVIMIENTOS}
       ON CONFLICT(producto_id, local_id) DO UPDATE SET cantidad = excluded.cantidad;`,
  ]
}

export interface MovimientoStock {
  productoId: number | string
  tipo: 'entrada' | 'salida' | 'ajuste'
  /** Lo que se muestra en el historial (en un ajuste, el valor en el que queda). */
  cantidad: number
  motivo: string | null
  /** SQL ya validado (número o subconsulta) o null. */
  referenciaId?: string | null
  /** SQL ya validado (texto entre comillas o subconsulta) o null. */
  lote?: string | null
  serie?: string | null
  /** uid fijo (ej. la entrada de un traspaso: si dos cajas la confirman, queda una sola). */
  uid?: string
  ahora: string
}

const texto = (s: string | null | undefined) => (s === null || s === undefined ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`)

/** Solo el movimiento (con su delta). */
export function sqlInsertarMovimiento(m: MovimientoStock, c: CambioStock): string {
  const pid = pidSql(m.productoId)
  if (!['entrada', 'salida', 'ajuste'].includes(m.tipo)) throw new Error('Tipo de movimiento inválido.')
  if (m.uid !== undefined && !/^[0-9a-z-]{8,64}$/i.test(m.uid)) throw new Error('uid inválido.')
  if (!/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(m.ahora)) throw new Error('Fecha inválida.')
  return `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, referencia_id, lote, serie, fecha, creado_en, delta${m.uid ? ', uid' : ''})
    VALUES (${pid}, '${m.tipo}', ${num(m.cantidad)}, ${texto(m.motivo)}, ${m.referenciaId ?? 'NULL'}, ${m.lote ?? 'NULL'}, ${texto(m.serie ?? null)},
            '${m.ahora}', '${m.ahora}', ${sqlDelta(pid, c)}${m.uid ? `, '${m.uid}'` : ''});`
}

/** Movimiento + stock del producto, en ese orden. */
export function sqlMovimientoStock(m: MovimientoStock, c: CambioStock): string[] {
  return [sqlInsertarMovimiento(m, c), ...sqlActualizarStock(m.productoId, c, m.ahora)]
}

/**
 * Producto que se crea con stock (o la ficha lo cambia) con multi-local: un movimiento que lo
 * respalde, si no, al rehacer el stock desde los movimientos se perdería. Con 1 PC no hace nada.
 */
export function sqlRespaldarStock(producto: number | string, motivo: string, ahora: string): string {
  const pid = pidSql(producto)
  return `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, fecha, creado_en, delta)
    SELECT p.id, 'ajuste', COALESCE(p.stock, 0), ${texto(motivo)}, '${ahora}', '${ahora}', COALESCE(p.stock, 0) - ${sumaDelLocal('p.id')}
      FROM productos p WHERE p.id = ${pid} AND ${STOCK_POR_MOVIMIENTOS} AND abs(COALESCE(p.stock, 0) - ${sumaDelLocal('p.id')}) > 0.0000001;`
}

/** ¿El stock ya sale de los movimientos? (multi-local con el stock inicial hecho) */
export async function stockPorMovimientos(db: BaseSync): Promise<boolean> {
  return ((await db.select<{ s: number }[]>('SELECT stock_inicial AS s FROM _sync_estado WHERE id = 1'))[0]?.s ?? 0) === 1
}

// ── Rehacer el stock ─────────────────────────────────────────────────────────

/** Qué productos rehacer: todos o los de estos uid. */
export type Productos = { todos: true } | { uids: string[] }

const condicion = (p: Productos, col = 'id') =>
  'todos' in p ? '1' : `${col} IN (SELECT id FROM productos WHERE uid IN (${p.uids.map(texto).join(', ') || 'NULL'}))`

/** Sentencias que rehacen la caché de stock de esta PC y stock_locales (solo con stock por movimientos). */
export function sqlRehacerStock(p: Productos): string[] {
  return [
    `UPDATE productos SET stock = ${sumaDelLocal('productos.id')} WHERE ${STOCK_POR_MOVIMIENTOS} AND tipo <> 'libre' AND ${condicion(p)};`,
    `DELETE FROM stock_locales WHERE ${STOCK_POR_MOVIMIENTOS} AND ${condicion(p, 'producto_id')};`,
    `INSERT INTO stock_locales (producto_id, local_id, cantidad)
       SELECT producto_id, local_id, SUM(delta) FROM movimientos_stock
        WHERE ${STOCK_POR_MOVIMIENTOS} AND local_id IS NOT NULL AND delta IS NOT NULL AND ${condicion(p, 'producto_id')}
        GROUP BY producto_id, local_id;`,
  ]
}

/** Rehace el stock (sin eco: el stock no viaja, pero por las dudas no se anota nada). */
export async function rehacerStock(db: BaseSync, p: Productos): Promise<void> {
  await ejecutar(db, ['BEGIN;', 'UPDATE _sync_estado SET aplicando = 1 WHERE id = 1;', ...sqlRehacerStock(p), 'UPDATE _sync_estado SET aplicando = 0 WHERE id = 1;', 'COMMIT;'])
}

/**
 * Stock inicial (una vez, al pasar a multi-local): por cada producto cuyo stock no coincide con la
 * suma de sus movimientos de este local (solo de este, aunque comparta stock: cada local suma lo
 * que tenía), un movimiento "Stock inicial" por la diferencia. Así lo
 * que ya había queda respaldado y desde ahí el stock sale de los movimientos. Devuelve cuántos creó.
 */
export async function asegurarStockInicial(db: BaseSync, ahora = new Date().toISOString()): Promise<number> {
  const e = (await db.select<{ stock_inicial: number; local_id: string }[]>('SELECT stock_inicial, local_id FROM _sync_estado WHERE id = 1'))[0]
  // Hasta que el servidor dice cuál es el local de esta PC no se respalda nada.
  if (!e || e.stock_inicial === 1 || e.local_id === 'local') return 0
  // Otra caja de este local ya respaldó el suyo (llegó su "Stock inicial"): el stock del local ya
  // sale de los movimientos y respaldar el de esta PC lo duplicaría. Se arranca de ahí.
  const otra = (await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM movimientos_stock WHERE motivo = 'Stock inicial' AND local_id = ${MI_LOCAL}
       AND dispositivo_uid <> (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1)`))[0]?.n ?? 0
  if (otra > 0) { await empezarStockPorMovimientos(db); return 0 }
  const antes = (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM movimientos_stock'))[0]?.n ?? 0
  await ejecutar(db, [
    'BEGIN;',
    `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, fecha, creado_en, delta)
       SELECT p.id, 'ajuste', COALESCE(p.stock, 0), 'Stock inicial', '${ahora}', '${ahora}', COALESCE(p.stock, 0) - ${sumaSoloDelLocal('p.id')}
         FROM productos p WHERE p.tipo <> 'libre' AND abs(COALESCE(p.stock, 0) - ${sumaSoloDelLocal('p.id')}) > 0.0000001;`,
    'UPDATE _sync_estado SET stock_inicial = 1 WHERE id = 1;',
    ...sqlRehacerStock({ todos: true }),
    'COMMIT;',
  ])
  return ((await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM movimientos_stock'))[0]?.n ?? 0) - antes
}

/** uids de los productos cuyo stock pudo cambiar con estas filas que bajaron (movimientos y productos nuevos). */
export function productosTocados(filas: { tabla: string; uid: string; datos: Record<string, unknown> }[]): string[] {
  const s = new Set<string>()
  for (const f of filas) {
    if (f.tabla === 'movimientos_stock' && typeof f.datos?.producto_id === 'string') s.add(f.datos.producto_id)
    if (f.tabla === 'productos' && f.uid) s.add(f.uid)
  }
  return [...s].filter(u => /^[0-9a-z-]{8,64}$/i.test(u))
}

/** La PC que se suma a la licencia: no respalda nada (lo suyo se reemplazó), arranca de los movimientos. */
export async function empezarStockPorMovimientos(db: BaseSync): Promise<void> {
  await ejecutar(db, ['BEGIN;', 'UPDATE _sync_estado SET stock_inicial = 1 WHERE id = 1;', ...sqlRehacerStock({ todos: true }), 'COMMIT;'])
}
