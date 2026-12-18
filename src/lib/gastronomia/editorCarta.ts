import { getDb } from '../../db'
import { ejecutarScript, entero, textoSql } from '../finanzas/sql'
import { exigirEditar, puede } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { sincronizarPronto } from '../../sync/motor'
import { useInventarioStore } from '../../store/inventarioStore'
import { useEtiquetasStore } from '../../store/etiquetasStore'
import { diaCarta, HORARIOS_FIJOS, leerGuardadoCarta, type EstacionCarta, type Turno } from './cartaOnline'
import { guardarConfigGastronomia } from './config'
import { estacionDeCategoria, leerCategoriasEstacion, leerEstaciones } from './estaciones'
import { ETIQUETAS, etiquetasDe, listarGrupos, type Etiquetas, type GrupoListado } from './opciones'

// El editor de la carta (61): Gastronomía → Carta. Un plato es un producto del inventario y una
// categoría es la del inventario: acá se crean y se cambian, sin pasar por Inventario.
//  - Cada cambio se guarda en el momento en la base de esta PC. Eso es el borrador: sale en la carta al
//    tocar «Publicar» (cartaPublicar.ts). Agotado y Sugerido (carta.ts) se publican solos.
//  - El orden (orden_carta) se guarda recién cuando alguien ordena: sin eso las categorías van por
//    orden alfabético y los platos, como se fueron creando (así salían hasta la 4.0).
//  - Un plato recién creado, sin nombre, es un borrador del inventario (no se publica ni se vende).
//  - Los platos y categorías que nacen acá no se suman a la Tienda online (en_catalogo = 0).

export interface PlatoEditor {
  id: number
  nombre: string
  precio: number
  /** La que ve el cliente: «Descripción para la web» o, si no hay, la del producto. */
  descripcion: string
  etiquetas: Etiquetas
  /** Ids de sus grupos de opciones, en orden. */
  grupos: number[]
  enCarta: boolean
  agotado: boolean
  /** Orden en «Sugeridos de hoy» (null = no). */
  sugerido: number | null
  nombreEn: string
  descripcionEn: string
  costo: number
  monedaCosto: 'ARS' | 'USD'
  /** Los códigos de barras de una unidad (el primero es el que se edita acá). */
  codigo: string
  tipo: string
  controlaStock: boolean
  stock: number
  /** Cambia cuando cambia la foto o el producto (para volver a leerla). */
  version: string
  conFoto: boolean
  /** Todavía no tiene nombre: no se publica ni se vende. */
  sinNombre: boolean
}
export interface CategoriaEditor { id: number; nombre: string; nombreEn: string; enCarta: boolean; turnos: string[]; estacion: string; ordenada: boolean; platos: PlatoEditor[] }
export interface Editor {
  categorias: CategoriaEditor[]
  grupos: GrupoListado[]
  estaciones: EstacionCarta[]
  /** Los turnos propios del local (Configuración → Carta QR), además de los horarios de siempre. */
  turnos: Turno[]
}

/** Cómo se guarda el nombre de un plato que todavía no lo tiene. */
export const PLATO_NUEVO = 'Plato nuevo'

const lista = (json: string | null): string[] => {
  try { const v = json ? JSON.parse(json) : []; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [] } catch { return [] }
}

