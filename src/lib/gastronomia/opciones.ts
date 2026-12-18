import { getDb } from '../../db'

// Opciones de los platos (53): los modificadores. Un grupo ("Punto", "Guarnición", "Agregados",
// "Sacale") tiene sus opciones y se usa en muchos platos (producto_opciones_grupos, con su orden).
//  - elegir: se elige entre opciones (el punto, la guarnición);
//  - agregar: extras que suman precio;
//  - sacar: lo que se le saca al plato, sin cargo (precio siempre 0).
// minimo 0 = opcional; 1 o más = obligatorio. maximo = hasta cuántas se eligen.
// El POS todavía no las pide al vender: eso va con el punto de venta gastronómico.

export type TipoGrupo = 'elegir' | 'agregar' | 'sacar'

export const TIPOS_GRUPO: { id: TipoGrupo; nombre: string; ayuda: string }[] = [
  { id: 'elegir', nombre: 'Elegir', ayuda: 'El cliente elige entre las opciones, como el punto de la carne o la guarnición.' },
  { id: 'agregar', nombre: 'Agregar', ayuda: 'Extras que suman al precio del plato, como queso o huevo.' },
  { id: 'sacar', nombre: 'Sacar', ayuda: 'Lo que se le puede sacar al plato, sin cargo: «Sin cebolla», «Sin sal».' },
]

export interface OpcionPlato { id: number | null; nombre: string; nombreEn: string | null; precio: number; agotado: boolean }

export interface GrupoOpciones {
  id: number | null
  nombre: string
  nombreEn: string | null
  tipo: TipoGrupo
  minimo: number
  maximo: number
  opciones: OpcionPlato[]
}

export interface GrupoListado extends GrupoOpciones { id: number; orden: number; platos: number }

// ── Puro ────────────────────────────────────────────────────────────────────

/** Qué impide guardar el grupo (o null). */
export function validarGrupo(g: GrupoOpciones): string | null {
  if (!g.nombre.trim()) return 'Poné el nombre del grupo, por ejemplo «Punto» o «Guarnición».'
  if (!Number.isInteger(g.minimo) || g.minimo < 0) return 'El mínimo no puede ser negativo.'
  if (!Number.isInteger(g.maximo) || g.maximo < 1) return 'Se tiene que poder elegir al menos una opción («Hasta» 1 o más).'
  if (g.maximo < g.minimo) return `«Hasta» no puede ser menos que las obligatorias (${g.minimo}).`
  const opciones = g.opciones.filter(o => o.nombre.trim())
  if (g.opciones.some(o => !o.nombre.trim())) return 'Hay una opción sin nombre. Escribile uno o sacala.'
  if (opciones.some(o => !Number.isInteger(o.precio) || o.precio < 0)) return 'El precio de una opción no puede ser negativo.'
  if (g.minimo >= 1 && opciones.length === 0) return 'Un grupo obligatorio necesita al menos una opción.'
  if (g.minimo > opciones.length) return `Es obligatorio elegir ${g.minimo}: cargá al menos ${g.minimo} opciones.`
  const nombres = opciones.map(o => o.nombre.trim().toLowerCase())
  if (new Set(nombres).size !== nombres.length) return 'Hay dos opciones con el mismo nombre.'
  return null
}

/** "Obligatorio · elegí 1", "Opcional · hasta 3". */
export function textoReglas(g: Pick<GrupoOpciones, 'minimo' | 'maximo' | 'tipo'>): string {
  const cuantas = g.maximo === 1 ? 'elegí 1' : g.minimo === g.maximo ? `elegí ${g.maximo}` : `hasta ${g.maximo}`
  return `${g.minimo >= 1 ? 'Obligatorio' : 'Opcional'} · ${cuantas}`
}

// 61: en el editor de la carta un grupo es «Elegir 1» o «Varios», obligatorio o no. Los de antes siguen como
// estaban (también los de «sacar» y los que tienen un tope) hasta que se toca su regla.

