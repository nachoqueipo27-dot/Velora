import { getDb } from '../../db'
import { aplicarPorcentaje, formatearPesos } from '../dinero'
import { entero, fechaSql, textoSql } from '../finanzas/sql'
import { calcularMetricas, diasEntre, fechaLocal } from './metricas'
import { listarProgramas, nivelPorVisitas, textoPremio, valeEnLocal, type ComisionModo, type Programa, type TipoPrograma } from './programas'

// Fidelidad en el cobro (42c). Con la clienta elegida, se cargan sus premios y saldos una vez
// (datosFidelidad) y, con cada cambio del carrito, se calculan las ofertas (puro): la tarjeta de
// sellos completa, el regalo de cumpleaños, los puntos para canjear y el % del nivel. Un premio va
// como descuento de la línea (bonificación): 100 %, un % o un monto. Se registra al cobrar
// (sqlFidelidadDeVenta), en la misma transacción que la plata.

/** El premio usado en una línea del carrito. `ahorro` lo calcula el carrito (centavos). */
export interface PremioEnLinea {
  programaId: number
  tipo: TipoPrograma
  nombre: string
  modo: 'pct' | 'monto'
  /** % o centavos. */
  valor: number
  /** Sellos o puntos que consume (0 en niveles). */
  consume: number
  ahorro: number
  comisionModo: ComisionModo
  comisionValor: number
}

/** Lo que se descuenta por el premio sobre lo que queda de la línea (`neto`, centavos). */
export function ahorroPremio(neto: number, p: PremioEnLinea | null | undefined): number {
  if (!p || neto <= 0) return 0
  return Math.min(neto, p.modo === 'pct' ? aplicarPorcentaje(neto, p.valor) : Math.max(0, Math.round(p.valor)))
}

export interface DatosFidelidad {
  clienteId: number
  programas: Programa[]
  saldos: Record<number, number>
  visitas: number
  visitas12m: number
  /** 'YYYY-MM-DD' (año 1900 = no se sabe el año). */
  nacimiento: string | null
  /** Premios de cumpleaños ya usados en este período (programa → sí). */
  cumpleUsado: Record<number, boolean>
}

/** ¿Hoy está dentro del período del regalo de cumpleaños? ('mes': todo el mes; 'semana': 3 días antes y después). */
export function enPeriodoCumple(nacimiento: string | null, vale: 'mes' | 'semana', hoy: string): boolean {
  if (!nacimiento || !/^\d{4}-\d{2}-\d{2}/.test(nacimiento)) return false
  const mm = nacimiento.slice(5, 7), dd = nacimiento.slice(8, 10)
  if (vale === 'mes') return hoy.slice(5, 7) === mm
  const anio = +hoy.slice(0, 4)
  return [anio - 1, anio, anio + 1].some(a => {
    // 29 de febrero en un año que no es bisiesto: el 28.
    const dia = mm === '02' && dd === '29' && new Date(a, 1, 29).getMonth() !== 1 ? '28' : dd
    return Math.abs(diasEntre(`${a}-${mm}-${dia}`, hoy)) <= 3
  })
}

/** Inicio del período del cumpleaños que corresponde a hoy (para ver si ya lo usó). */
function inicioPeriodoCumple(vale: 'mes' | 'semana', hoy: string): string {
  if (vale === 'mes') return `${hoy.slice(0, 7)}-01`
  const d = new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 1, +hoy.slice(8, 10)) - 7 * 86_400_000)
  return d.toISOString().slice(0, 10)
}