/** Toda la carta como está en esta PC (el borrador), en el orden en que se publica. */
export async function leerEditor(): Promise<Editor> {
  const db = await getDb()
  const [estaciones, guardado, grupos] = await Promise.all([leerEstaciones(), leerGuardadoCarta(), listarGrupos()])
  const uids = estaciones.map(e => e.uid)
  const mapa = await leerCategoriasEstacion(uids)
  const cats = await db.select<{ id: number; nombre: string; nombre_en: string | null; en_carta: number | null; turnos_carta: string | null; orden_carta: number | null }[]>(
    'SELECT id, nombre, nombre_en, en_carta, turnos_carta, orden_carta FROM categorias ORDER BY orden_carta IS NULL, orden_carta, nombre COLLATE NOCASE')
  const hoy = diaCarta()
  const ps = await db.select<{
    id: number; nombre: string; precio: number; descripcion: string | null; descripcion_online: string | null; categoria_id: number; etiquetas_online: string | null
    en_carta: number | null; agotado_carta: number | null; sugerido_hoy: number | null; sugerido_fecha: string | null; nombre_en: string | null; descripcion_en: string | null
    precio_costo: number | null; moneda_costo: string | null; tipo: string; controla_stock: number | null; stock: number | null; actualizado_en: string | null; img: number | null; borrador: number | null
  }[]>(`SELECT p.id, p.nombre, p.precio, p.descripcion, p.descripcion_online, p.categoria_id, p.etiquetas_online, p.en_carta, p.agotado_carta, p.sugerido_hoy, p.sugerido_fecha,
            p.nombre_en, p.descripcion_en, p.precio_costo, p.moneda_costo, p.tipo, p.controla_stock, p.stock, p.actualizado_en, LENGTH(p.imagen) AS img, p.borrador
       FROM productos p JOIN categorias c ON c.id = p.categoria_id
      WHERE COALESCE(p.activo, 1) = 1 AND p.tipo <> 'servicio' AND (COALESCE(p.borrador, 0) = 0 OR p.nombre = ?)
      ORDER BY p.orden_carta IS NULL, p.orden_carta, p.id`, [PLATO_NUEVO])
  const deGrupo = new Map<number, number[]>()
  for (const g of await db.select<{ producto_id: number; grupo_id: number }[]>('SELECT producto_id, grupo_id FROM producto_opciones_grupos ORDER BY producto_id, orden, id')) {
    const l = deGrupo.get(g.producto_id) ?? []
    if (!l.includes(g.grupo_id)) deGrupo.set(g.producto_id, [...l, g.grupo_id])
  }
  const codigos = new Map<number, string>()
  for (const c of await db.select<{ producto_id: number; codigo: string }[]>("SELECT producto_id, codigo FROM productos_codigos WHERE tipo <> 'pack' ORDER BY id")) {
    if (!codigos.has(c.producto_id)) codigos.set(c.producto_id, c.codigo)
  }
  const porCat = new Map<number, PlatoEditor[]>()
  for (const p of ps) {
    const x: PlatoEditor = {
      id: p.id, nombre: p.nombre, precio: Math.round(Number(p.precio) || 0), descripcion: p.descripcion_online?.trim() || p.descripcion?.trim() || '',
      etiquetas: etiquetasDe(p.etiquetas_online), grupos: deGrupo.get(p.id) ?? [], enCarta: p.en_carta !== 0, agotado: p.agotado_carta === 1,
      sugerido: p.sugerido_hoy != null && p.sugerido_fecha === hoy ? p.sugerido_hoy : null, nombreEn: p.nombre_en ?? '', descripcionEn: p.descripcion_en ?? '',
      costo: Math.round(Number(p.precio_costo) || 0), monedaCosto: p.moneda_costo === 'USD' ? 'USD' : 'ARS', codigo: codigos.get(p.id) ?? '', tipo: p.tipo,
      controlaStock: p.controla_stock !== 0, stock: Number(p.stock) || 0, version: `${p.actualizado_en ?? ''}|${p.img ?? 0}`, conFoto: (p.img ?? 0) > 0,
      sinNombre: p.borrador === 1,
    }
    const l = porCat.get(p.categoria_id)
    if (l) l.push(x); else porCat.set(p.categoria_id, [x])
  }
  return {
    categorias: cats.map(c => ({
      id: c.id, nombre: c.nombre, nombreEn: c.nombre_en ?? '', enCarta: c.en_carta === 1, turnos: lista(c.turnos_carta), estacion: estacionDeCategoria(mapa, c.id, uids),
      ordenada: c.orden_carta != null, platos: porCat.get(c.id) ?? [],
    })),
    grupos, estaciones,
    turnos: guardado.porHorario ? guardado.turnos.filter(t => !HORARIOS_FIJOS.some(f => f.nombre === t.nombre)) : [],
  }
}

/** Las fotos (data URL) de estos platos. */
export async function leerFotosPlatos(ids: number[]): Promise<Map<number, string>> {
  const db = await getDb()
  const m = new Map<number, string>()
  for (let i = 0; i < ids.length; i += 40) {
    const f = await db.select<{ id: number; imagen: string }[]>(`SELECT id, imagen FROM productos WHERE imagen IS NOT NULL AND id IN (${ids.slice(i, i + 40).map(x => entero(x, 'producto')).join(', ')})`)
    for (const x of f) m.set(x.id, x.imagen)
  }
  return m
}

/** Cómo está un producto en la carta, para su ficha en Inventario. */
export interface ResumenPlato { categoria: string | null; categoriaEnCarta: boolean; enCarta: boolean; agotado: boolean; estacion: string; grupos: string[]; etiquetas: string[] }

