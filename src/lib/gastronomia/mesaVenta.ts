import { porCantidad } from '../dinero'
import type { ItemCarrito } from '../../types/pos'
import type { ProductoParaPedido } from '../catalogo/pedidoVenta'
import type { PagoCarta, RondaCarta } from './salon'

// Cobrar una mesa de la carta (55): arma las líneas del punto de venta con lo que pidió la mesa.
// Puro (sin base ni Tauri): lo prueba scripts/sync/probar-salon.ts.
//  - Cuentan las rondas no rechazadas y los platos con cantidad mayor a 0, al precio de la ronda.
//  - El carrito tiene una línea por producto: el mismo plato en varias rondas (o con distintas
//    opciones) se junta en una línea con el importe exacto y las notas de cada uno
//    ("2× A punto / 1× Jugoso"). El plato que ya no está en Velora va como ítem libre.
//  - Lo pagado con Mercado Pago desde el celular se descuenta (solo el monto: la propina va aparte,
//    como su propio movimiento de caja). Lo que se paga "en la mesa" se cobra en el punto de venta.

export interface PagoMesaVenta { id: string; monto: number; mpPaymentId: string | null; nombre: string | null }

export interface CarritoDeMesa {
  items: ItemCarrito[]
  /** Total de lo consumido (centavos). */
  total: number
  /** Pagos con Mercado Pago ya acreditados: entran a la caja con la venta, sin pedir QR. */
  pagosMp: PagoMesaVenta[]
  /** La suma de esos pagos (sin las propinas). */
  pagado: number
  /** Las propinas de esos pagos: un movimiento de caja aparte, que no es de la venta. */
  propinas: PagoMesaVenta[]
  /** "Pago en la mesa" pendientes: al confirmar la venta quedan pagados. */
  enMesa: string[]
  /** Platos que ya no están en Velora (van como Producto X). */
  faltantes: string[]
}

/** "A punto · SIN cebolla · bien cocido": las opciones y la observación del plato. */
export function notaPlato(i: { opciones?: { nombre: string; sacar?: boolean }[] | null; observacion?: string | null }): string | null {
  const partes = [...(i.opciones ?? []).map(o => (o.sacar ? `SIN ${o.nombre}` : o.nombre)), i.observacion ?? ''].map(x => x.trim()).filter(Boolean)
  return partes.length ? partes.join(' · ') : null
}

export function armarCarritoMesa(rondas: RondaCarta[], pagos: PagoCarta[], productos: Map<string, ProductoParaPedido>): CarritoDeMesa {
  const porProducto = new Map<number, { item: ItemCarrito; notas: { cantidad: number; nota: string }[] }>()
  const items: ItemCarrito[] = []
  const faltantes: string[] = []
  let libre = 0
  for (const r of rondas) {
    if (r.estado === 'rechazada') continue
    for (const i of r.mesa_items ?? []) {
      const cantidad = Math.max(0, Math.round(Number(i.cantidad) || 0))
      if (!cantidad) continue
      const precio = Math.max(0, Math.round(Number(i.precio) || 0))
      const importe = precio * cantidad
      const nota = notaPlato(i)
      const prod = i.producto_uid ? productos.get(i.producto_uid) : undefined
      if (prod && prod.tipo !== 'libre') {
        const ya = porProducto.get(prod.id)
        if (ya) {
          ya.item.cantidad += cantidad
          ya.item.importeFijo = (ya.item.importeFijo ?? 0) + importe
          ya.item.subtotal = ya.item.importeFijo
          ya.item.precioUnitario = Math.round(ya.item.importeFijo / ya.item.cantidad)
          if (nota) ya.notas.push({ cantidad, nota })
          continue
        }
        const item: ItemCarrito = {
          productoId: prod.id, tipoItem: prod.tipo, nombre: prod.nombre, precioUnitario: precio, cantidad, descuentoItem: 0,
          subtotal: importe, importeFijo: importe, imagen: prod.imagen, unidadMedida: prod.unidadMedida, precioManual: true, fijo: true, nota: null,
        }
        porProducto.set(prod.id, { item, notas: nota ? [{ cantidad, nota }] : [] })
        items.push(item)
      } else {
        if (!faltantes.includes(i.nombre)) faltantes.push(i.nombre)
        items.push({
          productoId: -(++libre), tipoItem: 'libre', nombre: i.nombre, precioUnitario: precio, cantidad, descuentoItem: 0,
          subtotal: porCantidad(precio, cantidad), imagen: null, unidadMedida: 'unidad', precioManual: true, fijo: true, nota,
        })
      }
    }
  }
  // Las notas de la línea: con una sola, tal cual; con varias, "2× A punto / 1× Jugoso".
  for (const { item, notas } of porProducto.values()) {
    if (!notas.length) continue
    item.nota = notas.length === 1 && notas[0].cantidad === item.cantidad ? notas[0].nota : notas.map(n => `${n.cantidad}× ${n.nota}`).join(' / ')
  }
  const total = items.reduce((t, i) => t + (i.importeFijo ?? porCantidad(i.precioUnitario, i.cantidad)), 0)
  const mp = pagos.filter(p => p.medio === 'mp' && p.estado === 'pagado')
  const pagosMp = mp.filter(p => Math.round(Number(p.monto) || 0) > 0)
    .map(p => ({ id: p.id, monto: Math.round(Number(p.monto)), mpPaymentId: p.mp_payment_id, nombre: p.nombre }))
  const propinas = mp.filter(p => Math.round(Number(p.propina) || 0) > 0)
    .map(p => ({ id: p.id, monto: Math.round(Number(p.propina)), mpPaymentId: p.mp_payment_id, nombre: p.nombre }))
  return {
    items, total, pagosMp, pagado: pagosMp.reduce((t, p) => t + p.monto, 0), propinas,
    enMesa: pagos.filter(p => p.medio === 'mesa' && p.estado === 'pendiente').map(p => p.id), faltantes,
  }
}
