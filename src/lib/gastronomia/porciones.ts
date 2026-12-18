import { getDb } from '../../db'
import { ejecutarScript, entero } from '../finanzas/sql'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { sincronizarPronto } from '../../sync/motor'
import { sqlMovimientoStock } from '../../sync/stock'
import { SQL_EN_CARTA } from './cartaOnline'
import { cambioEnVivo } from './cartaPublicar'

// Controlar stock en los platos de la carta (61): las porciones contadas del día.
//  - productos.controla_stock = 0 (los platos nuevos): no tiene stock. Vender no descuenta, el punto de
//    venta no lo frena y no aparece en los avisos de stock bajo (stock_minimo = -1).
//  - Prendido: las porciones son su stock. Las que ya pidió una mesa y todavía no se cobraron también
//    cuentan (el stock baja recién con la venta). Cuando quedan 0, el plato pasa solo a agotado.
//  - Solo al llegar a 0: si alguien lo desmarca, queda como lo dejó hasta que se carguen porciones.

interface Cuenta { id: number; nombre: string; quedan: number }

/** Lo que pidieron las mesas abiertas (rondas confirmadas) y todavía no se cobró: uid del plato → cuántos. */
async function pedidoEnMesas(): Promise<Map<string, number>> {
  const db = await getDb()
  const f = await db.select<{ datos: string }[]>(
    `SELECT r.datos FROM carta_rondas r JOIN carta_sesiones s ON s.id = r.sesion_id
      WHERE r.estado IN ('en_cocina', 'servida') AND s.estado <> 'cerrada'
        AND NOT EXISTS (SELECT 1 FROM ventas_pos v WHERE v.carta_sesion_id = s.id)`)
  const m = new Map<string, number>()
  for (const x of f) {
    try {
      for (const i of (JSON.parse(x.datos) as { mesa_items?: { producto_uid: string | null; cantidad: number }[] | null }).mesa_items ?? []) {
        if (i.producto_uid) m.set(i.producto_uid, (m.get(i.producto_uid) ?? 0) + Math.max(0, Number(i.cantidad) || 0))
      }
    } catch { /* una copia dañada no cuenta */ }
  }
  return m
}

/** Las porciones que quedan de los platos de la carta que controlan stock (todos o solo estos). */
export async function porcionesQueQuedan(ids?: number[]): Promise<Cuenta[]> {
  if (ids && !ids.length) return []
  const db = await getDb()
  const f = await db.select<{ id: number; uid: string | null; nombre: string; stock: number | null }[]>(
    `SELECT p.id, p.uid, p.nombre, p.stock FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id
      WHERE ${SQL_EN_CARTA} AND p.tipo = 'simple' AND COALESCE(p.controla_stock, 1) = 1 AND COALESCE(p.agotado_carta, 0) = 0
        ${ids ? `AND p.id IN (${ids.map(i => entero(i, 'producto')).join(', ')})` : ''}`)
  if (!f.length) return []
  const pedidos = await pedidoEnMesas()
  return f.map(p => ({ id: p.id, nombre: p.nombre, quedan: (Number(p.stock) || 0) - (p.uid ? pedidos.get(p.uid) ?? 0 : 0) }))
}

/**
 * Hace algo que puede gastar porciones (cobrar, confirmar una ronda, recibir lo de las mesas) y marca
 * agotados los platos que se quedaron sin ninguna. Nunca frena ni hace fallar lo que se estaba haciendo.
 */
export async function cuidandoPorciones<T>(hacer: () => Promise<T>): Promise<T> {
  const antes = await porcionesQueQuedan().then(l => l.filter(x => x.quedan > 0)).catch(e => { console.error('porciones', e); return [] as Cuenta[] })
  const r = await hacer()
  if (antes.length) await agotarSinPorciones(antes.map(x => x.id)).catch(e => console.error('porciones', e))
  return r
}

async function agotarSinPorciones(ids: number[]): Promise<void> {
  const sin = (await porcionesQueQuedan(ids)).filter(x => x.quedan <= 0)
  if (!sin.length) return
  const db = await getDb()
  await db.execute(`UPDATE productos SET agotado_carta = 1, actualizado_en = ? WHERE id IN (${sin.map(x => entero(x.id, 'producto')).join(', ')})`, [new Date().toISOString()])
  for (const x of sin) await registrarActividad({ modulo: 'Gastronomía', accion: 'Se agotó un plato', detalle: `${x.nombre} · sin porciones`, entidadTipo: 'producto', entidadId: x.id })
  sincronizarPronto()
  cambioEnVivo('agotados')
}

/** Prende o apaga «Controlar stock» de un plato. Apagado, sale de los avisos de stock bajo. */
export async function ponerControlStock(id: number, si: boolean): Promise<void> {
  exigirEditar('inventario')
  const db = await getDb()
  await db.execute('UPDATE productos SET controla_stock = ?, stock_minimo = ?, actualizado_en = ? WHERE id = ?', [si ? 1 : 0, si ? 0 : -1, new Date().toISOString(), id])
  sincronizarPronto()
}

/** Las porciones de hoy: el stock queda en ese número. Con porciones vuelve a la carta; con 0, se agota. */
export async function ponerPorciones(id: number, porciones: number): Promise<{ agotado: boolean }> {
  exigirEditar('inventario')
  if (!Number.isInteger(porciones) || porciones < 0) throw new Error('Poné cuántas porciones hay, en números.')
  const db = await getDb()
  const ahora = new Date().toISOString()
  // Las que ya pidieron las mesas abiertas se descuentan recién al cobrar: se suman al stock.
  const [p] = await db.select<{ uid: string | null }[]>('SELECT uid FROM productos WHERE id = ?', [id])
  const enMesas = p?.uid ? (await pedidoEnMesas()).get(p.uid) ?? 0 : 0
  const stock = porciones + enMesas
  await ejecutarScript(db, [
    ...sqlMovimientoStock({ productoId: id, tipo: 'ajuste', cantidad: stock, motivo: 'Porciones del día', ahora }, { fija: stock }),
    `UPDATE productos SET agotado_carta = ${porciones > 0 ? 0 : 1}, actualizado_en = '${ahora}' WHERE id = ${entero(id, 'producto')};`,
  ])
  sincronizarPronto()
  cambioEnVivo('agotados')
  return { agotado: porciones === 0 }
}
