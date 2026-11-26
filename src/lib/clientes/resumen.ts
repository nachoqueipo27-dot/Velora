import { getDb } from '../../db'

// Clientes (Clientes.dc.html): lo que se muestra en la lista y en la ficha. Solo lee.
// "Comprado" = ventas del punto de venta con ese cliente + OT entregadas − devoluciones.

export interface ResumenListaCliente {
  comprado: number
  /** Fecha ISO de la última compra (venta u OT), o null. */
  ultimaCompra: string | null
  /** "OT #0088" si lo último fue una OT; "presupuesto" si lo último que hubo fue un presupuesto. */
  ultimoDetalle: string | null
  deuda: number
  saldo: number
}

export interface DatosLista {
  porCliente: Map<number, ResumenListaCliente>
  compraronEsteMes: number
}

const mayor = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b)

export async function datosListaClientes(): Promise<DatosLista> {
  const db = await getDb()
  const filas = await db.select<any[]>(`
    SELECT c.id,
      COALESCE((SELECT SUM(v.total_final) FROM ventas_pos v WHERE v.cliente_id = c.id), 0) AS ventas,
      COALESCE((SELECT SUM(o.total_final) FROM ordenes_trabajo o WHERE o.cliente_id = c.id AND o.estado = 'entregado'), 0) AS ots,
      COALESCE((SELECT SUM(d.total_devuelto) FROM devoluciones d WHERE d.cliente_id = c.id), 0) AS devuelto,
      (SELECT MAX(v.fecha) FROM ventas_pos v WHERE v.cliente_id = c.id) AS ult_venta,
      (SELECT o.creado_en FROM ordenes_trabajo o WHERE o.cliente_id = c.id ORDER BY o.creado_en DESC LIMIT 1) AS ult_ot,
      (SELECT o.numero FROM ordenes_trabajo o WHERE o.cliente_id = c.id ORDER BY o.creado_en DESC LIMIT 1) AS num_ot,
      (SELECT MAX(p.creado_en) FROM presupuestos p WHERE p.cliente_id = c.id) AS ult_pres,
      COALESCE((SELECT SUM(p.monto - COALESCE((SELECT SUM(x.monto) FROM cobros_deuda x WHERE x.por_cobrar_id = p.id), 0))
                FROM por_cobrar p WHERE p.cliente_id = c.id AND p.estado IN ('pendiente', 'parcial')), 0) AS deuda,
      COALESCE((SELECT SUM(s.monto) FROM saldo_clientes s WHERE s.cliente_id = c.id), 0) AS saldo
    FROM clientes c`)
  const mes = new Date().toISOString().slice(0, 7)
  const porCliente = new Map<number, ResumenListaCliente>()
  let compraronEsteMes = 0
  for (const r of filas) {
    const ultimaCompra = mayor(r.ult_venta ?? null, r.ult_ot ?? null)
    if (ultimaCompra && ultimaCompra.slice(0, 7) === mes) compraronEsteMes++
    let ultimoDetalle: string | null = null
    if (r.ult_pres && (!ultimaCompra || r.ult_pres > ultimaCompra)) ultimoDetalle = 'presupuesto'
    else if (ultimaCompra && ultimaCompra === r.ult_ot && r.num_ot != null) ultimoDetalle = `OT #${String(r.num_ot).padStart(4, '0')}`
    porCliente.set(r.id, {
      comprado: Math.max(0, (r.ventas ?? 0) + (r.ots ?? 0) - (r.devuelto ?? 0)),
      ultimaCompra, ultimoDetalle, deuda: Math.max(0, r.deuda ?? 0), saldo: r.saldo ?? 0,
    })
  }
  return { porCliente, compraronEsteMes }
}

// ─── Ficha ──────────────────────────────────────────────────────────────────

export type TipoEntrada = 'venta' | 'presupuesto' | 'ot' | 'devolucion' | 'mensaje'

export interface EntradaHistorial {
  tipo: TipoEntrada
  /** Clave única en la lista. */
  clave: string
  id: number
  numero: number | null
  fecha: string
  monto: number | null
  /** Venta: forma de pago, cantidad de productos, crédito y saldo usados. */
  formaPago?: string
  productos?: number
  credito?: number
  saldoUsado?: number
  /** Presupuesto / OT / devolución: estado o detalle; mensaje: el texto. */
  detalle?: string
}

export interface ResumenFicha {
  comprado: number
  compradoEsteAnio: number
  compras: number
  ultimaCompra: string | null
  ticketPromedio: number
  /** Días promedio entre compras (con 2 o más). */
  frecuenciaDias: number | null
}

