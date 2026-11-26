import { create } from 'zustand'
import { aplicarPorcentaje } from '../lib/dinero'
import { useEtiquetasStore } from './etiquetasStore'

/** Etiquetas con precio: avisa que hay que reimprimir las de estos productos. */
const avisarEtiquetas = (ids: number[]) =>
  useEtiquetasStore.getState().registrarCambioPrecio(ids).catch(e => console.error('registrarCambioPrecio', e))
import { getDb } from '../db'
import { useSessionStore } from './sessionStore'
import type { ItemListaPrecios, HistorialPrecio, SnapshotLista, ItemSnapshotPrecio } from '../types/listaPrecios'
import { exigirEditar } from '../lib/permisos'
import { ejecutarScript, entero, fechaSql, textoSql } from '../lib/finanzas/sql'

/**
 * Precio nuevo de un aumento por %: redondeado al múltiplo de `redondeo` pesos (0 = sin
 * redondeo). Si sube, redondea para arriba; si baja, al más cercano. Centavos.
 */
export function precioConAumento(precio: number, porcentaje: number, redondeo: number): number {
  const crudo = precio + aplicarPorcentaje(precio, porcentaje)
  const paso = Math.round(redondeo * 100)
  if (!(paso > 0)) return Math.max(0, crudo)
  const r = porcentaje >= 0 ? Math.ceil(crudo / paso) * paso : Math.round(crudo / paso) * paso
  return Math.max(0, r)
}

interface ListaPreciosStore {
  items: ItemListaPrecios[]
  historial: HistorialPrecio[]
  snapshots: SnapshotLista[]
  previsualizacion: ItemListaPrecios[] | null
  loading: boolean

  cargarItems: () => Promise<void>
  /** Vista previa del aumento sobre esos productos (todavía no se aplica). */
  previsualizarAumento: (porcentaje: number, productoIds: number[], redondeo: number) => void
  cancelarPrevisualizacion: () => void
  /** Antes de aplicar guarda una copia de la lista actual (para volver atrás desde Historial). */
  aplicarAumento: (porcentaje: number, productoIds: number[], redondeo: number, motivo?: string) => Promise<number>
  editarPrecioIndividual: (productoId: number, precioNuevo: number, motivo?: string) => Promise<void>
  cargarHistorial: (productoId?: number) => Promise<void>
  cargarSnapshots: () => Promise<void>
  guardarSnapshot: (nombre: string, descripcion: string) => Promise<void>
  restaurarSnapshot: (snapshotId: number) => Promise<void>
}

const usuarioActual = () => useSessionStore.getState().usuario?.nombre ?? 'Administrador'

const mapItem = (r: any): ItemListaPrecios => ({
  productoId: r.id,
  nombre: r.nombre,
  categoria: r.categoria_nombre ?? '',
  categoriaId: r.categoria_id ?? null,
  tipo: r.tipo,
  precioCosto: r.precio_costo ?? 0,
  precioActual: r.precio ?? 0,
})

