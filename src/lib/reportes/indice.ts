import { filtroAlcance, filtroGastos, stockEnAlcance } from '../alcance'
import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { formatMinutos } from '../time'
import { crearConversor } from '../finanzas/conversion'
import { leerDatosConversion } from '../finanzas/cotizaciones'
import { localVisto, sqlTurnosDelLocal } from '../agenda/localTurnos'

// El índice de Reportes (Reportes.dc.html): el número principal de cada reporte en el período
// y las ventas de los últimos 12 meses en pesos de hoy (ajustadas por IPC si está guardado).

export interface NumerosIndice {
  ventas: string
  caja: string
  inventario: string
  ot: string
  clientes: string
  rrhh: string
  /** 39c: turnos del período. */
  turnos: string
}

const millones = (c: number) => {
  const p = c / 100
  if (Math.abs(p) >= 1e6) return `$ ${(p / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 2 })} M`
  return formatearPesos(c, { sinCentavosSiCero: true })
}

export async function numerosDelIndice(desde: string, hasta: string): Promise<NumerosIndice> {
  // Multi-local (3.9.0): del alcance elegido en Reportes; con 1 PC, "1".
  const A = await filtroAlcance('reportes'), Ag = await filtroGastos('reportes'), S = await stockEnAlcance('reportes')
  const db = await getDb()
  const entre = `substr(fecha, 1, 10) >= ? AND substr(fecha, 1, 10) <= ?`
  const p = [desde, hasta]
  const [[v], [c], [g], [inv], [pres], [cli], [hx]] = await Promise.all([
    db.select<{ t: number | null; n: number }[]>(`SELECT SUM(total_final) AS t, COUNT(*) AS n FROM ventas_pos WHERE ${entre} AND ${A}`, p),
    db.select<{ t: number | null }[]>(`SELECT SUM(monto) AS t FROM cobros_caja WHERE ${entre} AND ${A}`, p),
    db.select<{ t: number | null }[]>(`SELECT SUM(monto) AS t FROM gastos_operativos WHERE ${entre} AND ${Ag}`, p),
    db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM productos WHERE COALESCE(activo, 1) = 1 AND tipo = 'simple' AND ${S} <= COALESCE(stock_minimo, 0) AND COALESCE(stock_minimo, 0) > 0`),
    db.select<{ enviados: number; aprobados: number }[]>(
      `SELECT SUM(CASE WHEN estado <> 'borrador' THEN 1 ELSE 0 END) AS enviados, SUM(CASE WHEN estado IN ('aprobado', 'convertido') THEN 1 ELSE 0 END) AS aprobados
         FROM presupuestos WHERE substr(creado_en, 1, 10) >= ? AND substr(creado_en, 1, 10) <= ?`, p),
    db.select<{ n: number }[]>(`SELECT COUNT(DISTINCT cliente_id) AS n FROM ventas_pos WHERE cliente_id IS NOT NULL AND ${entre} AND ${A}`, p),
    db.select<{ m: number | null }[]>(`SELECT SUM(minutos_extra) AS m FROM horas_extras WHERE ${entre}`, p),
  ])
  const [tu] = await db.select<{ n: number; nv: number | null }[]>(
    `SELECT COUNT(*) AS n, SUM(CASE WHEN estado = 'no_vino' THEN 1 ELSE 0 END) AS nv FROM citas c
      WHERE substr(c.fecha_inicio, 1, 10) >= ? AND substr(c.fecha_inicio, 1, 10) <= ? AND EXISTS (SELECT 1 FROM cita_servicios s WHERE s.cita_id = c.id)
        AND ${sqlTurnosDelLocal(await localVisto('reportes'), 'c')}`, p)
  const resultado = (c?.t ?? 0) - (g?.t ?? 0)
  const tasa = pres?.enviados ? Math.round(((pres.aprobados ?? 0) / pres.enviados) * 100) : null
  return {
    ventas: `${millones(v?.t ?? 0)} · ${v?.n ?? 0} venta${v?.n === 1 ? '' : 's'}`,
    caja: `Resultado: ${millones(resultado)}`,
    inventario: `${inv?.n ?? 0} con stock bajo`,
    ot: tasa === null ? 'Sin presupuestos enviados' : `${tasa}% de aprobación`,
    clientes: `${cli?.n ?? 0} compraron`,
    rrhh: hx?.m ? `${formatMinutos(hx.m)} de horas extra` : 'Sin horas extra',
    turnos: tu?.n ? `${tu.n} turno${tu.n === 1 ? '' : 's'}${tu.nv ? ` · ${tu.nv} no vinieron` : ''}` : 'Sin turnos',
  }
}

export interface MesVentas { mes: string; etiqueta: string; valor: number; nominal: number }

const CORTOS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']

/** Ventas de los últimos 12 meses; con IPC guardado, en pesos del último mes publicado. */
export async function ventasDoceMeses(): Promise<{ meses: MesVentas[]; leyenda: string }> {
  const db = await getDb()
  const hoy = new Date()
  const inicio = new Date(hoy.getFullYear(), hoy.getMonth() - 11, 1)
  const desde = `${inicio.getFullYear()}-${String(inicio.getMonth() + 1).padStart(2, '0')}-01`
  const filas = await db.select<{ mes: string; t: number }[]>(
    `SELECT substr(fecha, 1, 7) AS mes, SUM(total_final) AS t FROM ventas_pos WHERE substr(fecha, 1, 10) >= ? AND ${await filtroAlcance('reportes')} GROUP BY mes`, [desde])
  const por = new Map(filas.map(f => [f.mes, f.t]))
  let conv = crearConversor('nominal', null, 'mep')
  try { conv = crearConversor('real', await leerDatosConversion(), 'mep') } catch { /* sin datos: nominal */ }
  const meses: MesVentas[] = []
  for (let i = 0; i < 12; i++) {
    const d = new Date(inicio.getFullYear(), inicio.getMonth() + i, 1)
    const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const nominal = por.get(mes) ?? 0
    meses.push({ mes, etiqueta: CORTOS[d.getMonth()], nominal, valor: conv.convertir(nominal, `${mes}-15`) })
  }
  return { meses, leyenda: conv.lente === 'real' ? `${conv.leyenda}: ajustado por inflación para que los meses se puedan comparar` : 'En pesos de cada mes (sin datos de inflación guardados)' }
}
