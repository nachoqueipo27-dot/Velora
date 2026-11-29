import { getDb } from '../db'
import { exigirEditar } from './permisos'
import { registrarActividad } from './registrarActividad'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { ejecutarScript, entero, textoSql } from './finanzas/sql'
import { sqlInsertarMovimiento, sqlMovimientoStock, stockPorMovimientos } from '../sync/stock'
import { leerInfoCajas, nombreLocal } from './miCaja'
import { sincronizarPronto } from '../sync/motor'

// Pasar mercadería entre locales (multi-local, desde 3.8.0; InventarioLocales.dc.html).
//  - Enviar: una salida en el local de esta PC ("Traspaso a Local Norte") y el traspaso queda
//    "En camino" (tabla traspasos_stock, la ven todas las PCs).
//  - Recibir (en una PC del local destino): una entrada con la cantidad real ("Traspaso desde
//    Local Centro"); si llegó menos, la diferencia queda como "Faltante de traspaso" (sin mover
//    stock: ya salió del origen). La entrada tiene un uid fijo a partir del traspaso: si dos cajas
//    del destino lo confirman a la vez, al sincronizar queda una sola.
// Solo con multi-local y el stock saliendo de los movimientos.

export interface Traspaso {
  id: number
  uid: string | null
  productoId: number
  producto: string
  unidad: string
  cantidad: number
  localOrigen: string
  localDestino: string
  origen: string
  destino: string
  nota: string
  estado: 'en_camino' | 'recibido'
  cantidadRecibida: number | null
  enviadoPor: string
  recibidoPor: string | null
  creadoEn: string
  recibidoEn: string | null
}

const quien = () => useAuthGlobalStore.getState().usuario?.nombre ?? 'Sistema'

/** Traspasos que tocan el local de esta PC: los que llegan (en camino) y los últimos enviados o recibidos. */
export async function listarTraspasos(limite = 50): Promise<Traspaso[]> {
  const db = await getDb()
  const info = await leerInfoCajas()
  const filas = await db.select<any[]>(
    `SELECT t.*, p.nombre AS producto, COALESCE(p.unidad_medida, 'unidad') AS unidad FROM traspasos_stock t
       JOIN productos p ON p.id = t.producto_id
      WHERE t.local_origen = ? OR t.local_destino = ?
      ORDER BY (t.estado = 'en_camino') DESC, t.creado_en DESC LIMIT ?`, [info.localId, info.localId, limite])
  return filas.map(r => ({
    id: r.id, uid: r.uid ?? null, productoId: r.producto_id, producto: r.producto, unidad: r.unidad, cantidad: r.cantidad,
    localOrigen: r.local_origen, localDestino: r.local_destino,
    origen: nombreLocal(info, r.local_origen) ?? 'Otro local', destino: nombreLocal(info, r.local_destino) ?? 'Otro local',
    nota: r.nota ?? '', estado: r.estado === 'recibido' ? 'recibido' : 'en_camino', cantidadRecibida: r.cantidad_recibida ?? null,
    enviadoPor: r.enviado_por ?? '', recibidoPor: r.recibido_por ?? null, creadoEn: r.creado_en, recibidoEn: r.recibido_en ?? null,
  }))
}

/** Los que vienen en camino a este local (para Inicio). */
export async function traspasosEnCamino(): Promise<Traspaso[]> {
  const info = await leerInfoCajas()
  return (await listarTraspasos(100)).filter(t => t.estado === 'en_camino' && t.localDestino === info.localId)
}

const cant = (n: number, que: string) => {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error(`Cantidad inválida (${que}).`)
  return Math.round(n * 1000) / 1000
}

export async function enviarTraspaso(d: { productoId: number; cantidad: number; localDestino: string; nota: string }): Promise<void> {
  exigirEditar('inventario')
  const db = await getDb()
  if (!(await stockPorMovimientos(db))) throw new Error('Pasar mercadería entre locales necesita la licencia multi-local sincronizada.')
  const info = await leerInfoCajas()
  const destino = info.locales.find(l => l.id === d.localDestino)
  if (!destino || d.localDestino === info.localId) throw new Error('Elegí a qué local va.')
  const cantidad = cant(d.cantidad, 'cantidad')
  if (cantidad <= 0) throw new Error('Poné cuánto mandás.')
  const pid = entero(d.productoId, 'producto')
  const ahora = new Date().toISOString()
  await ejecutarScript(db, [
    `INSERT INTO traspasos_stock (producto_id, cantidad, local_origen, local_destino, nota, estado, enviado_por, creado_en)
     VALUES (${pid}, ${cantidad}, ${textoSql(info.localId)}, ${textoSql(destino.id)}, ${textoSql(d.nota.trim() || null)}, 'en_camino', ${textoSql(quien())}, '${ahora}');`,
    ...sqlMovimientoStock({
      productoId: pid, tipo: 'salida', cantidad, motivo: `Traspaso a ${destino.nombre}`,
      referenciaId: '(SELECT MAX(id) FROM traspasos_stock)', ahora,
    }, { resta: cantidad }),
  ])
  const p = (await db.select<{ nombre: string }[]>('SELECT nombre FROM productos WHERE id = ?', [pid]))[0]
  await registrarActividad({ modulo: 'Inventario', accion: 'Pasó mercadería a otro local', detalle: `${cantidad} de ${p?.nombre ?? 'un producto'} a ${destino.nombre}`, entidadTipo: 'producto', entidadId: pid })
  sincronizarPronto()
}

