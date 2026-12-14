import { porCantidad } from '../dinero'
import type { ItemCarrito } from '../../types/pos'
import type { UnidadMedida } from '../../types/inventario'
import type { PedidoOnline } from './catalogoOnline'

// Pasar un pedido online a venta (52): arma las líneas del punto de venta con lo que vio el cliente.
// Puro (sin base ni Tauri): lo prueba scripts/sync/probar-pedidos-online.ts.
//  - Cada ítem va por su producto (producto_uid), con la cantidad y el precio del pedido. Si el
//    producto ya no existe, va como ítem libre con su nombre y su precio.
//  - La variante, las opciones de la carta y la observación van como nota de la línea.
//  - El descuento del pedido (promos y cupón) va aparte, como descuento de toda la venta en monto.
//  - El envío va como un ítem libre "Envío <zona>".
//  - Mayorista con IVA aparte: los precios y el descuento se cargan con el IVA sumado, para que el
//    total del POS dé igual al del pedido. Una diferencia de redondeo de menos de $ 1 se ajusta en
//    el último producto.

/** Lo que hace falta de un producto de Velora para ponerlo en la venta. */
export interface ProductoParaPedido {
  id: number
  tipo: ItemCarrito['tipoItem']
  nombre: string
  imagen: string | null
  unidadMedida: UnidadMedida
}

export interface CarritoDePedido {
  items: ItemCarrito[]
  /** Descuento de toda la venta (centavos; con el IVA sumado si el pedido lo tenía aparte). */
  descuento: number
  /** Lo que el carrito da de menos (+) o de más (−) contra el total del pedido, si no se pudo ajustar. */
  diferencia: number
  /** Productos que ya no están en Velora (van como ítem libre). */
  faltantes: string[]
}

/** "Grano 120 · Sin cebolla · Bien cocido": variante, opciones y observación del ítem. */
export function notaDeItem(i: PedidoOnline['pedidos_online_items'][number]): string | null {
  const partes = [i.variante, ...(i.opciones ?? []).map(o => o.nombre), i.observacion].map(x => (x ?? '').trim()).filter(Boolean)
  return partes.length ? partes.join(' · ') : null
}

const importe = (i: ItemCarrito) => i.importeFijo ?? porCantidad(i.precioUnitario, i.cantidad)

export function carritoDePedido(p: PedidoOnline, productos: Map<string, ProductoParaPedido>): CarritoDePedido {
  const neto = p.subtotal - p.descuento
  const conIva = p.iva > 0 && neto > 0
  const conIvaSumado = (c: number) => (conIva ? Math.round((c * (neto + p.iva)) / neto) : c)
  const items: ItemCarrito[] = []
  const faltantes: string[] = []
  const usados = new Set<number>()
  let libre = 0
  for (const i of p.pedidos_online_items ?? []) {
    const precio = conIvaSumado(Math.round(Number(i.precio) || 0))
    const cantidad = Number(i.cantidad) || 1
    const prod = productos.get(i.producto_uid)
    const nota = notaDeItem(i)
    if (prod && prod.tipo !== 'libre' && !usados.has(prod.id)) {
      usados.add(prod.id)
      items.push({
        productoId: prod.id, tipoItem: prod.tipo, nombre: prod.nombre, precioUnitario: precio, cantidad, descuentoItem: 0,
        subtotal: porCantidad(precio, cantidad), imagen: prod.imagen, unidadMedida: prod.unidadMedida, precioManual: true, fijo: true, nota,
      })
    } else {
      if (!prod) faltantes.push(i.nombre)
      // La misma línea dos veces (dos variantes de un producto): la segunda va como ítem libre.
      items.push({
        productoId: -(++libre), tipoItem: 'libre', nombre: i.nombre, precioUnitario: precio, cantidad, descuentoItem: 0,
        subtotal: porCantidad(precio, cantidad), imagen: null, unidadMedida: 'unidad', precioManual: true, fijo: true, nota,
      })
    }
  }
  const productosDelPedido = [...items]
  if (p.envio > 0) {
    const nombre = `Envío${p.zona ? ` ${p.zona}` : ''}`
    items.push({
      productoId: -(++libre), tipoItem: 'libre', nombre, precioUnitario: p.envio, cantidad: 1, descuentoItem: 0,
      subtotal: p.envio, imagen: null, unidadMedida: 'unidad', precioManual: true, fijo: true,
    })
  }
  const descuento = conIvaSumado(p.descuento)
  const total = () => Math.max(0, items.reduce((t, i) => t + importe(i), 0) - descuento)
  let diferencia = p.total - total()
  // Redondeo de menos de $ 1: se ajusta en el último producto (no en el envío).
  const ultimo = productosDelPedido[productosDelPedido.length - 1]
  if (diferencia !== 0 && Math.abs(diferencia) < 100 && ultimo && importe(ultimo) + diferencia > 0) {
    ultimo.importeFijo = importe(ultimo) + diferencia
    ultimo.subtotal = ultimo.importeFijo
    diferencia = p.total - total()
  }
  return { items, descuento, diferencia, faltantes }
}
