import { getDb } from '../../db'
import { entero } from '../finanzas/sql'
import { listarProfesionales, jornadas, listarBloqueos, type Profesional } from './profesionales'
import { localVisto, sqlTurnosDelLocal } from './localTurnos'
import { sqlAlcance } from '../alcance'

// Reportes → Turnos (39c, ReportesTurnos.dc.html), con los datos reales de citas, ventas, señas y
// paquetes. Definiciones (las mismas en la pantalla, el PDF, el Excel y los tests):
//  - Turnos agendados: los turnos (citas con servicios) del período, con el filtro de profesional
//    y de servicio.
//  - Vinieron: los que ya pasaron y no son "No vino" ni "Cancelado". Pendientes: los que todavía
//    no pasaron (cuentan en agendados, no en asistencia).
//  - Ocupación: minutos con turno (sin cancelados ni ausentes) ÷ minutos disponibles de los
//    profesionales (su horario menos descansos, bloqueos y ausencias).
//  - Facturado: lo que se cobró en las ventas de esos turnos (servicios y productos).
//  - Puntualidad: atendidos dentro de los 10 min del horario (de los que pasaron a En atención).
//  - Duración real: de "Llegó" al cobro, contra la planificada.
// Multi-local (39d): los turnos de todos los locales están en cada PC; el reporte es el del alcance de
// Reportes (el dueño elige "Todos los locales" o uno; los demás, el suyo).

const DIA = 86400000
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

export interface FiltroReporteTurnos {
  desde: string; hasta: string; empleadoId?: number | null; servicioId?: number | null; agrupar?: 'dia' | 'semana'
  /** 39d: el local (null = todos). Sin pasar, el del alcance de Reportes. */
  local?: string | null
}

interface TurnoR {
  id: number; inicio: string; fin: string; estado: string; empleadoId: number | null; clienteId: number | null; origen: string; creadoEn: string
  llegadaEn: string | null; atencionEn: string | null; canceladoEn: string | null; precio: number; ventaId: number | null; serieId: string | null; servicios: { id: number | null; nombre: string; duracion: number }[]
  sena: { monto: number; estado: string; pagadaEn: string | null } | null
}

export interface Kpi { valor: number; anterior: number | null }

export interface ReporteTurnos {
  desde: string; hasta: string
  kpis: { agendados: Kpi; vinieron: Kpi; noVinieron: Kpi; cancelaron: Kpi; ocupacion: Kpi; facturado: Kpi; ticket: Kpi; perdido: Kpi }
  cancelaronConAviso: number
  senasRetenidas: number
  asistencia: { etiqueta: string; vinieron: number; noVinieron: number; cancelaron: number; total: number }[]
  peorDia: { etiqueta: string; noVinieron: number; total: number } | null
  /** % de ausencias de los turnos con seña y sin seña (null si no hay de alguno). */
  ausenciaConSena: number | null
  ausenciaSinSena: number | null
  servicios: { id: number | null; nombre: string; turnos: number; facturado: number; planificado: number; real: number | null; combinaCon: { nombre: string; pct: number } | null }[]
  comboMasFrecuente: { nombre: string; veces: number } | null
  mapa: { dia: number; hora: number; pct: number | null }[]
  horas: number[]
  pico: string | null
  vacio: string | null
  profesionales: { id: number; nombre: string; turnos: number; ocupacion: number | null; noVinieron: number; puntualidad: number | null; facturado: number; ticket: number; vuelven: number | null; comision: number }[]
  clientes: { nuevos: number; recurrentes: number; retorno60: number | null; cadaDias: number | null; faltadores: number; enRiesgo: { id: number; nombre: string }[] }
  origen: { mostrador: number; whatsapp: number }
  anticipacionDias: number | null
  espera: { convertidos: number; total: number }
  repetidosActivos: number
  plata: { facturado: number; productos: number; senasCobradas: number; senasRetenidas: number; perdido: number; insumos: number; comisiones: number }
}

