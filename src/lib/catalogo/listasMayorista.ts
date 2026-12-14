import { getDb } from '../../db'
import { ejecutarScript, entero, textoSql } from '../finanzas/sql'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { MINORISTA, useListasPrecio } from '../listasPrecio'
import { sincronizarPronto } from '../../sync/motor'
import { uidsDe } from '../uids'
import { leerLibro } from '../excel/leer'
import { leerPrecio, leerTexto, normalizar } from '../excel/valores'
import { guardarXlsx } from '../excel/modelo'
import { elegirArchivo } from '../excel/archivo'
import { SQL_PUBLICABLES } from './publicar'

// Listas de precios para el catálogo mayorista (51). Son las mismas listas de siempre
// (listas_precio + precios_lista, 42e) con dos datos más: para quién es y si los clientes con
// esa lista ven solo esos productos (solo_estos). Los montos van en centavos.

export interface InfoLista {
  id: number
  uid: string
  nombre: string
  paraQuien: string | null
  soloEstos: boolean
  ajustePct: number
  activa: boolean
  /** Productos con precio fijo en la lista. */
  productos: number
  /** Clientes de Velora que la tienen por defecto. */
  clientes: number
  actualizada: string
}

export async function listarListasMayorista(): Promise<InfoLista[]> {
  const db = await getDb()
  await uidsDe(db, 'listas_precio', (await db.select<{ id: number }[]>('SELECT id FROM listas_precio WHERE uid IS NULL')).map(x => x.id))
  const f = await db.select<{ id: number; uid: string; nombre: string; para_quien: string | null; solo_estos: number | null; ajuste_pct: number; activa: number; actualizado_en: string; productos: number; clientes: number }[]>(
    `SELECT l.id, l.uid, l.nombre, l.para_quien, l.solo_estos, l.ajuste_pct, l.activa, l.actualizado_en,
            (SELECT COUNT(*) FROM precios_lista p WHERE p.lista_id = l.id) AS productos,
            (SELECT COUNT(*) FROM clientes c WHERE c.lista_precio_id = l.id) AS clientes
       FROM listas_precio l ORDER BY l.nombre COLLATE NOCASE`)
  return f.map(x => ({
    id: x.id, uid: x.uid, nombre: x.nombre, paraQuien: x.para_quien, soloEstos: x.solo_estos === 1, ajustePct: Number(x.ajuste_pct) || 0, activa: x.activa === 1,
    productos: Number(x.productos) || 0, clientes: Number(x.clientes) || 0, actualizada: x.actualizado_en,
  }))
}

export interface ProductoLista { id: number; nombre: string; categoriaId: number | null; categoria: string; precio: number; codigo: string | null }

/** Los productos que se publican (los que pueden tener precio en una lista del mayorista). */
export async function productosParaListas(): Promise<ProductoLista[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; categoria_id: number | null; categoria: string | null; precio: number; codigo: string | null }[]>(
    `SELECT p.id, p.nombre, p.categoria_id, c.nombre AS categoria, p.precio,
            COALESCE((SELECT pc.codigo FROM productos_codigos pc WHERE pc.producto_id = p.id ORDER BY pc.id LIMIT 1), NULLIF(p.codigo_sku, '')) AS codigo
       ${SQL_PUBLICABLES} ORDER BY p.nombre COLLATE NOCASE`)
  return f.map(x => ({ id: x.id, nombre: x.nombre, categoriaId: x.categoria_id, categoria: x.categoria ?? 'Sin categoría', precio: x.precio, codigo: x.codigo }))
}

/** Los precios fijos de una lista: producto → centavos. */
export async function preciosDeLista(listaId: number): Promise<Map<number, number>> {
  const db = await getDb()
  const f = await db.select<{ producto_id: number; precio: number }[]>('SELECT producto_id, precio FROM precios_lista WHERE lista_id = ?', [listaId])
  return new Map(f.map(x => [x.producto_id, x.precio]))
}