export const esVarios = (g: Pick<GrupoOpciones, 'tipo' | 'maximo'>) => g.tipo !== 'elegir' || g.maximo > 1
export const esObligatorio = (g: Pick<GrupoOpciones, 'minimo'>) => g.minimo >= 1

/** Cambia la regla del grupo. */
export function conRegla(g: GrupoOpciones, r: { varios?: boolean; obligatorio?: boolean }): GrupoOpciones {
  const varios = r.varios ?? esVarios(g), obligatorio = r.obligatorio ?? esObligatorio(g)
  const minimo = !obligatorio ? 0 : esObligatorio(g) && r.varios === undefined ? g.minimo : 1
  if (r.varios === undefined || r.varios === esVarios(g)) return { ...g, minimo, maximo: Math.max(g.maximo, minimo) }
  return varios ? { ...g, tipo: 'agregar', minimo, maximo: Math.max(1, g.opciones.length) } : { ...g, tipo: 'elegir', minimo, maximo: 1 }
}

/** Cambia las opciones del grupo: en «Varios» sin tope, se siguen pudiendo elegir todas. */
export function conOpciones(g: GrupoOpciones, opciones: OpcionPlato[]): GrupoOpciones {
  const sinTope = esVarios(g) && g.maximo >= g.opciones.length
  return { ...g, opciones, maximo: sinTope ? Math.max(1, opciones.length) : g.maximo }
}

/** El grupo listo para guardar: sin opciones vacías y, en "sacar", sin precio. */
export function limpiarGrupo(g: GrupoOpciones): GrupoOpciones {
  return {
    ...g, nombre: g.nombre.trim().slice(0, 40), nombreEn: g.nombreEn?.trim().slice(0, 40) || null,
    opciones: g.opciones.filter(o => o.nombre.trim()).map(o => ({
      ...o, nombre: o.nombre.trim().slice(0, 60), nombreEn: o.nombreEn?.trim().slice(0, 60) || null, precio: g.tipo === 'sacar' ? 0 : Math.max(0, Math.round(o.precio)),
    })),
  }
}

// ── En la base ──────────────────────────────────────────────────────────────

export async function listarGrupos(): Promise<GrupoListado[]> {
  const db = await getDb()
  const gs = await db.select<{ id: number; nombre: string; nombre_en: string | null; tipo: TipoGrupo; minimo: number; maximo: number; orden: number; platos: number }[]>(
    `SELECT g.id, g.nombre, g.nombre_en, g.tipo, g.minimo, g.maximo, g.orden,
            (SELECT COUNT(DISTINCT pg.producto_id) FROM producto_opciones_grupos pg JOIN productos p ON p.id = pg.producto_id WHERE pg.grupo_id = g.id AND p.activo = 1) AS platos
     FROM opciones_grupos g ORDER BY g.orden, g.nombre COLLATE NOCASE`)
  const os = await db.select<{ id: number; grupo_id: number; nombre: string; nombre_en: string | null; precio: number; agotado: number | null }[]>(
    'SELECT id, grupo_id, nombre, nombre_en, precio, agotado FROM opciones ORDER BY grupo_id, orden, id')
  return gs.map(g => ({
    id: g.id, nombre: g.nombre, nombreEn: g.nombre_en, tipo: g.tipo, minimo: g.minimo, maximo: g.maximo, orden: g.orden, platos: g.platos,
    opciones: os.filter(o => o.grupo_id === g.id).map(o => ({ id: o.id, nombre: o.nombre, nombreEn: o.nombre_en, precio: o.precio, agotado: o.agotado === 1 })),
  }))
}

