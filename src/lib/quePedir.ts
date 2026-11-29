import { getDb } from '../db'
import { HORARIO_POR_DEFECTO, useNegocioStore } from '../store/negocioStore'
import { exigirEditar } from './permisos'

// "Qué pedir" (desde 3.5.0): qué reponer y cuánto, con las ventas de las últimas 8 semanas. Sin internet.
//  - Venta por día: promedio de los días que abre el local (horario de Datos del negocio), con el
//    doble de peso las 2 últimas semanas. Cuenta lo que salió por ventas (también como componente
//    de un conjunto), desde que existe el producto.
//  - Días que quedan: stock ÷ venta por día calendario (la venta por día abierto × días abiertos / 7).
//  - Se recomienda pedir si los días que quedan ≤ demora del proveedor (si no hay, 3) + seguridad.
//  - Cantidad: lo que cubre N días menos el stock, redondeado a la unidad o al pack.

export interface ConfigQuePedir {
  /** Días que tiene que cubrir lo que se pide. */
  diasCubrir: number
  /** Stock de seguridad, en días. */
  seguridad: number
  /** "N productos se quedan sin stock en los próximos días" en Inicio. */
  avisarInicio: boolean
}

export const QUE_PEDIR_POR_DEFECTO: ConfigQuePedir = { diasCubrir: 15, seguridad: 3, avisarInicio: true }
export const DEMORA_POR_DEFECTO = 3
const SEMANAS = 8
const CLAVE = 'que_pedir'

export async function leerConfigQuePedir(): Promise<ConfigQuePedir> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  try { return f[0] ? { ...QUE_PEDIR_POR_DEFECTO, ...JSON.parse(f[0].valor) } : QUE_PEDIR_POR_DEFECTO } catch { return QUE_PEDIR_POR_DEFECTO }
}

export async function guardarConfigQuePedir(c: ConfigQuePedir): Promise<void> {
  exigirEditar('configuracion')
  const limpio: ConfigQuePedir = {
    diasCubrir: Math.min(180, Math.max(1, Math.round(c.diasCubrir) || QUE_PEDIR_POR_DEFECTO.diasCubrir)),
    seguridad: Math.min(60, Math.max(0, Math.round(c.seguridad) || 0)),
    avisarInicio: !!c.avisarInicio,
  }
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE, JSON.stringify(limpio)])
}

export interface Recomendacion {
  productoId: number
  nombre: string
  unidadMedida: string
  stock: number
  /** Venta promedio por día que abre el local. */
  ventaDia: number
  /** Días calendario que alcanza el stock. */
  diasQuedan: number
  demora: number
  /** Si se recomienda pedir (si no, igual se lista para ver el resto). */
  pedir: boolean
  sugerida: number
  /** Unidades del pack (si tiene un código de pack). */
  pack: number | null
  /** Último costo (centavos): última recepción, última orden o el costo del producto. */
  costo: number
  proveedorId: number | null
  proveedorNombre: string | null
}

/** 'YYYY-MM-DD' en la hora local. */
const diaLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Demora promedio de cada proveedor (envío → recepción completa, último año). */
async function demoras(): Promise<Map<number, number>> {
  const db = await getDb()
  const desde = new Date(Date.now() - 365 * 86400000).toISOString()
  const filas = await db.select<{ proveedor_id: number; fecha_envio: string; fecha_recepcion: string }[]>(
    `SELECT proveedor_id, fecha_envio, fecha_recepcion FROM ordenes_compra
     WHERE estado = 'recibida' AND fecha_envio IS NOT NULL AND fecha_recepcion IS NOT NULL AND fecha_recepcion >= ?`, [desde])
  const suma = new Map<number, { t: number; n: number }>()
  for (const f of filas) {
    const d = (Date.parse(f.fecha_recepcion) - Date.parse(f.fecha_envio)) / 86400000
    if (!Number.isFinite(d) || d < 0) continue
    const s = suma.get(f.proveedor_id) ?? { t: 0, n: 0 }
    suma.set(f.proveedor_id, { t: s.t + d, n: s.n + 1 })
  }
  return new Map([...suma].map(([id, s]) => [id, Math.max(0, Math.ceil(s.t / s.n))]))
}

