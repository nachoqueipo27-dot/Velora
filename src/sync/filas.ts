import { ESQUEMA, ESTA_PC, ORDEN_SYNC, USUARIOS_MASTER, tablaDestino } from './esquema'
import { columnasDe, columnasQueViajan, ejecutar, esIdLocal, type BaseSync } from './disparadores'
import { uidDeDni } from './uid'

// Filas de la sincronización (desde 3.7.0): pasar una fila local a lo que viaja (las referencias
// enteras como uid) y aplicar lo que llega (los uid como id locales, en una transacción).

export interface FilaSync {
  tabla: string
  uid: string
  datos: Record<string, unknown>
  borrado: boolean
  /** Alcance 'dispositivo': sube con el local de esta PC. */
  con_local?: boolean
}

export interface FilaRemota extends FilaSync {
  version?: number
  /** id_equipo de la PC que la escribió (dispositivo_uid de las filas de alcance 'dispositivo'). */
  equipo?: string | null
  /** Local de la PC que la escribió (alcance 'dispositivo'). */
  local_id?: string | null
  propio?: boolean
}

const orden = (t: string) => { const i = ORDEN_SYNC.indexOf(t); return i < 0 ? 999 : i }

/** Literal SQL validado (los datos que llegan nunca se pegan sin escapar). */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('Número inválido en la sincronización.'); return String(v) }
  if (typeof v === 'bigint') return String(v)
  if (typeof v === 'boolean') return v ? '1' : '0'
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return `'${s.replace(/'/g, "''")}'`
}
const ident = (s: string) => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error(`Columna inválida: ${s}`); return `"${s}"` }

// ── Subir ────────────────────────────────────────────────────────────────────

/** La fila local como viaja (null si ya no existe o no viaja por el filtro). */
export async function serializar(db: BaseSync, tabla: string, idLocal: number): Promise<FilaSync | null> {
  const def = ESQUEMA[tabla]
  if (!def || def.alcance === 'local_solo') return null
  const filtro = def.filtro ? ` AND (${def.filtro('')})` : ''
  const f = (await db.select<Record<string, unknown>[]>(`SELECT * FROM ${tabla} WHERE rowid = ?${filtro}`, [idLocal]))[0]
  if (!f || typeof f.uid !== 'string') return null
  const datos: Record<string, unknown> = {}
  for (const c of await columnasQueViajan(db, tabla)) {
    const v = f[c.name]
    const destino = tablaDestino(tabla, c.name, f)
    if (def.fks?.[c.name] !== undefined) {
      // Referencia: viaja el uid de la fila apuntada (0 y null quedan igual: "sin" o el Producto X).
      if (v === null || v === undefined || v === 0 || !destino) { datos[c.name] = v === 0 ? 0 : null; continue }
      const d = (await db.select<{ uid: string | null }[]>(`SELECT uid FROM ${destino} WHERE rowid = ?`, [v]))[0]
      datos[c.name] = d?.uid ?? null
    } else datos[c.name] = v
  }
  return { tabla, uid: f.uid, datos, borrado: false, con_local: def.alcance === 'dispositivo' }
}

// ── Usuarios de la base maestra ──────────────────────────────────────────────

/** Usuarios con DNI de esta PC, como viajan (uid fijo por DNI). */
export async function usuariosParaSubir(master: BaseSync): Promise<FilaSync[]> {
  const cols = USUARIOS_MASTER.columnas.join(', ')
  const filas = await master.select<Record<string, unknown>[]>(`SELECT ${cols} FROM usuarios_master WHERE dni IS NOT NULL AND dni <> ''`)
  const r: FilaSync[] = []
  for (const f of filas) r.push({ tabla: USUARIOS_MASTER.tabla, uid: await uidDeDni(String(f.dni)), datos: f, borrado: false })
  return r
}

export const huellaUsuario = (f: FilaSync) => JSON.stringify(f.datos)