/** Redondea centavos a $ 1, $ 10 o $ 100. */
export const redondearA = (centavos: number, pesos: 1 | 10 | 100) => Math.max(0, Math.round(centavos / (pesos * 100)) * pesos * 100)

export interface DatosLista {
  id?: number
  nombre: string
  paraQuien: string
  soloEstos: boolean
  /** Para los productos sin precio fijo (0 = el precio de venta). */
  ajustePct: number
  /** TODOS los precios fijos de la lista (los que no estén se borran). */
  precios: Map<number, number>
}

/** Crea o guarda una lista con sus precios fijos, todo en una transacción. Devuelve su id. */
export async function guardarListaMayorista(d: DatosLista): Promise<number> {
  exigirEditar('lista-precios')
  const nombre = d.nombre.trim()
  if (!nombre) throw new Error('Poné el nombre de la lista.')
  if (nombre.toLowerCase() === MINORISTA.toLowerCase()) throw new Error('"Minorista" es el precio de siempre: ya existe.')
  if (!Number.isFinite(d.ajustePct) || d.ajustePct <= -100) throw new Error('El ajuste tiene que ser mayor a −100 %.')
  const db = await getDb()
  const [repetida] = await db.select<{ id: number }[]>('SELECT id FROM listas_precio WHERE LOWER(nombre) = LOWER(?) AND id <> ?', [nombre, d.id ?? -1])
  if (repetida) throw new Error(`Ya hay una lista que se llama "${nombre}".`)
  const ahora = new Date().toISOString()
  const s: string[] = []
  const lista = d.id ? String(entero(d.id, 'lista')) : '(SELECT MAX(id) FROM listas_precio)'
  if (d.id) {
    s.push(`UPDATE listas_precio SET nombre = ${textoSql(nombre)}, para_quien = ${textoSql(d.paraQuien.trim() || null)}, solo_estos = ${d.soloEstos ? 1 : 0},
      ajuste_pct = ${Number(d.ajustePct) || 0}, actualizado_en = ${textoSql(ahora)} WHERE id = ${lista};`)
  } else {
    s.push(`INSERT INTO listas_precio (nombre, ajuste_pct, activa, creado_en, actualizado_en, solo_estos, para_quien)
      VALUES (${textoSql(nombre)}, ${Number(d.ajustePct) || 0}, 1, ${textoSql(ahora)}, ${textoSql(ahora)}, ${d.soloEstos ? 1 : 0}, ${textoSql(d.paraQuien.trim() || null)});`)
  }
  // Solo lo que cambió (para no mover de más en la sincronización).
  const antes = d.id ? await preciosDeLista(d.id) : new Map<number, number>()
  for (const [prod] of antes) if (!d.precios.has(prod)) s.push(`DELETE FROM precios_lista WHERE lista_id = ${lista} AND producto_id = ${entero(prod, 'producto')};`)
  for (const [prod, precio] of d.precios) {
    const p = Math.max(0, Math.round(precio))
    if (antes.has(prod)) {
      if (antes.get(prod) !== p) s.push(`UPDATE precios_lista SET precio = ${p}, actualizado_en = ${textoSql(ahora)} WHERE lista_id = ${lista} AND producto_id = ${entero(prod, 'producto')};`)
    } else s.push(`INSERT INTO precios_lista (lista_id, producto_id, precio, actualizado_en) VALUES (${lista}, ${entero(prod, 'producto')}, ${p}, ${textoSql(ahora)});`)
  }
  await ejecutarScript(db, s)
  const [fila] = await db.select<{ id: number }[]>('SELECT id FROM listas_precio WHERE nombre = ? ORDER BY id DESC LIMIT 1', [nombre])
  await registrarActividad({ modulo: 'Lista de Precios', accion: d.id ? 'Editó una lista de precios' : 'Creó una lista de precios', detalle: `${nombre} (${d.precios.size} precios)` })
  await useListasPrecio.getState().cargar()
  sincronizarPronto()
  return fila?.id ?? d.id ?? 0
}