/** Todas las recomendaciones (los que hay que pedir primero, después el resto con ventas). */
export async function calcularQuePedir(config?: ConfigQuePedir): Promise<Recomendacion[]> {
  const c = config ?? await leerConfigQuePedir()
  const db = await getDb()
  const abre = useNegocioStore.getState().datos.horario?.dias?.length ? useNegocioStore.getState().datos.horario.dias : HORARIO_POR_DEFECTO.dias
  const hoy = new Date()
  hoy.setHours(0, 0, 0, 0)
  // Los 56 días antes de hoy (hoy no está completo).
  const dias: { clave: string; peso: number; abre: boolean }[] = []
  for (let i = SEMANAS * 7; i >= 1; i--) {
    const d = new Date(hoy.getTime() - i * 86400000)
    dias.push({ clave: diaLocal(d), peso: i <= 14 ? 2 : 1, abre: abre.includes(d.getDay()) })
  }
  const desdeIso = new Date(hoy.getTime() - SEMANAS * 7 * 86400000).toISOString()
  const hastaIso = hoy.toISOString()

  const salidas = await db.select<{ producto_id: number; fecha: string; cantidad: number }[]>(
    `SELECT producto_id, fecha, cantidad FROM movimientos_stock
     WHERE tipo = 'salida' AND motivo LIKE 'Venta%' AND fecha >= ? AND fecha < ?`, [desdeIso, hastaIso])
  if (!salidas.length) return []
  const porProducto = new Map<number, Map<string, number>>()
  for (const s of salidas) {
    const dia = diaLocal(new Date(s.fecha))
    const m = porProducto.get(s.producto_id) ?? new Map<string, number>()
    m.set(dia, (m.get(dia) ?? 0) + (Number(s.cantidad) || 0))
    porProducto.set(s.producto_id, m)
  }
  const ids = [...porProducto.keys()]
  const lista = ids.join(', ')
  const productos = await db.select<{ id: number; nombre: string; stock: number | null; precio_costo: number | null; unidad_medida: string; creado_en: string; activo: number }[]>(
    `SELECT id, nombre, stock, precio_costo, unidad_medida, creado_en, activo FROM productos WHERE tipo = 'simple' AND id IN (${lista})`)
  const packs = await db.select<{ producto_id: number; u: number }[]>(
    `SELECT producto_id, MIN(unidades_por_pack) AS u FROM productos_codigos WHERE tipo = 'pack' AND unidades_por_pack > 1 AND producto_id IN (${lista}) GROUP BY producto_id`)
  const packDe = new Map(packs.map(p => [p.producto_id, Math.round(p.u)]))
  // Proveedor y costo de la última compra: recepción confirmada u orden de compra (la más nueva).
  const compras = await db.select<{ producto_id: number; proveedor_id: number; nombre: string; costo: number | null; fecha: string }[]>(
    `SELECT * FROM (
       SELECT ir.producto_id, r.proveedor_id, pr.nombre, ir.costo_cobrado AS costo, r.confirmado_en AS fecha
       FROM items_recepcion ir JOIN recepciones r ON r.id = ir.recepcion_id JOIN proveedores pr ON pr.id = r.proveedor_id
       WHERE r.estado = 'confirmada' AND ir.estado = 'ok' AND ir.producto_id IN (${lista})
       UNION ALL
       SELECT io.producto_id, o.proveedor_id, pr.nombre, io.precio_costo AS costo, o.creado_en AS fecha
       FROM items_orden_compra io JOIN ordenes_compra o ON o.id = io.orden_id JOIN proveedores pr ON pr.id = o.proveedor_id
       WHERE io.producto_id IN (${lista})
     ) ORDER BY fecha`)
  const ultima = new Map<number, { proveedorId: number; nombre: string; costo: number | null }>()
  for (const x of compras) ultima.set(x.producto_id, { proveedorId: x.proveedor_id, nombre: x.nombre, costo: x.costo })
  const demora = await demoras()
  const abiertosSemana = Math.max(1, abre.length)

  const r: Recomendacion[] = []
  for (const p of productos) {
    if (p.activo === 0) continue
    const ventas = porProducto.get(p.id)!
    // Solo desde que existe el producto; los días que el local no abre no cuentan (salvo que haya vendido).
    const creado = Date.parse(p.creado_en)
    const desde = Number.isFinite(creado) ? diaLocal(new Date(creado)) : ''
    let suma = 0, pesos = 0
    for (const d of dias) {
      if (d.clave < desde) continue
      const v = ventas.get(d.clave) ?? 0
      if (!d.abre && v === 0) continue
      suma += v * d.peso
      pesos += d.peso
    }
    if (pesos === 0 || suma <= 0) continue
    const ventaDia = suma / pesos
    const ventaCalendario = ventaDia * (abiertosSemana / 7)
    const stock = Math.max(0, Number(p.stock) || 0)
    const diasQuedan = stock / ventaCalendario
    const compra = ultima.get(p.id) ?? null
    const dem = compra ? demora.get(compra.proveedorId) ?? DEMORA_POR_DEFECTO : DEMORA_POR_DEFECTO
    const pack = packDe.get(p.id) ?? null
    let sugerida = Math.ceil(ventaCalendario * c.diasCubrir - stock)
    if (pack) sugerida = Math.ceil(sugerida / pack) * pack
    const pedir = diasQuedan <= dem + c.seguridad
    if (pedir && sugerida <= 0) sugerida = pack ?? 1
    r.push({
      productoId: p.id, nombre: p.nombre, unidadMedida: p.unidad_medida, stock, ventaDia, diasQuedan, demora: dem, pedir,
      sugerida: Math.max(0, sugerida), pack, costo: compra?.costo ?? p.precio_costo ?? 0,
      proveedorId: compra?.proveedorId ?? null, proveedorNombre: compra?.nombre ?? null,
    })
  }
  return r.sort((a, b) => Number(b.pedir) - Number(a.pedir) || a.diasQuedan - b.diasQuedan)
}

/** Cuántos productos hay que pedir ya (para Inicio). null si el aviso está apagado. */
export async function contarParaPedir(): Promise<number | null> {
  const c = await leerConfigQuePedir()
  if (!c.avisarInicio) return null
  return (await calcularQuePedir(c)).filter(x => x.pedir).length
}
