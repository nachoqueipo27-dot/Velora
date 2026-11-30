import { getDb } from '../../db'
import { ejecutarScript, entero, textoSql } from '../finanzas/sql'
import { CONFIG_FIDELIDAD_FABRICA, leerConfigFidelidad, type ConfigFidelidad } from './config'

// Métricas de fidelidad (42c). Una visita es un día con al menos un servicio cobrado o un turno
// atendido, más las visitas importadas desde un Excel; se suman las de todos los locales.
// El ritmo es la mediana de los días entre sus últimas 12 visitas; la próxima visita esperada es la
// última más el ritmo. Con eso sale el estado: nueva, frecuente, en riesgo o perdida.
// Se guardan calculadas en fidelidad_metricas (solo en esta PC): después de cada venta se rehace la
// clienta, y una vez por día todas.

export type EstadoClienta = 'nueva' | 'frecuente' | 'riesgo' | 'perdida'

export const ESTADOS: { id: EstadoClienta; nombre: string; plural: string; detalle: string }[] = [
  { id: 'nueva', nombre: 'Nueva', plural: 'Nuevas', detalle: '1 o 2 visitas' },
  { id: 'frecuente', nombre: 'Frecuente', plural: 'Frecuentes', detalle: 'vienen a su ritmo' },
  { id: 'riesgo', nombre: 'En riesgo', plural: 'En riesgo', detalle: 'se están atrasando' },
  { id: 'perdida', nombre: 'Perdida', plural: 'Perdidas', detalle: 'no volvieron' },
]

const DIA = 86_400_000
/** 'YYYY-MM-DD' de una fecha en hora local. */
export const fechaLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** Días entre dos 'YYYY-MM-DD' (b − a). */
export const diasEntre = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / DIA)
/** 'YYYY-MM-DD' + n días. */
export function sumarDias(f: string, n: number): string {
  const d = new Date(Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10)) + Math.round(n) * DIA)
  return d.toISOString().slice(0, 10)
}

/** Ritmo (mediana de los días entre las últimas 12 visitas) y su desvío. null con menos de 2 visitas. */
export function ritmoDe(fechas: string[]): { ritmo: number | null; desvio: number | null } {
  const u = [...new Set(fechas)].sort().slice(-12)
  if (u.length < 2) return { ritmo: null, desvio: null }
  const gaps = u.slice(1).map((f, i) => diasEntre(u[i], f))
  const o = [...gaps].sort((a, b) => a - b)
  const m = o.length % 2 ? o[(o.length - 1) / 2] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2
  const media = gaps.reduce((s, g) => s + g, 0) / gaps.length
  const desvio = Math.sqrt(gaps.reduce((s, g) => s + (g - media) ** 2, 0) / gaps.length)
  return { ritmo: Math.round(m * 10) / 10, desvio: Math.round(desvio * 10) / 10 }
}

/** Días sin venir a partir de los que una clienta sin ritmo (1 visita) se da por perdida. */
const SIN_RITMO_PERDIDA = 180

/** Estado de la clienta según sus visitas, su última visita y su ritmo. null sin visitas. */
export function estadoDe(m: { visitas: number; ultima: string | null; ritmo: number | null }, hoy: string, cfg: ConfigFidelidad = CONFIG_FIDELIDAD_FABRICA): EstadoClienta | null {
  if (!m.visitas || !m.ultima) return null
  const sin = diasEntre(m.ultima, hoy)
  const limite = cfg.perdida === '6m' ? 182 : cfg.perdida === '12m' ? 365 : m.ritmo ? 3 * m.ritmo : SIN_RITMO_PERDIDA
  if (sin > limite) return 'perdida'
  if (m.visitas < cfg.frecuenteDesde || !m.ritmo) return 'nueva'
  const tolerancia = cfg.riesgo === 'mitad' ? m.ritmo / 2 : cfg.riesgo === 'ritmo' ? m.ritmo : 2 * m.ritmo
  return sin - m.ritmo > tolerancia ? 'riesgo' : 'frecuente'
}

/** Visitas de las clientas (cliente, día, origen). `donde`: condición extra sobre la clienta (`c`). */
export const sqlVisitas = (donde = '1') => `
  SELECT v.cliente_id AS c, date(v.fecha, 'localtime') AS d, 0 AS imp, v.local_id AS local FROM ventas_pos v
   WHERE v.cliente_id IS NOT NULL AND (${donde.replace(/\bc\b/g, 'v.cliente_id')})
     AND EXISTS (SELECT 1 FROM items_venta_pos i WHERE i.venta_id = v.id AND i.tipo_item = 'servicio')
     AND NOT EXISTS (SELECT 1 FROM devoluciones dv WHERE dv.venta_pos_id = v.id AND v.total_final > 0 AND dv.total_devuelto >= v.total_final)
  UNION SELECT t.cliente_id, substr(t.fecha_inicio, 1, 10), 0, t.local_origen FROM citas t
   WHERE t.cliente_id IS NOT NULL AND t.estado IN ('llego', 'en_atencion', 'cobrado') AND (${donde.replace(/\bc\b/g, 't.cliente_id')})
  UNION SELECT x.cliente_id, x.fecha, 1, NULL FROM visitas_importadas x WHERE (${donde.replace(/\bc\b/g, 'x.cliente_id')})`