export const useListaPreciosStore = create<ListaPreciosStore>((set, get) => ({
  items: [],
  historial: [],
  snapshots: [],
  previsualizacion: null,
  loading: false,

  cargarItems: async () => {
    set({ loading: true })
    try {
      const db = await getDb()
      const rows = await db.select<any[]>(
        `SELECT p.id, p.nombre, p.tipo, p.precio, p.precio_costo, p.categoria_id, c.nombre as categoria_nombre
         FROM productos p LEFT JOIN categorias c ON p.categoria_id = c.id
         WHERE p.activo = 1 ORDER BY p.nombre ASC`
      )
      set({ items: rows.map(mapItem), loading: false })
    } catch (e) {
      console.error('cargarItems', e)
      set({ loading: false })
    }
  },

  previsualizarAumento: (porcentaje, productoIds, redondeo) => {
    const ids = new Set(productoIds)
    const afectados = get().items
      .filter(i => ids.has(i.productoId))
      .map(i => {
        const precioNuevo = precioConAumento(i.precioActual, porcentaje, redondeo)
        return { ...i, precioNuevo, variacion: i.precioActual > 0 ? ((precioNuevo - i.precioActual) / i.precioActual) * 100 : porcentaje }
      })
    set({ previsualizacion: afectados })
  },

  cancelarPrevisualizacion: () => set({ previsualizacion: null }),

  aplicarAumento: async (porcentaje, productoIds, redondeo, motivo) => {
    exigirEditar('lista-precios')
    if (!Number.isFinite(porcentaje) || porcentaje === 0) throw new Error('Poné un porcentaje distinto de cero.')
    const db = await getDb()
    const now = new Date().toISOString()
    await get().cargarItems() // precios al día antes de calcular
    const ids = new Set(productoIds)
    const por = usuarioActual()
    const cambios = get().items
      .filter(i => ids.has(i.productoId))
      .map(i => ({ i, precioNuevo: precioConAumento(i.precioActual, porcentaje, redondeo) }))
      .filter(x => x.precioNuevo !== x.i.precioActual)
    if (cambios.length === 0) { set({ previsualizacion: null }); return 0 }

    // La copia de la lista va ANTES: es la que permite volver atrás desde "Historial de listas".
    await guardarSnapshotInterno(db, `Antes de la actualización del ${formatFecha(now)}`,
      `Precios antes del ${porcentaje > 0 ? '+' : ''}${porcentaje}% (${cambios.length} producto${cambios.length === 1 ? '' : 's'})`, por, now)
    // Precios e historial juntos, en una sola transacción.
    const pct = Number(porcentaje)
    await ejecutarScript(db, cambios.flatMap(({ i, precioNuevo }) => [
      `UPDATE productos SET precio = ${entero(precioNuevo, 'precio')}, actualizado_en = ${fechaSql(now)} WHERE id = ${entero(i.productoId, 'producto')};`,
      `INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, aplicado_por, fecha, creado_en)
       VALUES (${entero(i.productoId, 'producto')}, ${entero(i.precioActual, 'precio')}, ${entero(precioNuevo, 'precio')}, ${pct},
               ${textoSql(motivo ?? null)}, ${textoSql(por)}, ${fechaSql(now)}, ${fechaSql(now)});`,
    ]))
    await avisarEtiquetas(cambios.map(x => x.i.productoId))

    set({ previsualizacion: null })
    await get().cargarItems()
    await get().cargarSnapshots()
    await get().cargarHistorial()
    return cambios.length
  },

  editarPrecioIndividual: async (productoId, precioNuevo, motivo) => {
    exigirEditar('lista-precios')
    const db = await getDb()
    const now = new Date().toISOString()
    const item = get().items.find(i => i.productoId === productoId)
    if (!item || precioNuevo === item.precioActual) { await get().cargarItems(); return }
    const por = usuarioActual()
    await db.execute('UPDATE productos SET precio = ?, actualizado_en = ? WHERE id = ?', [precioNuevo, now, productoId])
    await avisarEtiquetas([productoId])
    await db.execute(
      `INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, aplicado_por, fecha, creado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [productoId, item.precioActual, precioNuevo, null, motivo ?? 'Edición manual', por, now, now]
    )
    await get().cargarItems()
  },

  cargarHistorial: async (productoId) => {
    const db = await getDb()
    const rows = productoId
      ? await db.select<any[]>(
          `SELECT h.*, p.nombre as producto_nombre FROM historial_precios h
           JOIN productos p ON h.producto_id = p.id
           WHERE h.producto_id = ? AND COALESCE(h.tipo, 'precio') = 'precio' ORDER BY h.fecha DESC`, [productoId])
      : await db.select<any[]>(
          `SELECT h.*, p.nombre as producto_nombre FROM historial_precios h
           JOIN productos p ON h.producto_id = p.id
           WHERE COALESCE(h.tipo, 'precio') = 'precio' ORDER BY h.fecha DESC`) // los cambios de costo (recepciones) no son precios de venta
    set({
      historial: rows.map(r => ({
        id: r.id,
        productoId: r.producto_id,
        productoNombre: r.producto_nombre,
        precioAnterior: r.precio_anterior,
        precioNuevo: r.precio_nuevo,
        porcentaje: r.porcentaje ?? null,
        motivo: r.motivo ?? null,
        aplicadoPor: r.aplicado_por,
        fecha: r.fecha,
      })),
    })
  },

  cargarSnapshots: async () => {
    const db = await getDb()
    const rows = await db.select<any[]>('SELECT * FROM listas_precios_snapshot ORDER BY creado_en DESC')
    set({
      snapshots: rows.map(r => ({
        id: r.id,
        nombre: r.nombre,
        descripcion: r.descripcion ?? '',
        snapshot: parseSnapshot(r.snapshot),
        creadoPor: r.creado_por,
        vigenciaDesde: r.vigencia_desde,
        creadoEn: r.creado_en,
      })),
    })
  },

  guardarSnapshot: async (nombre, descripcion) => {
    exigirEditar('lista-precios')
    const db = await getDb()
    const now = new Date().toISOString()
    await guardarSnapshotInterno(db, nombre, descripcion, usuarioActual(), now)
    await get().cargarSnapshots()
  },

  restaurarSnapshot: async (snapshotId) => {
    exigirEditar('lista-precios')
    const db = await getDb()
    const now = new Date().toISOString()
    const snap = get().snapshots.find(s => s.id === snapshotId)
    if (!snap) return
    const por = usuarioActual()
    const restaurados: number[] = []
    for (const item of snap.snapshot) {
      const rows = await db.select<any[]>('SELECT precio FROM productos WHERE id = ?', [item.productoId])
      if (rows.length === 0) continue
      const precioAnterior = rows[0].precio
      if (precioAnterior === item.precio) continue
      await db.execute('UPDATE productos SET precio = ?, actualizado_en = ? WHERE id = ?', [item.precio, now, item.productoId])
      restaurados.push(item.productoId)
      await db.execute(
        `INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, aplicado_por, fecha, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [item.productoId, precioAnterior, item.precio, null, `Restauración de lista: ${snap.nombre}`, por, now, now]
      )
    }
    await avisarEtiquetas(restaurados)
    await get().cargarItems()
    await get().cargarHistorial()
  },
}))

function formatFecha(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function parseSnapshot(raw: string): ItemSnapshotPrecio[] {
  try { return JSON.parse(raw) } catch { return [] }
}

async function guardarSnapshotInterno(
  db: Awaited<ReturnType<typeof getDb>>, nombre: string, descripcion: string, por: string, now: string,
) {
  const productos = await db.select<any[]>('SELECT id, nombre, precio FROM productos WHERE activo = 1')
  const snapshot = JSON.stringify(productos.map(p => ({ productoId: p.id, nombre: p.nombre, precio: p.precio })))
  await db.execute(
    `INSERT INTO listas_precios_snapshot (nombre, descripcion, snapshot, creado_por, vigencia_desde, creado_en)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [nombre, descripcion, snapshot, por, now, now]
  )
}
