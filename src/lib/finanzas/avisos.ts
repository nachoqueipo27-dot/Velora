import { sqlAlcanceMovimientos, type Alcance } from '../alcance'
import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useEtiquetasStore } from '../../store/etiquetasStore'
import { numeroRecepcion } from '../recepcion/confirmacion'
import { ejecutarScript, entero, fechaSql, textoSql } from './sql'

// Avisos de Finanzas (Finanzas.dc.html):
//  - Alerta de reposición: productos cuyo costo cambió en los últimos 60 días y que perdieron
//    margen (más de 2 puntos respecto del que tenían antes del aumento) o quedaron con margen
//    negativo. Sugiere el precio que mantiene el margen de antes.
//  - Posibles fugas: aumentos sin aviso de un proveedor y gastos o pagos duplicados.
// Cada aviso se puede ignorar (tabla avisos_ignorados): no vuelve a aparecer ese caso.
// Margen = (precio − costo) / precio.

const DIAS = 60
const PUNTOS_MARGEN = 0.02
const AUMENTO_PROVEEDOR = 0.10
const DIAS_DUPLICADO = 3
export const CLAVE_REDONDEO = 'finanzas_redondeo_precio'
/** Redondeo del precio sugerido, en pesos (0 = sin redondeo). */
export const REDONDEOS = [0, 10, 50, 100] as const
export type Redondeo = typeof REDONDEOS[number]

const haceDias = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
const pesos = (n: number) => formatearPesos(n, { sinCentavosSiCero: true })
const fechaCorta = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7)

// ── Cálculos puros ───────────────────────────────────────────────────────────

/** Margen sobre el precio (0,13 = 13%). */
export const margen = (precio: number, costo: number) => (precio > 0 ? (precio - costo) / precio : 0)

/** "13%", "7,5%". */
export const porcentaje = (m: number) => `${(Math.round(m * 1000) / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`

/** Precio (centavos) que mantiene el margen con el costo nuevo, redondeado al múltiplo de `redondeo` pesos. */
export function precioParaMargen(costo: number, m: number, redondeo: Redondeo): number | null {
  if (!(m < 1) || costo <= 0) return null
  const exacto = costo / (1 - m)
  const paso = redondeo * 100
  return paso > 0 ? Math.max(paso, Math.round(exacto / paso) * paso) : Math.round(exacto)
}

// ── Configuración e ignorados ───────────────────────────────────────────────

export async function leerRedondeo(): Promise<Redondeo> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_REDONDEO])
  const n = Number(f[0]?.valor)
  return (REDONDEOS as readonly number[]).includes(n) && f[0] ? n as Redondeo : 10
}

