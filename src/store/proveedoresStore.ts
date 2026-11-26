import { create } from 'zustand'
import { porCantidad } from '../lib/dinero'
import { getDb } from '../db'
import type { Proveedor, OrdenCompra, ItemOrdenCompra, EstadoOrdenCompra } from '../types/proveedores'
import { exigirEditar } from '../lib/permisos'
import { registrarActividad } from '../lib/registrarActividad'
import { ejecutarScript, entero, fechaSql, textoSql } from '../lib/finanzas/sql'

export interface ItemOrdenInput {
  productoId: number
  cantidad: number
  precioCosto: number
}

export interface NuevoProveedor {
  nombre: string
  rubro: string
  contacto: string
  telefono: string
  email: string
  direccion: string
  notas: string
  plazoPagoDias: number
}

interface ProveedoresStore {
  proveedores: Proveedor[]
  ordenes: OrdenCompra[]
  items: ItemOrdenCompra[]
  loading: boolean
  ordenSeleccionada: OrdenCompra | null

  cargarProveedores: () => Promise<void>
  crearProveedor: (data: NuevoProveedor) => Promise<void>
  actualizarProveedor: (id: number, data: NuevoProveedor) => Promise<void>
  eliminarProveedor: (id: number) => Promise<boolean>
  toggleActivoProveedor: (id: number) => Promise<void>

  cargarOrdenes: () => Promise<void>
  crearOrden: (proveedorId: number, items: ItemOrdenInput[], notas: string) => Promise<void>
  /** Cambia proveedor, ítems y notas de una orden en borrador (enviada o después no se edita). */
  actualizarOrden: (ordenId: number, proveedorId: number, items: ItemOrdenInput[], notas: string) => Promise<void>
  actualizarEstadoOrden: (id: number, estado: EstadoOrdenCompra) => Promise<void>
  /** Orden parcial: lo pendiente va a una orden borrador nueva y esta queda recibida. Devuelve el número nuevo. */
  pasarPendienteANuevaOrden: (ordenId: number) => Promise<number>
  cargarItemsOrden: (ordenId: number) => Promise<void>
  agregarItemOrden: (ordenId: number, productoId: number, cantidad: number, precioCosto: number) => Promise<void>
  actualizarCantidadItem: (itemId: number, cantidad: number) => Promise<void>
  eliminarItemOrden: (itemId: number) => Promise<void>
  eliminarOrden: (ordenId: number) => Promise<void>
  seleccionarOrden: (o: OrdenCompra | null) => void
}

const mapProveedor = (r: any): Proveedor => ({
  id: r.id,
  nombre: r.nombre,
  rubro: r.rubro ?? '',
  contacto: r.contacto ?? '',
  telefono: r.telefono ?? '',
  email: r.email ?? '',
  direccion: r.direccion ?? '',
  notas: r.notas ?? '',
  activo: r.activo === 1 || r.activo === true,
  plazoPagoDias: r.plazo_pago_dias ?? 0,
  creadoEn: r.creado_en,
  actualizadoEn: r.actualizado_en,
})

const mapOrden = (r: any): OrdenCompra => ({
  id: r.id,
  proveedorId: r.proveedor_id,
  proveedorNombre: r.proveedor_nombre ?? '',
  estado: r.estado,
  numero: r.numero,
  notas: r.notas ?? '',
  total: r.total ?? 0,
  fechaEnvio: r.fecha_envio ?? null,
  fechaRecepcion: r.fecha_recepcion ?? null,
  creadoEn: r.creado_en,
  actualizadoEn: r.actualizado_en,
})

