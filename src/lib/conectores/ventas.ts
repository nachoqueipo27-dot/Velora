import { getDb } from '../../db'
import { conCaja, proximoNumero } from '../numeracion'
import { descontarDeLotes } from '../lotes'
import { ejecutarScript, entero, enteroONull, fechaSql, sqlMovimientoDeCobro, sqlMovimientoDeGasto, sqlMovimientoDeReintegro, textoSql } from '../finanzas/sql'
import { sqlMovimientoStock } from '../../sync/stock'
import { sincronizarPronto } from '../../sync/motor'
import { anotar } from './datos'
import { NOMBRE_CONECTOR, type Conector, type OrdenOnline, type TipoConector } from './tipos'

// Conectores (42): cada orden PAGADA de Tiendanube o Mercado Libre se convierte en una venta de
// Velora en la caja de la PC que procesa, con medio de pago "Tiendanube" o "Mercado Libre" y canal
// online (separada del local en los reportes):
//  - descuenta el stock del local (un pack de 3 descuenta 3; un combo, sus componentes; una
//    publicación Full no: ese stock lo tiene Mercado Libre);
//  - la comisión que informa la plataforma va a Finanzas con el cobro (como la de Mercado Pago) y el
//    envío a cargo del vendedor, como gasto de esa venta;
//  - el cliente, si viene (se busca por documento o por nombre y se crea si no está).
// Idempotente: ventas_online tiene UNIQUE (conector, externo) y viaja a todas las PCs: la misma orden
// genera una sola venta aunque llegue dos veces o cambie la PC que procesa.
// Una orden cancelada o devuelta después de registrada genera la devolución y repone el stock.

type Base = Awaited<ReturnType<typeof getDb>>

export type ResultadoOrden = 'registrada' | 'ya_estaba' | 'pendiente' | 'devuelta' | 'cancelada_sin_venta' | 'sin_cambios'

const cuentaSql = (tipo: TipoConector) => `(SELECT cuenta_id FROM medios_pago WHERE forma_pago = '${tipo}')`
const fmt = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 })
const cantidad = (n: number) => { if (!Number.isFinite(n) || n <= 0) throw new Error('Cantidad inválida.'); return String(n) }

/** El medio de pago del conector (y su cuenta en Finanzas), si todavía no existe. */
async function asegurarMedio(db: Base, tipo: TipoConector) {
  const [m] = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM medios_pago WHERE forma_pago = ?', [tipo])
  if (m?.n) return
  const ahora = new Date().toISOString()
  // Mercado Libre cobra con Mercado Pago (la cuenta que ya existe); Tiendanube tiene su propia cuenta.
  let cuenta: number | null = null
  if (tipo === 'mercadolibre') cuenta = (await db.select<{ id: number }[]>(`SELECT id FROM cuentas WHERE tipo = 'mercadopago' ORDER BY activa DESC, orden, id LIMIT 1`))[0]?.id ?? null
  if (cuenta === null) {
    const nombre = NOMBRE_CONECTOR[tipo]
    const [ya] = await db.select<{ id: number }[]>('SELECT id FROM cuentas WHERE nombre = ? LIMIT 1', [nombre])
    if (ya) cuenta = ya.id
    else {
      await db.execute(`INSERT INTO cuentas (nombre, tipo, saldo_inicial, activa, orden, creado_en) VALUES (?, 'otra', 0, 1, (SELECT COALESCE(MAX(orden), 0) + 1 FROM cuentas), ?)`, [nombre, ahora])
      cuenta = (await db.select<{ id: number }[]>('SELECT id FROM cuentas WHERE nombre = ? ORDER BY id DESC LIMIT 1', [nombre]))[0]?.id ?? null
    }
  }
  // Sin comisión configurada: la real la informa Mercado Libre en cada venta (Tiendanube no la informa:
  // se puede cargar en Finanzas → Medios de pago).
  await db.execute(`INSERT OR IGNORE INTO medios_pago (forma_pago, cuenta_id, comision_pct, comision_fija, iva_sobre_comision) VALUES (?, ?, 0, 0, 0)`, [tipo, cuenta])
}