async function aplicarUsuarios(master: BaseSync, filas: FilaRemota[]): Promise<void> {
  const ahora = new Date().toISOString()
  for (const f of filas) {
    const dni = typeof f.datos.dni === 'string' ? f.datos.dni : null
    if (f.borrado) {
      // El uid sale del DNI: se busca quién lo tiene.
      for (const u of await master.select<{ dni: string }[]>(`SELECT dni FROM usuarios_master WHERE dni IS NOT NULL AND rol <> 'admin_master'`)) {
        if (await uidDeDni(u.dni) === f.uid) await master.execute('DELETE FROM usuarios_master WHERE dni = ?', [u.dni])
      }
      continue
    }
    if (!dni) continue
    const cols = USUARIOS_MASTER.columnas.filter(c => c in f.datos)
    const existe = (await master.select<{ id: number }[]>('SELECT id FROM usuarios_master WHERE dni = ?', [dni]))[0]
    if (existe) {
      await master.execute(`UPDATE usuarios_master SET ${cols.map(c => `${ident(c)} = ?`).join(', ')} WHERE dni = ?`, [...cols.map(c => f.datos[c]), dni])
    } else {
      await master.execute(`INSERT INTO usuarios_master (${cols.map(ident).join(', ')}, creado_en) VALUES (${cols.map(() => '?').join(', ')}, ?)`,
        [...cols.map(c => f.datos[c]), ahora])
    }
  }
}

// ── Bajar ────────────────────────────────────────────────────────────────────

/** uid de las filas de `tabla` que existen en esta base (de una lista). */
async function existentes(db: BaseSync, tabla: string, uids: string[]): Promise<Set<string>> {
  const r = new Set<string>()
  for (let i = 0; i < uids.length; i += 400) {
    const parte = uids.slice(i, i + 400)
    const f = await db.select<{ uid: string }[]>(`SELECT uid FROM ${tabla} WHERE uid IN (${parte.map(lit).join(', ')})`)
    for (const x of f) r.add(x.uid)
  }
  return r
}

export interface ResultadoAplicar { aplicadas: number; enEspera: number; errores: string[] }

/**
 * Aplica un lote que llegó del servidor en UNA transacción, con aplicando = 1 (sin eco), y deja el
 * cursor nuevo. Las referencias se traducen con subconsultas por uid. Si la fila apuntada todavía no
 * llegó: con columna NOT NULL la fila espera en _sync_pendientes_fk; si no, entra con la referencia
 * vacía y se completa cuando llegue. Si el lote falla entero, se aplica fila por fila.
 */
