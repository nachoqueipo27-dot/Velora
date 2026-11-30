import { getDb } from '../../db'
import { alcanceEfectivo, useAlcanceStore, sqlAlcance, type Alcance } from '../alcance'
import { leerConfigFidelidad } from './config'
import { diasEntre, fechaLocal, sumarDias } from './metricas'

// Reportes → Fidelidad (42c, Fidelidad.dc.html vista "reporte"): clientas activas, nuevas que
// vuelven, cada cuánto vienen y premios entregados; visitas por mes (frecuentes y nuevas), quién
// retiene mejor, mejores clientas, premios canjeados y los servicios que más se repiten.

export type PeriodoFidelidad = 'seis' | 'anio' | 'doce'
export const PERIODOS: { id: PeriodoFidelidad; label: string }[] = [
  { id: 'seis', label: 'Últimos 6 meses' }, { id: 'anio', label: 'Este año' }, { id: 'doce', label: 'Últimos 12 meses' },
]
export function rangoFidelidad(p: PeriodoFidelidad, hoy = fechaLocal(new Date())): { desde: string; hasta: string } {
  if (p === 'anio') return { desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy }
  const meses = p === 'seis' ? 6 : 12
  const d = new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - meses, 1))
  return { desde: d.toISOString().slice(0, 10), hasta: hoy }
}

export interface ReporteFidelidad {
  desde: string; hasta: string
  activas: number; activasAntes: number
  nuevas: number; nuevasVuelven: number
  cadaCuanto: number | null
  premios: { ahorro: number; canjes: number; vendido: number }
  meses: { mes: string; frecuentes: number; nuevas: number }[]
  retencion: { profesional: string; nuevas: number; volvieron: number }[]
  mejores: { nombre: string; visitas: number }[]
  canjes: { nombre: string; canjes: number; ahorro: number }[]
  repiten: { servicio: string; veces: number; cada: number | null }[]
}

const DIAS_VUELVE = 60
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const nombreMes = (m: string) => MES3[+m.slice(5, 7) - 1]

/** Las visitas (clienta, día, local, profesional y servicio), del alcance. Importadas solo con "todos". */
async function visitas(a: Alcance): Promise<{ c: number; d: string; pro: string | null; serv: string | null }[]> {
  const db = await getDb()
  const loc = a.tipo === 'todos' ? '1' : sqlAlcance(a, 'v')
  const locCita = a.tipo === 'todos' ? '1' : a.tipo === 'local' ? `t.local_origen = '${a.localId.replace(/'/g, "''")}'` : '0'
  return db.select(`
    SELECT c, d, MAX(pro) AS pro, MAX(serv) AS serv FROM (
      SELECT v.cliente_id AS c, date(v.fecha, 'localtime') AS d, e.nombre AS pro, i.nombre AS serv
        FROM ventas_pos v JOIN items_venta_pos i ON i.venta_id = v.id AND i.tipo_item = 'servicio' LEFT JOIN empleados e ON e.id = i.empleado_id
       WHERE v.cliente_id IS NOT NULL AND ${loc}
      UNION ALL SELECT t.cliente_id, substr(t.fecha_inicio, 1, 10), e.nombre, t.titulo FROM citas t LEFT JOIN empleados e ON e.id = t.empleado_id
       WHERE t.cliente_id IS NOT NULL AND t.estado IN ('llego', 'en_atencion', 'cobrado') AND ${locCita}
      ${a.tipo === 'todos' ? `UNION ALL SELECT x.cliente_id, x.fecha, COALESCE(e.nombre, x.profesional), x.servicio FROM visitas_importadas x LEFT JOIN empleados e ON e.id = x.empleado_id` : ''}
    ) GROUP BY c, d ORDER BY c, d`)
}