const fechaDe = (iso: string) => iso.slice(0, 10)
const sumarDias = (f: string, n: number) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const minutos = (a: string, b: string) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000)
const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`

async function leerTurnos(desde: string, hasta: string, f: FiltroReporteTurnos): Promise<TurnoR[]> {
  const db = await getDb()
  const cond: string[] = ['substr(c.fecha_inicio, 1, 10) BETWEEN ? AND ?', 'EXISTS (SELECT 1 FROM cita_servicios s WHERE s.cita_id = c.id)', sqlTurnosDelLocal(f.local ?? null, 'c')]
  const p: unknown[] = [desde, hasta]
  if (f.empleadoId) { cond.push('c.empleado_id = ?'); p.push(f.empleadoId) }
  if (f.servicioId) { cond.push('EXISTS (SELECT 1 FROM cita_servicios s WHERE s.cita_id = c.id AND s.servicio_id = ?)'); p.push(f.servicioId) }
  const filas = await db.select<any[]>(`SELECT c.* FROM citas c WHERE ${cond.join(' AND ')} ORDER BY c.fecha_inicio`, p)
  if (!filas.length) return []
  const ids = filas.map(x => entero(x.id, 'turno')).join(',')
  const serv = await db.select<{ cita_id: number; servicio_id: number | null; nombre: string; duracion_min: number }[]>(`SELECT cita_id, servicio_id, nombre, duracion_min FROM cita_servicios WHERE cita_id IN (${ids}) ORDER BY orden, id`)
  const senas = await db.select<{ cita_id: number; monto: number; estado: string; pagada_en: string | null }[]>(`SELECT cita_id, monto, estado, pagada_en FROM senas_turno WHERE cita_id IN (${ids}) ORDER BY id`)
  return filas.map(x => ({
    id: x.id, inicio: x.fecha_inicio, fin: x.fecha_fin, estado: x.estado ?? 'reservado', empleadoId: x.empleado_id ?? null, clienteId: x.cliente_id ?? null, origen: x.origen ?? 'mostrador',
    creadoEn: x.creado_en, llegadaEn: x.llegada_en ?? null, atencionEn: x.atencion_en ?? null, canceladoEn: x.cancelado_en ?? null, precio: x.precio ?? 0, ventaId: x.venta_pos_id ?? null, serieId: x.serie_id ?? null,
    servicios: serv.filter(s => s.cita_id === x.id).map(s => ({ id: s.servicio_id, nombre: s.nombre, duracion: s.duracion_min })),
    sena: (() => { const s = senas.filter(y => y.cita_id === x.id).slice(-1)[0]; return s ? { monto: s.monto, estado: s.estado, pagadaEn: s.pagada_en } : null })(),
  }))
}

/** Minutos disponibles por profesional y por (día de la semana, hora), en el período. */
async function disponibles(pros: Profesional[], desde: string, hasta: string) {
  const porPro = new Map<number, number>()
  const porCelda = new Map<string, number>()
  const bloqueos = await listarBloqueos(desde, hasta)
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const js = await jornadas(pros.map(p => p.id), f, bloqueos, { desde: 0, hasta: 1440 })
    const dow = new Date(`${f}T12:00:00`).getDay()
    for (const [id, j] of js) {
      for (const r of j.trabaja) {
        porPro.set(id, (porPro.get(id) ?? 0) + (r.hasta - r.desde))
        for (let m = r.desde; m < r.hasta; m++) { const k = `${dow}|${Math.floor(m / 60)}`; porCelda.set(k, (porCelda.get(k) ?? 0) + 1) }
      }
    }
  }
  return { porPro, porCelda }
}

const vino = (t: TurnoR, ahora: Date) => new Date(t.inicio).getTime() <= ahora.getTime() && t.estado !== 'no_vino' && t.estado !== 'cancelado'
const paso = (t: TurnoR, ahora: Date) => new Date(t.inicio).getTime() <= ahora.getTime()
const ocupaR = (t: TurnoR) => t.estado !== 'cancelado' && t.estado !== 'no_vino'

/** Los números del período (sin comparar). */
async function numeros(f: FiltroReporteTurnos, ahora: Date) {
  const ts = await leerTurnos(f.desde, f.hasta, f)
  const db = await getDb()
  const ventaIds = ts.map(t => t.ventaId).filter((x): x is number => !!x)
  const ventas = ventaIds.length ? await db.select<{ id: number; total_final: number; fecha: string }[]>(`SELECT id, total_final, fecha FROM ventas_pos WHERE id IN (${ventaIds.map(x => entero(x, 'venta')).join(',')})`) : []
  const items = ventaIds.length ? await db.select<{ venta_id: number; tipo_item: string; subtotal: number; comision: number | null; empleado_id: number | null }[]>(
    `SELECT venta_id, tipo_item, subtotal, comision, empleado_id FROM items_venta_pos WHERE venta_id IN (${ventaIds.map(x => entero(x, 'venta')).join(',')})`) : []
  const ventaDe = new Map(ventas.map(v => [v.id, v]))
  const pros = (await listarProfesionales({ local: f.local ?? null })).filter(p => !f.empleadoId || p.id === f.empleadoId)
  const disp = await disponibles(pros, f.desde, f.hasta)
  const minDisp = [...disp.porPro.values()].reduce((a, b) => a + b, 0)
  const minOcupados = ts.filter(ocupaR).reduce((a, t) => a + minutos(t.inicio, t.fin), 0)
  const pasados = ts.filter(t => paso(t, ahora))
  const vinieron = ts.filter(t => vino(t, ahora))
  const noVinieron = pasados.filter(t => t.estado === 'no_vino')
  const cancelaron = ts.filter(t => t.estado === 'cancelado')
  const cobrados = ts.filter(t => t.ventaId && ventaDe.has(t.ventaId))
  const facturado = cobrados.reduce((a, t) => a + (ventaDe.get(t.ventaId!)?.total_final ?? 0), 0)
  return { ts, ventaDe, items, pros, disp, minDisp, minOcupados, pasados, vinieron, noVinieron, cancelaron, cobrados, facturado }
}

export async function reporteTurnos(filtro: FiltroReporteTurnos, ahora = new Date()): Promise<ReporteTurnos> {
  const f = { ...filtro, local: filtro.local !== undefined ? filtro.local : await localVisto('reportes') }
  const delLocal = (alias: string) => sqlTurnosDelLocal(f.local, alias)
  const n = await numeros(f, ahora)
  // El período anterior, del mismo largo.
  const largo = Math.round((Date.parse(`${f.hasta}T12:00:00`) - Date.parse(`${f.desde}T12:00:00`)) / DIA) + 1
  const ant = await numeros({ ...f, desde: sumarDias(f.desde, -largo), hasta: sumarDias(f.desde, -1) }, ahora)
  const db = await getDb()
  const { ts } = n
  const k = (valor: number, anterior: number | null): Kpi => ({ valor, anterior })
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
  const perdido = n.noVinieron.reduce((a, t) => a + t.precio, 0)
  const ticket = n.cobrados.length ? Math.round(n.facturado / n.cobrados.length) : 0
  const ocup = n.minDisp ? pct(n.minOcupados, n.minDisp) : 0
  const antPerdido = ant.noVinieron.reduce((a, t) => a + t.precio, 0)

  // Asistencia por día o por semana.
  const grupos = new Map<string, { etiqueta: string; vinieron: number; noVinieron: number; cancelaron: number; total: number }>()
  for (const t of ts) {
    const d = new Date(t.inicio)
    let clave: string, etiqueta: string
    if (f.agrupar === 'semana') {
      const lunes = new Date(d); lunes.setDate(d.getDate() - ((d.getDay() + 6) % 7))
      clave = local(lunes).slice(0, 10); etiqueta = `sem ${lunes.getDate()}/${lunes.getMonth() + 1}`
    } else { clave = fechaDe(t.inicio); etiqueta = `${DIAS_CORTOS[d.getDay()]} ${d.getDate()}` }
    const g = grupos.get(clave) ?? { etiqueta, vinieron: 0, noVinieron: 0, cancelaron: 0, total: 0 }
    g.total++
    if (t.estado === 'cancelado') g.cancelaron++
    else if (t.estado === 'no_vino') g.noVinieron++
    else if (paso(t, ahora)) g.vinieron++
    grupos.set(clave, g)
  }
  const asistencia = [...grupos.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, g]) => g)
  const peor = asistencia.filter(g => g.noVinieron > 0).sort((a, b) => b.noVinieron / b.total - a.noVinieron / a.total)[0] ?? null
  const conSena = n.pasados.filter(t => t.estado !== 'cancelado' && t.sena && ['pagada', 'aplicada', 'retenida', 'saldo'].includes(t.sena.estado))
  const sinSena = n.pasados.filter(t => t.estado !== 'cancelado' && !(t.sena && ['pagada', 'aplicada', 'retenida', 'saldo'].includes(t.sena.estado)))
  const tasa = (l: TurnoR[]) => (l.length ? Math.round((l.filter(t => t.estado === 'no_vino').length / l.length) * 100) : null)

  // Servicios más pedidos.
  type Serv = { id: number | null; nombre: string; turnos: number; facturado: number; planificado: number; reales: number[]; combos: Map<string, number> }
  const porServ = new Map<string, Serv>()
  const combos = new Map<string, number>()
  for (const t of ts) {
    if (t.servicios.length > 1) { const nom = t.servicios.map(s => s.nombre).join(' + '); combos.set(nom, (combos.get(nom) ?? 0) + 1) }
    const v = t.ventaId ? n.ventaDe.get(t.ventaId) : undefined
    for (const s of t.servicios) {
      const c = String(s.id ?? s.nombre)
      const x: Serv = porServ.get(c) ?? { id: s.id, nombre: s.nombre, turnos: 0, facturado: 0, planificado: s.duracion, reales: [], combos: new Map() }
      x.turnos++
      if (v && t.servicios.length === 1) x.facturado += v.total_final
      else if (v) x.facturado += Math.round(v.total_final / t.servicios.length)
      if (t.servicios.length === 1 && t.llegadaEn && v) x.reales.push(minutos(t.llegadaEn, v.fecha.length > 19 ? local(new Date(v.fecha)) : v.fecha))
      for (const o of t.servicios) if (o.nombre !== s.nombre) x.combos.set(o.nombre, (x.combos.get(o.nombre) ?? 0) + 1)
      porServ.set(c, x)
    }
  }
  const servicios = [...porServ.values()].sort((a, b) => b.turnos - a.turnos).map(x => {
    const top = [...x.combos].sort((a, b) => b[1] - a[1])[0]
    const reales = x.reales.filter(r => r > 0 && r < 600)
    return { id: x.id, nombre: x.nombre, turnos: x.turnos, facturado: x.facturado, planificado: x.planificado, real: reales.length ? Math.round(reales.reduce((a, b) => a + b, 0) / reales.length) : null,
      combinaCon: top ? { nombre: top[0], pct: pct(top[1], x.turnos) } : null }
  })
  const combo = [...combos].sort((a, b) => b[1] - a[1])[0]

  // Mapa de ocupación (día de la semana × hora).
  const ocupadoCelda = new Map<string, number>()
  for (const t of ts.filter(ocupaR)) {
    const a = new Date(t.inicio), b = new Date(t.fin)
    for (let m = a.getHours() * 60 + a.getMinutes(); m < b.getHours() * 60 + b.getMinutes(); m++) { const c = `${a.getDay()}|${Math.floor(m / 60)}`; ocupadoCelda.set(c, (ocupadoCelda.get(c) ?? 0) + 1) }
  }
  const horasSet = new Set<number>()
  for (const c of n.disp.porCelda.keys()) horasSet.add(Number(c.split('|')[1]))
  const horas = [...horasSet].sort((a, b) => a - b)
  const mapa: ReporteTurnos['mapa'] = []
  for (const dia of [1, 2, 3, 4, 5, 6, 0]) for (const hora of horas) {
    const dsp = n.disp.porCelda.get(`${dia}|${hora}`) ?? 0
    mapa.push({ dia, hora, pct: dsp ? Math.min(100, Math.round(((ocupadoCelda.get(`${dia}|${hora}`) ?? 0) / dsp) * 100)) : null })
  }
  const conDato = mapa.filter(c => c.pct !== null)
  const max = conDato.length ? conDato.reduce((a, b) => (b.pct! > a.pct! ? b : a)) : null
  const min = conDato.length ? conDato.reduce((a, b) => (b.pct! < a.pct! ? b : a)) : null
  const celda = (c: { dia: number; hora: number }) => `${DIAS[c.dia]} de ${c.hora} a ${c.hora + 1}`

  // Por profesional.
  const todosPros = await listarProfesionales({ todosLosLocales: true })
  const profesionales = n.pros.map(p => {
    const suyos = ts.filter(t => t.empleadoId === p.id)
    const ocupados = suyos.filter(ocupaR).reduce((a, t) => a + minutos(t.inicio, t.fin), 0)
    const disp = n.disp.porPro.get(p.id) ?? 0
    const atendidos = suyos.filter(t => t.atencionEn)
    const cob = suyos.filter(t => t.ventaId && n.ventaDe.has(t.ventaId))
    const fact = cob.reduce((a, t) => a + (n.ventaDe.get(t.ventaId!)?.total_final ?? 0), 0)
    const clientes = [...new Set(suyos.filter(t => vino(t, ahora) && t.clienteId).map(t => t.clienteId!))]
    return {
      id: p.id, nombre: todosPros.find(x => x.id === p.id)?.nombre ?? p.nombre, turnos: suyos.length, ocupacion: disp ? pct(ocupados, disp) : null,
      noVinieron: pct(suyos.filter(t => t.estado === 'no_vino').length, suyos.filter(t => paso(t, ahora) && t.estado !== 'cancelado').length),
      puntualidad: atendidos.length ? pct(atendidos.filter(t => minutos(t.inicio, t.atencionEn!) <= 10).length, atendidos.length) : null,
      facturado: fact, ticket: cob.length ? Math.round(fact / cob.length) : 0,
      vuelven: clientes.length ? clientes : null as number[] | null,
      comision: n.items.filter(i => i.empleado_id === p.id).reduce((a, i) => a + (i.comision ?? 0), 0),
    }
  })

  // Clientes: historial completo de los que vinieron en el período.
  const idsCli = [...new Set(n.vinieron.map(t => t.clienteId).filter((x): x is number => !!x))]
  const hist = idsCli.length ? await db.select<{ cliente_id: number; fecha_inicio: string; estado: string | null }[]>(
    `SELECT cliente_id, fecha_inicio, estado FROM citas WHERE cliente_id IN (${idsCli.map(x => entero(x, 'cliente')).join(',')}) ORDER BY fecha_inicio`) : []
  const vueltas = (cid: number) => hist.filter(h => h.cliente_id === cid && h.estado !== 'cancelado' && h.estado !== 'no_vino').map(h => h.fecha_inicio)
  let nuevos = 0
  const vuelve60 = (cid: number, desdeFecha: string) => vueltas(cid).some(x => x > desdeFecha && Date.parse(x) - Date.parse(desdeFecha) <= 60 * DIA)
  let conVuelta = 0
  const intervalos: number[] = []
  for (const cid of idsCli) {
    const v = vueltas(cid)
    if (v[0] && v[0] >= `${f.desde}T00:00:00`) nuevos++
    // Vuelve antes de 60 días: después de la primera visita del período.
    const primera = n.vinieron.filter(t => t.clienteId === cid).map(t => t.inicio).sort()[0]
    if (primera && vuelve60(cid, primera)) conVuelta++
    for (let i = 1; i < v.length; i++) intervalos.push((Date.parse(v[i]) - Date.parse(v[i - 1])) / DIA)
  }
  for (const p of profesionales) {
    const cl = p.vuelven as number[] | null
    ;(p as { vuelven: number | null }).vuelven = cl && cl.length ? pct(cl.filter(cid => { const pr = ts.filter(t => t.empleadoId === p.id && t.clienteId === cid && vino(t, ahora)).map(t => t.inicio).sort()[0]; return pr && vuelve60(cid, pr) }).length, cl.length) : null
  }
  const faltas = new Map<number, number>()
  for (const t of n.noVinieron) if (t.clienteId) faltas.set(t.clienteId, (faltas.get(t.clienteId) ?? 0) + 1)
  const hace45 = local(new Date(ahora.getTime() - 45 * DIA))
  const riesgo = await db.select<{ id: number; nombre: string }[]>(
    `SELECT c.id, c.nombre FROM clientes c
      WHERE (SELECT MAX(fecha_inicio) FROM citas ci WHERE ci.cliente_id = c.id AND COALESCE(ci.estado, 'reservado') NOT IN ('cancelado', 'no_vino') AND ci.fecha_inicio <= ? AND ${delLocal('ci')}) < ?
        AND NOT EXISTS (SELECT 1 FROM citas ci WHERE ci.cliente_id = c.id AND ci.fecha_inicio > ? AND COALESCE(ci.estado, 'reservado') NOT IN ('cancelado', 'no_vino'))
      ORDER BY c.nombre`, [local(ahora), hace45, local(ahora)])

  // Cómo reservan, anticipación, lista de espera y series.
  const mostr = ts.filter(t => t.origen !== 'whatsapp' && t.origen !== 'online').length
  const wsp = ts.filter(t => t.origen === 'whatsapp').length
  const antic = ts.filter(t => t.creadoEn).map(t => (new Date(t.inicio).getTime() - new Date(t.creadoEn).getTime()) / DIA).filter(x => x >= 0)
  const espera = await db.select<{ total: number; convertidos: number | null }[]>(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN estado = 'asignado' THEN 1 ELSE 0 END) AS convertidos FROM lista_espera l WHERE substr(l.creado_en, 1, 10) BETWEEN ? AND ? AND ${delLocal('l')}`, [f.desde, f.hasta])
  const series = await db.select<{ n: number }[]>(
    `SELECT COUNT(DISTINCT c.serie_id) AS n FROM citas c WHERE c.serie_id IS NOT NULL AND c.fecha_inicio > ? AND COALESCE(c.estado, 'reservado') IN ('reservado', 'confirmado') AND ${delLocal('c')}`, [local(ahora)])

  // Plata.
  const productos = n.items.filter(i => i.tipo_item !== 'servicio').reduce((a, i) => a + i.subtotal, 0)
  const senasCobradas = ts.filter(t => t.sena && ['pagada', 'aplicada', 'retenida', 'saldo', 'devuelta'].includes(t.sena.estado)).reduce((a, t) => a + t.sena!.monto, 0)
  const senasRetenidas = ts.filter(t => t.sena?.estado === 'retenida').reduce((a, t) => a + t.sena!.monto, 0)
  const [ins] = await db.select<{ c: number | null }[]>(
    `SELECT SUM(m.cantidad * COALESCE(p.precio_costo, 0)) AS c FROM movimientos_stock m JOIN productos p ON p.id = m.producto_id
      WHERE m.motivo LIKE 'Consumo de servicio%' AND substr(m.fecha, 1, 10) BETWEEN ? AND ? AND ${f.local ? sqlAlcance({ tipo: 'local', localId: f.local }, 'm') : '1'}`, [f.desde, f.hasta])
  const comisiones = n.items.reduce((a, i) => a + (i.comision ?? 0), 0)

  return {
    desde: f.desde, hasta: f.hasta,
    kpis: {
      agendados: k(ts.length, ant.ts.length), vinieron: k(n.vinieron.length, ant.vinieron.length), noVinieron: k(n.noVinieron.length, ant.noVinieron.length),
      cancelaron: k(n.cancelaron.length, ant.cancelaron.length), ocupacion: k(ocup, ant.minDisp ? pct(ant.minOcupados, ant.minDisp) : null),
      facturado: k(n.facturado, ant.facturado), ticket: k(ticket, ant.cobrados.length ? Math.round(ant.facturado / ant.cobrados.length) : null), perdido: k(perdido, antPerdido),
    },
    // Cancelaron con más de 24 h de aviso (de los que tienen la hora de cancelación).
    cancelaronConAviso: n.cancelaron.filter(t => t.canceladoEn).length
      ? pct(n.cancelaron.filter(t => t.canceladoEn && new Date(t.inicio).getTime() - new Date(t.canceladoEn).getTime() > DIA).length, n.cancelaron.filter(t => t.canceladoEn).length) : 0,
    senasRetenidas,
    asistencia, peorDia: peor ? { etiqueta: peor.etiqueta, noVinieron: peor.noVinieron, total: peor.total } : null,
    ausenciaConSena: tasa(conSena), ausenciaSinSena: tasa(sinSena),
    servicios, comboMasFrecuente: combo ? { nombre: combo[0], veces: combo[1] } : null,
    mapa, horas, pico: max && max.pct ? celda(max) : null, vacio: min && max && min !== max ? celda(min) : null,
    profesionales: profesionales as ReporteTurnos['profesionales'],
    clientes: {
      nuevos, recurrentes: idsCli.length - nuevos, retorno60: idsCli.length ? pct(conVuelta, idsCli.length) : null,
      cadaDias: intervalos.length ? Math.round(intervalos.reduce((a, b) => a + b, 0) / intervalos.length) : null,
      faltadores: [...faltas.values()].filter(x => x >= 2).length, enRiesgo: riesgo,
    },
    origen: { mostrador: mostr, whatsapp: wsp },
    anticipacionDias: antic.length ? Math.round((antic.reduce((a, b) => a + b, 0) / antic.length) * 10) / 10 : null,
    espera: { convertidos: espera[0]?.convertidos ?? 0, total: espera[0]?.total ?? 0 },
    repetidosActivos: series[0]?.n ?? 0,
    plata: { facturado: n.facturado, productos, senasCobradas, senasRetenidas, perdido, insumos: Math.round(ins?.c ?? 0), comisiones },
  }
}

/** "▲ 8 % contra el período anterior". */
export function comparacion(k: Kpi, puntos = false): string {
  if (k.anterior === null || k.anterior === undefined) return 'Sin datos del período anterior'
  if (puntos) { const d = k.valor - k.anterior; return d === 0 ? 'Igual que el período anterior' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} punto${Math.abs(d) === 1 ? '' : 's'}` }
  if (!k.anterior) return k.valor ? '▲ contra 0 en el período anterior' : 'Igual que el período anterior'
  const p = Math.round(((k.valor - k.anterior) / k.anterior) * 100)
  return p === 0 ? 'Igual que el período anterior' : `${p > 0 ? '▲' : '▼'} ${Math.abs(p)} % contra el período anterior`
}