export async function aplicarLote(db: BaseSync, master: BaseSync | null, filasEntrada: FilaRemota[], cursor: number | null): Promise<ResultadoAplicar> {
  const usuarios = filasEntrada.filter(f => f.tabla === USUARIOS_MASTER.tabla)
  if (usuarios.length && master) await aplicarUsuarios(master, usuarios)
  // 39b: las filas de otro local de las tablas "solo su local" (turnos) no se aplican acá.
  const miLocal = (await db.select<{ local_id: string | null }[]>('SELECT local_id FROM _sync_estado WHERE id = 1'))[0]?.local_id ?? null
  const deOtroLocal = (f: FilaRemota) => {
    const col = ESQUEMA[f.tabla]?.soloSuLocal
    if (!col || f.borrado) return false
    const v = f.datos[col] ?? (col === 'local_id' ? f.local_id : undefined)
    return typeof v === 'string' && v !== '' && v !== ESTA_PC && miLocal !== null && miLocal !== ESTA_PC && v !== miLocal
  }
  const filas = filasEntrada
    .filter(f => ESQUEMA[f.tabla] && ESQUEMA[f.tabla].alcance !== 'local_solo' && !deOtroLocal(f))
    .map((f, i) => ({ f, i }))
    .sort((a, b) => orden(a.f.tabla) - orden(b.f.tabla) || a.i - b.i)
    .map(x => x.f)

  // Qué filas apuntadas ya existen acá (las del mismo lote se aplican antes si su tabla va antes).
  const pedidos = new Map<string, Set<string>>()
  const pedir = (t: string, u: string) => { if (!pedidos.has(t)) pedidos.set(t, new Set()); pedidos.get(t)!.add(u) }
  for (const f of filas) for (const col of Object.keys(ESQUEMA[f.tabla].fks ?? {})) {
    const v = f.datos[col]; const d = tablaDestino(f.tabla, col, f.datos)
    if (typeof v === 'string' && d) pedir(d, v)
  }
  const hay = new Map<string, Set<string>>()
  for (const [t, us] of pedidos) hay.set(t, await existentes(db, t, [...us]))
  const enLote = new Map<string, number>() // "tabla:uid" → posición
  filas.forEach((f, i) => { if (!f.borrado) enLote.set(`${f.tabla}:${f.uid}`, i) })

  const errores: string[] = []
  let enEspera = 0
  const sentencias: string[][] = []
  for (let i = 0; i < filas.length; i++) {
    const r = await sentenciasFila(db, filas[i], (t, u) => hay.get(t)?.has(u) || (enLote.get(`${t}:${u}`) ?? Infinity) < i)
    if (r.espera) enEspera++
    sentencias.push(r.sql)
  }
  const fin = cursor === null ? [] : [`UPDATE _sync_estado SET cursor = ${lit(cursor)}, ultima_sync = ${lit(new Date().toISOString())} WHERE id = 1;`]
  try {
    await ejecutar(db, ['BEGIN;', 'UPDATE _sync_estado SET aplicando = 1 WHERE id = 1;', ...sentencias.flat(), ...fin, 'UPDATE _sync_estado SET aplicando = 0 WHERE id = 1;', 'COMMIT;'])
  } catch (e) {
    console.error('sync: el lote falló, se aplica fila por fila', e)
    for (let i = 0; i < filas.length; i++) {
      try {
        await ejecutar(db, ['BEGIN;', 'UPDATE _sync_estado SET aplicando = 1 WHERE id = 1;', ...sentencias[i], 'UPDATE _sync_estado SET aplicando = 0 WHERE id = 1;', 'COMMIT;'])
      } catch (e2) {
        const f = filas[i]
        errores.push(`${f.tabla} ${f.uid.slice(0, 8)}: ${e2 instanceof Error ? e2.message : String(e2)}`)
        await db.execute(`INSERT INTO _sync_pendientes_fk (tabla, uid, tipo, datos) VALUES (?, ?, 'error', ?)`, [f.tabla, f.uid, JSON.stringify(f)])
      }
    }
    if (fin.length) await db.execute(fin[0])
  }
  return { aplicadas: filas.length - enEspera - errores.length, enEspera, errores }
}

