import { getDb } from '../../db'
import { ErrorConector, publicarCambios } from './api'
import { anotar, guardarConector, leerConectores, procesaEstaPc } from './datos'
import { localesDelConector, seguridadDe, stockDelProducto, stockParaPublicar } from './stockOnline'
import type { CambioOnline, Conector, TipoConector } from './tipos'

// Conectores (42): la cola de salida. Cada cambio de stock o de precio de un producto deja una fila
// en conectores_cola (disparadores en src/db/index.ts). Al procesarla se calcula el valor de AHORA y
// se publica solo si cambió: diez ventas seguidas del mismo producto salen una sola vez, con el valor
// final. Sin internet la cola se acumula y sale en orden al volver. Solo la PC que procesa el
// conector la manda (si no, dos PCs publicarían a la vez).

type Base = Awaited<ReturnType<typeof getDb>>

const POR_VUELTA = 40
const POR_PEDIDO = 20
const MAX_INTENTOS = 5

interface Fila { id: number; externo: string; variante: string; producto_id: number; nombre_externo: string; unidades: number; estado_online: string | null; pausado: number; stock_publicado: number | null; precio_publicado: number | null; stock_online: number | null; estado: string }

interface Plan { cambio: CambioOnline; fila: Fila; stock?: number; precio?: number; stockLocal?: number; seguridad?: number; pausar?: boolean; reactivar?: boolean }

const fmt = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 })

/** Qué hay que publicar de estos productos para el conector (solo lo que cambió). */
async function planDe(db: Base, c: Conector, productos: number[]): Promise<Plan[]> {
  if (!productos.length) return []
  const ids = productos.join(', ')
  // Los vínculos de los productos y de los combos que los usan.
  const filas = await db.select<Fila[]>(
    `SELECT * FROM vinculos_online WHERE conector = ? AND estado = 'vinculado' AND es_full = 0 AND producto_id IS NOT NULL
       AND (producto_id IN (${ids}) OR producto_id IN (SELECT conjunto_id FROM conjunto_componentes WHERE componente_id IN (${ids})))`, [c.tipo])
  // En el orden de la cola (un combo, en el lugar de su primer componente encolado).
  const orden = new Map(productos.map((p, i) => [p, i]))
  for (const k of await db.select<{ conjunto_id: number; componente_id: number }[]>(`SELECT conjunto_id, componente_id FROM conjunto_componentes WHERE componente_id IN (${ids})`)) {
    orden.set(k.conjunto_id, Math.min(orden.get(k.conjunto_id) ?? Infinity, orden.get(k.componente_id) ?? Infinity))
  }
  filas.sort((a, b) => (orden.get(a.producto_id) ?? Infinity) - (orden.get(b.producto_id) ?? Infinity) || a.id - b.id)
  const locales = await localesDelConector(c, db)
  const planes: Plan[] = []
  for (const f of filas) {
    const p: Plan = { cambio: { clave: String(f.id), externo: f.externo, variante: f.variante }, fila: f }
    if (c.opciones.stock) {
      const s = await stockDelProducto(f.producto_id, locales, db)
      if (s !== null) {
        const seg = await seguridadDe(f.producto_id, c, db)
        const n = stockParaPublicar(s, seg, f.unidades)
        p.stockLocal = s; p.seguridad = seg
        if (f.stock_publicado === null || f.stock_publicado !== n) { p.stock = n; p.cambio.stock = n }
        else p.stock = n
      }
    }
    if (c.opciones.precios) {
      const [pr] = await db.select<{ precio: number }[]>('SELECT precio FROM productos WHERE id = ?', [f.producto_id])
      const precio = Math.round((pr?.precio ?? 0) * (f.unidades || 1))
      if (precio > 0 && f.precio_publicado !== precio) { p.precio = precio; p.cambio.precio = precio }
    }
    planes.push(p)
  }
  if (c.opciones.stock && c.opciones.pausar) await decidirPausas(db, c, planes)
  return planes.filter(p => p.cambio.stock !== undefined || p.cambio.precio !== undefined || p.cambio.pausar || p.cambio.reactivar)
}

/**
 * Pausar cuando no queda stock y reactivar al reponer (solo lo que pausó Velora).
 * Mercado Libre: cada publicación. Tiendanube: el producto entero, cuando ninguna de sus variantes
 * tiene stock (si no, se ocultaría lo que sí hay).
 */