export async function fichaCliente(clienteId: number): Promise<{ resumen: ResumenFicha; historial: EntradaHistorial[] }> {
  const db = await getDb()
  const [ventas, presupuestos, ots, devoluciones, mensajes] = await Promise.all([
    db.select<any[]>(
      `SELECT v.id, v.numero, v.fecha, v.total_final, v.forma_pago, COALESCE(v.credito, 0) AS credito, COALESCE(v.saldo_usado, 0) AS saldo_usado,
              (SELECT COUNT(*) FROM items_venta_pos i WHERE i.venta_id = v.id) AS productos
         FROM ventas_pos v WHERE v.cliente_id = ? ORDER BY v.fecha DESC`, [clienteId]),
    db.select<any[]>('SELECT id, numero, estado, total_final, creado_en FROM presupuestos WHERE cliente_id = ? ORDER BY creado_en DESC', [clienteId]),
    db.select<any[]>('SELECT id, numero, estado, producto_nombre, total_final, creado_en FROM ordenes_trabajo WHERE cliente_id = ? ORDER BY creado_en DESC', [clienteId]),
    db.select<any[]>('SELECT id, numero, total_devuelto, resolucion, motivo, fecha FROM devoluciones WHERE cliente_id = ? ORDER BY fecha DESC', [clienteId]),
    db.select<any[]>('SELECT id, fecha, resumen FROM log_comunicaciones WHERE cliente_id = ? ORDER BY fecha DESC', [clienteId]),
  ])

  const historial: EntradaHistorial[] = [
    ...ventas.map(v => ({
      tipo: 'venta' as const, clave: `v${v.id}`, id: v.id, numero: v.numero, fecha: v.fecha, monto: v.total_final,
      formaPago: v.forma_pago, productos: v.productos, credito: v.credito, saldoUsado: v.saldo_usado,
    })),
    ...presupuestos.map(p => ({ tipo: 'presupuesto' as const, clave: `p${p.id}`, id: p.id, numero: p.numero, fecha: p.creado_en, monto: p.total_final, detalle: p.estado })),
    ...ots.map(o => ({ tipo: 'ot' as const, clave: `o${o.id}`, id: o.id, numero: o.numero, fecha: o.creado_en, monto: o.total_final, detalle: `${o.producto_nombre ?? ''}${o.estado ? ` · ${o.estado}` : ''}` })),
    ...devoluciones.map(d => ({ tipo: 'devolucion' as const, clave: `d${d.id}`, id: d.id, numero: d.numero, fecha: d.fecha, monto: d.total_devuelto, detalle: d.motivo })),
    ...mensajes.map(m => ({ tipo: 'mensaje' as const, clave: `m${m.id}`, id: m.id, numero: null, fecha: m.fecha, monto: null, detalle: m.resumen })),
  ].sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))

  // Compras: ventas y OT entregadas (con fecha), menos lo devuelto.
  const compras = [
    ...ventas.map(v => ({ fecha: v.fecha as string, monto: v.total_final as number })),
    ...ots.filter(o => o.estado === 'entregado').map(o => ({ fecha: o.creado_en as string, monto: o.total_final as number })),
  ].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
  const devuelto = devoluciones.reduce((s, d) => s + (d.total_devuelto ?? 0), 0)
  const anio = String(new Date().getFullYear())
  const devueltoAnio = devoluciones.filter(d => String(d.fecha).startsWith(anio)).reduce((s, d) => s + (d.total_devuelto ?? 0), 0)
  const bruto = compras.reduce((s, c) => s + (c.monto ?? 0), 0)
  const comprado = Math.max(0, bruto - devuelto)
  const compradoEsteAnio = Math.max(0, compras.filter(c => c.fecha.startsWith(anio)).reduce((s, c) => s + (c.monto ?? 0), 0) - devueltoAnio)
  let frecuenciaDias: number | null = null
  if (compras.length >= 2) {
    const dias = (new Date(compras[compras.length - 1].fecha).getTime() - new Date(compras[0].fecha).getTime()) / 86400000
    frecuenciaDias = Math.max(1, Math.round(dias / (compras.length - 1)))
  }
  return {
    resumen: {
      comprado, compradoEsteAnio, compras: compras.length,
      ultimaCompra: compras.length ? compras[compras.length - 1].fecha : null,
      ticketPromedio: compras.length ? Math.round(comprado / compras.length) : 0,
      frecuenciaDias,
    },
    historial,
  }
}

/** "hoy", "ayer", "hace 3 días", "hace 2 meses". */
export function haceCuanto(iso: string, hoy = new Date()): string {
  const d = new Date(iso)
  const dias = Math.round((Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000)
  if (dias <= 0) return 'hoy'
  if (dias === 1) return 'ayer'
  if (dias < 30) return `hace ${dias} días`
  const meses = Math.round(dias / 30)
  if (meses < 12) return `hace ${meses} ${meses === 1 ? 'mes' : 'meses'}`
  const anios = Math.round(dias / 365)
  return `hace ${anios} ${anios === 1 ? 'año' : 'años'}`
}
