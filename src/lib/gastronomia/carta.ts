import { getDb } from '../../db'
import { ejecutarScript, entero, textoSql } from '../finanzas/sql'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { sincronizarPronto } from '../../sync/motor'
import { diaCarta } from './cartaOnline'
import { cambioEnVivo, publicarTodoCartaPronto } from './cartaPublicar'

// Gastronomía → Carta (54): lo que la pantalla de todos los días cambia en la base de esta PC.
//  - Qué categorías están en la carta y en qué turnos; qué platos de esas categorías (se puede sacar
//    uno suelto); los nombres en inglés. Esto se guarda con «Guardar» y se publica todo.
//  - Agotado y Sugerido hoy: se guardan en el momento y se publican a los 3 s (cambioEnVivo).
//  - Las sugerencias son del día de la carta (cambia a las 05:00): a la mañana se borran las de
//    ayer (limpiarSugerencias). Lo agotado no se borra solo.
// Viaja a las demás PC con la sincronización, como cualquier cambio de productos.

export interface PlatoCarta {
  id: number
  nombre: string
  precio: number
  imagen: string | null
  enCarta: boolean
  agotado: boolean
  /** Orden en "Sugerencias del día" (null = no). */
  sugerido: number | null
  nombreEn: string
  descripcionEn: string
}
export interface CategoriaCarta { id: number; nombre: string; enCarta: boolean; turnos: string[]; platos: PlatoCarta[] }
export interface OpcionCarta { id: number; nombre: string; grupo: string; agotado: boolean }

const turnosDe = (json: string | null): string[] => {
  try { const v = json ? JSON.parse(json) : []; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [] } catch { return [] }
}

/** Las categorías con sus platos (activos, no borrador, no servicios). Las fotos, solo de las que están en la carta. */
export async function listarCarta(): Promise<CategoriaCarta[]> {
  const db = await getDb()
  const cats = await db.select<{ id: number; nombre: string; en_carta: number | null; turnos_carta: string | null }[]>(
    'SELECT id, nombre, en_carta, turnos_carta FROM categorias ORDER BY nombre COLLATE NOCASE')
  const hoy = diaCarta()
  const platos = await db.select<{
    id: number; nombre: string; precio: number; categoria_id: number; imagen: string | null; en_carta: number | null; agotado_carta: number | null
    sugerido_hoy: number | null; sugerido_fecha: string | null; nombre_en: string | null; descripcion_en: string | null
  }[]>(`SELECT p.id, p.nombre, p.precio, p.categoria_id, CASE WHEN COALESCE(c.en_carta, 0) = 1 THEN p.imagen END AS imagen,
            p.en_carta, p.agotado_carta, p.sugerido_hoy, p.sugerido_fecha, p.nombre_en, p.descripcion_en
       FROM productos p JOIN categorias c ON c.id = p.categoria_id
      WHERE COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0 AND p.tipo <> 'servicio'
      ORDER BY p.nombre COLLATE NOCASE`)
  const porCat = new Map<number, PlatoCarta[]>()
  for (const p of platos) {
    porCat.set(p.categoria_id, [...(porCat.get(p.categoria_id) ?? []), {
      id: p.id, nombre: p.nombre, precio: Math.round(Number(p.precio) || 0), imagen: p.imagen, enCarta: p.en_carta !== 0, agotado: p.agotado_carta === 1,
      sugerido: p.sugerido_hoy != null && p.sugerido_fecha === hoy ? p.sugerido_hoy : null,
      nombreEn: p.nombre_en ?? '', descripcionEn: p.descripcion_en ?? '',
    }])
  }
  return cats.map(c => ({ id: c.id, nombre: c.nombre, enCarta: c.en_carta === 1, turnos: turnosDe(c.turnos_carta), platos: porCat.get(c.id) ?? [] }))
}

/** Las opciones de los grupos que usa algún plato de la carta (para "Opciones agotadas hoy"). */
export async function listarOpcionesCarta(): Promise<OpcionCarta[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; grupo: string; agotado: number | null }[]>(
    `SELECT o.id, o.nombre, g.nombre AS grupo, o.agotado FROM opciones o JOIN opciones_grupos g ON g.id = o.grupo_id
      WHERE g.tipo <> 'sacar' AND g.id IN (SELECT pg.grupo_id FROM producto_opciones_grupos pg JOIN productos p ON p.id = pg.producto_id
                        JOIN categorias c ON c.id = p.categoria_id
                       WHERE COALESCE(p.activo, 1) = 1 AND COALESCE(c.en_carta, 0) = 1 AND COALESCE(p.en_carta, 1) = 1)
      ORDER BY g.orden, g.nombre COLLATE NOCASE, o.orden, o.id`)
  return f.map(o => ({ id: o.id, nombre: o.nombre, grupo: o.grupo, agotado: o.agotado === 1 }))
}

// ── Con «Guardar» ────────────────────────────────────────────────────────────

export interface CambiosCarta {
  categorias: { id: number; enCarta: boolean; turnos: string[] }[]
  platos: { id: number; enCarta: boolean; nombreEn: string; descripcionEn: string }[]
}