/** El cliente de la orden: por documento, si no por nombre exacto; si no está, se crea. */
async function clienteDe(db: Base, o: OrdenOnline, tipo: TipoConector): Promise<number | null> {
  const c = o.cliente
  if (!c?.nombre?.trim()) return null
  const doc = c.documento?.replace(/\D/g, '') || null
  if (doc) {
    const [r] = await db.select<{ id: number }[]>(`SELECT id FROM clientes WHERE replace(replace(replace(COALESCE(documento, ''), '.', ''), '-', ''), ' ', '') = ? LIMIT 1`, [doc])
    if (r) return r.id
  }
  const [r] = await db.select<{ id: number }[]>('SELECT id FROM clientes WHERE lower(trim(nombre)) = lower(trim(?)) LIMIT 1', [c.nombre])
  if (r) return r.id
  const ahora = new Date().toISOString()
  await db.execute(`INSERT INTO clientes (nombre, telefono, email, documento, categoria, notas, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'General', ?, ?, ?)`,
    [c.nombre.trim().slice(0, 120), c.telefono, c.email, doc, `Cliente de ${NOMBRE_CONECTOR[tipo]}`, ahora, ahora])
  return (await db.select<{ id: number }[]>('SELECT id FROM clientes WHERE creado_en = ? ORDER BY id DESC LIMIT 1', [ahora]))[0]?.id ?? null
}

interface ItemVenta { productoId: number; tipoItem: string; nombre: string; cantidad: number; precioUnitario: number; subtotal: number; full: boolean; vinculado: boolean }

/** Los ítems de la orden con su producto de Velora (lo no vinculado va como "Producto X", sin stock). */
async function itemsDe(db: Base, tipo: TipoConector, o: OrdenOnline): Promise<ItemVenta[]> {
  const res: ItemVenta[] = []
  for (const it of o.items) {
    const [v] = await db.select<{ producto_id: number | null; unidades: number; es_full: number; tipo: string | null; nombre: string | null }[]>(
      `SELECT v.producto_id, v.unidades, v.es_full, p.tipo, p.nombre FROM vinculos_online v LEFT JOIN productos p ON p.id = v.producto_id
        WHERE v.conector = ? AND v.externo = ? AND v.variante = ? AND v.estado = 'vinculado'`, [tipo, it.externo, it.variante])
    const subtotal = Math.round(it.precioUnitario * it.cantidad)
    if (v?.producto_id && v.tipo) {
      const u = v.unidades > 0 ? v.unidades : 1
      res.push({ productoId: v.producto_id, tipoItem: v.tipo, nombre: v.nombre ?? it.nombre, cantidad: it.cantidad * u, precioUnitario: Math.round(it.precioUnitario / u), subtotal, full: v.es_full === 1, vinculado: true })
    } else {
      res.push({ productoId: 0, tipoItem: 'libre', nombre: it.nombre, cantidad: it.cantidad, precioUnitario: it.precioUnitario, subtotal, full: false, vinculado: false })
    }
  }
  return res
}

/** Las salidas de stock de un ítem (un combo descuenta sus componentes). */
async function salidas(db: Base, it: ItemVenta): Promise<{ id: number; cantidad: number }[]> {
  if (!it.vinculado || it.full || ['servicio', 'paquete', 'libre'].includes(it.tipoItem)) return []
  if (it.tipoItem === 'conjunto') {
    return (await db.select<{ componente_id: number; cantidad: number }[]>('SELECT componente_id, cantidad FROM conjunto_componentes WHERE conjunto_id = ?', [it.productoId]))
      .map(c => ({ id: c.componente_id, cantidad: c.cantidad * it.cantidad }))
  }
  return [{ id: it.productoId, cantidad: it.cantidad }]
}

