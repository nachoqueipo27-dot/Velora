import { create } from 'zustand'
import { sqlFidelidadDeDevolucion } from '../lib/fidelidad/cobro'
import { despuesDeVenta } from '../lib/fidelidad/procesos'
import { getDb } from '../db'
import { useSessionStore } from './sessionStore'
import { useInventarioStore } from './inventarioStore'
import { exigirEditar } from '../lib/permisos'
import { useCajaStore } from './cajaStore'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlMovimientoDeReintegro, textoSql } from '../lib/finanzas/sql'
import { sqlMovimientoSaldo } from '../lib/saldoClientes'
import { sqlCambioPendiente } from '../lib/cambiosPendientes'
import { etiquetaDeOtraCaja, leerInfoCajas } from '../lib/miCaja'
import { sqlInsertarMovimiento, sqlMovimientoStock } from '../sync/stock'
import { paramsVentaPorNumero, proximoNumero, SQL_VENTA_POR_NUMERO } from '../lib/numeracion'
import type {
  Devolucion, ItemDevolucion, OrigenDevolucion, NuevaDevolucion,
} from '../types/devoluciones'

const usuarioActual = () => useSessionStore.getState().usuario?.nombre ?? 'Administrador'

const mapItem = (r: any): ItemDevolucion => ({
  id: r.id, devolucionId: r.devolucion_id, productoId: r.producto_id, nombre: r.nombre,
  cantidadOriginal: r.cantidad_original, cantidadDevuelta: r.cantidad_devuelta,
  precioUnitario: r.precio_unitario, subtotalDevuelto: r.subtotal_devuelto,
  vuelveStock: r.vuelve_stock !== 0, motivoSinStock: r.motivo_sin_stock ?? null,
})

const mapDevolucion = (r: any, items: ItemDevolucion[]): Devolucion => ({
  id: r.id, numero: r.numero, tipo: r.tipo, otId: r.ot_id ?? null, ventaPosId: r.venta_pos_id ?? null,
  clienteId: r.cliente_id ?? null, clienteNombre: r.cliente_nombre ?? null, motivo: r.motivo,
  observacion: r.observacion ?? null, totalDevuelto: r.total_devuelto ?? 0, procesadoPor: r.procesado_por,
  fecha: r.fecha, resolucion: r.resolucion ?? null, formaDevolucion: r.forma_devolucion ?? null,
  fueraPlazoDias: r.fuera_plazo_dias ?? null, autorizadoPor: r.autorizado_por ?? null, items,
})

/** Cantidad (puede tener decimales: kg, metros) como literal SQL validado. */
const cantidadSql = (n: number) => {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error('Cantidad inválida.')
  return String(n)
}

export const numeroDevolucion = (n: number) => `#${String(n).padStart(3, '0')}`

interface DevolucionesStore {
  devoluciones: Devolucion[]
  devolucionActiva: Devolucion | null

  cargarDevoluciones: () => Promise<void>
  buscarOT: (numeroOT: number) => Promise<OrigenDevolucion | null>
  buscarVentaPOS: (numeroVenta: number) => Promise<OrigenDevolucion | null>
  /** Lanza Error con un mensaje para mostrar si no se puede. */
  crearDevolucion: (data: NuevaDevolucion) => Promise<Devolucion>
  cargarItemsDevolucion: (devolucionId: number) => Promise<ItemDevolucion[]>
  seleccionar: (d: Devolucion | null) => void
}