export interface MetricasClienta {
  clienteId: number
  visitas: number
  visitas12m: number
  importadas: number
  primera: string | null
  ultima: string | null
  gastado: number
  ritmo: number | null
  desvio: number | null
  proxima: string | null
  estado: EstadoClienta | null
  profesional: string | null
}

/** Calcula las métricas de las clientas (todas, o las de `ids`) sin guardarlas. */
export async function calcularMetricas(ids: number[] | null, hoy = fechaLocal(new Date()), cfg?: ConfigFidelidad): Promise<MetricasClienta[]> {
  const db = await getDb()
  const conf = cfg ?? await leerConfigFidelidad()
  const donde = ids ? (ids.length ? `c IN (${ids.map(i => entero(i, 'clienta')).join(',')})` : '0') : '1'
  // Un día con venta y turno es una sola visita; si también está importado, cuenta como de Velora.
  const filas = await db.select<{ c: number; d: string; imp: number }[]>(
    `SELECT c, d, MIN(imp) AS imp FROM (${sqlVisitas(donde)}) GROUP BY c, d ORDER BY c, d`)
  const gastos = await db.select<{ c: number; total: number }[]>(
    `SELECT c, SUM(t) AS total FROM (
       SELECT v.cliente_id AS c, v.total_final AS t FROM ventas_pos v WHERE v.cliente_id IS NOT NULL AND (${donde.replace(/\bc\b/g, 'v.cliente_id')})
       UNION ALL SELECT x.cliente_id, x.importe FROM visitas_importadas x WHERE (${donde.replace(/\bc\b/g, 'x.cliente_id')})
     ) GROUP BY c`)
  const pros = await db.select<{ c: number; p: string; n: number }[]>(
    `SELECT c, p, COUNT(*) AS n FROM (
       SELECT v.cliente_id AS c, e.nombre AS p FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id JOIN empleados e ON e.id = i.empleado_id
        WHERE i.tipo_item = 'servicio' AND v.cliente_id IS NOT NULL AND (${donde.replace(/\bc\b/g, 'v.cliente_id')})
       UNION ALL SELECT x.cliente_id, COALESCE(e.nombre, x.profesional) FROM visitas_importadas x LEFT JOIN empleados e ON e.id = x.empleado_id
        WHERE COALESCE(e.nombre, x.profesional) IS NOT NULL AND (${donde.replace(/\bc\b/g, 'x.cliente_id')})
     ) GROUP BY c, p ORDER BY c, n DESC, p`)
  const gasto = new Map(gastos.map(g => [g.c, g.total ?? 0]))
  const pro = new Map<number, string>()
  for (const p of pros) if (!pro.has(p.c)) pro.set(p.c, p.p)
  const porClienta = new Map<number, { d: string; imp: number }[]>()
  for (const f of filas) { const l = porClienta.get(f.c) ?? []; l.push(f); porClienta.set(f.c, l) }
  const hace12 = sumarDias(hoy, -365)
  const r: MetricasClienta[] = []
  for (const [c, l] of porClienta) {
    const fechas = l.map(x => x.d)
    const { ritmo, desvio } = ritmoDe(fechas)
    const ultima = fechas[fechas.length - 1]
    const m = { visitas: fechas.length, ultima, ritmo }
    r.push({
      clienteId: c, visitas: fechas.length, visitas12m: fechas.filter(f => f > hace12).length, importadas: l.filter(x => x.imp === 1).length,
      primera: fechas[0], ultima, gastado: gasto.get(c) ?? 0, ritmo, desvio,
      proxima: ritmo ? sumarDias(ultima, ritmo) : null, estado: estadoDe(m, hoy, conf), profesional: pro.get(c) ?? null,
    })
  }
  return r
}

const num = (n: number | null) => (n === null ? 'NULL' : String(n))