/** Registra una orden que llegó (o su cancelación). */
export async function registrarOrden(c: Conector, o: OrdenOnline): Promise<ResultadoOrden> {
  const db = await getDb()
  const [ya] = await db.select<{ id: number; estado: string; venta_pos_id: number | null }[]>('SELECT id, estado, venta_pos_id FROM ventas_online WHERE conector = ? AND externo = ?', [c.tipo, o.externo])
  if (o.estado === 'pendiente') return 'pendiente'
  if (o.estado === 'pagada') {
    if (ya) return 'ya_estaba'
    await crearVenta(db, c, o)
    return 'registrada'
  }
  // Cancelada o devuelta.
  if (ya?.estado === 'registrada' && ya.venta_pos_id) { await devolver(db, c, o, ya.id, ya.venta_pos_id); return 'devuelta' }
  if (ya) return 'sin_cambios'
  const ahora = new Date().toISOString()
  await db.execute(`INSERT OR IGNORE INTO ventas_online (conector, externo, numero_externo, estado, cliente_nombre, total, fecha, vista, creado_en, actualizado_en)
    VALUES (?, ?, ?, 'sin_venta', ?, ?, ?, 1, ?, ?)`, [c.tipo, o.externo, o.numero, o.cliente?.nombre ?? null, o.total, o.fecha, ahora, ahora])
  return 'cancelada_sin_venta'
}