export async function reporteFidelidad(periodo: PeriodoFidelidad, a?: Alcance, hoy = fechaLocal(new Date())): Promise<ReporteFidelidad> {
  if (!a) { if (!useAlcanceStore.getState().info) await useAlcanceStore.getState().cargar(); a = alcanceEfectivo('reportes') }
  const { desde, hasta } = rangoFidelidad(periodo, hoy)
  const largo = diasEntre(desde, hasta)
  const antesDesde = sumarDias(desde, -largo - 1), antesHasta = sumarDias(desde, -1)
  const cfg = await leerConfigFidelidad()
  const db = await getDb()
  const todas = await visitas(a)
  const porClienta = new Map<number, typeof todas>()
  for (const v of todas) porClienta.set(v.c, [...(porClienta.get(v.c) ?? []), v])

  const enPeriodo = todas.filter(v => v.d >= desde && v.d <= hasta)
  const activas = new Set(enPeriodo.map(v => v.c)).size
  const activasAntes = new Set(todas.filter(v => v.d >= antesDesde && v.d <= antesHasta).map(v => v.c)).size

  // Nuevas del período (su primera visita está en el período) y si volvieron en 60 días.
  let nuevas = 0, nuevasVuelven = 0
  const ret = new Map<string, { nuevas: number; volvieron: number }>()
  for (const [, vs] of porClienta) {
    const primera = vs[0]
    if (primera.d < desde || primera.d > hasta) continue
    const volvio = vs.length > 1 && diasEntre(primera.d, vs[1].d) <= DIAS_VUELVE
    // Las que todavía no tuvieron 60 días para volver (y no volvieron) no cuentan.
    if (!volvio && diasEntre(primera.d, hoy) < DIAS_VUELVE) continue
    nuevas++; if (volvio) nuevasVuelven++
    const pro = primera.pro ?? 'Sin profesional'
    const r = ret.get(pro) ?? { nuevas: 0, volvieron: 0 }
    r.nuevas++; if (volvio) r.volvieron++
    ret.set(pro, r)
  }

  // Cada cuánto vienen: el promedio del ritmo de las frecuentes.
  const [rit] = await db.select<{ r: number | null }[]>(`SELECT AVG(ritmo) AS r FROM fidelidad_metricas WHERE estado = 'frecuente' AND ritmo IS NOT NULL`)

  // Visitas por mes: frecuentes (la clienta ya era frecuente en esa visita) y nuevas.
  const meses = new Map<string, { frecuentes: number; nuevas: number }>()
  for (let m = desde.slice(0, 7); m <= hasta.slice(0, 7); m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7)) meses.set(m, { frecuentes: 0, nuevas: 0 })
  for (const [, vs] of porClienta) vs.forEach((v, i) => {
    if (v.d < desde || v.d > hasta) return
    const x = meses.get(v.d.slice(0, 7)); if (!x) return
    if (i + 1 >= cfg.frecuenteDesde) x.frecuentes++; else x.nuevas++
  })

  // Premios entregados y lo vendido en el período (de las ventas del alcance).
  const loc = a.tipo === 'todos' ? '1' : sqlAlcance(a, 'v')
  const [pr] = await db.select<{ ahorro: number | null; canjes: number; vendido: number | null }[]>(
    `SELECT (SELECT SUM(i.premio_ahorro) FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id JOIN fidelidad_programas p ON p.id = i.premio_programa_id
              WHERE date(v.fecha, 'localtime') BETWEEN ? AND ? AND ${loc}) AS ahorro,
            (SELECT COUNT(*) FROM (SELECT DISTINCT i.venta_id, i.premio_programa_id FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
              WHERE i.premio_programa_id IS NOT NULL AND date(v.fecha, 'localtime') BETWEEN ? AND ? AND ${loc})) AS canjes,
            (SELECT SUM(v.total_final) FROM ventas_pos v WHERE date(v.fecha, 'localtime') BETWEEN ? AND ? AND ${loc}) AS vendido`,
    [desde, hasta, desde, hasta, desde, hasta])
  const canjes = await db.select<{ nombre: string; canjes: number; ahorro: number }[]>(
    `SELECT p.nombre, COUNT(DISTINCT i.venta_id) AS canjes, SUM(i.premio_ahorro) AS ahorro FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
       JOIN fidelidad_programas p ON p.id = i.premio_programa_id WHERE date(v.fecha, 'localtime') BETWEEN ? AND ? AND ${loc} GROUP BY p.id ORDER BY ahorro DESC`, [desde, hasta])

  // Mejores clientas (visitas en el período).
  const cuenta = new Map<number, number>()
  for (const v of enPeriodo) cuenta.set(v.c, (cuenta.get(v.c) ?? 0) + 1)
  const top = [...cuenta].sort((x, y) => y[1] - x[1]).slice(0, 5)
  const nombres = new Map(top.length ? (await db.select<{ id: number; nombre: string }[]>(`SELECT id, nombre FROM clientes WHERE id IN (${top.map(t => t[0]).join(',')})`)).map(x => [x.id, x.nombre]) : [])

  // Servicios que más se repiten y cada cuánto (mediana de los días entre el mismo servicio de la misma clienta).
  const porServ = new Map<string, { veces: number; gaps: number[] }>()
  for (const [, vs] of porClienta) {
    const ultimo = new Map<string, string>()
    for (const v of vs) {
      if (!v.serv) continue
      const s = v.serv.trim()
      const x = porServ.get(s) ?? { veces: 0, gaps: [] }
      if (v.d >= desde && v.d <= hasta) x.veces++
      const u = ultimo.get(s)
      if (u && v.d <= hasta) x.gaps.push(diasEntre(u, v.d))
      ultimo.set(s, v.d)
      porServ.set(s, x)
    }
  }
  const mediana = (l: number[]) => { if (!l.length) return null; const o = [...l].sort((a, b) => a - b); return o.length % 2 ? o[(o.length - 1) / 2] : Math.round((o[o.length / 2 - 1] + o[o.length / 2]) / 2) }
  const repiten = [...porServ].filter(([, x]) => x.veces > 0).sort((a, b) => b[1].veces - a[1].veces).slice(0, 6).map(([servicio, x]) => ({ servicio, veces: x.veces, cada: mediana(x.gaps) }))

  return {
    desde, hasta, activas, activasAntes, nuevas, nuevasVuelven, cadaCuanto: rit?.r ? Math.round(rit.r) : null,
    premios: { ahorro: pr?.ahorro ?? 0, canjes: pr?.canjes ?? 0, vendido: pr?.vendido ?? 0 },
    meses: [...meses].map(([mes, x]) => ({ mes, ...x })),
    retencion: [...ret].map(([profesional, x]) => ({ profesional, ...x })).sort((a, b) => b.volvieron / Math.max(1, b.nuevas) - a.volvieron / Math.max(1, a.nuevas)),
    mejores: top.map(([id, n]) => ({ nombre: nombres.get(id) ?? '—', visitas: n })),
    canjes, repiten,
  }
}