export const useDevolucionesStore = create<DevolucionesStore>((set, get) => ({
  devoluciones: [],
  devolucionActiva: null,

  cargarDevoluciones: async () => {
    const db = await getDb()
    const rows = await db.select<any[]>('SELECT * FROM devoluciones ORDER BY numero DESC')
    const itemRows = await db.select<any[]>('SELECT * FROM items_devolucion')
    const porDev = new Map<number, ItemDevolucion[]>()
    itemRows.forEach(r => {
      const arr = porDev.get(r.devolucion_id) ?? []
      arr.push(mapItem(r))
      porDev.set(r.devolucion_id, arr)
    })
    set({ devoluciones: rows.map(r => mapDevolucion(r, porDev.get(r.id) ?? [])) })
  },

  buscarOT: async (numeroOT) => {
    const db = await getDb()
    const rows = await db.select<any[]>(
      `SELECT o.*, c.nombre as cliente_nombre
       FROM ordenes_trabajo o LEFT JOIN clientes c ON o.cliente_id = c.id
       WHERE o.numero = ?`, [numeroOT]
    )
    if (rows.length === 0) return null
    const o = rows[0]
    const cobro = await db.select<{ forma_pago: string }[]>(
      'SELECT forma_pago FROM cobros_caja WHERE ot_id = ? AND monto > 0 ORDER BY id DESC LIMIT 1', [o.id])
    return {
      tipo: 'ot',
      otId: o.id,
      ventaPosId: null,
      clienteId: o.cliente_id ?? null,
      clienteNombre: o.cliente_nombre ?? null,
      numeroOrigen: o.numero,
      fecha: o.creado_en,
      totalOriginal: o.total_final,
      formaPago: cobro[0]?.forma_pago ?? null,
      items: [{
        itemId: o.id,
        productoId: o.producto_id,
        nombre: o.producto_nombre,
        cantidadOriginal: 1,
        precioUnitario: o.precio,
      }],
    }
  },

  buscarVentaPOS: async (numeroVenta) => {
    const db = await getDb()
    const rows = await db.select<any[]>(
      `SELECT v.*, c.nombre AS cliente FROM ventas_pos v LEFT JOIN clientes c ON c.id = v.cliente_id WHERE ${SQL_VENTA_POR_NUMERO}`, paramsVentaPorNumero(numeroVenta))
    if (rows.length === 0) return null
    const v = rows[0]
    const itemRows = await db.select<any[]>('SELECT * FROM items_venta_pos WHERE venta_id = ?', [v.id])
    // Se devuelve lo que se pagó: el subtotal del ítem (ya con su descuento y su promo) con el
    // descuento general de la venta prorrateado (incluye cupón y promo por medio de pago).
    const factor = v.subtotal > 0 ? Math.min(1, v.total_final / v.subtotal) : 1
    // Multi-local: se busca en todas las cajas. Lo que vuelve entra al stock de este local y el
    // reintegro sale de esta caja (las filas nuevas son de esta PC).
    const otraCaja = etiquetaDeOtraCaja(await leerInfoCajas(), { dispositivoUid: v.dispositivo_uid ?? null, localId: v.local_id ?? null, caja: v.caja ?? null })
    return {
      otraCaja,
      localId: v.local_id && v.local_id !== 'local' ? v.local_id : null,
      tipo: 'pos',
      otId: null,
      ventaPosId: v.id,
      clienteId: v.cliente_id ?? null,
      clienteNombre: v.cliente ?? null,
      numeroOrigen: v.numero,
      fecha: v.fecha,
      totalOriginal: v.total_final,
      formaPago: v.forma_pago ?? null,
      items: itemRows.map(r => ({
        itemId: r.id,
        productoId: r.producto_id,
        nombre: r.nombre,
        cantidadOriginal: r.cantidad,
        precioUnitario: r.cantidad > 0 ? Math.round((r.subtotal * factor) / r.cantidad) : r.precio_unitario,
        pagadoTotal: Math.round(r.subtotal * factor),
        precioLista: r.precio_unitario,
      })),
    }
  },

  crearDevolucion: async (data) => {
    exigirEditar('devoluciones')
    // El reintegro en dinero sale de la caja: necesita poder editar la caja del día.
    if (data.resolucion === 'dinero') exigirEditar('caja-diaria')
    if (data.resolucion === 'saldo' && !data.clienteId) throw new Error('Elegí el cliente: el saldo a favor queda en su cuenta.')
    const db = await getDb()
    const now = new Date().toISOString()
    const usuario = useSessionStore.getState().usuario
    const items = data.items.filter(it => it.cantidadDevuelta > 0)
    if (items.length === 0) throw new Error('Marcá lo que devuelve.')
    try {
      const numero = await proximoNumero(db, 'devoluciones') // secuencia de esta caja
      const totalDevuelto = items.reduce((s, it) => s + it.subtotalDevuelto, 0)
      const etiqueta = `Devolución ${numeroDevolucion(numero)}`
      const forma = data.resolucion === 'dinero' ? (data.formaDevolucion ?? 'efectivo') : null
      const idDev = `(SELECT MAX(id) FROM devoluciones WHERE numero = ${entero(numero, 'número')})`

      // La devolución, sus ítems, el stock que vuelve y la plata (reintegro, saldo a favor o el
      // cambio pendiente) van en una sola transacción: si algo falla, no queda nada a medias.
      const script = [
        `INSERT INTO devoluciones
         (numero, tipo, ot_id, venta_pos_id, cliente_id, cliente_nombre, motivo, observacion, total_devuelto, procesado_por, fecha, creado_en,
          resolucion, forma_devolucion, fuera_plazo_dias, autorizado_por)
         VALUES (${numero}, ${textoSql(data.tipo)}, ${enteroONull(data.otId, 'OT')}, ${enteroONull(data.ventaPosId, 'venta')},
                 ${enteroONull(data.clienteId, 'cliente')}, ${textoSql(data.clienteNombre)}, ${textoSql(data.motivo)}, ${textoSql(data.observacion)},
                 ${entero(totalDevuelto, 'total')}, ${textoSql(usuarioActual())}, ${fechaSql(now)}, ${fechaSql(now)},
                 ${textoSql(data.resolucion)}, ${textoSql(forma)}, ${enteroONull(data.fueraPlazoDias, 'días')},
                 ${textoSql(data.fueraPlazoDias != null ? (data.autorizadoPor ?? usuarioActual()) : null)});`,
        ...items.map(it =>
          `INSERT INTO items_devolucion
           (devolucion_id, producto_id, nombre, cantidad_original, cantidad_devuelta, precio_unitario, subtotal_devuelto, vuelve_stock, motivo_sin_stock)
           VALUES (${idDev}, ${entero(it.productoId, 'producto')}, ${textoSql(it.nombre)}, ${cantidadSql(it.cantidadOriginal)}, ${cantidadSql(it.cantidadDevuelta)},
                   ${entero(it.precioUnitario, 'precio')}, ${entero(it.subtotalDevuelto, 'subtotal')}, ${it.vuelveStock ? 1 : 0},
                   ${textoSql(it.vuelveStock ? null : it.motivoSinStock)});`),
      ]
      // Reingreso de stock de lo que vuelve (no "Producto X", producto_id 0: no está en el
      // inventario; ni lo destildado: dañado, abierto o vencido). Productos por lote: vuelve al
      // lote más reciente (como devolverALote), y el movimiento lleva su código.
      for (const it of items) {
        if (it.productoId === 0 || !it.vuelveStock) continue
        const pid = entero(it.productoId, 'producto')
        const cant = cantidadSql(it.cantidadDevuelta)
        // 61: un plato que no controla stock no suma (solo queda el movimiento).
        const [prod] = await db.select<{ controla_stock: number | null }[]>('SELECT controla_stock FROM productos WHERE id = ?', [pid])
        if (prod?.controla_stock === 0) {
          script.push(sqlInsertarMovimiento({ productoId: pid, tipo: 'entrada', cantidad: it.cantidadDevuelta, motivo: etiqueta, referenciaId: idDev, ahora: now }, { suma: 0 }))
          continue
        }
        const ultimoLote = `(SELECT id FROM lotes WHERE producto_id = ${pid} ORDER BY id DESC LIMIT 1)`
        script.push(
          ...sqlMovimientoStock({
            productoId: pid, tipo: 'entrada', cantidad: it.cantidadDevuelta, motivo: etiqueta, referenciaId: idDev,
            lote: `(SELECT COALESCE(NULLIF(TRIM(codigo), ''), '#' || id) FROM lotes WHERE id = ${ultimoLote})`, ahora: now,
          }, { suma: it.cantidadDevuelta }),
          `UPDATE lotes SET cantidad_actual = cantidad_actual + ${cant} WHERE id = ${ultimoLote};`)
      }
      if (data.resolucion === 'dinero' && totalDevuelto > 0) {
        // Reintegro: cobro negativo en la caja del día + egreso en Finanzas (cuenta del medio).
        script.push(
          `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, devolucion_id, empleado_id, creado_en)
           VALUES (${fechaSql(now)}, ${-totalDevuelto}, ${textoSql(forma)}, ${textoSql(etiqueta)}, ${idDev}, ${enteroONull(usuario?.id, 'empleado')}, ${fechaSql(now)});`,
          sqlMovimientoDeReintegro('last_insert_rowid()', now))
      }
      if (data.resolucion === 'saldo' && totalDevuelto > 0 && data.clienteId) {
        script.push(sqlMovimientoSaldo({
          clienteId: data.clienteId, monto: totalDevuelto, origen: 'devolucion', origenIdSql: idDev,
          nota: etiqueta, empleadoId: usuario?.id ?? null, fecha: now,
        }))
      }
      if (data.resolucion === 'cambio' && totalDevuelto > 0) {
        // El crédito del cambio queda guardado hasta que se use en una venta (o pase a saldo a favor).
        script.push(sqlCambioPendiente({ devolucionIdSql: idDev, monto: totalDevuelto, clienteId: data.clienteId, fecha: now }))
      }
      // 42c: lo que sumó en fidelidad cada línea devuelta se resta y el premio usado vuelve.
      if (data.tipo === 'pos' && data.ventaPosId) {
        const [v] = await db.select<{ total_final: number }[]>('SELECT total_final FROM ventas_pos WHERE id = ?', [data.ventaPosId])
        // Devolución de toda la venta (anulación): también vuelven los premios de las líneas en $ 0.
        const toda = !!v && totalDevuelto >= v.total_final
        const ids = toda ? (await db.select<{ producto_id: number }[]>('SELECT producto_id FROM items_venta_pos WHERE venta_id = ?', [data.ventaPosId])).map(x => x.producto_id) : items.map(it => it.productoId)
        script.push(...sqlFidelidadDeDevolucion({
          ventaPosId: data.ventaPosId, productoIds: ids.filter(id => id > 0), devolucionIdSql: idDev,
          proporcion: v?.total_final ? totalDevuelto / v.total_final : 1, usuario: usuarioActual(), ahora: now,
        }))
      }
      await ejecutarScript(db, script)
      if (data.tipo === 'pos' && data.clienteId) void despuesDeVenta(data.clienteId)

      const fila = (await db.select<any[]>('SELECT * FROM devoluciones WHERE numero = ? AND dispositivo_uid = (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1) ORDER BY id DESC LIMIT 1', [numero]))[0]
      const devolucionId = Number(fila.id)
      const itemsCreados = (await db.select<any[]>('SELECT * FROM items_devolucion WHERE devolucion_id = ? ORDER BY id', [devolucionId])).map(mapItem)

      const devolucion = mapDevolucion(fila, itemsCreados)
      await get().cargarDevoluciones()
      // Refrescar inventario (stock recuperado) y la caja (reintegro).
      await useInventarioStore.getState().cargarProductos()
      if (data.resolucion === 'dinero') await useCajaStore.getState().cargarCajaHoy()
      return devolucion
    } catch (e) {
      console.error('crearDevolucion', e)
      throw e instanceof Error ? e : new Error('No se pudo registrar la devolución.')
    }
  },

  cargarItemsDevolucion: async (devolucionId) => {
    const db = await getDb()
    const rows = await db.select<any[]>('SELECT * FROM items_devolucion WHERE devolucion_id = ?', [devolucionId])
    return rows.map(mapItem)
  },

  seleccionar: (d) => set({ devolucionActiva: d }),
}))