/** Guarda lo que cambió en la pantalla (una transacción) y publica todo. */
export async function guardarCambiosCarta(c: CambiosCarta): Promise<void> {
  exigirEditar('gastronomia')
  if (!c.categorias.length && !c.platos.length) return
  const db = await getDb()
  const ahora = textoSql(new Date().toISOString())
  const s: string[] = []
  for (const x of c.categorias) {
    const turnos = [...new Set(x.turnos.map(t => t.trim()).filter(Boolean))]
    s.push(`UPDATE categorias SET en_carta = ${x.enCarta ? 1 : 0}, turnos_carta = ${turnos.length ? textoSql(JSON.stringify(turnos)) : 'NULL'} WHERE id = ${entero(x.id, 'categoria')};`)
  }
  for (const p of c.platos) {
    s.push(`UPDATE productos SET en_carta = ${p.enCarta ? 1 : 0}, nombre_en = ${textoSql(p.nombreEn.trim().slice(0, 120) || null)},
      descripcion_en = ${textoSql(p.descripcionEn.trim().slice(0, 1000) || null)}, actualizado_en = ${ahora} WHERE id = ${entero(p.id, 'producto')};`)
  }
  await ejecutarScript(db, s)
  await registrarActividad({ modulo: 'Gastronomía', accion: 'Guardó la carta', detalle: `${c.categorias.length} categoría${c.categorias.length === 1 ? '' : 's'} y ${c.platos.length} plato${c.platos.length === 1 ? '' : 's'}` })
  sincronizarPronto()
  publicarTodoCartaPronto(1_000)
}

// ── En vivo (se publican a los 3 s) ──────────────────────────────────────────

/** Marca un plato agotado (o no). */
export async function marcarPlatoAgotado(id: number, agotado: boolean): Promise<void> {
  exigirEditar('gastronomia')
  const db = await getDb()
  await db.execute('UPDATE productos SET agotado_carta = ?, actualizado_en = ? WHERE id = ?', [agotado ? 1 : 0, new Date().toISOString(), id])
  sincronizarPronto()
  cambioEnVivo('agotados')
}

/** Marca una opción agotada (o no). */
export async function marcarOpcionAgotada(id: number, agotado: boolean): Promise<void> {
  exigirEditar('gastronomia')
  const db = await getDb()
  await db.execute('UPDATE opciones SET agotado = ? WHERE id = ?', [agotado ? 1 : 0, id])
  sincronizarPronto()
  cambioEnVivo('agotados')
}

/** Las sugerencias de hoy, en orden (ids). */
async function sugeridosDeHoy(): Promise<number[]> {
  const db = await getDb()
  const f = await db.select<{ id: number }[]>('SELECT id FROM productos WHERE sugerido_hoy IS NOT NULL AND sugerido_fecha = ? ORDER BY sugerido_hoy, nombre', [diaCarta()])
  return f.map(x => x.id)
}

/** Guarda las sugerencias de hoy en este orden (1, 2, 3…) y saca las demás. */
async function ponerSugeridos(ids: number[]): Promise<void> {
  const db = await getDb()
  const hoy = textoSql(diaCarta())
  const ahora = textoSql(new Date().toISOString())
  const lista = ids.map(i => entero(i, 'producto'))
  const s = [`UPDATE productos SET sugerido_hoy = NULL, sugerido_fecha = NULL, actualizado_en = ${ahora} WHERE sugerido_hoy IS NOT NULL${lista.length ? ` AND id NOT IN (${lista.join(', ')})` : ''};`]
  for (const [i, id] of lista.entries()) s.push(`UPDATE productos SET sugerido_hoy = ${i + 1}, sugerido_fecha = ${hoy}, actualizado_en = ${ahora} WHERE id = ${id};`)
  await ejecutarScript(db, s)
  sincronizarPronto()
  cambioEnVivo('sugeridos')
}

/** Prende o apaga "Sugerido hoy" (al prenderlo va al final de la lista). */
export async function marcarSugerido(id: number, sugerido: boolean): Promise<void> {
  exigirEditar('gastronomia')
  const actuales = (await sugeridosDeHoy()).filter(x => x !== id)
  await ponerSugeridos(sugerido ? [...actuales, id] : actuales)
}

/** Sube (-1) o baja (+1) un plato en las sugerencias de hoy. */
export async function moverSugerido(id: number, paso: -1 | 1): Promise<void> {
  exigirEditar('gastronomia')
  const l = await sugeridosDeHoy()
  const i = l.indexOf(id), j = i + paso
  if (i < 0 || j < 0 || j >= l.length) return
  ;[l[i], l[j]] = [l[j], l[i]]
  await ponerSugeridos(l)
}

/** Un turno cambió de nombre (Configuración → Carta online): las categorías que lo usaban lo siguen usando. */
export async function renombrarTurno(viejo: string, nuevo: string): Promise<void> {
  if (!viejo || !nuevo || viejo === nuevo) return
  const db = await getDb()
  const f = await db.select<{ id: number; turnos_carta: string | null }[]>("SELECT id, turnos_carta FROM categorias WHERE turnos_carta IS NOT NULL AND turnos_carta <> ''")
  const s: string[] = []
  for (const c of f) {
    const l = turnosDe(c.turnos_carta)
    if (!l.includes(viejo)) continue
    const n = [...new Set(l.map(t => (t === viejo ? nuevo : t)))]
    s.push(`UPDATE categorias SET turnos_carta = ${textoSql(JSON.stringify(n))} WHERE id = ${entero(c.id, 'categoria')};`)
  }
  if (s.length) { await ejecutarScript(db, s); sincronizarPronto() }
}