export async function guardarRedondeo(r: Redondeo): Promise<void> {
  exigirEditar('configuracion')
  if (!(REDONDEOS as readonly number[]).includes(r)) throw new Error('Redondeo inválido.')
  const db = await getDb()
  await db.execute(
    `INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE_REDONDEO, String(r)])
}

export type TipoAviso = 'reposicion' | 'aumento' | 'pactado' | 'gasto' | 'pago'

async function ignorados(): Promise<Set<string>> {
  const db = await getDb()
  const f = await db.select<{ tipo: string; clave: string }[]>('SELECT tipo, clave FROM avisos_ignorados')
  return new Set(f.map(x => `${x.tipo}|${x.clave}`))
}

/** No vuelve a avisar por este caso. */
export async function ignorarAviso(tipo: TipoAviso, clave: string): Promise<void> {
  exigirEditar('finanzas')
  const db = await getDb()
  await db.execute('INSERT OR IGNORE INTO avisos_ignorados (tipo, clave, creado_en) VALUES (?, ?, ?)', [tipo, clave, new Date().toISOString()])
}

// ── Alerta de reposición ─────────────────────────────────────────────────────

export interface AlertaReposicion {
  productoId: number
  nombre: string
  costoAntes: number
  costoNuevo: number
  precio: number
  margenAntes: number
  margenActual: number
  /** Precio que mantiene el margen de antes (redondeado). null si no se puede calcular. */
  sugerido: number | null
  /** Para "Ignorar": el producto y el cambio de costo (si el costo vuelve a cambiar, se avisa de nuevo). */
  clave: string
  fecha: string
}

export async function alertasReposicion(redondeo: Redondeo): Promise<AlertaReposicion[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT p.id, p.nombre, p.precio, p.precio_costo, h.id AS hid, h.precio_anterior AS costo_antes, h.fecha,
            COALESCE((SELECT x.precio_anterior FROM historial_precios x
                      WHERE x.producto_id = p.id AND COALESCE(x.tipo, 'precio') = 'precio' AND x.fecha > h.fecha
                      ORDER BY x.fecha, x.id LIMIT 1), p.precio) AS precio_antes
     FROM productos p
     JOIN historial_precios h ON h.id = (SELECT MAX(id) FROM historial_precios WHERE producto_id = p.id AND tipo = 'costo')
     WHERE substr(h.fecha, 1, 10) >= ? AND COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0
       AND COALESCE(p.moneda_costo, 'ARS') = 'ARS' AND p.precio > 0 AND p.precio_costo > 0 AND h.precio_anterior > 0`,
    [haceDias(DIAS)])
  const fuera = await ignorados()
  const alertas: AlertaReposicion[] = []
  for (const r of filas) {
    const clave = `${r.id}:${r.hid}`
    if (fuera.has(`reposicion|${clave}`)) continue
    const margenAntes = margen(r.precio_antes, r.costo_antes)
    const margenActual = margen(r.precio, r.precio_costo)
    if (!(margenActual < 0 || margenAntes - margenActual > PUNTOS_MARGEN)) continue
    const sugerido = margenAntes > 0 ? precioParaMargen(r.precio_costo, margenAntes, redondeo) : null
    alertas.push({
      productoId: r.id, nombre: r.nombre, costoAntes: r.costo_antes, costoNuevo: r.precio_costo, precio: r.precio,
      margenAntes, margenActual, sugerido: sugerido !== null && sugerido > r.precio ? sugerido : null, clave, fecha: r.fecha,
    })
  }
  // Primero los que venden a pérdida, después los que más margen perdieron.
  return alertas.sort((a, b) => (a.margenActual < 0 ? -1 : 0) - (b.margenActual < 0 ? -1 : 0) || (b.margenAntes - b.margenActual) - (a.margenAntes - a.margenActual))
}

/** "Subir a $ X (mantiene N%)": precio nuevo con historial y aviso de reimprimir etiquetas. */
export async function subirPrecioPorReposicion(a: AlertaReposicion, precioNuevo: number): Promise<void> {
  exigirEditar('inventario')
  const db = await getDb()
  const pid = entero(a.productoId, 'producto')
  const nuevo = entero(precioNuevo, 'precio')
  if (nuevo <= 0) throw new Error('El precio tiene que ser mayor a cero.')
  const actual = (await db.select<{ precio: number }[]>('SELECT precio FROM productos WHERE id = ?', [pid]))[0]?.precio ?? 0
  if (actual === nuevo) return
  const ahora = new Date().toISOString()
  const por = useAuthGlobalStore.getState().usuario?.nombre ?? 'Administrador'
  const pct = actual > 0 ? Math.round(((nuevo - actual) / actual) * 10000) / 100 : 'NULL'
  await ejecutarScript(db, [
    `UPDATE productos SET precio = ${nuevo}, actualizado_en = ${fechaSql(ahora)} WHERE id = ${pid};`,
    `INSERT INTO historial_precios (producto_id, precio_anterior, precio_nuevo, porcentaje, motivo, tipo, aplicado_por, fecha, creado_en)
       VALUES (${pid}, ${entero(actual, 'precio anterior')}, ${nuevo}, ${pct}, ${textoSql(`Alerta de reposición: mantiene ${porcentaje(a.margenAntes)}`)}, 'precio',
               ${textoSql(por)}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`,
  ])
  await useEtiquetasStore.getState().registrarCambioPrecio([pid]).catch(e => console.error('registrarCambioPrecio', e))
  await registrarActividad({
    modulo: 'Finanzas', accion: 'Subió un precio por la alerta de reposición',
    detalle: `${a.nombre}: ${pesos(actual)} → ${pesos(nuevo)} (mantiene ${porcentaje(a.margenAntes)})`,
    entidadTipo: 'producto', entidadId: pid,
  })
}