export async function resumenPlato(id: number): Promise<ResumenPlato | null> {
  const db = await getDb()
  const [p] = await db.select<{ categoria_id: number | null; categoria: string | null; cat_en_carta: number | null; en_carta: number | null; agotado_carta: number | null; etiquetas_online: string | null }[]>(
    `SELECT p.categoria_id, c.nombre AS categoria, c.en_carta AS cat_en_carta, p.en_carta, p.agotado_carta, p.etiquetas_online
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.id = ?`, [id])
  if (!p) return null
  const estaciones = await leerEstaciones()
  const uids = estaciones.map(e => e.uid)
  const uid = estacionDeCategoria(await leerCategoriasEstacion(uids), p.categoria_id, uids)
  const gs = await db.select<{ nombre: string }[]>(
    'SELECT g.nombre FROM producto_opciones_grupos pg JOIN opciones_grupos g ON g.id = pg.grupo_id WHERE pg.producto_id = ? GROUP BY g.id ORDER BY MIN(pg.orden), MIN(pg.id)', [id])
  const et = etiquetasDe(p.etiquetas_online)
  return {
    categoria: p.categoria, categoriaEnCarta: p.cat_en_carta === 1, enCarta: p.en_carta !== 0, agotado: p.agotado_carta === 1,
    estacion: estaciones.find(e => e.uid === uid)?.nombre ?? 'Cocina', grupos: gs.map(g => g.nombre), etiquetas: ETIQUETAS.filter(e => et[e.id]).map(e => e.nombre),
  }
}

// ── Platos ──────────────────────────────────────────────────────────────────

/** Cambiar un plato como producto (crearlo, su nombre, precio, costo, stock…) pide además permiso de Inventario. */
export const puedeEditarPlatos = () => puede('gastronomia', 'editar') && puede('inventario', 'editar')
const exigirPlatos = () => { exigirEditar('gastronomia'); exigirEditar('inventario') }

/** Un plato nuevo al final de la categoría, sin nombre: se guarda como borrador hasta que se lo pongan. */
export async function crearPlato(categoriaId: number, d: Partial<Pick<PlatoEditor, 'nombre' | 'descripcion'>> = {}): Promise<number> {
  exigirPlatos()
  const db = await getDb()
  const ahora = new Date().toISOString()
  const nombre = d.nombre?.trim().slice(0, 120)
  const r = await db.execute(
    `INSERT INTO productos (nombre, tipo, descripcion, categoria_id, precio, precio_costo, moneda_costo, codigo_sku, stock, stock_minimo, trazabilidad, unidad_medida, activo, borrador,
                            creado_en, actualizado_en, en_catalogo, en_carta, controla_stock, orden_carta)
     VALUES (?, 'simple', ?, ?, 0, 0, 'ARS', '', 0, -1, 'ninguna', 'unidad', 1, ?, ?, ?, 0, 1, 0, (SELECT MAX(orden_carta) + 1 FROM productos WHERE categoria_id = ?))`,
    [nombre || PLATO_NUEVO, d.descripcion?.trim() ?? '', categoriaId, nombre ? 0 : 1, ahora, ahora, categoriaId])
  sincronizarPronto()
  return Number(r.lastInsertId)
}

export type CambioPlato = Partial<Pick<PlatoEditor, 'nombre' | 'precio' | 'descripcion' | 'etiquetas' | 'enCarta' | 'nombreEn' | 'descripcionEn' | 'costo'>> & { foto?: string | null }

