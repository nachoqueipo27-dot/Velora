import { ESQUEMA, ORDEN_SYNC, TABLAS_SYNC } from './esquema'
import { UUID_SQL } from './uid'

// Captura de cambios (desde 3.7.0): disparadores de SQLite en cada tabla que se sincroniza, que
// anotan en _sync_salida qué fila cambió. Se instalan SOLO con licencia multi-local (con 1 PC no
// hay disparadores ni costo) y se quitan si deja de serlo. No anotan nada mientras se aplican
// cambios que llegaron de otra PC (_sync_estado.aplicando = 1), así no hay eco.

export interface BaseSync {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>
  select: <T = any>(sql: string, params?: unknown[]) => Promise<T>
}

/** Columnas que no cuentan como cambio (se tocan junto con el stock, que no viaja). */
const NO_CUENTAN = ['actualizado_en']
/** Columnas propias de la sincronización: nunca viajan como datos. */
export const COLUMNAS_SYNC = ['uid', 'dispositivo_uid']

export interface Columna { name: string; type: string; notnull: number; pk: number }

const cacheColumnas = new Map<string, Columna[]>()
export async function columnasDe(db: BaseSync, tabla: string): Promise<Columna[]> {
  const c = cacheColumnas.get(tabla)
  if (c) return c
  const cols = await db.select<Columna[]>(`PRAGMA table_info(${tabla})`)
  cacheColumnas.set(tabla, cols)
  return cols
}

/** El id entero (rowid) de la tabla no viaja: cada PC tiene los suyos. */
export const esIdLocal = (c: Columna) => c.pk === 1 && /int/i.test(c.type)

/** Columnas que viajan como datos. */
export async function columnasQueViajan(db: BaseSync, tabla: string): Promise<Columna[]> {
  const excluir = ESQUEMA[tabla]?.excluir ?? []
  return (await columnasDe(db, tabla)).filter(c => !esIdLocal(c) && !COLUMNAS_SYNC.includes(c.name) && !excluir.includes(c.name))
}

const NOMBRES = (t: string) => ({ ins: `_sync_${t}_ins`, upd: `_sync_${t}_upd`, del: `_sync_${t}_del` })
const NO_APLICANDO = '(SELECT aplicando FROM _sync_estado WHERE id = 1) = 0'

async function sqlDisparadores(db: BaseSync, t: string): Promise<string[]> {
  const n = NOMBRES(t)
  const filtro = ESQUEMA[t].filtro
  const cuando = (p: 'NEW.' | 'OLD.') => [NO_APLICANDO, ...(filtro ? [`(${filtro(p)})`] : [])].join(' AND ')
  const cambian = (await columnasQueViajan(db, t)).filter(c => !NO_CUENTAN.includes(c.name))
  const algunCambio = cambian.length ? cambian.map(c => `NEW."${c.name}" IS NOT OLD."${c.name}"`).join(' OR ') : '0'
  return [
    `DROP TRIGGER IF EXISTS ${n.ins};`, `DROP TRIGGER IF EXISTS ${n.upd};`, `DROP TRIGGER IF EXISTS ${n.del};`,
    `CREATE TRIGGER ${n.ins} AFTER INSERT ON ${t} WHEN ${cuando('NEW.')} BEGIN
       UPDATE ${t} SET uid = ${UUID_SQL} WHERE rowid = NEW.rowid AND uid IS NULL;
       INSERT INTO _sync_salida (tabla, id_local, op) VALUES ('${t}', NEW.rowid, 'guardar');
     END;`,
    `CREATE TRIGGER ${n.upd} AFTER UPDATE ON ${t} WHEN ${cuando('NEW.')} AND (${algunCambio}) BEGIN
       INSERT INTO _sync_salida (tabla, id_local, op) VALUES ('${t}', NEW.rowid, 'guardar');
     END;`,
    `CREATE TRIGGER ${n.del} AFTER DELETE ON ${t} WHEN ${cuando('OLD.')} AND OLD.uid IS NOT NULL BEGIN
       INSERT INTO _sync_salida (tabla, id_local, uid, op) VALUES ('${t}', OLD.rowid, OLD.uid, 'borrar');
     END;`,
  ]
}

/** uid para las filas que todavía no tienen (las que se cargaron con licencia de 1 PC). */
export const sqlCompletarUids = () => TABLAS_SYNC.map(t => `UPDATE ${t} SET uid = ${UUID_SQL} WHERE uid IS NULL;`)

/** Instala (o reinstala) los disparadores de todas las tablas, en una sola transacción. */
export async function instalarDisparadores(db: BaseSync): Promise<void> {
  const s: string[] = ['BEGIN;', ...sqlCompletarUids()]
  for (const t of ORDEN_SYNC) s.push(...await sqlDisparadores(db, t))
  s.push('COMMIT;')
  await ejecutar(db, s)
}

/** Quita los disparadores y vacía lo que quedaba para subir (la licencia dejó de ser multi-local). */
export async function quitarDisparadores(db: BaseSync): Promise<void> {
  const s: string[] = ['BEGIN;']
  for (const t of TABLAS_SYNC) {
    const n = NOMBRES(t)
    s.push(`DROP TRIGGER IF EXISTS ${n.ins};`, `DROP TRIGGER IF EXISTS ${n.upd};`, `DROP TRIGGER IF EXISTS ${n.del};`)
  }
  s.push('DELETE FROM _sync_salida;', 'COMMIT;')
  await ejecutar(db, s)
}

/** ¿Están instalados? (cuenta los de sqlite_master) */
export async function hayDisparadores(db: BaseSync): Promise<number> {
  const f = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name LIKE '\\_sync\\_%' ESCAPE '\\'`)
  return f[0]?.n ?? 0
}

/** Script BEGIN … COMMIT en un solo execute; si falla, ROLLBACK y relanza. */
export async function ejecutar(db: BaseSync, sentencias: string[]): Promise<void> {
  try {
    await db.execute(sentencias.join('\n'))
  } catch (e) {
    try { await db.execute('ROLLBACK') } catch { /* la transacción quedó en otra conexión */ }
    throw e
  }
}
