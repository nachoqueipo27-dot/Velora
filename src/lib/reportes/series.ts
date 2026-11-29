import { filtroAlcance } from '../alcance'
import { getDb } from '../../db'

// Series para los gráficos de Reportes (ventas del POS; montos en centavos).

const MESES_CORTOS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']

export interface PuntoSerie { clave: string; etiqueta: string; valor: number; ventas: number }

/** Ventas por día (períodos de hasta 62 días) o por mes, entre 'YYYY-MM-DD' y 'YYYY-MM-DD'. */
export async function ventasEnElTiempo(desde: string, hasta: string): Promise<{ porMes: boolean; puntos: PuntoSerie[] }> {
  const db = await getDb()
  const dias = Math.round((new Date(hasta).getTime() - new Date(desde).getTime()) / 86400000) + 1
  const porMes = dias > 62
  const largo = porMes ? 7 : 10
  const filas = await db.select<{ k: string; total: number; n: number }[]>(
    `SELECT substr(fecha, 1, ${largo}) AS k, SUM(total_final) AS total, COUNT(*) AS n
       FROM ventas_pos WHERE substr(fecha, 1, 10) >= ? AND substr(fecha, 1, 10) <= ? AND ${await filtroAlcance('reportes')} GROUP BY k ORDER BY k`, [desde, hasta])
  const m = new Map(filas.map(f => [f.k, f]))
  const puntos: PuntoSerie[] = []
  if (porMes) {
    const d = new Date(`${desde.slice(0, 7)}-01T12:00:00`)
    const fin = hasta.slice(0, 7)
    while (true) {
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      if (k > fin) break
      const f = m.get(k)
      puntos.push({ clave: k, etiqueta: MESES_CORTOS[d.getMonth()], valor: f?.total ?? 0, ventas: f?.n ?? 0 })
      d.setMonth(d.getMonth() + 1)
    }
  } else {
    const d = new Date(`${desde}T12:00:00`)
    for (let i = 0; i < dias; i++) {
      const k = d.toISOString().slice(0, 10)
      const f = m.get(k)
      puntos.push({ clave: k, etiqueta: String(d.getDate()), valor: f?.total ?? 0, ventas: f?.n ?? 0 })
      d.setDate(d.getDate() + 1)
    }
  }
  return { porMes, puntos }
}
