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
