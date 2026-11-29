import { getDb } from '../../db'
import { EFECTO_SALDO_SQL } from './sql'
import { resumenFinanzas, rangoDelMes, type ResumenFinanzas } from './resumen'
import { sqlAlcance, type Alcance } from '../alcance'
import { leerInfoCajas, type InfoCajas } from '../miCaja'
import { ultimaListaVista } from '../dispositivos'
import type { ModuleId } from '../../store/navigationStore'

// Finanzas con varios locales (FinanzasLocales.dc.html, desde 3.9.0): la tabla de cada local, las
// ventas por semana, los cierres de todas las cajas, el efectivo de cada caja y "Para mirar".
// Todo sale de las filas sincronizadas de cada caja (movimientos_fin, cierres_caja, …).

export interface CajaHoy { nombre: string; estado: 'abierta' | 'cerrada' | 'sin_abrir'; enLinea: boolean | null }
export interface FilaLocal {
  localId: string
  nombre: string
  r: ResumenFinanzas
  /** Variación del resultado contra el mes anterior (%), o null sin dato. */
  variacion: number | null
  cajas: CajaHoy[]
}

const mesAnterior = (mes: string) => {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(a, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
export const variacion = (hoy: number, antes: number): number | null => (antes !== 0 ? Math.round(((hoy - antes) / Math.abs(antes)) * 100) : null)

const nombreCaja = (c: InfoCajas['cajas'][number]) => (c.nroCaja ? `Caja ${c.nroCaja}` : c.nombre ?? 'Caja')

/** Estado de hoy de cada caja: abierta (apertura sin cierre), cerrada o sin abrir; en línea según la presencia. */
async function cajasHoy(info: InfoCajas): Promise<Map<string, CajaHoy>> {
  const db = await getDb()
  const hoy = new Date().toISOString().slice(0, 10)
  const [ap, ci, lista] = await Promise.all([
    db.select<{ d: string }[]>('SELECT DISTINCT dispositivo_uid AS d FROM aperturas_caja WHERE fecha = ?', [hoy]),
    db.select<{ d: string }[]>('SELECT DISTINCT dispositivo_uid AS d FROM cierres_caja WHERE fecha = ?', [hoy]),
    ultimaListaVista(),
  ])
  const abiertas = new Set(ap.map(x => x.d)), cerradas = new Set(ci.map(x => x.d))
  const m = new Map<string, CajaHoy>()
  for (const c of info.cajas) {
    const d = lista?.dispositivos.find(x => x.id_equipo === c.equipo)
    m.set(c.equipo, {
      nombre: nombreCaja(c), enLinea: d ? d.en_linea : null,
      estado: cerradas.has(c.equipo) ? 'cerrada' : abiertas.has(c.equipo) ? 'abierta' : 'sin_abrir',
    })
  }
  return m
}

/** Una fila por local (con su variación y sus cajas de hoy) y la fila Todos. */
export async function finanzasPorLocal(mes: string): Promise<{ filas: FilaLocal[]; todos: ResumenFinanzas; variacionTodos: number | null }> {
  const info = await leerInfoCajas()
  const { desde, hasta } = rangoDelMes(mes)
  const ant = rangoDelMes(mesAnterior(mes))
  const estado = await cajasHoy(info)
  const filas: FilaLocal[] = []
  for (const l of info.locales) {
    const a: Alcance = { tipo: 'local', localId: l.id }
    const [r, rAnt] = await Promise.all([resumenFinanzas(desde, hasta, undefined, a), resumenFinanzas(ant.desde, ant.hasta, undefined, a)])
    filas.push({
      localId: l.id, nombre: l.nombre, r, variacion: variacion(r.resultado, rAnt.resultado),
      cajas: info.cajas.filter(c => c.localId === l.id).map(c => estado.get(c.equipo)!).filter(Boolean),
    })
  }
  const [todos, todosAnt] = await Promise.all([resumenFinanzas(desde, hasta), resumenFinanzas(ant.desde, ant.hasta)])
  return { filas, todos, variacionTodos: variacion(todos.resultado, todosAnt.resultado) }
}

/** Resumen del mes anterior en el mismo alcance (para comparar las 4 tarjetas). */
export async function resumenMesAnterior(mes: string, alcance: Alcance): Promise<ResumenFinanzas> {
  const { desde, hasta } = rangoDelMes(mesAnterior(mes))
  return resumenFinanzas(desde, hasta, undefined, alcance)
}

export interface SemanaVentas { etiqueta: string; porLocal: Record<string, number> }

/** Ventas (cobros brutos) por semana del mes, de cada local del alcance. */
export async function ventasPorSemana(mes: string, alcance: Alcance): Promise<{ semanas: SemanaVentas[]; locales: { id: string; nombre: string }[] }> {
  const db = await getDb()
  const info = await leerInfoCajas()
  const { desde, hasta } = rangoDelMes(mes)
  const filas = await db.select<{ dia: string; local_id: string; v: number }[]>(
    `SELECT substr(f.fecha, 1, 10) AS dia, f.local_id, SUM(f.monto) AS v FROM movimientos_fin f
      WHERE f.tipo = 'ingreso' AND f.origen IN ('cobro', 'cobro_deuda') AND substr(f.fecha, 1, 10) BETWEEN ? AND ? AND ${sqlAlcance(alcance, 'f')}
      GROUP BY dia, f.local_id`, [desde, hasta])
  const locales = info.locales.filter(l => alcance.tipo === 'todos' || l.id === alcance.localId).map(l => ({ id: l.id, nombre: l.nombre }))
  const ultimo = Number(hasta.slice(8, 10))
  const mesCorto = new Date(`${mes}-01T12:00:00`).toLocaleDateString('es-AR', { month: 'short' }).replace('.', '')
  const cortes = [[1, 7], [8, 14], [15, 21], [22, ultimo]]
  const semanas = cortes.map(([a, b]) => ({ etiqueta: `${a}–${b} ${mesCorto}`, porLocal: Object.fromEntries(locales.map(l => [l.id, 0])) as Record<string, number> }))
  for (const f of filas) {
    const d = Number(f.dia.slice(8, 10))
    const i = cortes.findIndex(([a, b]) => d >= a && d <= b)
    if (i >= 0 && f.local_id in semanas[i].porLocal) semanas[i].porLocal[f.local_id] += f.v
  }
  return { semanas, locales }
}

export interface CierreDeCaja {
  id: number; fecha: string; local: string; caja: string; cajero: string
  esperado: number; contado: number; diferencia: number
}

/** Cierres de todas las cajas del alcance (los últimos primero). */
export async function cierresDeTodas(mes: string, alcance: Alcance, limite = 30): Promise<CierreDeCaja[]> {
  const db = await getDb()
  const info = await leerInfoCajas()
  const { desde, hasta } = rangoDelMes(mes)
  const filas = await db.select<any[]>(
    `SELECT id, fecha, cerrado_por, dispositivo_uid, local_id, COALESCE(efectivo_esperado, total_efectivo, 0) AS esperado,
            COALESCE(efectivo_contado, total_efectivo, 0) AS contado,
            COALESCE(diferencia_efectivo, 0) + COALESCE(diferencia_transferencia, 0) + COALESCE(diferencia_tarjeta, 0) + COALESCE(diferencia_mp, 0) AS diferencia
       FROM cierres_caja WHERE fecha BETWEEN ? AND ? AND ${sqlAlcance(alcance)} ORDER BY fecha DESC, id DESC LIMIT ?`, [desde, hasta, limite])
  return filas.map(f => {
    const c = info.cajas.find(x => x.equipo === f.dispositivo_uid)
    return {
      id: f.id, fecha: f.fecha, cajero: f.cerrado_por, esperado: f.esperado, contado: f.contado, diferencia: f.diferencia,
      local: info.locales.find(l => l.id === f.local_id)?.nombre ?? 'Local', caja: c ? nombreCaja(c) : 'Caja',
    }
  })
}

export interface EfectivoDeCaja { nombre: string; local: string; saldo: number }

/**
 * El efectivo es de cada caja: el saldo de las cuentas de efectivo, separado por la caja que movió
 * la plata (más lo que no es de ninguna caja: el saldo inicial cargado en Finanzas). La suma es el
 * saldo de la cuenta.
 */
export async function efectivoPorCaja(alcance: Alcance): Promise<{ cajas: EfectivoDeCaja[]; total: number }> {
  const db = await getDb()
  const info = await leerInfoCajas()
  const filas = await db.select<{ d: string | null; local_id: string | null; s: number }[]>(
    `SELECT f.dispositivo_uid AS d, f.local_id, SUM(${EFECTO_SALDO_SQL}) AS s FROM movimientos_fin f JOIN cuentas k ON k.id = f.cuenta_id
      WHERE k.tipo = 'efectivo' AND k.activa = 1 AND (k.fecha_saldo_inicial IS NULL OR f.fecha >= k.fecha_saldo_inicial) AND ${sqlAlcance(alcance, 'f')}
      GROUP BY f.dispositivo_uid, f.local_id`)
  const inicial = alcance.tipo === 'todos'
    ? (await db.select<{ s: number | null }[]>(`SELECT SUM(saldo_inicial) AS s FROM cuentas WHERE tipo = 'efectivo' AND activa = 1`))[0]?.s ?? 0
    : 0
  const cajas: EfectivoDeCaja[] = filas.map(f => {
    const c = info.cajas.find(x => x.equipo === f.d)
    return { nombre: c ? nombreCaja(c) : 'Otra caja', local: info.locales.find(l => l.id === f.local_id)?.nombre ?? '', saldo: f.s }
  }).sort((a, b) => a.local.localeCompare(b.local) || a.nombre.localeCompare(b.nombre))
  if (inicial) cajas.push({ nombre: 'Saldo inicial', local: 'sin caja', saldo: inicial })
  return { cajas, total: cajas.reduce((s, c) => s + c.saldo, 0) }
}

export interface AvisoLocal { clave: string; texto: string; tono: 'alerta' | 'error'; ir: { modulo: ModuleId; seccion?: string } }

/** "Para mirar": lo que conviene revisar de todos los locales, cada uno con adónde ir. */
export async function paraMirar(alcance: Alcance, cobrosMPSinCaja = 0): Promise<AvisoLocal[]> {
  const db = await getDb()
  const info = await leerInfoCajas()
  const avisos: AvisoLocal[] = []
  const nombreLocal = (id: string | null) => info.locales.find(l => l.id === id)?.nombre ?? 'otro local'
  const hace = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10)

  // Diferencias de caja de los últimos 7 días.
  for (const c of await cierresDeTodas(new Date().toISOString().slice(0, 7), alcance, 60)) {
    if (c.fecha >= hace(7) && c.diferencia !== 0) {
      avisos.push({ clave: `dif-${c.id}`, tono: Math.abs(c.diferencia) >= 100000 ? 'error' : 'alerta', ir: { modulo: 'finanzas' },
        texto: `Diferencia de ${(c.diferencia > 0 ? '+' : '−')}$ ${Math.abs(c.diferencia / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })} en el cierre de ${c.local} · ${c.caja} (${c.fecha.split('-').reverse().join('/')}, ${c.cajero})` })
    }
  }
  // Stock negativo o bajo en otro local.
  const otros = await db.select<{ local_id: string; negativos: number; bajos: number }[]>(
    `SELECT s.local_id, SUM(CASE WHEN s.cantidad < 0 THEN 1 ELSE 0 END) AS negativos,
            SUM(CASE WHEN s.cantidad >= 0 AND s.cantidad <= COALESCE(p.stock_minimo, 0) THEN 1 ELSE 0 END) AS bajos
       FROM stock_locales s JOIN productos p ON p.id = s.producto_id
      WHERE p.tipo = 'simple' AND COALESCE(p.activo, 1) = 1 AND s.local_id <> ? ${alcance.tipo === 'todos' ? '' : `AND ${sqlAlcance({ tipo: 'local', localId: alcance.localId }, 's')}`}
      GROUP BY s.local_id`, [info.localId])
  for (const o of otros) {
    if (o.negativos) avisos.push({ clave: `neg-${o.local_id}`, tono: 'error', ir: { modulo: 'inventario', seccion: 'locales' }, texto: `${o.negativos} producto${o.negativos === 1 ? '' : 's'} con stock negativo en ${nombreLocal(o.local_id)}: revisar` })
    if (o.bajos) avisos.push({ clave: `bajo-${o.local_id}`, tono: 'alerta', ir: { modulo: 'inventario', seccion: 'locales' }, texto: `${o.bajos} producto${o.bajos === 1 ? '' : 's'} con stock bajo en ${nombreLocal(o.local_id)}` })
  }
  // PC sin sincronizar hace más de 1 h, con la caja abierta hoy (horario de apertura).
  const lista = await ultimaListaVista()
  const hoy = new Date().toISOString().slice(0, 10)
  const abiertas = new Set((await db.select<{ d: string }[]>(
    `SELECT a.dispositivo_uid AS d FROM aperturas_caja a WHERE a.fecha = ? AND NOT EXISTS (SELECT 1 FROM cierres_caja c WHERE c.fecha = a.fecha AND c.dispositivo_uid = a.dispositivo_uid)`, [hoy])).map(x => x.d))
  for (const d of lista?.dispositivos ?? []) {
    if (!abiertas.has(d.id_equipo) || d.es_esta) continue
    const sync = d.ultima_sync ? Date.parse(d.ultima_sync) : 0
    if (Date.now() - sync > 3600_000) {
      avisos.push({ clave: `sync-${d.id}`, tono: 'alerta', ir: { modulo: 'configuracion', seccion: 'dispositivos' },
        texto: `${d.alias || d.nombre_equipo || 'Una PC'} (${nombreLocal(d.local_id)}) tiene la caja abierta y no sincroniza hace más de 1 hora` })
    }
  }
  // Mercadería "En camino" hace más de 2 días.
  const camino = await db.select<{ n: number; local_destino: string }[]>(
    `SELECT COUNT(*) AS n, local_destino FROM traspasos_stock WHERE estado = 'en_camino' AND creado_en < ? GROUP BY local_destino`,
    [new Date(Date.now() - 2 * 86400000).toISOString()])
  for (const c of camino) {
    if (alcance.tipo !== 'todos' && c.local_destino !== alcance.localId) continue
    avisos.push({ clave: `camino-${c.local_destino}`, tono: 'alerta', ir: { modulo: 'inventario', seccion: 'locales' },
      texto: `${c.n} envío${c.n === 1 ? '' : 's'} de mercadería a ${nombreLocal(c.local_destino)} «En camino» hace más de 2 días` })
  }
  if (cobrosMPSinCaja > 0) {
    avisos.push({ clave: 'mp-sin-caja', tono: 'alerta', ir: { modulo: 'finanzas' },
      texto: `${cobrosMPSinCaja} cobro${cobrosMPSinCaja === 1 ? '' : 's'} de Mercado Pago sin caja para asignar` })
  }
  return avisos
}
