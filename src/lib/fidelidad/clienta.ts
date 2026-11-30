import { getDb } from '../../db'
import { calcularMetricas, fechaLocal, type EstadoClienta } from './metricas'
import { listarProgramas, nivelPorVisitas, textoPremio, type Programa } from './programas'

// Lo de fidelidad de una clienta para mostrar (turno nuevo, ficha, ticket): estado, ritmo, nivel y
// sus tarjetas.

export interface Tarjeta {
  programa: Programa
  /** Sellos o puntos que tiene (saldo). */
  saldo: number
  /** Sellos: cuántos hacen falta para el premio. */
  total: number | null
  /** Premios usados de esta tarjeta y cuánto se ahorró (centavos). */
  usados: number
  ahorro: number
}

export interface ResumenClienta {
  estado: EstadoClienta | null
  visitas: number
  ritmo: number | null
  nivel: { nombre: string; pct: number; aplica: 'servicios' | 'todo' } | null
  tarjetas: Tarjeta[]
}

export async function resumenClienta(clienteId: number, hoy = fechaLocal(new Date())): Promise<ResumenClienta> {
  const db = await getDb()
  const [m] = await calcularMetricas([clienteId], hoy)
  const programas = await listarProgramas(true)
  const saldos = new Map((await db.select<{ programa_id: number; saldo: number }[]>(
    'SELECT programa_id, SUM(cantidad) AS saldo FROM fidelidad_movimientos WHERE cliente_id = ? GROUP BY programa_id', [clienteId])).map(x => [x.programa_id, x.saldo ?? 0]))
  const usos = new Map((await db.select<{ programa_id: number; n: number; ahorro: number }[]>(
    `SELECT i.premio_programa_id AS programa_id, COUNT(*) AS n, SUM(i.premio_ahorro) AS ahorro FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
      WHERE v.cliente_id = ? AND i.premio_programa_id IS NOT NULL GROUP BY i.premio_programa_id`, [clienteId])).map(x => [x.programa_id, x]))
  let nivel: ResumenClienta['nivel'] = null
  const tarjetas: Tarjeta[] = []
  for (const p of programas) {
    if (p.tipo === 'niveles') {
      const n = nivelPorVisitas(p.config, m?.visitas12m ?? 0).nivel
      if (n && !nivel) nivel = { nombre: n.nombre, pct: n.pct, aplica: p.config.aplica }
      continue
    }
    if (p.tipo === 'cumple') continue
    tarjetas.push({ programa: p, saldo: Math.max(0, saldos.get(p.id) ?? 0), total: p.tipo === 'sellos' ? p.config.sellos : null, usados: usos.get(p.id)?.n ?? 0, ahorro: usos.get(p.id)?.ahorro ?? 0 })
  }
  return { estado: m?.estado ?? null, visitas: m?.visitas ?? 0, ritmo: m?.ritmo ?? null, nivel, tarjetas }
}

/** Líneas de fidelidad para el ticket (tarjeta de sellos y nivel), de los premios con "Mostrarlo en el ticket". */
export async function lineasTicketFidelidad(clienteId: number): Promise<string[][]> {
  const r = await resumenClienta(clienteId)
  const bloques: string[][] = []
  for (const t of r.tarjetas) {
    if (!t.programa.mostrarTicket) continue
    if (t.programa.tipo === 'sellos' && t.total) {
      const tiene = Math.min(t.saldo, t.total), falta = t.total - tiene
      const corto = (t.programa.servicioNombre ?? 'servicio').toLowerCase()
      bloques.push([
        `TU TARJETA · ${t.programa.nombre.toUpperCase()}`,
        `${Array.from({ length: t.total }, (_, i) => (i < tiene ? '●' : '○')).join(' ')} 🎁`,
        falta === 0 ? `¡Tu próximo ${corto} tiene premio: ${textoPremio(t.programa).toLowerCase()}!` : `¡Te ${falta === 1 ? 'falta' : 'faltan'} ${falta} ${corto}${falta === 1 ? '' : 's'} para el premio!`,
      ])
    } else if (t.programa.tipo === 'puntos') {
      bloques.push([`TUS PUNTOS: ${t.saldo}`, textoPremio(t.programa)])
    }
  }
  const niveles = (await listarProgramas(true)).find(p => p.tipo === 'niveles' && p.mostrarTicket)
  if (r.nivel && niveles) bloques.push([`Nivel ${r.nivel.nombre.toUpperCase()} · ${r.nivel.pct} % en ${r.nivel.aplica === 'servicios' ? 'servicios' : 'todo'}`])
  return bloques
}

export interface MovimientoFidelidad { id: number; fecha: string; tipo: string; cantidad: number; programa: string; programaTipo: string; motivo: string | null; usuario: string | null; servicio: string | null; profesional: string | null }

