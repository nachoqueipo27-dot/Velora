import { getDb } from '../../db'
import { ejecutarScript, entero, fechaSql, textoSql } from '../finanzas/sql'
import { listarProgramas, sellosIniciales, type Programa } from './programas'
import { normalizarServicio } from './textos'

// "Contar lo que cada clienta ya hizo" (42c): al guardar un premio con esa opción (o después de
// importar el historial), cada clienta arranca con lo que ya había hecho, como un movimiento
// 'inicial' (uno por clienta y premio: si se vuelve a contar, se reemplaza).
//  - Sellos: los servicios de la tarjeta hechos antes (en Velora y en el historial importado); si ya
//    usó premios de esta tarjeta, lo hecho desde el último; si no, lo que sobra de tarjetas completas.
//  - Puntos: lo gastado (según qué suma) dividido el valor del punto.

/** Cuántas veces hizo cada clienta el servicio (Velora + importado). Mapa clienta → veces. */
async function hechosDelServicio(p: Programa): Promise<Map<number, { veces: number; desdePremio: number | null }>> {
  const db = await getDb()
  const r = new Map<number, { veces: number; desdePremio: number | null }>()
  if (!p.servicioId) return r
  const [s] = await db.select<{ nombre: string }[]>('SELECT nombre FROM productos WHERE id = ?', [p.servicioId])
  const clave = normalizarServicio(s?.nombre ?? '')
  const filas = await db.select<{ c: number; d: string; premio: number }[]>(
    `SELECT v.cliente_id AS c, v.fecha AS d, CASE WHEN i.premio_programa_id = ${entero(p.id, 'premio')} THEN 1 ELSE 0 END AS premio
       FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
      WHERE v.cliente_id IS NOT NULL AND i.producto_id = ${entero(p.servicioId, 'servicio')}
     UNION ALL SELECT x.cliente_id, x.fecha, 0 FROM visitas_importadas x WHERE x.servicio_id = ${entero(p.servicioId, 'servicio')}
     ORDER BY 1, 2`)
  // Importadas sin servicio de Velora: por el nombre (sin mayúsculas ni acentos).
  const sueltas = clave ? (await db.select<{ c: number; d: string; servicio: string }[]>('SELECT cliente_id AS c, fecha AS d, servicio FROM visitas_importadas WHERE servicio_id IS NULL AND servicio IS NOT NULL'))
    .filter(x => normalizarServicio(x.servicio) === clave).map(x => ({ c: x.c, d: x.d, premio: 0 })) : []
  for (const f of [...filas, ...sueltas].sort((a, b) => a.c - b.c || (a.d < b.d ? -1 : 1))) {
    const x = r.get(f.c) ?? { veces: 0, desdePremio: null }
    if (f.premio) x.desdePremio = 0
    else { x.veces++; if (x.desdePremio !== null) x.desdePremio++ }
    r.set(f.c, x)
  }
  return r
}

/** Puntos que corresponden a lo gastado por cada clienta. */
async function puntosDeLoGastado(p: Programa): Promise<Map<number, number>> {
  if (p.tipo !== 'puntos' || p.config.cadaPesos <= 0) return new Map()
  const db = await getDb()
  const suma = p.config.suman
  const filas = await db.select<{ c: number; total: number }[]>(
    `SELECT c, SUM(t) AS total FROM (
       SELECT v.cliente_id AS c, ${suma === 'todo' ? 'v.total_final' : `(SELECT COALESCE(SUM(i.subtotal), 0) FROM items_venta_pos i WHERE i.venta_id = v.id AND i.tipo_item ${suma === 'servicios' ? '=' : '<>'} 'servicio')`} AS t
         FROM ventas_pos v WHERE v.cliente_id IS NOT NULL
       ${suma === 'productos' ? '' : 'UNION ALL SELECT x.cliente_id, x.importe FROM visitas_importadas x'}
     ) GROUP BY c`)
  const cada = p.config.cadaPesos
  return new Map(filas.map(f => [f.c, Math.floor((f.total ?? 0) / cada)]))
}

/**
 * Cuenta lo que cada clienta ya hizo para este premio y deja su 'inicial'. `modo` (importación):
 * 'contar' (lo de siempre), 'cero' (nadie arranca con sellos) o 'regalar' (1 sello a las frecuentes).
 * Devuelve cuántas clientas arrancan con algo.
 */
export async function contarLoHecho(programaId: number, o: { modo?: 'contar' | 'cero' | 'regalar'; usuario?: string | null; importacionId?: number | null; soloClientas?: number[] } = {}): Promise<number> {
  const p = (await listarProgramas()).find(x => x.id === programaId)
  if (!p || (p.tipo !== 'sellos' && p.tipo !== 'puntos')) return 0
  const db = await getDb()
  const ahora = new Date().toISOString()
  const modo = o.modo ?? 'contar'
  const iniciales = new Map<number, number>()
  if (p.tipo === 'sellos') {
    if (modo === 'contar') for (const [c, h] of await hechosDelServicio(p)) iniciales.set(c, sellosIniciales(h.veces, p.config.sellos, h.desdePremio))
    if (modo === 'regalar') for (const f of await db.select<{ cliente_id: number }[]>(`SELECT cliente_id FROM fidelidad_metricas WHERE estado = 'frecuente'`)) iniciales.set(f.cliente_id, 1)
  } else if (modo === 'contar') for (const [c, n] of await puntosDeLoGastado(p)) iniciales.set(c, n)
  // El inicial lleva el saldo a lo que corresponde: lo que ya tiene en movimientos (sin un inicial
  // anterior, que se reemplaza) no se cuenta dos veces. En puntos, lo canjeado se descuenta.
  const ya = new Map((await db.select<{ cliente_id: number; n: number; canjes: number }[]>(
    `SELECT cliente_id, SUM(cantidad) AS n, SUM(CASE WHEN tipo = 'puntos' AND cantidad < 0 THEN cantidad ELSE 0 END) AS canjes
       FROM fidelidad_movimientos WHERE programa_id = ? AND tipo <> 'inicial' GROUP BY cliente_id`, [p.id])).map(x => [x.cliente_id, x]))
  // Con `soloClientas` (una importación) solo se tocan esas; las demás quedan como estaban.
  const solo = o.soloClientas ? new Set(o.soloClientas) : null
  const s: string[] = [`DELETE FROM fidelidad_movimientos WHERE programa_id = ${entero(p.id, 'premio')} AND tipo = 'inicial'${solo ? ` AND cliente_id IN (${[...solo].map(c => entero(c, 'clienta')).join(',') || '0'})` : ''};`]
  let n = 0
  for (const [c, v] of iniciales) {
    if (solo && !solo.has(c)) continue
    const m = ya.get(c)
    const deseado = p.tipo === 'puntos' ? v + (m?.canjes ?? 0) : v
    const cant = deseado - (m?.n ?? 0)
    if (cant <= 0) continue
    n++
    s.push(`INSERT OR IGNORE INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, importacion_id, usuario, motivo, fecha, creado_en)
      VALUES (${entero(p.id, 'premio')}, ${entero(c, 'clienta')}, 'inicial', ${entero(cant, 'cantidad')}, 'inicial:' || (SELECT COALESCE(uid, CAST(id AS TEXT)) FROM clientes WHERE id = ${entero(c, 'clienta')}),
              ${o.importacionId ? entero(o.importacionId, 'importación') : 'NULL'}, ${textoSql(o.usuario ?? null)}, ${textoSql(modo === 'regalar' ? 'Regalo de bienvenida (frecuente)' : 'Lo que ya había hecho')}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`)
  }
  await ejecutarScript(db, s)
  return n
}