async function decidirPausas(db: Base, c: Conector, planes: Plan[]) {
  const conStock = planes.filter(p => p.stock !== undefined)
  if (c.tipo === 'mercadolibre') {
    for (const p of conStock) {
      if (p.stock === 0 && p.fila.estado_online !== 'pausado' && !p.fila.pausado) { p.pausar = true; p.cambio.pausar = true }
      else if (p.stock! > 0 && p.fila.pausado) { p.reactivar = true; p.cambio.reactivar = true }
    }
    return
  }
  const porProducto = new Map<string, Plan[]>()
  for (const p of conStock) porProducto.set(p.fila.externo, [...(porProducto.get(p.fila.externo) ?? []), p])
  for (const [externo, grupo] of porProducto) {
    // Las demás variantes del producto (las que no se están publicando ahora) con su último stock.
    const otras = await db.select<{ id: number; estado: string; stock_publicado: number | null; stock_online: number | null }[]>(
      `SELECT id, estado, stock_publicado, stock_online FROM vinculos_online WHERE conector = ? AND externo = ? AND id NOT IN (${grupo.map(p => p.fila.id).join(', ')})`, [c.tipo, externo])
    const otrasConStock = otras.some(o => Number(o.estado === 'vinculado' ? (o.stock_publicado ?? o.stock_online ?? 0) : (o.stock_online ?? 0)) > 0)
    const sinStock = grupo.every(p => p.stock === 0) && !otrasConStock
    const yaPausado = grupo.some(p => p.fila.pausado || p.fila.estado_online === 'pausado')
    const lider = grupo[0]
    if (sinStock && !yaPausado) { lider.pausar = true; lider.cambio.pausar = true }
    else if (!sinStock && grupo.some(p => p.fila.pausado)) { lider.reactivar = true; lider.cambio.reactivar = true }
  }
}

export interface ResultadoCola { publicados: number; errores: number; pendientes: number; sinConexion: boolean }

let procesando: Promise<ResultadoCola> | null = null

/** Procesa la cola (una vuelta). No corre dos veces a la vez. */
export function procesarCola(): Promise<ResultadoCola> {
  procesando ??= vuelta().finally(() => { procesando = null })
  return procesando
}