/** Movimientos de premios de la clienta (el más nuevo primero). */
export async function movimientosDe(clienteId: number, limite = 30): Promise<MovimientoFidelidad[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; fecha: string; tipo: string; cantidad: number; programa: string; programa_tipo: string; motivo: string | null; usuario: string | null; servicio: string | null; profesional: string | null }[]>(
    `SELECT m.id, m.fecha, m.tipo, m.cantidad, p.nombre AS programa, p.tipo AS programa_tipo, m.motivo, m.usuario, i.nombre AS servicio, e.nombre AS profesional
       FROM fidelidad_movimientos m JOIN fidelidad_programas p ON p.id = m.programa_id
       LEFT JOIN items_venta_pos i ON i.uid = m.venta_linea_uid LEFT JOIN empleados e ON e.id = i.empleado_id
      WHERE m.cliente_id = ? ORDER BY m.fecha DESC, m.id DESC LIMIT ?`, [clienteId, limite])
  return f.map(x => ({ id: x.id, fecha: x.fecha, tipo: x.tipo, cantidad: x.cantidad, programa: x.programa, programaTipo: x.programa_tipo, motivo: x.motivo, usuario: x.usuario, servicio: x.servicio, profesional: x.profesional }))
}

/** Premios usados por la clienta: cuántos y cuánto se ahorró (centavos). */
export async function premiosUsadosDe(clienteId: number): Promise<{ usos: number; ahorro: number }> {
  const db = await getDb()
  const [r] = await db.select<{ n: number; ahorro: number | null }[]>(
    `SELECT COUNT(DISTINCT i.venta_id || ':' || i.premio_programa_id) AS n, SUM(i.premio_ahorro) AS ahorro FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
      JOIN fidelidad_programas p ON p.id = i.premio_programa_id WHERE v.cliente_id = ? AND p.tipo <> 'niveles'`, [clienteId])
  return { usos: r?.n ?? 0, ahorro: r?.ahorro ?? 0 }
}

export interface FilaFidelidad {
  visitas: number
  ritmo: number | null
  ultima: string | null
  estado: import('./metricas').EstadoClienta | null
  profesional: string | null
  /** "🎁 Corte gratis", "Le falta 1 corte", "3 de 6 cortes", "Oro", "Vencieron 4 sellos". */
  premio: string
  premioListo: boolean
  faltaUno: boolean
  nivel: string | null
}

/** Lo de fidelidad de todas las clientas, para la lista de Clientes (de las métricas guardadas). */
export async function fidelidadDeLista(): Promise<{ porCliente: Map<number, FilaFidelidad>; cuenta: Record<string, number> }> {
  const { recalcularDelDia } = await import('./metricas')
  await recalcularDelDia()
  const db = await getDb()
  const metricas = await db.select<{ cliente_id: number; visitas: number; visitas_12m: number; ritmo: number | null; ultima: string | null; estado: string | null; profesional: string | null }[]>(
    'SELECT cliente_id, visitas, visitas_12m, ritmo, ultima, estado, profesional FROM fidelidad_metricas')
  const programas = await listarProgramas(true)
  const saldos = await db.select<{ cliente_id: number; programa_id: number; saldo: number; ultimo_tipo: string | null; vencio: number }[]>(
    `SELECT cliente_id, programa_id, SUM(cantidad) AS saldo,
            (SELECT m2.tipo FROM fidelidad_movimientos m2 WHERE m2.cliente_id = m.cliente_id AND m2.programa_id = m.programa_id ORDER BY m2.fecha DESC, m2.id DESC LIMIT 1) AS ultimo_tipo,
            -SUM(CASE WHEN tipo = 'vencimiento' THEN cantidad ELSE 0 END) AS vencio
       FROM fidelidad_movimientos m GROUP BY cliente_id, programa_id`)
  const porSaldo = new Map<number, typeof saldos>()
  for (const s of saldos) porSaldo.set(s.cliente_id, [...(porSaldo.get(s.cliente_id) ?? []), s])
  const niveles = programas.find(p => p.tipo === 'niveles')
  const porCliente = new Map<number, FilaFidelidad>()
  const cuenta: Record<string, number> = { nueva: 0, frecuente: 0, riesgo: 0, perdida: 0 }
  for (const m of metricas) {
    const nivel = niveles?.tipo === 'niveles' ? nivelPorVisitas(niveles.config, m.visitas_12m).nivel?.nombre ?? null : null
    let premio = '', listo = false, falta = false, mejor = -1
    for (const s of porSaldo.get(m.cliente_id) ?? []) {
      const p = programas.find(x => x.id === s.programa_id)
      if (!p || p.tipo !== 'sellos') continue
      const corto = (p.servicioNombre ?? 'servicio').toLowerCase()
      if (s.saldo >= p.config.sellos) { premio = `🎁 ${textoPremio(p)}`; listo = true; mejor = 99; continue }
      if (listo) continue
      if (s.saldo === p.config.sellos - 1 && mejor < 98) { premio = `Le falta 1 ${corto}`; falta = true; mejor = 98; continue }
      if (s.saldo > 0 && s.saldo / p.config.sellos > mejor / 100 && mejor < 98) { premio = `${s.saldo} de ${p.config.sellos} ${corto}${p.config.sellos === 1 ? '' : 's'}`; mejor = Math.round((s.saldo / p.config.sellos) * 100) }
      if (s.saldo <= 0 && s.ultimo_tipo === 'vencimiento' && !premio) premio = `Vencieron ${s.vencio} sellos`
    }
    if (!premio && nivel) premio = nivel
    porCliente.set(m.cliente_id, { visitas: m.visitas, ritmo: m.ritmo, ultima: m.ultima, estado: (m.estado as FilaFidelidad['estado']) ?? null, profesional: m.profesional, premio, premioListo: listo, faltaUno: falta, nivel })
    if (m.estado && m.estado in cuenta) cuenta[m.estado]++
  }
  return { porCliente, cuenta }
}
