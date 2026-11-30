import { alcanceEfectivo, esMultilocal, filtroAlcance, useAlcanceStore } from '../lib/alcance'
import { create } from 'zustand'
import { getDb } from '../db'
import type { UnidadMedida } from '../types/inventario'

export interface VentaResumen {
  id: number
  numero: number
  fecha: string
  totalFinal: number
  cantidadItems: number
}


/** 42e: lista de precios de las ventas del reporte: todas, Minorista (sin lista) o una lista. */
export type ListaVentas = 'todas' | 'minorista' | number
const sqlLista = (l: ListaVentas, alias = '') => (l === 'todas' ? '1' : l === 'minorista' ? `${alias}lista_precio_id IS NULL` : `${alias}lista_precio_id = ${Math.trunc(Number(l))}`)


export interface ProductoTop {
  productoNombre: string
  cantidad: number
  // Nombres agrupan la SUM(cantidad); si el mismo nombre correspondiera a productos con
  // unidades distintas (caso borde no esperado en la práctica) esto toma una sola.
  unidadMedida: UnidadMedida
  facturacion: number
}

const PAGE = 10

/** Multi-local con "Todos": ventas y lo más vendido de cada local (3.9.0). */
export interface VentasDeLocal { local: string; total: number; cantidad: number; top: { nombre: string; facturacion: number }[] }

interface ReporteVentasStore {
  cargando: boolean
  totalFacturado: number
  cantidadVentas: number
  ticketPromedio: number
  topPorCantidad: ProductoTop[]
  topPorFacturacion: ProductoTop[]
  ventas: VentaResumen[]
  totalVentas: number
  porLocal: VentasDeLocal[]

  cargarReporte: (desde: string, hasta: string, pagina: number, lista?: ListaVentas) => Promise<void>
  obtenerTodasLasVentas: (desde: string, hasta: string, lista?: ListaVentas) => Promise<VentaResumen[]>
}

const mapVenta = (r: any): VentaResumen => ({
  id: r.id, numero: r.numero, fecha: r.fecha, totalFinal: r.total_final, cantidadItems: r.cantidad_items,
})

