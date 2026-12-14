import { getDb } from '../../db'
import { entero } from '../finanzas/sql'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { sincronizarPronto } from '../../sync/motor'
import { useInventarioStore } from '../../store/inventarioStore'
import { publicarCatalogoPronto } from './publicar'

// Catálogo online (51): lo que la pantalla cambia en la base de esta PC (categorías publicadas y
// destacados). Viaja a las demás PC con la sincronización, como cualquier cambio de productos.

export interface CategoriaCatalogo { id: number; nombre: string; enCatalogo: boolean; productos: number }

/** Las categorías con cuántos productos publicables tienen. */
export async function listarCategoriasCatalogo(): Promise<CategoriaCatalogo[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; en_catalogo: number | null; n: number }[]>(
    `SELECT c.id, c.nombre, c.en_catalogo,
            (SELECT COUNT(*) FROM productos p WHERE p.categoria_id = c.id AND COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0
               AND p.tipo <> 'servicio' AND COALESCE(p.en_catalogo, 1) = 1) AS n
       FROM categorias c ORDER BY c.nombre COLLATE NOCASE`)
  return f.map(x => ({ id: x.id, nombre: x.nombre, enCatalogo: x.en_catalogo !== 0, productos: Number(x.n) || 0 }))
}

/** Prende o apaga una categoría en el catálogo. */
export async function cambiarCategoriaCatalogo(id: number, enCatalogo: boolean): Promise<void> {
  exigirEditar('configuracion')
  const db = await getDb()
  await db.execute('UPDATE categorias SET en_catalogo = ? WHERE id = ?', [enCatalogo ? 1 : 0, id])
  sincronizarPronto()
  publicarCatalogoPronto(['categorias', 'productos'], 2_000)
}

export interface ProductoElegible { id: number; nombre: string; categoria: string; precio: number; stock: number; tipo: string; codigo: string | null }

/** Productos publicables para elegir (destacados, precios de listas): por nombre o código. */
export async function buscarProductosCatalogo(texto: string, categoriaId: number | null, limite = 60): Promise<ProductoElegible[]> {
  const db = await getDb()
  const q = `%${texto.trim().toLowerCase()}%`
  const f = await db.select<{ id: number; nombre: string; categoria: string | null; precio: number; stock: number | null; tipo: string; codigo: string | null }[]>(
    `SELECT p.id, p.nombre, c.nombre AS categoria, p.precio, p.stock, p.tipo,
            (SELECT pc.codigo FROM productos_codigos pc WHERE pc.producto_id = p.id ORDER BY pc.id LIMIT 1) AS codigo
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
      WHERE COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0 AND p.tipo <> 'servicio'
        ${categoriaId ? `AND p.categoria_id = ${entero(categoriaId, 'categoria')}` : ''}
        ${texto.trim() ? `AND (LOWER(p.nombre) LIKE ? OR LOWER(COALESCE(p.codigo_sku, '')) LIKE ?
             OR EXISTS (SELECT 1 FROM productos_codigos pc WHERE pc.producto_id = p.id AND pc.codigo LIKE ?))` : ''}
      ORDER BY p.nombre COLLATE NOCASE LIMIT ${entero(limite, 'limite')}`,
    texto.trim() ? [q, q, q] : [])
  return f.map(x => ({ id: x.id, nombre: x.nombre, categoria: x.categoria ?? 'Sin categoría', precio: x.precio, stock: Number(x.stock) || 0, tipo: x.tipo, codigo: x.codigo }))
}

/** Los destacados, en orden. */
export async function listarDestacados(): Promise<ProductoElegible[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; categoria: string | null; precio: number; stock: number | null; tipo: string }[]>(
    `SELECT p.id, p.nombre, c.nombre AS categoria, p.precio, p.stock, p.tipo FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
      WHERE p.destacado_online IS NOT NULL ORDER BY p.destacado_online, p.nombre`)
  return f.map(x => ({ id: x.id, nombre: x.nombre, categoria: x.categoria ?? 'Sin categoría', precio: x.precio, stock: Number(x.stock) || 0, tipo: x.tipo, codigo: null }))
}

/** Guarda los destacados (hasta 8, en este orden). */
export async function guardarDestacados(ids: number[]): Promise<void> {
  exigirEditar('configuracion')
  const lista = ids.slice(0, 8).map(i => entero(i, 'producto'))
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute(`UPDATE productos SET destacado_online = NULL, actualizado_en = ? WHERE destacado_online IS NOT NULL${lista.length ? ` AND id NOT IN (${lista.join(', ')})` : ''}`, [ahora])
  for (const [i, id] of lista.entries()) await db.execute('UPDATE productos SET destacado_online = ?, actualizado_en = ? WHERE id = ?', [i + 1, ahora, id])
  await registrarActividad({ modulo: 'Configuración', accion: 'Eligió los destacados del catálogo online', detalle: `${lista.length} producto${lista.length === 1 ? '' : 's'}` })
  sincronizarPronto()
  void useInventarioStore.getState().cargarProductos()
  publicarCatalogoPronto(['productos'], 2_000)
}