/** Premios activos de la clienta en este local, sus saldos y sus visitas. */
export async function datosFidelidad(clienteId: number, local: string | null, hoy = fechaLocal(new Date())): Promise<DatosFidelidad> {
  const db = await getDb()
  const programas = (await listarProgramas(true)).filter(p => valeEnLocal(p, local))
  const saldos: Record<number, number> = {}
  for (const f of await db.select<{ programa_id: number; saldo: number }[]>('SELECT programa_id, SUM(cantidad) AS saldo FROM fidelidad_movimientos WHERE cliente_id = ? GROUP BY programa_id', [clienteId])) saldos[f.programa_id] = f.saldo ?? 0
  const [m] = await calcularMetricas([clienteId], hoy)
  const [c] = await db.select<{ fecha_nacimiento: string | null }[]>('SELECT fecha_nacimiento FROM clientes WHERE id = ?', [clienteId])
  const cumpleUsado: Record<number, boolean> = {}
  for (const p of programas) {
    if (p.tipo !== 'cumple') continue
    const [u] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM fidelidad_movimientos WHERE cliente_id = ? AND programa_id = ? AND tipo = 'premio_usado' AND fecha >= ?`,
      [clienteId, p.id, `${inicioPeriodoCumple(p.config.vale, hoy)}T00:00:00`])
    cumpleUsado[p.id] = (u?.n ?? 0) > 0
  }
  return { clienteId, programas, saldos, visitas: m?.visitas ?? 0, visitas12m: m?.visitas12m ?? 0, nacimiento: c?.fecha_nacimiento ?? null, cumpleUsado }
}

/** Una línea del carrito para calcular premios: `neto` es su importe antes del premio. */
export interface LineaCobro { productoId: number; tipoItem: string; nombre: string; neto: number }

export interface Oferta {
  programaId: number
  tipo: TipoPrograma
  nombre: string
  /** "¡Le toca el corte gratis!" */
  titulo: string
  detalle: string
  /** Se puede usar ahora (la tarjeta está completa, es su cumpleaños, le alcanzan los puntos). */
  listo: boolean
  /** Sellos: cuántos tiene y cuántos hacen falta. */
  sellos?: { tiene: number; total: number }
  /** Líneas donde va (productoId → premio). */
  lineas: Map<number, PremioEnLinea>
  /** Cuánto ahorra (centavos), para sugerir el que más conviene. */
  valor: number
  acumulable: boolean
  /** Niveles: se aplica solo al elegir la clienta. */
  automatico: boolean
}

const base = (p: Programa) => ({ programaId: p.id, tipo: p.tipo, nombre: p.nombre, comisionModo: p.comisionModo, comisionValor: p.comisionValor, ahorro: 0 })

/** Las ofertas de la clienta con este carrito (puro). */
export function ofertasDe(d: DatosFidelidad, lineas: LineaCobro[], hoy = fechaLocal(new Date())): Oferta[] {
  const r: Oferta[] = []
  const servicios = lineas.filter(l => l.tipoItem === 'servicio').sort((a, b) => b.neto - a.neto)
  const valorDe = (m: Map<number, PremioEnLinea>) => [...m].reduce((t, [pid, p]) => t + ahorroPremio(lineas.find(l => l.productoId === pid)?.neto ?? 0, p), 0)
  for (const p of d.programas) {
    const lin = new Map<number, PremioEnLinea>()
    if (p.tipo === 'sellos') {
      const c = p.config, tiene = d.saldos[p.id] ?? 0
      const objetivo = c.premio === 'otro_servicio' || c.premio === 'producto' ? p.premioProductoId : p.servicioId
      const l = lineas.find(x => x.productoId === objetivo)
      const listo = tiene >= c.sellos && !!l
      if (l) lin.set(l.productoId, { ...base(p), modo: c.premio === 'monto' ? 'monto' : 'pct', valor: c.premio === 'pct' ? c.valor : c.premio === 'monto' ? c.valor : 100, consume: c.sellos })
      const corto = (p.servicioNombre ?? 'servicio').toLowerCase()
      r.push({
        programaId: p.id, tipo: p.tipo, nombre: p.nombre, listo, sellos: { tiene: Math.max(0, tiene), total: c.sellos },
        titulo: tiene >= c.sellos ? (c.premio === 'gratis' ? `¡Le toca el ${corto} gratis!` : `¡Le toca su premio: ${textoPremio(p)}!`) : `Tarjeta de ${corto}: ${Math.max(0, tiene)} de ${c.sellos}`,
        detalle: tiene >= c.sellos && !l ? `Tiene el premio (${textoPremio(p)}), pero no está en el carrito.` : `${Math.max(0, Math.min(tiene, c.sellos))} de ${c.sellos} sellos de "${p.nombre}".`,
        lineas: listo ? lin : new Map(), valor: listo ? valorDe(lin) : 0, acumulable: p.acumulable, automatico: false,
      })
    } else if (p.tipo === 'cumple') {
      const c = p.config
      if (!enPeriodoCumple(d.nacimiento, c.vale, hoy) || d.cumpleUsado[p.id]) continue
      const l = c.regalo === 'producto' || (c.regalo === 'gratis' && p.premioProductoId) ? lineas.find(x => x.productoId === p.premioProductoId) : servicios[0]
      if (l) lin.set(l.productoId, { ...base(p), modo: 'pct', valor: c.regalo === 'pct' ? c.pct : 100, consume: 1 })
      r.push({
        programaId: p.id, tipo: p.tipo, nombre: p.nombre, listo: !!l, titulo: '¡Es su cumpleaños!', detalle: l ? `${textoPremio(p)}: va en ${l.nombre.toLowerCase()}.` : `${textoPremio(p)}. Sumá el servicio al carrito para usarlo.`,
        lineas: lin, valor: valorDe(lin), acumulable: p.acumulable, automatico: false,
      })
    } else if (p.tipo === 'puntos') {
      const c = p.config, tiene = d.saldos[p.id] ?? 0
      const total = lineas.reduce((t, l) => t + l.neto, 0)
      const canjes = c.canjePuntos > 0 && c.canjeMonto > 0 ? Math.min(Math.floor(tiene / c.canjePuntos), Math.max(1, Math.floor(total / c.canjeMonto))) : 0
      const listo = canjes > 0 && total > 0
      if (listo) {
        // El monto se reparte entre las líneas, de la más cara a la más barata.
        let falta = Math.min(total, canjes * c.canjeMonto), primero = true
        for (const l of [...lineas].sort((a, b) => b.neto - a.neto)) {
          if (falta <= 0) break
          const m = Math.min(falta, l.neto)
          if (m <= 0) continue
          lin.set(l.productoId, { ...base(p), modo: 'monto', valor: m, consume: primero ? canjes * c.canjePuntos : 0 })
          falta -= m; primero = false
        }
      }
      r.push({
        programaId: p.id, tipo: p.tipo, nombre: p.nombre, listo, titulo: listo ? `Puede canjear ${canjes * c.canjePuntos} puntos` : `Tiene ${Math.max(0, tiene)} puntos`,
        detalle: listo ? `${canjes * c.canjePuntos} puntos = ${formatearPesos(Math.min(total, canjes * c.canjeMonto))} de descuento.` : `Con ${c.canjePuntos} puntos canjea ${formatearPesos(c.canjeMonto)}.`,
        lineas: lin, valor: valorDe(lin), acumulable: p.acumulable, automatico: false,
      })
    } else {
      const { nivel } = nivelPorVisitas(p.config, d.visitas12m)
      if (!nivel || nivel.pct <= 0) continue
      for (const l of lineas) {
        if (p.config.aplica === 'servicios' && l.tipoItem !== 'servicio') continue
        lin.set(l.productoId, { ...base(p), nombre: `Nivel ${nivel.nombre}`, modo: 'pct', valor: nivel.pct, consume: 0 })
      }
      r.push({
        programaId: p.id, tipo: p.tipo, nombre: `Nivel ${nivel.nombre}`, listo: lin.size > 0, titulo: `Nivel ${nivel.nombre}`,
        detalle: `${nivel.pct} % en ${p.config.aplica === 'servicios' ? 'servicios' : 'todo'} (${d.visitas12m} visitas en 12 meses).`,
        lineas: lin, valor: valorDe(lin), acumulable: p.acumulable, automatico: true,
      })
    }
  }
  return r
}

/**
 * Qué premio va en cada línea según los elegidos (`usados`, en el orden en que se eligieron). Uno
 * no acumulable va solo: si hay uno elegido, los demás no se aplican. Uno por línea (el último
 * elegido gana la línea).
 */
export function asignarPremios(ofertas: Oferta[], usados: number[]): Map<number, PremioEnLinea> {
  const elegidas = usados.map(id => ofertas.find(o => o.programaId === id && o.listo)).filter((o): o is Oferta => !!o)
  const exclusiva = [...elegidas].reverse().find(o => !o.acumulable)
  const aplicar = exclusiva ? [exclusiva] : elegidas
  const r = new Map<number, PremioEnLinea>()
  for (const o of aplicar) for (const [pid, p] of o.lineas) r.set(pid, { ...p })
  return r
}

/**
 * Elegir un premio: queda último (gana sus líneas). Si no es acumulable, saca a los demás; si es
 * acumulable, saca a los no acumulables.
 */
export function usarPremio(ofertas: Oferta[], usados: number[], programaId: number): number[] {
  const o = ofertas.find(x => x.programaId === programaId)
  if (!o) return usados
  const resto = usados.filter(id => id !== programaId && (o.acumulable ? ofertas.find(x => x.programaId === id)?.acumulable !== false : false))
  return [...resto, programaId]
}

/** La que más conviene entre las listas (para sugerirla cuando no se suman). */
export function masConveniente(ofertas: Oferta[]): Oferta | null {
  return ofertas.filter(o => o.listo).sort((a, b) => b.valor - a.valor)[0] ?? null
}

/** Comisión de una línea con premio, según cómo se eligió en el premio. `normal(base)` es la de siempre. */
export function comisionConPremio(p: PremioEnLinea, precioLista: number, cantidad: number, normal: (base: number) => number): number {
  if (p.comisionModo === 'nada') return 0
  if (p.comisionModo === 'fijo') return Math.max(0, Math.round(p.comisionValor * Math.max(1, Math.round(cantidad))))
  const c = normal(precioLista)
  return p.comisionModo === 'mitad' ? Math.round(c / 2) : c
}

/** uid de la clienta para armar claves que valen en todas las PCs. */
const uidCliente = (clienteId: number) => `(SELECT COALESCE(uid, CAST(id AS TEXT)) FROM clientes WHERE id = ${entero(clienteId, 'clienta')})`

/**
 * Movimientos de la venta (van en el script de la venta): +1 sello por cada línea del servicio de una
 * tarjeta activa (desde el importe mínimo; la línea con premio no suma), el premio usado, los
 * puntos canjeados y los ganados. INSERT OR IGNORE: la misma línea nunca cuenta dos veces.
 */
export function sqlFidelidadDeVenta(o: {
  ventaIdSql: string; clienteId: number; programas: Programa[]; local: string | null; usuario: string | null; ahora: string
  lineas: { uid: string; productoId: number; tipoItem: string; subtotal: number; premio?: PremioEnLinea | null }[]
  subtotalVenta: number; totalVenta: number
}): string[] {
  const s: string[] = []
  const c = entero(o.clienteId, 'clienta')
  const ins = (programaId: number, tipo: string, cantidad: number, clave: string, motivo: string | null) =>
    s.push(`INSERT OR IGNORE INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_pos_id, venta_linea_uid, usuario, motivo, fecha, creado_en)
      VALUES (${entero(programaId, 'premio')}, ${c}, ${textoSql(tipo)}, ${entero(cantidad, 'cantidad')}, ${o.ventaIdSql}, ${textoSql(clave)}, ${textoSql(o.usuario)}, ${textoSql(motivo)}, ${fechaSql(o.ahora)}, ${fechaSql(o.ahora)});`)
  const activos = o.programas.filter(p => p.estado === 'activo' && valeEnLocal(p, o.local))
  for (const p of activos) {
    if (p.tipo === 'sellos') {
      for (const l of o.lineas) {
        if (l.tipoItem !== 'servicio' || l.productoId !== p.servicioId) continue
        if (l.premio && l.premio.tipo !== 'niveles') continue
        const pagado = l.subtotal + (l.premio?.ahorro ?? 0)
        if (pagado < (p.config.minimo || 0)) continue
        ins(p.id, 'sello', 1, l.uid, null)
      }
    } else if (p.tipo === 'puntos' && o.lineas.length) {
      const cuenta = o.lineas.filter(l => p.config.suman === 'todo' || (p.config.suman === 'servicios') === (l.tipoItem === 'servicio'))
      const bruto = cuenta.reduce((t, l) => t + l.subtotal, 0)
      const cobrado = o.subtotalVenta > 0 ? Math.round((bruto * o.totalVenta) / o.subtotalVenta) : 0
      const pts = p.config.cadaPesos > 0 ? Math.floor(cobrado / p.config.cadaPesos) : 0
      if (pts > 0) ins(p.id, 'puntos', pts, `gana:${o.lineas[0].uid}`, 'Compra')
    }
  }
  // Premios usados (sellos y cumpleaños por línea; puntos, uno por venta).
  const canjes = new Map<number, { pts: number; uid: string }>()
  for (const l of o.lineas) {
    const p = l.premio
    if (!p || !p.consume) continue
    if (p.tipo === 'puntos') { const x = canjes.get(p.programaId) ?? { pts: 0, uid: l.uid }; x.pts += p.consume; canjes.set(p.programaId, x); continue }
    if (p.tipo === 'sellos' || p.tipo === 'cumple') ins(p.programaId, 'premio_usado', -p.consume, l.uid, p.nombre)
  }
  for (const [pid, x] of canjes) ins(pid, 'puntos', -x.pts, `canje:${x.uid}`, 'Canje')
  return s
}

/**
 * Devolución de una venta: lo que sumó cada línea devuelta (sellos) se resta y el premio que se usó
 * en ella vuelve. Los puntos ganados en la venta se restan en proporción a lo devuelto.
 */
export function sqlFidelidadDeDevolucion(o: { ventaPosId: number; productoIds: number[]; devolucionIdSql: string; proporcion: number; usuario: string | null; ahora: string }): string[] {
  if (!o.productoIds.length) return []
  const v = entero(o.ventaPosId, 'venta')
  const ids = o.productoIds.map(p => entero(p, 'producto')).join(',')
  const s = [
    `INSERT OR IGNORE INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_pos_id, venta_linea_uid, usuario, motivo, fecha, creado_en)
       SELECT m.programa_id, m.cliente_id, 'ajuste', -m.cantidad, m.venta_pos_id, CASE m.tipo WHEN 'sello' THEN 'dev:' ELSE 'devp:' END || m.venta_linea_uid,
              ${textoSql(o.usuario)}, CASE m.tipo WHEN 'sello' THEN 'Devolución: se resta el sello' ELSE 'Devolución: el premio vuelve' END, ${fechaSql(o.ahora)}, ${fechaSql(o.ahora)}
         FROM fidelidad_movimientos m JOIN items_venta_pos i ON i.uid = m.venta_linea_uid
        WHERE i.venta_id = ${v} AND i.producto_id IN (${ids}) AND m.tipo IN ('sello', 'premio_usado');`,
  ]
  const prop = Math.max(0, Math.min(1, o.proporcion))
  if (prop > 0) {
    s.push(`INSERT OR IGNORE INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_pos_id, venta_linea_uid, usuario, motivo, fecha, creado_en)
       SELECT m.programa_id, m.cliente_id, 'ajuste', -CAST(m.cantidad * ${prop} AS INTEGER), m.venta_pos_id, 'devpts:' || m.venta_linea_uid || ':' || ${o.devolucionIdSql},
              ${textoSql(o.usuario)}, 'Devolución: se restan los puntos', ${fechaSql(o.ahora)}, ${fechaSql(o.ahora)}
         FROM fidelidad_movimientos m WHERE m.venta_pos_id = ${v} AND m.tipo = 'puntos' AND m.cantidad > 0 AND CAST(m.cantidad * ${prop} AS INTEGER) > 0;`)
  }
  return s
}

/** Ajuste manual desde la ficha (con motivo; lo autoriza un superior antes de llamar). */
export function sqlAjusteManual(o: { programaId: number; clienteId: number; cantidad: number; motivo: string; usuario: string; ahora: string }): string {
  if (!o.motivo.trim()) throw new Error('Escribí el motivo del ajuste.')
  if (!o.cantidad) throw new Error('El ajuste tiene que sumar o restar algo.')
  return `INSERT INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, usuario, motivo, fecha, creado_en)
    VALUES (${entero(o.programaId, 'premio')}, ${entero(o.clienteId, 'clienta')}, 'ajuste', ${entero(o.cantidad, 'cantidad')}, ${textoSql(o.usuario)}, ${textoSql(o.motivo.trim())}, ${fechaSql(o.ahora)}, ${fechaSql(o.ahora)});`
}

/**
 * Nivel de la clienta: si cambió (sube o baja con las visitas de los últimos 12 meses), un
 * movimiento 'nivel' con la diferencia; el saldo del programa es el nivel actual (1..n).
 */
export async function sqlNiveles(clienteIds: number[] | null, hoy = fechaLocal(new Date()), ahora = new Date().toISOString()): Promise<{ sql: string[]; subieron: { clienteId: number; programaId: number; nivel: string }[] }> {
  const db = await getDb()
  const programas = (await listarProgramas(true)).filter(p => p.tipo === 'niveles')
  const sql: string[] = [], subieron: { clienteId: number; programaId: number; nivel: string }[] = []
  if (!programas.length) return { sql, subieron }
  const metricas = await calcularMetricas(clienteIds, hoy)
  const v12 = new Map(metricas.map(m => [m.clienteId, m.visitas12m]))
  for (const p of programas) {
    if (p.tipo !== 'niveles') continue
    const actuales = new Map((await db.select<{ cliente_id: number; n: number }[]>(
      `SELECT cliente_id, SUM(cantidad) AS n FROM fidelidad_movimientos WHERE programa_id = ? AND tipo = 'nivel' ${clienteIds ? `AND cliente_id IN (${clienteIds.map(i => entero(i, 'clienta')).join(',') || '0'})` : ''} GROUP BY cliente_id`, [p.id])).map(x => [x.cliente_id, x.n ?? 0]))
    const todos = new Set([...v12.keys(), ...actuales.keys()])
    for (const c of todos) {
      if (clienteIds && !clienteIds.includes(c)) continue
      const { indice, nivel } = nivelPorVisitas(p.config, v12.get(c) ?? 0)
      const antes = actuales.get(c) ?? 0
      if (indice === antes) continue
      const orden = [...p.config.niveles].sort((a, b) => a.visitas - b.visitas)
      const texto = indice > antes ? `Subió a ${nivel!.nombre}` : indice ? `Bajó a ${orden[indice - 1].nombre}` : 'Sin nivel'
      sql.push(`INSERT OR IGNORE INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, motivo, fecha, creado_en)
        VALUES (${entero(p.id, 'premio')}, ${entero(c, 'clienta')}, 'nivel', ${indice - antes}, 'nivel:' || ${uidCliente(c)} || ':${hoy}:${indice}', ${textoSql(texto)}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`)
      if (indice > antes && nivel) subieron.push({ clienteId: c, programaId: p.id, nivel: nivel.nombre })
    }
  }
  return { sql, subieron }
}

/** Suma `meses` a un 'YYYY-MM-DD'. */
export function sumarMeses(f: string, meses: number): string {
  const d = new Date(Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1 + meses, +f.slice(8, 10)))
  return d.toISOString().slice(0, 10)
}

/**
 * Vencimientos (proceso diario, idempotente): si una clienta no sumó nada en los meses del
 * vencimiento, su saldo vence. La clave lleva la fecha de lo último que sumó: correrlo dos veces (o
 * en dos PCs) deja un solo vencimiento.
 */
export async function sqlVencimientos(hoy = fechaLocal(new Date()), ahora = new Date().toISOString()): Promise<string[]> {
  const db = await getDb()
  const s: string[] = []
  for (const p of await listarProgramas(true)) {
    if (!p.venceMeses || (p.tipo !== 'sellos' && p.tipo !== 'puntos')) continue
    const limite = sumarMeses(hoy, -p.venceMeses)
    const filas = await db.select<{ cliente_id: number; saldo: number; ultima: string }[]>(
      `SELECT cliente_id, SUM(cantidad) AS saldo, MAX(CASE WHEN cantidad > 0 AND tipo IN ('sello', 'inicial', 'puntos', 'ajuste') THEN fecha END) AS ultima
         FROM fidelidad_movimientos WHERE programa_id = ? GROUP BY cliente_id HAVING saldo > 0`, [p.id])
    for (const f of filas) {
      if (!f.ultima || fechaLocal(new Date(f.ultima)) >= limite) continue
      s.push(`INSERT OR IGNORE INTO fidelidad_movimientos (programa_id, cliente_id, tipo, cantidad, venta_linea_uid, motivo, fecha, creado_en)
        VALUES (${entero(p.id, 'premio')}, ${entero(f.cliente_id, 'clienta')}, 'vencimiento', ${-entero(f.saldo, 'saldo')}, 'venc:' || ${uidCliente(f.cliente_id)} || ':' || ${textoSql(f.ultima)},
                ${textoSql(`Vencieron (${p.venceMeses} meses sin sumar)`)}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`)
    }
  }
  return s
}

/** Un turno es "el gratis" de una tarjeta de sellos: el premio de la clienta para ese servicio. */
export async function premioParaTurno(clienteId: number, servicioIds: number[], local: string | null): Promise<{ programaId: number; nombre: string; tiene: number; total: number } | null> {
  if (!clienteId || !servicioIds.length) return null
  const d = await datosFidelidad(clienteId, local)
  for (const p of d.programas) {
    if (p.tipo !== 'sellos') continue
    const objetivo = p.config.premio === 'otro_servicio' || p.config.premio === 'producto' ? p.premioProductoId : p.servicioId
    const tiene = d.saldos[p.id] ?? 0
    if (objetivo && servicioIds.includes(objetivo) && tiene >= p.config.sellos) return { programaId: p.id, nombre: p.nombre, tiene, total: p.config.sellos }
  }
  return null
}
