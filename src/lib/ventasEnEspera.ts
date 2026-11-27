import { getDb } from '../db'
import { usePosStore } from '../store/posStore'
import { registrarActividad } from './registrarActividad'
import type { FormaPago, ItemCarrito } from '../types/pos'

// Ventas en espera (desde 2.7.0): cuando otra persona desbloquea Velora con una venta sin
// terminar, la venta se puede dejar en espera tal como está y retomarla después desde el POS.
// Desde 2.9.0 también a mano: "Poner en espera" (F8) con un nombre opcional ("Señora de rojo").
// El crédito de un cambio no se guarda con ella: sigue pendiente en el aviso del POS.

interface CarritoGuardado {
  carrito: ItemCarrito[]
  descuentoGlobal: number
  tipoDescuentoGlobal: 'porcentaje' | 'monto'
  formaPago: FormaPago
  cliente: { id: number; nombre: string } | null
}

export interface VentaEnEspera {
  id: number
  empleadoNombre: string
  /** Nombre que le puso el cajero (opcional). */
  nombre: string | null
  productos: number
  /** Suma de los ítems (centavos), sin el descuento de la venta. */
  total: number
  creadoEn: string
}

/** Guarda el carrito actual en espera y deja el POS vacío. */
export async function dejarEnEspera(empleadoNombre: string, nombre: string | null = null): Promise<void> {
  const pos = usePosStore.getState()
  if (pos.carrito.length === 0) return
  const guardado: CarritoGuardado = {
    carrito: pos.carrito, descuentoGlobal: pos.descuentoGlobal, tipoDescuentoGlobal: pos.tipoDescuentoGlobal,
    formaPago: pos.formaPago, cliente: pos.cliente,
  }
  const db = await getDb()
  await db.execute('INSERT INTO ventas_en_espera (empleado_nombre, carrito, creado_en, nombre) VALUES (?, ?, ?, ?)',
    [empleadoNombre, JSON.stringify(guardado), new Date().toISOString(), nombre?.trim() || null])
  pos.limpiarCarrito()
  usePosStore.setState({ cliente: null, saldoCliente: 0, saldoUsado: 0, credito: null, formaPago: 'efectivo' })
  await registrarActividad({ modulo: 'Punto de Venta', accion: 'Dejó una venta en espera', detalle: `${nombre?.trim() ? `«${nombre.trim()}» · ` : ''}de ${empleadoNombre} (${guardado.carrito.length} productos)` })
}

export async function ventasEnEspera(): Promise<VentaEnEspera[]> {
  const db = await getDb()
  const filas = await db.select<{ id: number; empleado_nombre: string; nombre: string | null; carrito: string; creado_en: string }[]>(
    'SELECT id, empleado_nombre, nombre, carrito, creado_en FROM ventas_en_espera ORDER BY creado_en')
  return filas.map(f => {
    let productos = 0, total = 0
    try {
      const items = (JSON.parse(f.carrito) as CarritoGuardado).carrito
      productos = items.length
      total = items.reduce((t, i) => t + (i.subtotal || 0), 0)
    } catch { /* dañado: 0 */ }
    return { id: f.id, empleadoNombre: f.empleado_nombre, nombre: f.nombre, productos, total, creadoEn: f.creado_en }
  })
}

/** Carga la venta en espera en el POS (que tiene que estar vacío) y la saca de la lista. */
export async function retomarVenta(id: number): Promise<void> {
  const pos = usePosStore.getState()
  if (pos.carrito.length > 0) throw new Error('Terminá o vaciá la venta actual antes de retomar otra.')
  const db = await getDb()
  const f = await db.select<{ carrito: string }[]>('SELECT carrito FROM ventas_en_espera WHERE id = ?', [id])
  if (!f[0]) throw new Error('Esa venta ya no está en espera.')
  const g = JSON.parse(f[0].carrito) as CarritoGuardado
  await db.execute('DELETE FROM ventas_en_espera WHERE id = ?', [id])
  usePosStore.setState({
    carrito: g.carrito, descuentoGlobal: g.descuentoGlobal, tipoDescuentoGlobal: g.tipoDescuentoGlobal, formaPago: g.formaPago, itemEnEdicion: null,
  })
  if (g.cliente) await pos.setCliente(g.cliente)
  // Las promociones pueden haber cambiado desde que quedó en espera.
  usePosStore.getState().recalcularPromos()
}

export async function descartarVenta(id: number, motivo = ''): Promise<void> {
  const db = await getDb()
  const [f] = await db.select<{ nombre: string | null; empleado_nombre: string }[]>('SELECT nombre, empleado_nombre FROM ventas_en_espera WHERE id = ?', [id])
  await db.execute('DELETE FROM ventas_en_espera WHERE id = ?', [id])
  await registrarActividad({
    modulo: 'Punto de Venta', accion: 'Descartó una venta en espera', entidadTipo: 'venta_en_espera', entidadId: id,
    detalle: [f?.nombre ? `«${f.nombre}»` : null, f ? `de ${f.empleado_nombre}` : null, motivo || null].filter(Boolean).join(' · ') || undefined,
  })
}