export async function recibirTraspaso(id: number, recibida: number): Promise<{ faltante: number }> {
  exigirEditar('inventario')
  const db = await getDb()
  const info = await leerInfoCajas()
  const t = (await db.select<any[]>('SELECT t.*, p.nombre AS producto FROM traspasos_stock t JOIN productos p ON p.id = t.producto_id WHERE t.id = ?', [entero(id, 'traspaso')]))[0]
  if (!t) throw new Error('Ese traspaso ya no está.')
  if (t.estado !== 'en_camino') throw new Error('Ese traspaso ya se recibió.')
  if (t.local_destino !== info.localId) throw new Error('Ese traspaso va a otro local.')
  const llego = cant(recibida, 'recibida')
  if (llego > t.cantidad) throw new Error(`Llegó más de lo que se mandó (${t.cantidad}). Cargá lo que sobra con «Agregar stock».`)
  const faltante = Math.round((t.cantidad - llego) * 1000) / 1000
  const origen = nombreLocal(info, t.local_origen) ?? 'otro local'
  const ahora = new Date().toISOString()
  // uid fijo de la entrada y del faltante (si dos cajas lo confirman, al sincronizar queda una).
  const base = typeof t.uid === 'string' && /^[0-9a-z-]{8,60}$/i.test(t.uid) ? t.uid : null
  const s: string[] = []
  if (llego > 0) {
    s.push(...sqlMovimientoStock({
      productoId: entero(t.producto_id, 'producto'), tipo: 'entrada', cantidad: llego, motivo: `Traspaso desde ${origen}`,
      referenciaId: String(t.id), ahora, ...(base ? { uid: `${base}-e` } : {}),
    }, { suma: llego }))
  }
  if (faltante > 0) {
    // Solo queda anotado: el stock ya salió del origen y no entra al destino (delta 0).
    s.push(sqlInsertarMovimiento({
      productoId: entero(t.producto_id, 'producto'), tipo: 'salida', cantidad: faltante, motivo: `Faltante de traspaso desde ${origen}`,
      referenciaId: String(t.id), ahora, ...(base ? { uid: `${base}-f` } : {}),
    }, { suma: 0 }))
  }
  s.push(`UPDATE traspasos_stock SET estado = 'recibido', cantidad_recibida = ${llego}, recibido_por = ${textoSql(quien())}, recibido_en = '${ahora}'
          WHERE id = ${entero(t.id, 'traspaso')} AND estado = 'en_camino';`)
  await ejecutarScript(db, s)
  await registrarActividad({
    modulo: 'Inventario', accion: 'Recibió mercadería de otro local',
    detalle: `${llego} de ${t.producto} desde ${origen}${faltante > 0 ? ` · faltante ${faltante}` : ''}`, entidadTipo: 'producto', entidadId: t.producto_id,
  })
  sincronizarPronto()
  return { faltante }
}

export interface StockLocal { productoId: number; porLocal: Record<string, number>; total: number }

/** Stock de cada producto en cada local (de stock_locales, que se rehace con los movimientos). */
export async function stockDeTodosLosLocales(): Promise<Map<number, StockLocal>> {
  const db = await getDb()
  const filas = await db.select<{ producto_id: number; local_id: string; cantidad: number }[]>('SELECT producto_id, local_id, cantidad FROM stock_locales')
  const m = new Map<number, StockLocal>()
  for (const f of filas) {
    const s = m.get(f.producto_id) ?? { productoId: f.producto_id, porLocal: {}, total: 0 }
    s.porLocal[f.local_id] = Math.round(f.cantidad * 1000) / 1000
    s.total = Math.round((s.total + f.cantidad) * 1000) / 1000
    m.set(f.producto_id, s)
  }
  return m
}