async function crearVenta(db: Base, c: Conector, o: OrdenOnline) {
  await asegurarMedio(db, c.tipo)
  const items = await itemsDe(db, c.tipo, o)
  if (!items.length) throw new Error(`La orden ${o.numero} no trae productos.`)
  const clienteId = await clienteDe(db, o, c.tipo)
  const ahora = new Date().toISOString()
  const nombre = NOMBRE_CONECTOR[c.tipo]
  const numero = await proximoNumero(db, 'ventas_pos')
  const etiqueta = `Venta ${nombre} #${o.numero}`
  const subtotal = items.reduce((t, i) => t + i.subtotal, 0)
  const total = o.total > 0 ? Math.min(o.total, subtotal) : subtotal
  const idVenta = `(SELECT MAX(id) FROM ventas_pos WHERE numero = ${entero(numero, 'número')} AND canal = ${textoSql(c.tipo)})`

  // Productos por lote: sale del que vence primero (como en el punto de venta).
  const movs: string[] = []
  for (const it of items) {
    for (const s of await salidas(db, it)) {
      const lote = await descontarDeLotes(db, s.id, s.cantidad)
      movs.push(...sqlMovimientoStock({ productoId: entero(s.id, 'producto'), tipo: 'salida', cantidad: s.cantidad, motivo: etiqueta, lote: textoSql(lote), ahora }, { resta: s.cantidad }))
    }
  }

  const script: string[] = [
    // Primero la orden: si ya estaba (dos procesos a la vez), el UNIQUE corta todo el script.
    `INSERT INTO ventas_online (conector, externo, numero_externo, estado, cliente_id, cliente_nombre, total, comision, envio, facturar, fecha, creado_en, actualizado_en)
     VALUES (${textoSql(c.tipo)}, ${textoSql(o.externo)}, ${textoSql(o.numero)}, 'registrada', ${enteroONull(clienteId, 'cliente')}, ${textoSql(o.cliente?.nombre ?? null)},
             ${entero(total, 'total')}, ${entero(o.comision ?? 0, 'comisión')}, ${entero(o.envio, 'envío')}, NULL, ${textoSql(o.fecha)}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`,
    `INSERT INTO ventas_pos (numero, empleado_id, empleado_nombre, subtotal, descuento, total_final, forma_pago, fecha, creado_en, cliente_id, canal, caja)
     VALUES (${entero(numero, 'número')}, NULL, ${textoSql(nombre)}, ${entero(subtotal, 'subtotal')}, ${entero(subtotal - total, 'descuento')}, ${entero(total, 'total')},
             ${textoSql(c.tipo)}, ${fechaSql(ahora)}, ${fechaSql(ahora)}, ${enteroONull(clienteId, 'cliente')}, ${textoSql(c.tipo)},
             CASE WHEN (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1) = 'local' THEN NULL ELSE (SELECT nro_caja FROM _sync_estado WHERE id = 1) END);`,
    ...items.map(it => `INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, descuento_item, subtotal, tipo_descuento_item)
       VALUES (${idVenta}, ${entero(it.productoId, 'producto')}, ${textoSql(it.tipoItem)}, ${textoSql(it.nombre)}, ${cantidad(it.cantidad)}, ${entero(it.precioUnitario, 'precio')}, 0,
               ${entero(it.subtotal, 'subtotal')}, 'porcentaje');`),
    ...movs,
    `UPDATE ventas_online SET venta_pos_id = ${idVenta} WHERE conector = ${textoSql(c.tipo)} AND externo = ${textoSql(o.externo)};`,
  ]
  if (total > 0) {
    script.push(
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, venta_pos_id, empleado_id, creado_en)
       VALUES (${fechaSql(ahora)}, ${entero(total, 'total')}, ${textoSql(c.tipo)}, ${textoSql(etiqueta)}, ${idVenta}, NULL, ${fechaSql(ahora)});`,
      sqlMovimientoDeCobro('last_insert_rowid()', ahora))
    // La comisión real que informa la plataforma reemplaza la del medio de pago.
    if (o.comision != null) script.push(`UPDATE movimientos_fin SET comision = ${entero(o.comision, 'comisión')} WHERE id = last_insert_rowid();`)
  }
  if (o.envio > 0) {
    script.push(
      `INSERT INTO gastos_operativos (fecha, monto, categoria, descripcion, empleado_id, cuenta_id, creado_en)
       VALUES (${fechaSql(ahora)}, ${entero(o.envio, 'envío')}, 'Envíos online', ${textoSql(`Envío · ${etiqueta}`)}, NULL, ${cuentaSql(c.tipo)}, ${fechaSql(ahora)});`,
      sqlMovimientoDeGasto('last_insert_rowid()', ahora))
  }
  await ejecutarScript(db, script)

  const [v] = await db.select<{ id: number }[]>(`SELECT venta_pos_id AS id FROM ventas_online WHERE conector = ? AND externo = ?`, [c.tipo, o.externo])
  const resumen = items.map(i => `${i.nombre} ×${fmt(i.cantidad)}`).join(', ')
  const sinVincular = items.filter(i => !i.vinculado).length
  const conStock = items.some(i => i.vinculado && !i.full)
  await anotar(c.tipo, 'venta', `Venta ${c.tipo === 'mercadolibre' ? 'en Mercado Libre' : 'online'} #${o.numero}: ${resumen}.${conStock ? ' Se descontó del local.' : ''}${items.some(i => i.full) ? ' Full: el stock lo maneja Mercado Libre.' : ''}${sinVincular ? ` ${sinVincular} sin vincular: no descontó stock.` : ''}`, db)
  sincronizarPronto()
  await facturarSiCorresponde(db, c, o, v?.id ?? null, clienteId)
}

/** Facturación de ARCA según Configuración → Facturación → Ventas online (facturar / no / preguntar). */
async function facturarSiCorresponde(db: Base, c: Conector, o: OrdenOnline, ventaId: number | null, clienteId: number | null) {
  if (!ventaId) return
  let decision: 'si' | 'no' | 'preguntar' = 'no'
  try {
    const { leerConexion, leerFacturacion, factura } = await import('../arca/config')
    const [con, fac] = await Promise.all([leerConexion(), leerFacturacion()])
    if (factura(con, fac)) {
      const online = fac.online ?? 'preguntar'
      if (online === 'preguntar') decision = 'preguntar'
      else if (online === 'factura') { await emitirFactura(ventaId, clienteId); decision = 'si' }
    }
  } catch (e) {
    console.error('conectores: facturar la venta online', e)
    await anotar(c.tipo, 'error', `Venta #${o.numero}: no se pudo facturar (${e instanceof Error ? e.message : String(e)}). Se puede facturar después.`, db)
    decision = 'preguntar'
  }
  await db.execute('UPDATE ventas_online SET facturar = ? WHERE conector = ? AND externo = ?', [decision, c.tipo, o.externo])
}

/** Factura de ARCA de una venta online: la letra según el cliente (consumidor final si no tiene datos). */
async function emitirFactura(ventaId: number, clienteId: number | null) {
  const { leerFacturacion, leerFiscal, tipoPorDefecto } = await import('../arca/config')
  const { facturarVenta, receptorDeCliente, letraParaReceptor } = await import('../arca/facturar')
  const { RECEPTOR_CF } = await import('../arca/emitir')
  const { TIPOS_CBTE } = await import('../arca/tipos')
  const [fiscal, fac] = await Promise.all([leerFiscal(), leerFacturacion()])
  const receptor = (await receptorDeCliente(clienteId)) ?? RECEPTOR_CF
  const letra = letraParaReceptor(fiscal.condicion, receptor.condicionIva)
  const tipo = TIPOS_CBTE.find(t => t.familia === 'factura' && t.letra === letra)?.codigo ?? tipoPorDefecto(fiscal, fac)
  await facturarVenta(ventaId, tipo, receptor)
}

export interface VentaOnlineResumen { id: number; conector: TipoConector; numero: string; total: number; fecha: string; ventaPosId: number | null; cliente: string | null }

const mapResumen = (r: any): VentaOnlineResumen => ({ id: r.id, conector: r.conector, numero: r.numero_externo ?? r.externo, total: r.total, fecha: r.creado_en, ventaPosId: r.venta_pos_id ?? null, cliente: r.cliente_nombre ?? null })

/** Ventas online que esperan la decisión de facturar ("Preguntar" en Configuración → Facturación). */
export async function ventasPorFacturar(): Promise<VentaOnlineResumen[]> {
  const db = await getDb()
  return (await db.select<any[]>(`SELECT * FROM ventas_online WHERE facturar = 'preguntar' AND estado = 'registrada' ORDER BY id`)).map(mapResumen)
}

/** Facturar (o no) una venta online pendiente. */
export async function resolverFactura(id: number, facturar: boolean): Promise<void> {
  const db = await getDb()
  const [v] = await db.select<{ venta_pos_id: number | null; cliente_id: number | null }[]>('SELECT venta_pos_id, cliente_id FROM ventas_online WHERE id = ?', [id])
  if (!v?.venta_pos_id) throw new Error('No se encontró la venta.')
  if (facturar) await emitirFactura(v.venta_pos_id, v.cliente_id)
  await db.execute('UPDATE ventas_online SET facturar = ?, actualizado_en = ? WHERE id = ?', [facturar ? 'si' : 'no', new Date().toISOString(), id])
}

/** Ventas online que todavía no se vieron (Inicio: "N ventas online nuevas"). */
export async function ventasNuevas(): Promise<number> {
  const db = await getDb()
  return (await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ventas_online WHERE vista = 0 AND estado = 'registrada'`))[0]?.n ?? 0
}

export async function marcarVistas(conector?: TipoConector): Promise<void> {
  const db = await getDb()
  await db.execute(`UPDATE ventas_online SET vista = 1 WHERE vista = 0${conector ? ' AND conector = ?' : ''}`, conector ? [conector] : [])
}

/** Orden cancelada o devuelta: devolución de toda la venta, el stock vuelve y sale el reintegro. */
async function devolver(db: Base, c: Conector, o: OrdenOnline, ventaOnlineId: number, ventaId: number) {
  const nombre = NOMBRE_CONECTOR[c.tipo]
  const ahora = new Date().toISOString()
  const [v] = await db.select<{ total_final: number; cliente_id: number | null }[]>('SELECT total_final, cliente_id FROM ventas_pos WHERE id = ?', [ventaId])
  const items = await db.select<{ producto_id: number; tipo_item: string; nombre: string; cantidad: number; precio_unitario: number; subtotal: number }[]>(
    'SELECT producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal FROM items_venta_pos WHERE venta_id = ?', [ventaId])
  // Lo que salió del stock por esta venta (no lo de Full ni lo no vinculado): vuelve igual.
  const salieron = await db.select<{ producto_id: number; cantidad: number }[]>(
    `SELECT producto_id, SUM(cantidad) AS cantidad FROM movimientos_stock WHERE motivo = ? AND tipo = 'salida' GROUP BY producto_id`, [`Venta ${nombre} #${o.numero}`])
  const numero = await proximoNumero(db, 'devoluciones')
  const etiqueta = `Devolución ${conCaja(numero, 3)} · ${nombre} #${o.numero}`
  const idDev = `(SELECT MAX(id) FROM devoluciones WHERE numero = ${entero(numero, 'número')} AND venta_pos_id = ${entero(ventaId, 'venta')})`
  const total = v?.total_final ?? 0
  const motivo = o.estado === 'devuelta' ? `Orden devuelta en ${nombre}` : `Orden cancelada en ${nombre}`
  const script: string[] = [
    `INSERT INTO devoluciones (numero, tipo, venta_pos_id, cliente_id, cliente_nombre, motivo, observacion, total_devuelto, procesado_por, fecha, creado_en, resolucion, forma_devolucion)
     VALUES (${entero(numero, 'número')}, 'pos', ${entero(ventaId, 'venta')}, ${enteroONull(v?.cliente_id ?? null, 'cliente')}, ${textoSql(o.cliente?.nombre ?? null)},
             ${textoSql(motivo)}, ${textoSql(`Orden #${o.numero}`)}, ${entero(total, 'total')}, ${textoSql(nombre)}, ${fechaSql(ahora)}, ${fechaSql(ahora)}, 'dinero', ${textoSql(c.tipo)});`,
    ...items.map(it => `INSERT INTO items_devolucion (devolucion_id, producto_id, nombre, cantidad_original, cantidad_devuelta, precio_unitario, subtotal_devuelto, vuelve_stock, motivo_sin_stock)
       VALUES (${idDev}, ${entero(it.producto_id, 'producto')}, ${textoSql(it.nombre)}, ${cantidad(it.cantidad)}, ${cantidad(it.cantidad)}, ${entero(it.precio_unitario, 'precio')},
               ${entero(it.subtotal, 'subtotal')}, ${it.producto_id > 0 ? 1 : 0}, ${it.producto_id > 0 ? 'NULL' : textoSql('Sin vincular')});`),
    ...salieron.flatMap(s => sqlMovimientoStock({ productoId: entero(s.producto_id, 'producto'), tipo: 'entrada', cantidad: s.cantidad, motivo: etiqueta, referenciaId: idDev, ahora }, { suma: s.cantidad })),
  ]
  if (total > 0) {
    script.push(
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, devolucion_id, empleado_id, creado_en)
       VALUES (${fechaSql(ahora)}, ${-entero(total, 'total')}, ${textoSql(c.tipo)}, ${textoSql(etiqueta)}, ${idDev}, NULL, ${fechaSql(ahora)});`,
      sqlMovimientoDeReintegro('last_insert_rowid()', ahora))
  }
  script.push(`UPDATE ventas_online SET estado = ${textoSql(o.estado)}, devolucion_id = ${idDev}, actualizado_en = ${fechaSql(ahora)} WHERE id = ${entero(ventaOnlineId, 'orden')};`)
  await ejecutarScript(db, script)
  await anotar(c.tipo, 'info', `${motivo} #${o.numero}: se hizo la devolución y ${salieron.length ? 'el stock volvió al local' : 'no había stock que reponer'}.`, db)
  sincronizarPronto()
  // Si la venta estaba facturada, la nota de crédito.
  try {
    const [d] = await db.select<{ id: number }[]>(`SELECT devolucion_id AS id FROM ventas_online WHERE id = ?`, [ventaOnlineId])
    if (d?.id) {
      const { notaDeCreditoDeDevolucion } = await import('../arca/facturar')
      await notaDeCreditoDeDevolucion(ventaId, d.id, total)
    }
  } catch (e) { console.error('conectores: nota de crédito', e) }
}
