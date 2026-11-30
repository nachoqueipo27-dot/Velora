import { create } from 'zustand'
import { getDb } from '../db'
import { exigirEditar } from './permisos'
import { registrarActividad } from './registrarActividad'

// Listas de precios (42e). Lo más simple:
//  - "Minorista" siempre existe y es el precio de siempre (productos.precio). No se guarda, no se
//    borra y no tiene ajuste (id null).
//  - Cada lista (listas_precio) tiene un ajuste en % sobre el precio de venta (ej. Mayorista −15 %).
//  - Un producto puede tener un precio fijo en una lista (precios_lista); si no, se usa el %.
// Todo se sincroniza con las demás PC (sync/esquema.ts). Los montos van en centavos.

export interface ListaPrecio { id: number; nombre: string; ajustePct: number; activa: boolean }
export const MINORISTA = 'Minorista'

const clave = (listaId: number, productoId: number) => `${listaId}:${productoId}`

/** El precio de un producto en una lista (PURO). Sin lista (Minorista), su precio de siempre. */
export function precioEnLista(precioBase: number, productoId: number, lista: Pick<ListaPrecio, 'id' | 'ajustePct'> | null, fijos: Map<string, number>): number {
  if (!lista) return precioBase
  const fijo = fijos.get(clave(lista.id, productoId))
  if (fijo != null) return fijo
  return Math.max(0, Math.round(precioBase * (1 + lista.ajustePct / 100)))
}

interface ListasStore {
  listas: ListaPrecio[]
  /** Precios fijos: "lista:producto" → centavos. */
  fijos: Map<string, number>
  cargado: boolean
  cargar: () => Promise<void>
  /** Las activas, con Minorista primero (para el desplegable de la venta). */
  activas: () => { id: number | null; nombre: string }[]
  porId: (id: number | null) => ListaPrecio | null
  precio: (precioBase: number, productoId: number, listaId: number | null) => number
  guardarLista: (l: { id?: number; nombre: string; ajustePct: number; activa: boolean }) => Promise<void>
  borrarLista: (id: number) => Promise<void>
  /** Precio fijo de un producto en una lista; null lo saca (vuelve al %). */
  guardarPrecioFijo: (listaId: number, productoId: number, precio: number | null) => Promise<void>
}

export const useListasPrecio = create<ListasStore>((set, get) => ({
  listas: [],
  fijos: new Map(),
  cargado: false,
  cargar: async () => {
    const db = await getDb()
    const filas = await db.select<{ id: number; nombre: string; ajuste_pct: number; activa: number }[]>('SELECT id, nombre, ajuste_pct, activa FROM listas_precio ORDER BY nombre')
    const precios = await db.select<{ lista_id: number; producto_id: number; precio: number }[]>('SELECT lista_id, producto_id, precio FROM precios_lista')
    set({
      listas: filas.map(f => ({ id: f.id, nombre: f.nombre, ajustePct: Number(f.ajuste_pct) || 0, activa: f.activa === 1 })),
      fijos: new Map(precios.map(p => [clave(p.lista_id, p.producto_id), p.precio])),
      cargado: true,
    })
  },
  activas: () => [{ id: null, nombre: MINORISTA }, ...get().listas.filter(l => l.activa).map(l => ({ id: l.id, nombre: l.nombre }))],
  porId: (id) => (id == null ? null : get().listas.find(l => l.id === id) ?? null),
  precio: (precioBase, productoId, listaId) => precioEnLista(precioBase, productoId, get().porId(listaId), get().fijos),

  guardarLista: async (l) => {
    exigirEditar('lista-precios')
    const nombre = l.nombre.trim()
    if (!nombre) throw new Error('Poné el nombre de la lista.')
    if (nombre.toLowerCase() === MINORISTA.toLowerCase()) throw new Error('"Minorista" es el precio de siempre: ya existe.')
    if (!Number.isFinite(l.ajustePct) || l.ajustePct <= -100) throw new Error('El ajuste tiene que ser mayor a −100 %.')
    const db = await getDb()
    const ahora = new Date().toISOString()
    if (l.id) await db.execute('UPDATE listas_precio SET nombre = ?, ajuste_pct = ?, activa = ?, actualizado_en = ? WHERE id = ?', [nombre, l.ajustePct, l.activa ? 1 : 0, ahora, l.id])
    else await db.execute('INSERT INTO listas_precio (nombre, ajuste_pct, activa, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?)', [nombre, l.ajustePct, l.activa ? 1 : 0, ahora, ahora])
    await registrarActividad({ modulo: 'Lista de Precios', accion: l.id ? 'Editó una lista de precios' : 'Creó una lista de precios', detalle: `${nombre} (${l.ajustePct > 0 ? '+' : ''}${l.ajustePct} %)` })
    await get().cargar()
  },
  borrarLista: async (id) => {
    exigirEditar('lista-precios')
    const db = await getDb()
    const l = get().porId(id)
    await db.execute('DELETE FROM precios_lista WHERE lista_id = ?', [id])
    await db.execute('UPDATE clientes SET lista_precio_id = NULL WHERE lista_precio_id = ?', [id])
    await db.execute('DELETE FROM listas_precio WHERE id = ?', [id])
    await registrarActividad({ modulo: 'Lista de Precios', accion: 'Borró una lista de precios', detalle: l?.nombre })
    await get().cargar()
  },
  guardarPrecioFijo: async (listaId, productoId, precio) => {
    exigirEditar('lista-precios')
    const db = await getDb()
    const ahora = new Date().toISOString()
    const [ya] = await db.select<{ id: number }[]>('SELECT id FROM precios_lista WHERE lista_id = ? AND producto_id = ?', [listaId, productoId])
    if (precio == null) { if (ya) await db.execute('DELETE FROM precios_lista WHERE id = ?', [ya.id]) }
    else if (ya) await db.execute('UPDATE precios_lista SET precio = ?, actualizado_en = ? WHERE id = ?', [Math.round(precio), ahora, ya.id])
    else await db.execute('INSERT INTO precios_lista (lista_id, producto_id, precio, actualizado_en) VALUES (?, ?, ?, ?)', [listaId, productoId, Math.round(precio), ahora])
    await get().cargar()
  },
}))

/** La lista por defecto de un cliente (null: Minorista o sin lista). */
export async function listaDeCliente(clienteId: number): Promise<number | null> {
  const db = await getDb()
  const [c] = await db.select<{ lista_precio_id: number | null }[]>('SELECT lista_precio_id FROM clientes WHERE id = ?', [clienteId])
  return c?.lista_precio_id ?? null
}