// ── Posibles fugas ───────────────────────────────────────────────────────────

export interface Fuga {
  tipo: Exclude<TipoAviso, 'reposicion'>
  clave: string
  /** "Aumento sin aviso", "Gasto duplicado". */
  titulo: string
  texto: string
  /** Adónde lleva "Ver". */
  ver: { movimientoId: number } | { recepcionId: number; proveedorId: number }
  fecha: string
}

export async function posiblesFugas(alcance: Alcance = { tipo: 'todos' }): Promise<Fuga[]> {
  const enAlcance = sqlAlcanceMovimientos(alcance, 'a') // multi-local; "1" con todos
  const db = await getDb()
  const desde = haceDias(DIAS)
  const fuera = await ignorados()
  const fugas: Fuga[] = []
  const sumar = (f: Fuga) => { if (!fuera.has(`${f.tipo}|${f.clave}`)) fugas.push(f) }

  // 1. Aumento sin aviso: el costo cobrado subió más de 10% respecto de la compra anterior al
  //    mismo proveedor. Un aviso por recepción.
  const items = await db.select<any[]>(
    `SELECT ir.producto_id, r.id AS recepcion_id, r.numero, r.proveedor_id, pr.nombre AS proveedor, r.confirmado_en,
            MAX(ir.costo_cobrado) AS costo,
            (SELECT MAX(ir2.costo_cobrado) FROM items_recepcion ir2 WHERE ir2.recepcion_id = (
               SELECT r2.id FROM recepciones r2 JOIN items_recepcion i3 ON i3.recepcion_id = r2.id
               WHERE r2.proveedor_id = r.proveedor_id AND r2.estado = 'confirmada' AND i3.producto_id = ir.producto_id
                 AND i3.costo_cobrado > 0 AND i3.cantidad > 0 AND r2.confirmado_en < r.confirmado_en
               ORDER BY r2.confirmado_en DESC, r2.id DESC LIMIT 1) AND ir2.producto_id = ir.producto_id) AS costo_previo
     FROM items_recepcion ir JOIN recepciones r ON r.id = ir.recepcion_id JOIN proveedores pr ON pr.id = r.proveedor_id
     WHERE r.estado = 'confirmada' AND substr(r.confirmado_en, 1, 10) >= ? AND ir.cantidad > 0 AND ir.costo_cobrado > 0
     GROUP BY ir.producto_id, r.id`, [desde])
  const porRecepcion = new Map<number, { r: any; subas: number[] }>()
  for (const it of items) {
    if (!(it.costo_previo > 0) || it.costo <= it.costo_previo * (1 + AUMENTO_PROVEEDOR)) continue
    const g = porRecepcion.get(it.recepcion_id) ?? { r: it, subas: [] }
    g.subas.push(it.costo / it.costo_previo - 1)
    porRecepcion.set(it.recepcion_id, g)
  }
  for (const { r, subas } of porRecepcion.values()) {
    const prom = subas.reduce((s, x) => s + x, 0) / subas.length
    sumar({
      tipo: 'aumento', clave: String(r.recepcion_id), titulo: 'Aumento sin aviso', fecha: r.confirmado_en,
      texto: `${r.proveedor} subió ${subas.length === 1 ? '1 producto' : `${subas.length} productos`} ${subas.length === 1 ? '' : 'en promedio '}${porcentaje(prom)} respecto de la compra anterior (${numeroRecepcion(r.numero)}).`,
      ver: { recepcionId: r.recepcion_id, proveedorId: r.proveedor_id },
    })
  }

  // 2. Cobró más de lo pactado y no se le mandó reclamo.
  const pactado = await db.select<any[]>(
    `SELECT r.id, r.numero, r.proveedor_id, pr.nombre AS proveedor, r.confirmado_en, COUNT(DISTINCT ir.producto_id) AS n,
            SUM((ir.costo_cobrado - ir.costo_pactado) * ir.cantidad) AS diferencia
     FROM recepciones r JOIN items_recepcion ir ON ir.recepcion_id = r.id JOIN proveedores pr ON pr.id = r.proveedor_id
     WHERE r.estado = 'confirmada' AND r.reclamo_enviado_en IS NULL AND substr(r.confirmado_en, 1, 10) >= ?
       AND ir.cantidad > 0 AND ir.costo_pactado > 0 AND ir.costo_cobrado > ir.costo_pactado
     GROUP BY r.id`, [desde])
  for (const r of pactado) {
    sumar({
      tipo: 'pactado', clave: String(r.id), titulo: 'Aumento sin aviso', fecha: r.confirmado_en,
      texto: `${r.proveedor} cobró ${r.n === 1 ? '1 producto' : `${r.n} productos`} por encima de lo pactado (${pesos(Math.round(r.diferencia))} de más) y no se mandó reclamo (${numeroRecepcion(r.numero)}).`,
      ver: { recepcionId: r.id, proveedorId: r.proveedor_id },
    })
  }

  // 3. Gasto duplicado: mismo monto y categoría a 3 días o menos (gastos de caja y egresos manuales).
  const gastos = await db.select<any[]>(
    `SELECT a.id AS a, b.id AS b, a.monto, a.categoria, a.fecha AS fa, b.fecha AS fb
     FROM movimientos_fin a JOIN movimientos_fin b
       ON b.tipo = 'egreso' AND b.origen IN ('gasto', 'manual') AND b.id > a.id AND b.monto = a.monto
      AND COALESCE(b.categoria, '') = COALESCE(a.categoria, '')
      AND ABS(julianday(substr(b.fecha, 1, 10)) - julianday(substr(a.fecha, 1, 10))) <= ${DIAS_DUPLICADO}
     WHERE a.tipo = 'egreso' AND a.origen IN ('gasto', 'manual') AND substr(a.fecha, 1, 10) >= ? AND ${enAlcance}
     ORDER BY a.fecha DESC`, [desde])
  for (const g of gastos) {
    const [x, y] = g.fa <= g.fb ? [g.fa, g.fb] : [g.fb, g.fa]
    sumar({
      tipo: 'gasto', clave: `${g.a}-${g.b}`, titulo: 'Gasto duplicado', fecha: g.fb,
      texto: `"${g.categoria ?? 'Sin categoría'}" por ${pesos(g.monto)} el ${fechaCorta(x)}${x.slice(0, 10) === y.slice(0, 10) ? ' dos veces' : ` y el ${fechaCorta(y)}`}.`,
      ver: { movimientoId: g.a },
    })
  }

  // 4. El mismo pago a un proveedor dos veces (mismo proveedor y monto, a 3 días o menos).
  const pagos = await db.select<any[]>(
    `SELECT a.id AS a, b.id AS b, a.monto, a.fecha AS fa, b.fecha AS fb, pr.nombre AS proveedor
     FROM movimientos_fin a
     JOIN pagos_proveedor pa ON pa.id = a.origen_id JOIN por_pagar da ON da.id = pa.por_pagar_id
     JOIN movimientos_fin b ON b.tipo = 'egreso' AND b.origen = 'pago_proveedor' AND b.id > a.id AND b.monto = a.monto
      AND ABS(julianday(substr(b.fecha, 1, 10)) - julianday(substr(a.fecha, 1, 10))) <= ${DIAS_DUPLICADO}
     JOIN pagos_proveedor pb ON pb.id = b.origen_id JOIN por_pagar db2 ON db2.id = pb.por_pagar_id AND db2.proveedor_id = da.proveedor_id
     LEFT JOIN proveedores pr ON pr.id = da.proveedor_id
     WHERE a.tipo = 'egreso' AND a.origen = 'pago_proveedor' AND substr(a.fecha, 1, 10) >= ? AND ${enAlcance}`, [desde])
  for (const g of pagos) {
    sumar({
      tipo: 'pago', clave: `${g.a}-${g.b}`, titulo: 'Pago duplicado', fecha: g.fb,
      texto: `A ${g.proveedor ?? 'un proveedor'} se le pagó ${pesos(g.monto)} el ${fechaCorta(g.fa)} y el ${fechaCorta(g.fb)}.`,
      ver: { movimientoId: g.a },
    })
  }
  return fugas.sort((a, b) => b.fecha.localeCompare(a.fecha))
}