/** Los platos (productos activos) que usan el grupo. */
export async function platosDelGrupo(grupoId: number): Promise<{ id: number; nombre: string }[]> {
  const db = await getDb()
  return db.select<{ id: number; nombre: string }[]>(
    `SELECT DISTINCT p.id, p.nombre FROM producto_opciones_grupos pg JOIN productos p ON p.id = pg.producto_id
     WHERE pg.grupo_id = ? AND p.activo = 1 ORDER BY p.nombre COLLATE NOCASE`, [grupoId])
}

/**
 * Guarda el grupo, sus opciones (las que ya estaban se actualizan; así no cambian su uid) y, si
 * viene `platos`, en qué platos se usa. Devuelve el id del grupo.
 */
export async function guardarGrupo(entrada: GrupoOpciones, platos?: number[]): Promise<number> {
  const g = limpiarGrupo(entrada)
  const error = validarGrupo(g)
  if (error) throw new Error(error)
  const db = await getDb()
  const ahora = new Date().toISOString()
  let id = g.id
  if (id) {
    await db.execute('UPDATE opciones_grupos SET nombre = ?, nombre_en = ?, tipo = ?, minimo = ?, maximo = ?, actualizado_en = ? WHERE id = ?',
      [g.nombre, g.nombreEn, g.tipo, g.minimo, g.maximo, ahora, id])
  } else {
    const [o] = await db.select<{ n: number }[]>('SELECT COALESCE(MAX(orden), -1) + 1 AS n FROM opciones_grupos')
    const r = await db.execute('INSERT INTO opciones_grupos (nombre, nombre_en, tipo, minimo, maximo, orden, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [g.nombre, g.nombreEn, g.tipo, g.minimo, g.maximo, o?.n ?? 0, ahora, ahora])
    id = Number(r.lastInsertId)
  }
  const antes = await db.select<{ id: number }[]>('SELECT id FROM opciones WHERE grupo_id = ?', [id])
  const quedan = new Set(g.opciones.map(o => o.id).filter((x): x is number => x != null))
  for (const o of antes) if (!quedan.has(o.id)) await db.execute('DELETE FROM opciones WHERE id = ?', [o.id])
  for (const [i, o] of g.opciones.entries()) {
    if (o.id && antes.some(a => a.id === o.id)) {
      await db.execute('UPDATE opciones SET nombre = ?, nombre_en = ?, precio = ?, agotado = ?, orden = ? WHERE id = ?', [o.nombre, o.nombreEn, o.precio, o.agotado ? 1 : 0, i, o.id])
    } else {
      await db.execute('INSERT INTO opciones (grupo_id, nombre, nombre_en, precio, agotado, orden) VALUES (?, ?, ?, ?, ?, ?)', [id, o.nombre, o.nombreEn, o.precio, o.agotado ? 1 : 0, i])
    }
  }
  if (platos) await ponerPlatosDelGrupo(id, platos)
  return id
}

/** En qué platos se usa el grupo: suma los nuevos (al final de sus opciones) y saca los que no están. */
export async function ponerPlatosDelGrupo(grupoId: number, platos: number[]): Promise<void> {
  const db = await getDb()
  const ya = await db.select<{ id: number; producto_id: number }[]>('SELECT id, producto_id FROM producto_opciones_grupos WHERE grupo_id = ?', [grupoId])
  const quiero = new Set(platos)
  for (const f of ya) if (!quiero.has(f.producto_id)) await db.execute('DELETE FROM producto_opciones_grupos WHERE id = ?', [f.id])
  for (const p of quiero) {
    if (ya.some(f => f.producto_id === p)) continue
    const [o] = await db.select<{ n: number }[]>('SELECT COALESCE(MAX(orden), -1) + 1 AS n FROM producto_opciones_grupos WHERE producto_id = ?', [p])
    await db.execute('INSERT INTO producto_opciones_grupos (producto_id, grupo_id, orden) VALUES (?, ?, ?)', [p, grupoId, o?.n ?? 0])
  }
}

/** Borra el grupo, sus opciones y de qué platos era. */
export async function borrarGrupo(id: number): Promise<void> {
  const db = await getDb()
  await db.execute('DELETE FROM producto_opciones_grupos WHERE grupo_id = ?', [id])
  await db.execute('DELETE FROM opciones WHERE grupo_id = ?', [id])
  await db.execute('DELETE FROM opciones_grupos WHERE id = ?', [id])
}

// ── La ficha del producto: "Para gastronomía" ───────────────────────────────

export interface Etiquetas { sin_tacc: boolean; veggie: boolean; sin_lactosa: boolean; vegano: boolean; picante: boolean }
/** Las dietas, en el orden en que se publican (61: se suman vegano y picante al final). */
export const ETIQUETAS: { id: keyof Etiquetas; nombre: string; corto: string }[] = [
  { id: 'sin_tacc', nombre: 'Sin TACC', corto: 'Sin TACC' }, { id: 'veggie', nombre: 'Vegetariano', corto: 'Veggie' }, { id: 'sin_lactosa', nombre: 'Sin lactosa', corto: 'Sin lactosa' },
  { id: 'vegano', nombre: 'Vegano', corto: 'Vegano' }, { id: 'picante', nombre: 'Picante', corto: 'Picante' },
]
export const SIN_ETIQUETAS: Etiquetas = { sin_tacc: false, veggie: false, sin_lactosa: false, vegano: false, picante: false }

/** 58: el sector ya no se elige en el plato: sale por la estación de su categoría (estaciones.ts). */
export interface DatosPlato { etiquetas: Etiquetas; grupos: number[] }
export const DATOS_PLATO_VACIOS: DatosPlato = { etiquetas: SIN_ETIQUETAS, grupos: [] }

export function etiquetasDe(json: string | null): Etiquetas {
  try {
    const e = json ? JSON.parse(json) : {}
    return Object.fromEntries(ETIQUETAS.map(x => [x.id, e?.[x.id] === true])) as unknown as Etiquetas
  } catch { return { ...SIN_ETIQUETAS } }
}

export async function leerDatosPlato(productoId: number): Promise<DatosPlato> {
  const db = await getDb()
  const [p] = await db.select<{ etiquetas_online: string | null }[]>('SELECT etiquetas_online FROM productos WHERE id = ?', [productoId])
  const gs = await db.select<{ grupo_id: number }[]>('SELECT grupo_id FROM producto_opciones_grupos WHERE producto_id = ? ORDER BY orden, id', [productoId])
  return { etiquetas: etiquetasDe(p?.etiquetas_online ?? null), grupos: [...new Set(gs.map(g => g.grupo_id))] }
}

/** Guarda las etiquetas y los grupos del plato, en ese orden (58: el sector queda como estaba). */
export async function guardarDatosPlato(productoId: number, d: DatosPlato): Promise<void> {
  const db = await getDb()
  const etiquetas = ETIQUETAS.some(e => d.etiquetas[e.id]) ? JSON.stringify(d.etiquetas) : null
  await db.execute('UPDATE productos SET etiquetas_online = ?, actualizado_en = ? WHERE id = ?',
    [etiquetas, new Date().toISOString(), productoId])
  const ya = await db.select<{ id: number; grupo_id: number; orden: number }[]>('SELECT id, grupo_id, orden FROM producto_opciones_grupos WHERE producto_id = ?', [productoId])
  const grupos = [...new Set(d.grupos)]
  for (const f of ya) if (!grupos.includes(f.grupo_id)) await db.execute('DELETE FROM producto_opciones_grupos WHERE id = ?', [f.id])
  for (const [i, g] of grupos.entries()) {
    const f = ya.find(x => x.grupo_id === g)
    if (!f) await db.execute('INSERT INTO producto_opciones_grupos (producto_id, grupo_id, orden) VALUES (?, ?, ?)', [productoId, g, i])
    else if (f.orden !== i) await db.execute('UPDATE producto_opciones_grupos SET orden = ? WHERE id = ?', [i, f.id])
  }
}