/** Guarda lo que cambió de un plato. Un nombre vacío no se guarda (queda el que tenía). */
export async function guardarPlato(id: number, c: CambioPlato): Promise<void> {
  if (Object.keys(c).every(k => k === 'enCarta')) exigirEditar('gastronomia')
  else exigirPlatos()
  const db = await getDb()
  const set: string[] = [], val: unknown[] = []
  const poner = (sql: string, ...v: unknown[]) => { set.push(sql); val.push(...v) }
  const nombre = c.nombre?.trim().slice(0, 120)
  if (nombre) poner('nombre = ?, borrador = 0', nombre)
  let precioCambio = false
  if (c.precio !== undefined) {
    const n = Math.max(0, entero(c.precio, 'precio'))
    precioCambio = (await db.select<{ precio: number }[]>('SELECT precio FROM productos WHERE id = ?', [id]))[0]?.precio !== n
    poner('precio = ?', n)
  }
  if (c.descripcion !== undefined) {
    // Se cambia la que está viendo el cliente; si se borra, se borran las dos (si no, aparecería la otra).
    const t = c.descripcion.trim().slice(0, 1000)
    if (!t) poner("descripcion = '', descripcion_online = NULL")
    else poner("descripcion = CASE WHEN COALESCE(TRIM(descripcion_online), '') = '' THEN ? ELSE descripcion END, descripcion_online = CASE WHEN COALESCE(TRIM(descripcion_online), '') = '' THEN descripcion_online ELSE ? END", t, t)
  }
  if (c.etiquetas) poner('etiquetas_online = ?', ETIQUETAS.some(e => c.etiquetas![e.id]) ? JSON.stringify(c.etiquetas) : null)
  if (c.enCarta !== undefined) poner('en_carta = ?', c.enCarta ? 1 : 0)
  if (c.nombreEn !== undefined) poner('nombre_en = ?', c.nombreEn.trim().slice(0, 120) || null)
  if (c.descripcionEn !== undefined) poner('descripcion_en = ?', c.descripcionEn.trim().slice(0, 1000) || null)
  if (c.costo !== undefined) poner('precio_costo = ?', Math.max(0, entero(c.costo, 'costo')))
  if (c.foto !== undefined) poner('imagen = ?', c.foto)
  if (!set.length) return
  await db.execute(`UPDATE productos SET ${set.join(', ')}, actualizado_en = ? WHERE id = ?`, [...val, new Date().toISOString(), id])
  // Etiquetas con precio: la de este producto quedó vieja.
  if (precioCambio) await useEtiquetasStore.getState().registrarCambioPrecio([id]).catch(e => console.error('registrarCambioPrecio', e))
  sincronizarPronto()
}

/** Los grupos de opciones de un plato, en orden. */
export async function ponerGruposPlato(id: number, grupos: number[]): Promise<void> {
  exigirPlatos()
  const db = await getDb()
  const ya = await db.select<{ id: number; grupo_id: number; orden: number }[]>('SELECT id, grupo_id, orden FROM producto_opciones_grupos WHERE producto_id = ?', [id])
  const unicos = [...new Set(grupos)]
  const s: string[] = []
  for (const f of ya) if (!unicos.includes(f.grupo_id)) s.push(`DELETE FROM producto_opciones_grupos WHERE id = ${entero(f.id, 'grupo')};`)
  for (const [i, g] of unicos.entries()) {
    const f = ya.find(x => x.grupo_id === g)
    if (!f) s.push(`INSERT INTO producto_opciones_grupos (producto_id, grupo_id, orden) VALUES (${entero(id, 'producto')}, ${entero(g, 'grupo')}, ${i});`)
    else if (f.orden !== i) s.push(`UPDATE producto_opciones_grupos SET orden = ${i} WHERE id = ${entero(f.id, 'grupo')};`)
  }
  if (!s.length) return
  await ejecutarScript(db, s)
  sincronizarPronto()
}

/**
 * Borra un plato. Si ya se vendió alguna vez (o lo tiene pedido una mesa), no se borra: se saca de la
 * carta, para no perder sus ventas.
 */
export async function borrarPlato(id: number): Promise<'borrado' | 'sacado'> {
  exigirPlatos()
  const db = await getDb()
  const [p] = await db.select<{ uid: string | null; nombre: string }[]>('SELECT uid, nombre FROM productos WHERE id = ?', [id])
  if (!p) return 'borrado'
  const [u] = await db.select<{ n: number }[]>(
    `SELECT (SELECT COUNT(*) FROM items_venta_pos WHERE producto_id = ?) + (SELECT COUNT(*) FROM conjunto_componentes WHERE componente_id = ?)
          + (SELECT COUNT(*) FROM carta_rondas r JOIN carta_sesiones s ON s.id = r.sesion_id WHERE s.estado <> 'cerrada' AND ? <> '' AND instr(r.datos, ?) > 0) AS n`,
    [id, id, p.uid ?? '', p.uid ?? ''])
  if (u?.n) {
    await db.execute('UPDATE productos SET en_carta = 0, actualizado_en = ? WHERE id = ?', [new Date().toISOString(), id])
    await registrarActividad({ modulo: 'Gastronomía', accion: 'Sacó un plato de la carta', detalle: p.nombre, entidadTipo: 'producto', entidadId: id })
    sincronizarPronto()
    return 'sacado'
  }
  await db.execute('DELETE FROM producto_opciones_grupos WHERE producto_id = ?', [id])
  await useInventarioStore.getState().eliminarProducto(id)
  sincronizarPronto()
  return 'borrado'
}