export const useReporteVentasStore = create<ReporteVentasStore>((set) => ({
  cargando: false,
  totalFacturado: 0,
  cantidadVentas: 0,
  ticketPromedio: 0,
  topPorCantidad: [],
  topPorFacturacion: [],
  ventas: [],
  totalVentas: 0,
  porLocal: [],

  cargarReporte: async (desde, hasta, pagina, lista = 'todas') => {
    set({ cargando: true })
    try {
      const db = await getDb()
      // Multi-local (3.9.0): solo lo del alcance elegido (lib/alcance); con 1 PC, "1". 42e: y la lista.
      const A0 = await filtroAlcance('reportes'), Av0 = await filtroAlcance('reportes', 'v')
      const A = `${A0} AND ${sqlLista(lista)}`, Av = `${Av0} AND ${sqlLista(lista, 'v.')}`

      const resumenRows = await db.select<{ total: number | null; cantidad: number }[]>(
        `SELECT COALESCE(SUM(total_final), 0) as total, COUNT(*) as cantidad
         FROM ventas_pos WHERE substr(fecha,1,10) BETWEEN ? AND ? AND ${A}`,
        [desde, hasta]
      )
      const totalFacturado = resumenRows[0]?.total ?? 0
      const cantidadVentas = resumenRows[0]?.cantidad ?? 0

      const ventasRows = await db.select<any[]>(
        `SELECT v.id, v.numero, v.fecha, v.total_final,
           (SELECT COALESCE(SUM(i.cantidad), 0) FROM items_venta_pos i WHERE i.venta_id = v.id) as cantidad_items
         FROM ventas_pos v
         WHERE substr(v.fecha,1,10) BETWEEN ? AND ? AND ${Av}
         ORDER BY v.fecha DESC
         LIMIT ${PAGE} OFFSET ${pagina * PAGE}`,
        [desde, hasta]
      )

      // LEFT JOIN productos solo para mostrar la unidad — no afecta el agrupado ni las sumas.
      const topPorCantidadRows = await db.select<any[]>(
        `SELECT i.nombre as producto_nombre, SUM(i.cantidad) as cantidad, SUM(i.subtotal) as facturacion,
                MAX(p.unidad_medida) as unidad_medida
         FROM items_venta_pos i JOIN ventas_pos v ON i.venta_id = v.id LEFT JOIN productos p ON i.producto_id = p.id
         WHERE substr(v.fecha,1,10) BETWEEN ? AND ? AND ${Av}
         GROUP BY i.nombre ORDER BY cantidad DESC LIMIT 5`,
        [desde, hasta]
      )
      const topPorFacturacionRows = await db.select<any[]>(
        `SELECT i.nombre as producto_nombre, SUM(i.cantidad) as cantidad, SUM(i.subtotal) as facturacion,
                MAX(p.unidad_medida) as unidad_medida
         FROM items_venta_pos i JOIN ventas_pos v ON i.venta_id = v.id LEFT JOIN productos p ON i.producto_id = p.id
         WHERE substr(v.fecha,1,10) BETWEEN ? AND ? AND ${Av}
         GROUP BY i.nombre ORDER BY facturacion DESC LIMIT 5`,
        [desde, hasta]
      )

      // Con "Todos" (multi-local): un corte por local con su total y sus 3 más vendidos.
      const porLocal: VentasDeLocal[] = []
      const st = useAlcanceStore.getState()
      if (esMultilocal(st.info) && alcanceEfectivo('reportes', st).tipo === 'todos') {
        const tot = await db.select<any[]>(
          `SELECT local_id, SUM(total_final) AS t, COUNT(*) AS n FROM ventas_pos WHERE substr(fecha,1,10) BETWEEN ? AND ? GROUP BY local_id`, [desde, hasta])
        const tops = await db.select<any[]>(
          `SELECT v.local_id, i.nombre, SUM(i.subtotal) AS f FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
            WHERE substr(v.fecha,1,10) BETWEEN ? AND ? GROUP BY v.local_id, i.nombre ORDER BY v.local_id, f DESC`, [desde, hasta])
        for (const l of st.info!.locales) {
          const t = tot.find(x => x.local_id === l.id)
          porLocal.push({ local: l.nombre, total: t?.t ?? 0, cantidad: t?.n ?? 0, top: tops.filter(x => x.local_id === l.id).slice(0, 3).map(x => ({ nombre: x.nombre, facturacion: x.f })) })
        }
      }

      const mapTop = (r: any): ProductoTop => ({
        productoNombre: r.producto_nombre, cantidad: r.cantidad,
        unidadMedida: (r.unidad_medida ?? 'unidad') as UnidadMedida, facturacion: r.facturacion,
      })

      set({
        totalFacturado,
        cantidadVentas,
        ticketPromedio: cantidadVentas > 0 ? totalFacturado / cantidadVentas : 0,
        topPorCantidad: topPorCantidadRows.map(mapTop),
        topPorFacturacion: topPorFacturacionRows.map(mapTop),
        ventas: ventasRows.map(mapVenta),
        totalVentas: cantidadVentas,
        porLocal,
        cargando: false,
      })
    } catch (e) {
      console.error('cargarReporte', e)
      set({ cargando: false })
    }
  },

  // Detalle completo del período (sin paginar) — usado solo al generar el PDF.
  obtenerTodasLasVentas: async (desde, hasta, lista = 'todas') => {
    const db = await getDb()
      // Multi-local (3.9.0): solo lo del alcance elegido (lib/alcance); con 1 PC, "1". 42e: y la lista.
      const Av = `${await filtroAlcance('reportes', 'v')} AND ${sqlLista(lista, 'v.')}`
    const rows = await db.select<any[]>(
      `SELECT v.id, v.numero, v.fecha, v.total_final,
         (SELECT COALESCE(SUM(i.cantidad), 0) FROM items_venta_pos i WHERE i.venta_id = v.id) as cantidad_items
       FROM ventas_pos v
       WHERE substr(v.fecha,1,10) BETWEEN ? AND ? AND ${Av}
       ORDER BY v.fecha DESC`,
      [desde, hasta]
    )
    return rows.map(mapVenta)
  },
}))