async function sentenciasFila(db: BaseSync, f: FilaRemota, disponible: (tabla: string, uid: string) => boolean): Promise<{ sql: string[]; espera: boolean }> {
  const t = f.tabla
  const def = ESQUEMA[t]
  const U = lit(f.uid)
  const limpiar = `DELETE FROM _sync_pendientes_fk WHERE tabla = ${lit(t)} AND uid = ${U};`
  if (f.borrado) return { sql: [limpiar, `DELETE FROM ${t} WHERE uid = ${U};`], espera: false }

  const cols = await columnasDe(db, t)
  const notNull = new Set(cols.filter(c => c.notnull).map(c => c.name))
  const viajan = new Set((await columnasQueViajan(db, t)).map(c => c.name))
  const exprs: [string, string][] = []
  const arreglos: string[] = []
  for (const [col, v] of Object.entries(f.datos)) {
    if (!viajan.has(col)) continue
    if (def.fks?.[col] !== undefined) {
      const destino = tablaDestino(t, col, f.datos)
      if (typeof v === 'string' && destino) {
        if (disponible(destino, v)) exprs.push([col, `(SELECT rowid FROM ${destino} WHERE uid = ${lit(v)})`])
        else if (notNull.has(col)) {
          // No puede entrar sin esa fila: espera.
          return { sql: [limpiar, `INSERT INTO _sync_pendientes_fk (tabla, uid, tipo, tabla_destino, uid_destino, datos) VALUES (${lit(t)}, ${U}, 'fila', ${lit(destino)}, ${lit(v)}, ${lit(JSON.stringify(f))});`], espera: true }
        } else {
          exprs.push([col, 'NULL'])
          arreglos.push(`INSERT INTO _sync_pendientes_fk (tabla, uid, tipo, columna, tabla_destino, uid_destino) VALUES (${lit(t)}, ${U}, 'fk', ${lit(col)}, ${lit(destino)}, ${lit(v)});`)
        }
      } else exprs.push([col, typeof v === 'number' ? lit(v) : 'NULL'])
    } else exprs.push([col, lit(v)])
  }
  // De qué caja y de qué local es (3.8.0). Sin equipo (la PC ya no existe en el servidor) queda
  // como de otra caja, nunca como de esta.
  if (def.alcance === 'dispositivo') exprs.push(['dispositivo_uid', lit(f.equipo || 'otra')], ['local_id', lit(f.local_id ?? null)])
  const set = exprs.map(([c, e]) => `${ident(c)} = ${e}`).join(', ')
  const sql = [limpiar]
  if (set) sql.push(`UPDATE ${t} SET ${set} WHERE uid = ${U};`)
  if (def.natural?.length) {
    const nat = def.natural.map(c => { const e = exprs.find(x => x[0] === c)?.[1] ?? 'NULL'; return `${ident(c)} IS ${e} AND ${e} IS NOT NULL` }).join(' AND ')
    sql.push(`UPDATE ${t} SET uid = ${U}${set ? ', ' + set : ''} WHERE uid IS NOT ${U} AND ${nat} AND NOT EXISTS (SELECT 1 FROM ${t} WHERE uid = ${U});`)
  }
  const nombres = [...exprs.map(([c]) => ident(c)), 'uid']
  sql.push(`INSERT INTO ${t} (${nombres.join(', ')}) SELECT ${[...exprs.map(([, e]) => e), U].join(', ')} WHERE NOT EXISTS (SELECT 1 FROM ${t} WHERE uid = ${U});`)
  return { sql: [...sql, ...arreglos], espera: false }
}

/** Reintenta lo que esperaba otra fila: referencias para completar y filas que no podían entrar. */
export async function resolverPendientes(db: BaseSync, master: BaseSync | null): Promise<number> {
  const fks = await db.select<{ id: number; tabla: string; uid: string; columna: string; tabla_destino: string; uid_destino: string }[]>(
    `SELECT id, tabla, uid, columna, tabla_destino, uid_destino FROM _sync_pendientes_fk WHERE tipo = 'fk'`)
  const s: string[] = []
  for (const p of fks) {
    const ok = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${p.tabla_destino} WHERE uid = ?`, [p.uid_destino])
    if (!ok[0]?.n) continue
    s.push(`UPDATE ${p.tabla} SET ${ident(p.columna)} = (SELECT rowid FROM ${p.tabla_destino} WHERE uid = ${lit(p.uid_destino)}) WHERE uid = ${lit(p.uid)};`,
      `DELETE FROM _sync_pendientes_fk WHERE id = ${lit(p.id)};`)
  }
  if (s.length) await ejecutar(db, ['BEGIN;', 'UPDATE _sync_estado SET aplicando = 1 WHERE id = 1;', ...s, 'UPDATE _sync_estado SET aplicando = 0 WHERE id = 1;', 'COMMIT;'])
  // Filas en espera: las que ya tienen su fila apuntada, de nuevo al aplicador.
  const filas = await db.select<{ id: number; tabla_destino: string; uid_destino: string; datos: string }[]>(
    `SELECT id, tabla_destino, uid_destino, datos FROM _sync_pendientes_fk WHERE tipo = 'fila'`)
  const listas: FilaRemota[] = []
  for (const p of filas) {
    const ok = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${p.tabla_destino} WHERE uid = ?`, [p.uid_destino])
    if (ok[0]?.n) { try { listas.push(JSON.parse(p.datos)) } catch { /* dato roto: se descarta */ } }
  }
  if (listas.length) await aplicarLote(db, master, listas, null)
  return (await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM _sync_pendientes_fk`))[0]?.n ?? 0
}

/** Columnas del id local (para quien necesite saber si la tabla tiene id entero). */
export const tieneIdEntero = async (db: BaseSync, t: string) => (await columnasDe(db, t)).some(esIdLocal)