/** Recalcula y guarda las métricas (todas, o las de `ids`). */
export async function recalcularMetricas(ids: number[] | null = null, hoy = fechaLocal(new Date())): Promise<number> {
  const db = await getDb()
  const lista = await calcularMetricas(ids, hoy)
  const ahora = new Date().toISOString()
  const s: string[] = [ids ? (ids.length ? `DELETE FROM fidelidad_metricas WHERE cliente_id IN (${ids.map(i => entero(i, 'clienta')).join(',')});` : '') : 'DELETE FROM fidelidad_metricas;']
  for (const m of lista) {
    s.push(`INSERT INTO fidelidad_metricas (cliente_id, visitas, visitas_12m, importadas, primera, ultima, gastado, ritmo, desvio, proxima, estado, profesional, actualizado_en)
      VALUES (${entero(m.clienteId, 'clienta')}, ${m.visitas}, ${m.visitas12m}, ${m.importadas}, ${textoSql(m.primera)}, ${textoSql(m.ultima)}, ${entero(m.gastado, 'gastado')},
              ${num(m.ritmo)}, ${num(m.desvio)}, ${textoSql(m.proxima)}, ${textoSql(m.estado)}, ${textoSql(m.profesional)}, '${ahora}');`)
  }
  await ejecutarScript(db, s.filter(Boolean))
  return lista.length
}

let ultimoDia = ''
/**
 * Una vez por día rehace todas (el estado cambia con el paso del tiempo aunque nadie venga). Si la
 * tabla ya se rehízo hoy (otra pantalla, otro arranque), no hace nada.
 */
export async function recalcularDelDia(hoy = fechaLocal(new Date())): Promise<boolean> {
  if (ultimoDia === hoy) return false
  const db = await getDb()
  const [f] = await db.select<{ n: number; min: string | null }[]>('SELECT COUNT(*) AS n, MIN(actualizado_en) AS min FROM fidelidad_metricas')
  const ok = f && f.n > 0 && f.min && fechaLocal(new Date(f.min)) >= hoy
  if (!ok) await recalcularMetricas(null, hoy)
  ultimoDia = hoy
  return !ok
}

/** Después de una venta, un turno o un ajuste: rehace las de esas clientas. No frena lo demás si falla. */
export async function actualizarClientas(ids: (number | null | undefined)[]): Promise<void> {
  const l = [...new Set(ids.filter((i): i is number => typeof i === 'number' && i > 0))]
  if (!l.length) return
  try { await recalcularMetricas(l) } catch (e) { console.error('métricas de fidelidad', e) }
}

/** Métricas guardadas de una clienta (o null si no tiene visitas). */
export async function metricasDe(clienteId: number): Promise<MetricasClienta | null> {
  const db = await getDb()
  const [m] = await db.select<{ cliente_id: number; visitas: number; visitas_12m: number; importadas: number; primera: string | null; ultima: string | null; gastado: number; ritmo: number | null; desvio: number | null; proxima: string | null; estado: EstadoClienta | null; profesional: string | null }[]>(
    'SELECT * FROM fidelidad_metricas WHERE cliente_id = ?', [clienteId])
  if (!m) return null
  return { clienteId: m.cliente_id, visitas: m.visitas, visitas12m: m.visitas_12m, importadas: m.importadas, primera: m.primera, ultima: m.ultima, gastado: m.gastado, ritmo: m.ritmo, desvio: m.desvio, proxima: m.proxima, estado: m.estado, profesional: m.profesional }
}

/** Visitas de una clienta ('YYYY-MM-DD', de la más vieja a la última), con las importadas marcadas. */
export async function visitasDe(clienteId: number): Promise<{ fecha: string; importada: boolean }[]> {
  const db = await getDb()
  const f = await db.select<{ d: string; imp: number }[]>(`SELECT d, MIN(imp) AS imp FROM (${sqlVisitas(`c = ${entero(clienteId, 'clienta')}`)}) GROUP BY d ORDER BY d`)
  return f.map(x => ({ fecha: x.d, importada: x.imp === 1 }))
}

/** Cuántas veces se hizo cada servicio (Velora + importado), del más hecho al menos. */
export async function serviciosDe(clienteId: number): Promise<{ servicio: string; veces: number; ultima: string }[]> {
  const db = await getDb()
  const c = entero(clienteId, 'clienta')
  return db.select<{ servicio: string; veces: number; ultima: string }[]>(
    `SELECT servicio, COUNT(*) AS veces, MAX(d) AS ultima FROM (
       SELECT COALESCE(p.nombre, i.nombre) AS servicio, date(v.fecha, 'localtime') AS d FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id LEFT JOIN productos p ON p.id = i.producto_id
        WHERE v.cliente_id = ${c} AND i.tipo_item = 'servicio'
       UNION ALL SELECT COALESCE(p.nombre, x.servicio), x.fecha FROM visitas_importadas x LEFT JOIN productos p ON p.id = x.servicio_id
        WHERE x.cliente_id = ${c} AND COALESCE(p.nombre, x.servicio) IS NOT NULL
     ) GROUP BY servicio ORDER BY veces DESC, servicio`)
}