async function vuelta(): Promise<ResultadoCola> {
  const db = await getDb()
  const inicio = new Date().toISOString()
  const res: ResultadoCola = { publicados: 0, errores: 0, pendientes: 0, sinConexion: false }
  const activos: Conector[] = []
  for (const c of await leerConectores()) if (c.estado === 'activo' && (c.opciones.stock || c.opciones.precios) && await procesaEstaPc(c, db)) activos.push(c)
  const cola = await db.select<{ producto_id: number }[]>(`SELECT producto_id FROM conectores_cola WHERE intentos < ${MAX_INTENTOS} ORDER BY desde, producto_id LIMIT ${POR_VUELTA}`)
  if (!activos.length) {
    // Sin conector que procese acá, la cola no se acumula para siempre.
    if (!(await leerConectores()).some(c => c.estado === 'activo')) await db.execute('DELETE FROM conectores_cola')
    return res
  }
  if (!cola.length) return res
  const productos = cola.map(f => f.producto_id)
  const fallidos = new Map<number, string>()

  for (const c of activos) {
    if (res.sinConexion) break
    const planes = await planDe(db, c, productos)
    for (let i = 0; i < planes.length && !res.sinConexion; i += POR_PEDIDO) {
      const grupo = planes.slice(i, i + POR_PEDIDO)
      let resultados
      try {
        resultados = await publicarCambios(c.tipo, grupo.map(p => p.cambio))
      } catch (e) {
        if (e instanceof ErrorConector && e.codigo === 'sin_conexion') { res.sinConexion = true; break }
        const msj = e instanceof Error ? e.message : String(e)
        for (const p of grupo) fallidos.set(p.fila.producto_id, msj)
        res.errores += grupo.length
        await anotar(c.tipo, 'error', `No se pudo publicar: ${msj}`, db)
        continue
      }
      for (const p of grupo) {
        const r = resultados.find(x => x.clave === p.cambio.clave)
        if (!r?.ok) {
          res.errores++
          fallidos.set(p.fila.producto_id, r?.error ?? 'sin respuesta')
          await anotar(c.tipo, 'error', `${p.fila.nombre_externo}: ${r?.error ?? 'no se pudo publicar'}. Se reintenta.`, db)
          continue
        }
        res.publicados++
        await registrarPublicado(db, c, p, r.estadoOnline)
      }
    }
    if (!res.sinConexion && planes.length) await guardarConector(c.tipo, { ultimaSync: new Date().toISOString() })
  }

  if (!res.sinConexion) {
    for (const pid of productos) {
      if (fallidos.has(pid)) await db.execute('UPDATE conectores_cola SET intentos = intentos + 1, ultimo_error = ? WHERE producto_id = ?', [fallidos.get(pid)!, pid])
      // Si cambió de nuevo mientras se publicaba (cambio_en posterior al inicio), queda para la próxima.
      else await db.execute('DELETE FROM conectores_cola WHERE producto_id = ? AND cambio_en < ?', [pid, inicio])
    }
  }
  res.pendientes = (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM conectores_cola'))[0]?.n ?? 0
  return res
}

async function registrarPublicado(db: Base, c: Conector, p: Plan, estadoOnline?: 'activo' | 'pausado') {
  const f = p.fila
  const pausado = p.pausar ? 1 : p.reactivar ? 0 : f.pausado
  const estado = estadoOnline ?? f.estado_online
  await db.execute(
    `UPDATE vinculos_online SET stock_publicado = COALESCE(?, stock_publicado), precio_publicado = COALESCE(?, precio_publicado),
       pausado = ?, estado_online = ?, publicado_en = ? WHERE id = ?`,
    [p.cambio.stock ?? null, p.cambio.precio ?? null, pausado, estado, new Date().toISOString(), f.id])
  // Las demás variantes del mismo producto de Tiendanube quedan con el mismo estado online.
  if ((p.pausar || p.reactivar) && c.tipo === 'tiendanube') await db.execute(`UPDATE vinculos_online SET estado_online = ? WHERE conector = 'tiendanube' AND externo = ?`, [estado, f.externo])
  const dondeLocal = (c.localesStock?.length ?? 0) > 1 ? 'en los locales' : 'en el local'
  if (p.cambio.stock !== undefined) {
    const detalle = p.stockLocal !== undefined
      ? ` (${fmt(p.stockLocal)} ${dondeLocal}${p.seguridad ? ` menos ${fmt(p.seguridad)} de seguridad` : ''}${f.unidades > 1 ? `, en packs de ${fmt(f.unidades)}` : ''})` : ''
    await anotar(c.tipo, 'stock', `Stock enviado: ${f.nombre_externo} quedó en ${fmt(p.cambio.stock)} online${detalle}.`, db)
  }
  if (p.cambio.precio !== undefined) await anotar(c.tipo, 'stock', `Precio enviado: ${f.nombre_externo} a $ ${(p.cambio.precio / 100).toLocaleString('es-AR', { minimumFractionDigits: 2 })}.`, db)
  const que = c.tipo === 'mercadolibre' ? 'Publicación' : 'Producto'
  if (p.pausar) await anotar(c.tipo, 'pausa', `${que} pausad${c.tipo === 'mercadolibre' ? 'a' : 'o'}: ${f.nombre_externo}, sin stock suficiente ${dondeLocal}.`, db)
  if (p.reactivar) await anotar(c.tipo, 'info', `${que} reactivad${c.tipo === 'mercadolibre' ? 'a' : 'o'}: ${f.nombre_externo}, volvió a haber stock.`, db)
}

/** "Sincronizar ahora": vuelve a revisar todos los vinculados (y reintenta los que fallaron). */
export async function encolarTodo(tipo: TipoConector): Promise<void> {
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute('UPDATE conectores_cola SET intentos = 0')
  // Se olvida lo publicado: se vuelve a mandar el valor actual de cada vinculado.
  await db.execute(`UPDATE vinculos_online SET stock_publicado = NULL, precio_publicado = NULL WHERE conector = ? AND estado = 'vinculado'`, [tipo])
  await db.execute(`INSERT OR IGNORE INTO conectores_cola (producto_id, motivo, desde, cambio_en)
    SELECT DISTINCT producto_id, 'manual', ?, ? FROM vinculos_online WHERE conector = ? AND estado = 'vinculado' AND producto_id IS NOT NULL`, [ahora, ahora, tipo])
}