/** Copia una lista con todos sus precios ("<nombre> (copia)"). */
export async function duplicarLista(l: InfoLista): Promise<number> {
  let nombre = `${l.nombre} (copia)`
  const db = await getDb()
  for (let i = 2; (await db.select<{ id: number }[]>('SELECT id FROM listas_precio WHERE LOWER(nombre) = LOWER(?)', [nombre])).length; i++) nombre = `${l.nombre} (copia ${i})`
  return guardarListaMayorista({ nombre, paraQuien: l.paraQuien ?? '', soloEstos: l.soloEstos, ajustePct: l.ajustePct, precios: await preciosDeLista(l.id) })
}

/**
 * Precios desde un Excel (o .csv): columnas "Código" o "Nombre", y "Precio". Busca cada fila por
 * código de barras o SKU y, si no, por nombre. Devuelve los precios encontrados y lo que no.
 */
export async function preciosDesdeExcel(): Promise<{ precios: Map<number, number>; noEncontrados: number; conError: number; archivo: string } | null> {
  const a = await elegirArchivo()
  if (!a) return null
  const libro = leerLibro(a.nombre, a.bytes)
  const t = libro.tabla(libro.hojas[0])
  const enc = t.encabezados.map(normalizar)
  const col = (...nombres: string[]) => enc.findIndex(e => nombres.some(n => e.includes(n)))
  const cCodigo = col('codigo', 'barras', 'sku', 'ean')
  const cNombre = col('nombre', 'producto', 'descripcion')
  const cPrecio = col('precio', 'importe', 'valor')
  if (cPrecio < 0 || (cCodigo < 0 && cNombre < 0)) throw new Error('La planilla tiene que tener una columna "Precio" y otra "Código" o "Nombre". Bajá el modelo para ver cómo.')
  const db = await getDb()
  const porCodigo = new Map<string, number>()
  for (const c of await db.select<{ producto_id: number; codigo: string }[]>('SELECT producto_id, codigo FROM productos_codigos')) porCodigo.set(c.codigo.trim(), c.producto_id)
  const prods = await db.select<{ id: number; nombre: string; codigo_sku: string | null; codigo_barras: string | null }[]>('SELECT id, nombre, codigo_sku, codigo_barras FROM productos WHERE COALESCE(activo, 1) = 1')
  const porNombre = new Map<string, number>()
  for (const p of prods) {
    porNombre.set(normalizar(p.nombre), p.id)
    if (p.codigo_sku?.trim() && !porCodigo.has(p.codigo_sku.trim())) porCodigo.set(p.codigo_sku.trim(), p.id)
    if (p.codigo_barras?.trim() && !porCodigo.has(p.codigo_barras.trim())) porCodigo.set(p.codigo_barras.trim(), p.id)
  }
  const precios = new Map<number, number>()
  let noEncontrados = 0, conError = 0
  for (const f of t.filas) {
    let precio: number | null
    try { precio = leerPrecio(f.celdas[cPrecio]) } catch { conError++; continue }
    if (precio == null) continue
    const codigo = cCodigo >= 0 ? leerTexto(f.celdas[cCodigo], 60) : null
    const nombre = cNombre >= 0 ? leerTexto(f.celdas[cNombre]) : null
    const id = (codigo && porCodigo.get(codigo)) || (nombre && porNombre.get(normalizar(nombre))) || null
    if (id) precios.set(id, precio)
    else noEncontrados++
  }
  return { precios, noEncontrados, conError, archivo: a.nombre }
}

/** La planilla modelo para cargar una lista desde Excel. */
export const bajarModeloLista = () => guardarXlsx('modelo_lista_de_precios.xlsx', [{
  nombre: 'Lista', columnas: [{ titulo: 'Código', ancho: 16, formato: 'texto' }, { titulo: 'Nombre', ancho: 36 }, { titulo: 'Precio', ancho: 14, formato: 'pesos' }],
  filas: [['7790070012340', 'Yerba mate 1 kg', 3600], ['', 'Queso cremoso', 8200.5]],
}])