/** Se cerró el panel de un plato nuevo sin ponerle nada: no queda. Devuelve true si lo sacó. */
export async function descartarSiVacio(id: number): Promise<boolean> {
  const db = await getDb()
  const [p] = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM productos p WHERE p.id = ? AND p.borrador = 1 AND p.nombre = ? AND p.precio = 0 AND COALESCE(p.descripcion, '') = '' AND p.imagen IS NULL
        AND p.etiquetas_online IS NULL AND NOT EXISTS (SELECT 1 FROM producto_opciones_grupos WHERE producto_id = p.id)`, [id, PLATO_NUEVO])
  if (!p?.n) return false
  await db.execute('DELETE FROM productos_codigos WHERE producto_id = ?', [id])
  await db.execute('DELETE FROM productos WHERE id = ?', [id])
  sincronizarPronto()
  return true
}

/** El orden de los platos de una categoría (todos sus ids, como quedaron). */
export async function ordenarPlatos(ids: number[]): Promise<void> {
  exigirEditar('gastronomia')
  const ahora = textoSql(new Date().toISOString())
  await ejecutarScript(await getDb(), ids.map((id, i) => `UPDATE productos SET orden_carta = ${i}, actualizado_en = ${ahora} WHERE id = ${entero(id, 'producto')} AND orden_carta IS NOT ${i};`))
  sincronizarPronto()
}

// ── Categorías ──────────────────────────────────────────────────────────────

/** El orden de las categorías (todos los ids, como quedaron). */
export async function ordenarCategorias(ids: number[]): Promise<void> {
  exigirEditar('gastronomia')
  await ejecutarScript(await getDb(), ids.map((id, i) => `UPDATE categorias SET orden_carta = ${i} WHERE id = ${entero(id, 'categoria')} AND orden_carta IS NOT ${i};`))
  sincronizarPronto()
}

/** "Categoría nueva", o "Categoría nueva 2" si ya hay una. */
async function nombreLibre(base: string): Promise<string> {
  const db = await getDb()
  const hay = new Set((await db.select<{ nombre: string }[]>('SELECT nombre FROM categorias')).map(c => c.nombre.trim().toLowerCase()))
  for (let i = 1; ; i++) { const n = i === 1 ? base : `${base} ${i}`; if (!hay.has(n.toLowerCase())) return n }
}

/** Una categoría nueva, en la carta y al final. Si ya hay una con ese nombre, usa otro parecido. */
export async function crearCategoria(nombre = 'Categoría nueva', estacion = 'cocina'): Promise<number> {
  exigirPlatos()
  const db = await getDb()
  // Para que quede al final, las que ya están guardan el orden en el que se ven.
  const otras = await db.select<{ id: number }[]>('SELECT id FROM categorias ORDER BY orden_carta IS NULL, orden_carta, nombre COLLATE NOCASE')
  await ordenarCategorias(otras.map(c => c.id))
  const n = await nombreLibre(nombre)
  const r = await db.execute('INSERT INTO categorias (nombre, creado_en, en_catalogo, en_carta, orden_carta) VALUES (?, ?, 0, 1, ?)', [n, new Date().toISOString(), otras.length])
  const id = Number(r.lastInsertId)
  await guardarConfigGastronomia({ categorias: { ...await leerCategoriasEstacion(), [String(id)]: estacion } })
  await registrarActividad({ modulo: 'Gastronomía', accion: 'Creó una categoría de la carta', detalle: n })
  await useInventarioStore.getState().cargarCategorias()
  sincronizarPronto()
  return id
}

export type CambioCategoria = Partial<Pick<CategoriaEditor, 'nombre' | 'nombreEn' | 'turnos' | 'enCarta' | 'estacion'>>

/** Guarda lo que cambió de una categoría. Un nombre vacío no se guarda; uno repetido, lanza. */
export async function guardarCategoria(id: number, c: CambioCategoria): Promise<void> {
  exigirEditar('gastronomia')
  const db = await getDb()
  const set: string[] = [], val: unknown[] = []
  const nombre = c.nombre?.trim().slice(0, 60)
  if (nombre) {
    exigirEditar('inventario')
    const [otra] = await db.select<{ id: number }[]>('SELECT id FROM categorias WHERE LOWER(nombre) = LOWER(?) AND id <> ?', [nombre, id])
    if (otra) throw new Error(`Ya hay una categoría que se llama «${nombre}».`)
    set.push('nombre = ?'); val.push(nombre)
  }
  if (c.nombreEn !== undefined) { set.push('nombre_en = ?'); val.push(c.nombreEn.trim().slice(0, 60) || null) }
  if (c.turnos) { const t = [...new Set(c.turnos.map(x => x.trim()).filter(Boolean))]; set.push('turnos_carta = ?'); val.push(t.length ? JSON.stringify(t) : null) }
  if (c.enCarta !== undefined) { set.push('en_carta = ?'); val.push(c.enCarta ? 1 : 0) }
  if (set.length) await db.execute(`UPDATE categorias SET ${set.join(', ')} WHERE id = ?`, [...val, id])
  // Por qué estación sale: el mismo dato que usa Configuración → Gastronomía → Estaciones.
  if (c.estacion) await guardarConfigGastronomia({ categorias: { ...await leerCategoriasEstacion(), [String(id)]: c.estacion } })
  if (nombre) await useInventarioStore.getState().cargarCategorias()
  sincronizarPronto()
}

// ── «Empezar con un ejemplo» ────────────────────────────────────────────────

export const EJEMPLO: { categoria: string; estacion: 'cocina' | 'barra'; platos: { nombre: string; descripcion?: string }[] }[] = [
  { categoria: 'Platos', estacion: 'cocina', platos: [{ nombre: 'Milanesa con papas fritas', descripcion: 'Cambiá el nombre y el precio' }, { nombre: 'Ensalada de la casa' }, { nombre: 'Plato del día' }] },
  { categoria: 'Bebidas', estacion: 'barra', platos: [{ nombre: 'Agua' }, { nombre: 'Gaseosa' }, { nombre: 'Café' }] },
  { categoria: 'Postres', estacion: 'cocina', platos: [{ nombre: 'Flan con dulce de leche' }, { nombre: 'Helado' }] },
]

/**
 * Carga Platos, Bebidas y Postres con algunos platos (sin precio). Una categoría que ya está en el
 * inventario se usa; un plato que ya está en ella no se repite. Devuelve el id de la primera.
 */
export async function cargarEjemplo(): Promise<number> {
  exigirPlatos()
  const db = await getDb()
  let primera = 0
  for (const g of EJEMPLO) {
    const [ya] = await db.select<{ id: number }[]>('SELECT id FROM categorias WHERE LOWER(nombre) = LOWER(?)', [g.categoria])
    const id = ya ? ya.id : await crearCategoria(g.categoria, g.estacion)
    if (ya) await guardarCategoria(id, { enCarta: true, estacion: g.estacion })
    primera ||= id
    const hay = new Set((await db.select<{ nombre: string }[]>('SELECT nombre FROM productos WHERE categoria_id = ?', [id])).map(p => p.nombre.trim().toLowerCase()))
    for (const p of g.platos) if (!hay.has(p.nombre.toLowerCase())) await crearPlato(id, p)
  }
  await registrarActividad({ modulo: 'Gastronomía', accion: 'Empezó la carta con un ejemplo' })
  await useInventarioStore.getState().cargarProductos()
  return primera
}

// ── Textos (puro) ───────────────────────────────────────────────────────────

/** Qué horario muestra la categoría: 'Todo el día', el de su turno o los de varios juntos. */
export const TODO_EL_DIA = 'Todo el día'
export const textoHorario = (turnos: string[]) => (turnos.length ? turnos.join(' y ') : TODO_EL_DIA)

/** "Se usa en 3 platos". */
export const textoUsos = (n: number) => (n === 0 ? 'No se usa en ningún plato' : n === 1 ? 'Se usa en 1 plato' : `Se usa en ${n} platos`)

/** "Elegir 1 · obligatorio", "Varios · opcional". */
export const textoRegla = (varios: boolean, obligatorio: boolean) => `${varios ? 'Varios' : 'Elegir 1'} · ${obligatorio ? 'obligatorio' : 'opcional'}`

/** "Te queda $ 13.300 (54%)", con montos en centavos. null si falta el costo o el precio. */
export function margenDe(precio: number, costo: number): { queda: number; pct: number } | null {
  return costo > 0 && precio > 0 ? { queda: precio - costo, pct: Math.round(((precio - costo) / precio) * 100) } : null
}