export const useProveedoresStore = create<ProveedoresStore>((set, get) => ({
  proveedores: [],
  ordenes: [],
  items: [],
  loading: false,
  ordenSeleccionada: null,

  cargarProveedores: async () => {
    set({ loading: true })
    try {
      const db = await getDb()
      const rows = await db.select<any[]>('SELECT * FROM proveedores ORDER BY nombre ASC')
      set({ proveedores: rows.map(mapProveedor), loading: false })
    } catch (e) {
      console.error('cargarProveedores', e)
      set({ loading: false })
    }
  },

  crearProveedor: async (data) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const now = new Date().toISOString()
    await db.execute(
      `INSERT INTO proveedores (nombre, rubro, contacto, telefono, email, direccion, notas, plazo_pago_dias, activo, creado_en, actualizado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [data.nombre, data.rubro, data.contacto, data.telefono, data.email, data.direccion, data.notas, Math.max(0, Math.round(data.plazoPagoDias || 0)), now, now]
    )
    await get().cargarProveedores()
  },

  actualizarProveedor: async (id, data) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const now = new Date().toISOString()
    await db.execute(
      `UPDATE proveedores SET nombre=?, rubro=?, contacto=?, telefono=?, email=?, direccion=?, notas=?, plazo_pago_dias=?, actualizado_en=? WHERE id=?`,
      [data.nombre, data.rubro, data.contacto, data.telefono, data.email, data.direccion, data.notas, Math.max(0, Math.round(data.plazoPagoDias || 0)), now, id]
    )
    await get().cargarProveedores()
  },

  eliminarProveedor: async (id) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const rows = await db.select<{ count: number }[]>(
      'SELECT COUNT(*) as count FROM ordenes_compra WHERE proveedor_id = ?', [id]
    )
    if (rows[0].count > 0) return false
    await db.execute('DELETE FROM proveedores WHERE id = ?', [id])
    await get().cargarProveedores()
    return true
  },

  toggleActivoProveedor: async (id) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const p = get().proveedores.find(x => x.id === id)
    if (!p) return
    await db.execute('UPDATE proveedores SET activo=?, actualizado_en=? WHERE id=?',
      [p.activo ? 0 : 1, new Date().toISOString(), id])
    await get().cargarProveedores()
  },

  cargarOrdenes: async () => {
    set({ loading: true })
    try {
      const db = await getDb()
      const rows = await db.select<any[]>(
        `SELECT o.*, p.nombre as proveedor_nombre FROM ordenes_compra o
         JOIN proveedores p ON o.proveedor_id = p.id
         ORDER BY o.numero DESC`
      )
      set({ ordenes: rows.map(mapOrden), loading: false })
    } catch (e) {
      console.error('cargarOrdenes', e)
      set({ loading: false })
    }
  },

  crearOrden: async (proveedorId, items, notas) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const now = new Date().toISOString()
    const maxRows = await db.select<{ max: number | null }[]>('SELECT MAX(numero) as max FROM ordenes_compra')
    const numero = (maxRows[0].max ?? 0) + 1
    const total = items.reduce((s, i) => s + porCantidad(i.precioCosto, i.cantidad), 0) // centavos
    const res = await db.execute(
      `INSERT INTO ordenes_compra (proveedor_id, estado, numero, notas, total, creado_en, actualizado_en)
       VALUES (?, 'borrador', ?, ?, ?, ?, ?)`,
      [proveedorId, numero, notas, total, now, now]
    )
    const ordenId = Number(res.lastInsertId)
    for (const it of items) {
      await db.execute(
        `INSERT INTO items_orden_compra (orden_id, producto_id, cantidad, precio_costo) VALUES (?, ?, ?, ?)`,
        [ordenId, it.productoId, it.cantidad, it.precioCosto]
      )
    }
    await get().cargarOrdenes()
  },

  actualizarOrden: async (ordenId, proveedorId, items, notas) => {
    exigirEditar('proveedores')
    if (items.length === 0) throw new Error('Agregá al menos un producto.')
    const db = await getDb()
    const filas = await db.select<{ estado: string }[]>('SELECT estado FROM ordenes_compra WHERE id = ?', [ordenId])
    if (filas[0]?.estado !== 'borrador') throw new Error('Solo se editan las órdenes en borrador.')
    const now = new Date().toISOString()
    const total = items.reduce((s, i) => s + porCantidad(i.precioCosto, i.cantidad), 0) // centavos
    const id = entero(ordenId, 'orden')
    const cant = (n: number) => { if (!Number.isFinite(n) || n <= 0) throw new Error('Cantidad inválida.'); return String(n) }
    // Cabecera e ítems juntos; el AND estado = 'borrador' frena si justo se envió.
    await ejecutarScript(db, [
      `UPDATE ordenes_compra SET proveedor_id = ${entero(proveedorId, 'proveedor')}, notas = ${textoSql(notas)}, total = ${entero(total, 'total')},
         actualizado_en = ${fechaSql(now)} WHERE id = ${id} AND estado = 'borrador';`,
      `DELETE FROM items_orden_compra WHERE orden_id = ${id} AND (SELECT estado FROM ordenes_compra WHERE id = ${id}) = 'borrador';`,
      ...items.map(it => `INSERT INTO items_orden_compra (orden_id, producto_id, cantidad, precio_costo)
         SELECT ${id}, ${entero(it.productoId, 'producto')}, ${cant(it.cantidad)}, ${entero(it.precioCosto, 'costo')}
         WHERE (SELECT estado FROM ordenes_compra WHERE id = ${id}) = 'borrador';`),
    ])
    await get().cargarOrdenes()
    const sel = get().ordenSeleccionada
    if (sel && sel.id === ordenId) {
      set({ ordenSeleccionada: get().ordenes.find(o => o.id === ordenId) ?? null })
      await get().cargarItemsOrden(ordenId)
    }
  },

  actualizarEstadoOrden: async (id, estado) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const now = new Date().toISOString()
    if (estado === 'enviada') {
      await db.execute('UPDATE ordenes_compra SET estado=?, fecha_envio=?, actualizado_en=? WHERE id=?', [estado, now, now, id])
    } else {
      // 'parcial' y 'recibida' los pone la recepción por escaneo (recepcionStore), que suma el stock.
      await db.execute('UPDATE ordenes_compra SET estado=?, actualizado_en=? WHERE id=?', [estado, now, id])
    }
    await get().cargarOrdenes()
    const sel = get().ordenSeleccionada
    if (sel && sel.id === id) set({ ordenSeleccionada: get().ordenes.find(o => o.id === id) ?? null })
  },

  pasarPendienteANuevaOrden: async (ordenId) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const now = new Date().toISOString()
    const orden = (await db.select<any[]>('SELECT * FROM ordenes_compra WHERE id = ?', [ordenId]))[0]
    if (!orden || orden.estado !== 'parcial') throw new Error('Solo una orden parcial tiene pendientes para pasar.')
    const pendientes = (await db.select<any[]>('SELECT * FROM items_orden_compra WHERE orden_id = ?', [ordenId]))
      .map(i => ({ productoId: i.producto_id, cantidad: Math.round((i.cantidad - (i.recibido ?? 0)) * 1000) / 1000, precioCosto: i.precio_costo ?? 0 }))
      .filter(i => i.cantidad > 0)
    if (pendientes.length === 0) throw new Error('No quedó nada pendiente en esta orden.')
    const antes = new Set((await db.select<{ id: number }[]>('SELECT id FROM ordenes_compra')).map(o => o.id))
    await get().crearOrden(orden.proveedor_id, pendientes, `Pendiente de la Orden #${String(orden.numero).padStart(4, '0')}`)
    const nueva = (await db.select<any[]>('SELECT id, numero FROM ordenes_compra ORDER BY id DESC LIMIT 5')).find(o => !antes.has(o.id))
    const nota = `Pendiente pasado a la Orden #${String(nueva?.numero ?? 0).padStart(4, '0')}`
    await db.execute(
      `UPDATE ordenes_compra SET estado = 'recibida', fecha_recepcion = ?, notas = TRIM(COALESCE(notas, '') || ? || ?), actualizado_en = ? WHERE id = ?`,
      [now, orden.notas ? ' · ' : '', nota, now, ordenId]
    )
    await registrarActividad({ modulo: 'Proveedores', accion: 'Pasó lo pendiente a una orden nueva', detalle: `Orden #${String(orden.numero).padStart(4, '0')} → ${nota}` })
    await get().cargarOrdenes()
    return nueva?.numero ?? 0
  },

  cargarItemsOrden: async (ordenId) => {
    const db = await getDb()
    const rows = await db.select<any[]>(
      `SELECT i.*, p.nombre as producto_nombre FROM items_orden_compra i
       JOIN productos p ON i.producto_id = p.id WHERE i.orden_id = ?`,
      [ordenId]
    )
    set({
      items: rows.map(r => ({
        id: r.id,
        ordenId: r.orden_id,
        productoId: r.producto_id,
        productoNombre: r.producto_nombre,
        cantidad: r.cantidad,
        precioCosto: r.precio_costo ?? 0,
        recibido: r.recibido ?? 0,
      })),
    })
  },

  agregarItemOrden: async (ordenId, productoId, cantidad, precioCosto) => {
    exigirEditar('proveedores')
    const db = await getDb()
    await db.execute(
      `INSERT INTO items_orden_compra (orden_id, producto_id, cantidad, precio_costo) VALUES (?, ?, ?, ?)`,
      [ordenId, productoId, cantidad, precioCosto]
    )
    await recalcularTotal(db, ordenId)
    await get().cargarItemsOrden(ordenId)
    await get().cargarOrdenes()
  },

  // Actualiza la cantidad de un item ya persistido de la orden. Se usa desde
  // RecepcionMercaderia para que la cantidad efectivamente recibida (que puede diferir
  // de la pedida originalmente) quede escrita en items_orden_compra ANTES de confirmar
  // la recepción — recepcionarMercaderia() suma a stock justamente ese valor.
  actualizarCantidadItem: async (itemId, cantidad) => {
    exigirEditar('proveedores')
    const db = await getDb()
    await db.execute('UPDATE items_orden_compra SET cantidad = ? WHERE id = ?', [cantidad, itemId])
    const rows = await db.select<any[]>('SELECT orden_id FROM items_orden_compra WHERE id = ?', [itemId])
    const ordenId = rows[0]?.orden_id
    if (ordenId) {
      await recalcularTotal(db, ordenId)
      await get().cargarItemsOrden(ordenId)
      await get().cargarOrdenes()
    }
  },

  eliminarItemOrden: async (itemId) => {
    exigirEditar('proveedores')
    const db = await getDb()
    const rows = await db.select<any[]>('SELECT orden_id FROM items_orden_compra WHERE id = ?', [itemId])
    const ordenId = rows[0]?.orden_id
    await db.execute('DELETE FROM items_orden_compra WHERE id = ?', [itemId])
    if (ordenId) {
      await recalcularTotal(db, ordenId)
      await get().cargarItemsOrden(ordenId)
      await get().cargarOrdenes()
    }
  },

  eliminarOrden: async (ordenId) => {
    exigirEditar('proveedores')
    const db = await getDb()
    await db.execute('DELETE FROM items_orden_compra WHERE orden_id = ?', [ordenId])
    await db.execute('DELETE FROM ordenes_compra WHERE id = ?', [ordenId])
    await get().cargarOrdenes()
  },

  seleccionarOrden: (o) => set({ ordenSeleccionada: o }),
}))

async function recalcularTotal(db: Awaited<ReturnType<typeof getDb>>, ordenId: number) {
  const rows = await db.select<{ total: number | null }[]>(
    // Centavos: se redondea cada ítem (igual que porCantidad) porque la cantidad puede ser fraccionaria.
    'SELECT SUM(CAST(ROUND(cantidad * precio_costo) AS INTEGER)) as total FROM items_orden_compra WHERE orden_id = ?', [ordenId]
  )
  await db.execute('UPDATE ordenes_compra SET total = ?, actualizado_en = ? WHERE id = ?',
    [rows[0].total ?? 0, new Date().toISOString(), ordenId])
}
