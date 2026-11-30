import { getDb } from '../../db'
import { filtroAlcance } from '../alcance'
import { mapComprobante, type Comprobante } from './emitir'
import { umbralConsumidorFinal } from './config'
import { CONSUMIDOR_FINAL, TIPOS_CBTE, tipoCbte, type Familia } from './tipos'

// Reportes → Facturación ARCA (40b, ReportesArca.dc.html). Todo sale de comprobantes_arca (los
// autorizados), de las ventas y de los cobros del período, con el alcance por local del 38.
// Las notas de crédito restan siempre.

export interface FiltroArca { desde: string; hasta: string; ptoVta: number | null; familia: Familia | null }

const aArca = (f: string) => f.replace(/-/g, '')
const esNC = (tipo: number) => tipoCbte(tipo)?.familia === 'nc'
const signo = (c: Pick<Comprobante, 'tipoCbte'>) => (esNC(c.tipoCbte) ? -1 : 1)

/** Los comprobantes autorizados del período (con los filtros y el alcance). */
export async function comprobantesDelPeriodo(f: FiltroArca): Promise<Comprobante[]> {
  const db = await getDb()
  const alc = await filtroAlcance('reportes', 'c')
  const tipos = f.familia ? TIPOS_CBTE.filter(t => t.familia === f.familia).map(t => t.codigo) : null
  const filas = await db.select<any[]>(
    `SELECT c.* FROM comprobantes_arca c WHERE c.estado = 'autorizado' AND c.fecha BETWEEN ? AND ? AND ${alc}
      ${f.ptoVta ? 'AND c.pto_vta = ?' : ''} ${tipos ? `AND c.tipo_cbte IN (${tipos.join(', ')})` : ''} ORDER BY c.pto_vta, c.tipo_cbte, c.numero`,
    [aArca(f.desde), aArca(f.hasta), ...(f.ptoVta ? [f.ptoVta] : [])])
  return filas.map(mapComprobante)
}

export interface Numeros {
  facturado: number
  cantidad: number
  porFamilia: Record<Familia, number>
  notasCredito: { cantidad: number; total: number }
  ivaDebito: number
  ticketPromedio: number
  sinFactura: { monto: number; pct: number; ventas: number }
}

export function numerosDe(cs: Comprobante[]): Omit<Numeros, 'sinFactura'> {
  const porFamilia: Record<Familia, number> = { factura: 0, nc: 0, nd: 0, recibo: 0, fce: 0 }
  let facturado = 0, iva = 0, nc = 0, ncTot = 0
  for (const c of cs) {
    const fam = tipoCbte(c.tipoCbte)?.familia ?? 'factura'
    porFamilia[fam]++
    facturado += signo(c) * c.impTotal
    iva += signo(c) * c.impIva
    if (fam === 'nc') { nc++; ncTot += c.impTotal }
  }
  const facturas = porFamilia.factura + porFamilia.fce
  const brutoFacturas = cs.filter(c => ['factura', 'fce'].includes(tipoCbte(c.tipoCbte)?.familia ?? '')).reduce((t, c) => t + c.impTotal, 0)
  return { facturado, cantidad: cs.length, porFamilia, notasCredito: { cantidad: nc, total: ncTot }, ivaDebito: iva, ticketPromedio: facturas ? Math.round(brutoFacturas / facturas) : 0 }
}

/** Ventas del período sin factura (con el ticket de Velora). */
export async function vendidoSinFactura(f: FiltroArca): Promise<{ monto: number; pct: number; ventas: number; ids: number[] }> {
  const db = await getDb()
  const alc = await filtroAlcance('reportes', 'v')
  const filas = await db.select<{ id: number; total_final: number; con: number }[]>(
    `SELECT v.id, v.total_final, EXISTS (SELECT 1 FROM comprobantes_arca c WHERE c.venta_pos_id = v.id AND c.asociado_id IS NULL AND c.estado <> 'descartado') AS con
       FROM ventas_pos v WHERE date(v.fecha, 'localtime') BETWEEN ? AND ? AND ${alc}`, [f.desde, f.hasta])
  const total = filas.reduce((t, x) => t + x.total_final, 0)
  const sin = filas.filter(x => !x.con)
  const monto = sin.reduce((t, x) => t + x.total_final, 0)
  return { monto, pct: total ? Math.round((monto / total) * 100) : 0, ventas: sin.length, ids: sin.map(x => x.id) }
}

// ── IVA ventas por alícuota (responsable inscripto) ─────────────────────────
export interface FilaIva { alicuota: string; neto: number; iva: number; enA: number; enB: number }

export function ivaPorAlicuota(cs: Comprobante[]): { filas: FilaIva[]; total: FilaIva } {
  const m = new Map<string, FilaIva>()
  const fila = (a: string) => { if (!m.has(a)) m.set(a, { alicuota: a, neto: 0, iva: 0, enA: 0, enB: 0 }); return m.get(a)! }
  for (const c of cs) {
    const l = tipoCbte(c.tipoCbte)?.letra
    if (l === 'C') continue
    const s = signo(c)
    for (const v of c.iva) {
      const r = fila(v.alicuota)
      r.neto += s * v.base; r.iva += s * v.importe
      if (l === 'A' || l === 'M') r.enA += s * (v.base + v.importe); else r.enB += s * (v.base + v.importe)
    }
    if (c.impOpEx) {
      const r = fila('exento')
      r.neto += s * c.impOpEx
      if (l === 'A' || l === 'M') r.enA += s * c.impOpEx; else r.enB += s * c.impOpEx
    }
  }
  const orden = ['21', '10.5', '27', '5', '2.5', '0', 'exento']
  const filas = orden.filter(a => m.has(a) || ['21', '10.5', '27'].includes(a)).map(a => m.get(a) ?? { alicuota: a, neto: 0, iva: 0, enA: 0, enB: 0 })
  const total = filas.reduce((t, r) => ({ alicuota: 'total', neto: t.neto + r.neto, iva: t.iva + r.iva, enA: t.enA + r.enA, enB: t.enB + r.enB }), { alicuota: 'total', neto: 0, iva: 0, enA: 0, enB: 0 })
  return { filas, total }
}

// ── Comprobantes por tipo y control de numeración ───────────────────────────
export interface FilaTipo { tipo: number; ptoVta: number; cantidad: number; desde: number; hasta: number; total: number }
export interface Problema { ptoVta: number; tipo: number; texto: string }

export function porTipo(cs: Comprobante[]): FilaTipo[] {
  const m = new Map<string, FilaTipo>()
  for (const c of cs) {
    const k = `${c.ptoVta}-${c.tipoCbte}`
    const r = m.get(k) ?? { tipo: c.tipoCbte, ptoVta: c.ptoVta, cantidad: 0, desde: Infinity, hasta: 0, total: 0 }
    r.cantidad++; r.total += c.impTotal; r.desde = Math.min(r.desde, c.numero ?? Infinity); r.hasta = Math.max(r.hasta, c.numero ?? 0)
    m.set(k, r)
  }
  return [...m.values()].sort((a, b) => a.ptoVta - b.ptoVta || a.tipo - b.tipo)
}

/** Saltos y números repetidos por punto de venta y tipo (dentro de lo que hay en Velora). */
export function controlNumeracion(cs: Pick<Comprobante, 'ptoVta' | 'tipoCbte' | 'numero'>[]): Problema[] {
  const res: Problema[] = []
  const grupos = new Map<string, number[]>()
  for (const c of cs) { if (!c.numero) continue; const k = `${c.ptoVta}-${c.tipoCbte}`; grupos.set(k, [...(grupos.get(k) ?? []), c.numero]) }
  for (const [k, nums] of grupos) {
    const [pv, tipo] = k.split('-').map(Number)
    const n = tipoCbte(tipo)?.nombre ?? `Tipo ${tipo}`
    const orden = [...nums].sort((a, b) => a - b)
    for (let i = 1; i < orden.length; i++) {
      if (orden[i] === orden[i - 1]) res.push({ ptoVta: pv, tipo, texto: `${n} ${String(pv).padStart(4, '0')}: el número ${orden[i]} está repetido.` })
      else if (orden[i] !== orden[i - 1] + 1) res.push({ ptoVta: pv, tipo, texto: `${n} ${String(pv).padStart(4, '0')}: faltan del ${orden[i - 1] + 1} al ${orden[i] - 1} (pueden ser de la página de ARCA o de otra caja).` })
    }
  }
  return res
}

// ── Cobrado vs. facturado por medio de pago ─────────────────────────────────
export interface FilaMedio { medio: string; nombre: string; cobrado: number; facturado: number; pct: number }
const MEDIOS: [string, string][] = [['tarjeta', 'Tarjeta'], ['qr', 'QR Mercado Pago'], ['transferencia', 'Transferencia'], ['cuenta_corriente', 'Cuenta corriente'], ['efectivo', 'Efectivo']]

export async function cobradoVsFacturado(f: FiltroArca): Promise<FilaMedio[]> {
  const db = await getDb()
  const alc = await filtroAlcance('reportes', 'k')
  const fac = (alias: string) => `(EXISTS (SELECT 1 FROM comprobantes_arca c WHERE c.estado = 'autorizado' AND c.asociado_id IS NULL AND
      ((${alias}.venta_pos_id IS NOT NULL AND c.venta_pos_id = ${alias}.venta_pos_id) OR c.cobro_caja_id = ${alias}.id)))`
  const filas = await db.select<{ medio: string; cobrado: number; facturado: number }[]>(
    `SELECT CASE WHEN EXISTS (SELECT 1 FROM cobros_deuda d WHERE d.cobro_caja_id = k.id) THEN 'cuenta_corriente' ELSE k.forma_pago END AS medio,
            SUM(k.monto) AS cobrado, SUM(CASE WHEN ${fac('k')} THEN k.monto ELSE 0 END) AS facturado
       FROM cobros_caja k WHERE k.monto > 0 AND date(k.fecha, 'localtime') BETWEEN ? AND ? AND ${alc} GROUP BY medio`, [f.desde, f.hasta])
  return MEDIOS.map(([m, n]) => {
    const r = filas.find(x => x.medio === m)
    const cobrado = r?.cobrado ?? 0, facturado = r?.facturado ?? 0
    return { medio: m, nombre: n, cobrado, facturado, pct: cobrado ? Math.round((facturado / cobrado) * 100) : 100 }
  })
}

// ── Para revisar ─────────────────────────────────────────────────────────────
export interface Revisar {
  electronicasSinFactura: { ids: number[]; monto: number }
  rechazadas: number
  devolucionesSinNC: { devolucionId: number; ventaId: number; monto: number }[]
  facturaAMal: { comprobanteId: number; cliente: string }[]
  grandesSinIdentificar: number
}

export async function paraRevisar(f: FiltroArca): Promise<Revisar> {
  const db = await getDb()
  const alcV = await filtroAlcance('reportes', 'v')
  const sin = await db.select<{ id: number; total_final: number }[]>(
    `SELECT v.id, v.total_final FROM ventas_pos v WHERE date(v.fecha, 'localtime') BETWEEN ? AND ? AND ${alcV}
       AND v.forma_pago IN ('transferencia', 'qr', 'tarjeta')
       AND NOT EXISTS (SELECT 1 FROM comprobantes_arca c WHERE c.venta_pos_id = v.id AND c.asociado_id IS NULL AND c.estado <> 'descartado') ORDER BY v.id`, [f.desde, f.hasta])
  const alcC = await filtroAlcance('reportes', 'c')
  const [rech] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM comprobantes_arca c WHERE c.estado = 'rechazado' AND ${alcC}`)
  const devs = await db.select<{ id: number; venta_pos_id: number; total_devuelto: number }[]>(
    `SELECT d.id, d.venta_pos_id, d.total_devuelto FROM devoluciones d
      WHERE date(d.fecha, 'localtime') BETWEEN ? AND ? AND d.venta_pos_id IS NOT NULL AND d.total_devuelto > 0
        AND EXISTS (SELECT 1 FROM comprobantes_arca c WHERE c.venta_pos_id = d.venta_pos_id AND c.estado = 'autorizado' AND c.asociado_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM comprobantes_arca c WHERE c.devolucion_id = d.id AND c.estado <> 'descartado')`, [f.desde, f.hasta])
  // Factura A a un cliente que en su ficha (o en el padrón, si se buscó) no es inscripto ni monotributista.
  const aMal = await db.select<{ id: number; nombre: string }[]>(
    `SELECT c.id, cl.nombre FROM comprobantes_arca c JOIN clientes cl ON REPLACE(REPLACE(cl.documento, '-', ''), '.', '') = c.doc_nro
      WHERE c.estado = 'autorizado' AND c.tipo_cbte IN (1, 51) AND c.fecha BETWEEN ? AND ? AND cl.condicion_iva IS NOT NULL AND cl.condicion_iva NOT IN (1, 6, 13, 16) AND ${alcC}`,
    [aArca(f.desde), aArca(f.hasta)])
  const umbral = await umbralConsumidorFinal()
  const [grandes] = await db.select<{ n: number }[]>(
    `SELECT (SELECT COUNT(*) FROM comprobantes_arca c WHERE c.estado = 'autorizado' AND c.doc_tipo = 99 AND c.condicion_iva_receptor = ${CONSUMIDOR_FINAL} AND c.imp_total >= ? AND c.fecha BETWEEN ? AND ? AND ${alcC})
          + (SELECT COUNT(*) FROM ventas_pos v WHERE v.total_final >= ? AND v.cliente_id IS NULL AND date(v.fecha, 'localtime') BETWEEN ? AND ? AND ${alcV}
               AND NOT EXISTS (SELECT 1 FROM comprobantes_arca c WHERE c.venta_pos_id = v.id AND c.estado = 'autorizado')) AS n`,
    [umbral, aArca(f.desde), aArca(f.hasta), umbral, f.desde, f.hasta])
  return {
    electronicasSinFactura: { ids: sin.map(x => x.id), monto: sin.reduce((t, x) => t + x.total_final, 0) },
    rechazadas: rech?.n ?? 0,
    devolucionesSinNC: devs.map(d => ({ devolucionId: d.id, ventaId: d.venta_pos_id, monto: d.total_devuelto })),
    facturaAMal: aMal.map(x => ({ comprobanteId: x.id, cliente: x.nombre })),
    grandesSinIdentificar: grandes?.n ?? 0,
  }
}

// ── Monotributo ──────────────────────────────────────────────────────────────
export interface MesFacturado { mes: string; etiqueta: string; total: number }
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** Facturado de los últimos 12 meses móviles, mes por mes (hasta el mes de `hasta`). Las NC restan. */
export async function doceMeses(hasta = new Date()): Promise<MesFacturado[]> {
  const db = await getDb()
  const alc = await filtroAlcance('reportes', 'c')
  const meses: MesFacturado[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(hasta.getFullYear(), hasta.getMonth() - i, 1)
    meses.push({ mes: `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`, etiqueta: MESES[d.getMonth()], total: 0 })
  }
  const filas = await db.select<{ mes: string; total: number }[]>(
    `SELECT substr(c.fecha, 1, 6) AS mes, SUM(CASE WHEN c.tipo_cbte IN (${TIPOS_CBTE.filter(t => t.familia === 'nc').map(t => t.codigo).join(', ')}) THEN -c.imp_total ELSE c.imp_total END) AS total
       FROM comprobantes_arca c WHERE c.estado = 'autorizado' AND substr(c.fecha, 1, 6) BETWEEN ? AND ? AND ${alc} GROUP BY mes`, [meses[0].mes, meses[11].mes])
  for (const f of filas) { const m = meses.find(x => x.mes === f.mes); if (m) m.total = f.total }
  return meses
}

export interface Proyeccion { acumulado: number; tope: number; queda: number; pct: number; ritmo: number; llegaEn: string | null }

/**
 * Proyección del tope: al ritmo de los últimos 3 meses (promedio mensual), mes a mes la ventana de
 * 12 meses suma ese ritmo y deja afuera el mes más viejo. `llegaEn`: el primer mes en que pasa el
 * tope (en los próximos 24), o null.
 */
export function proyectar(meses: MesFacturado[], tope: number, desde = new Date()): Proyeccion {
  const acumulado = meses.reduce((t, m) => t + m.total, 0)
  const ritmo = Math.round(meses.slice(-3).reduce((t, m) => t + m.total, 0) / 3)
  let ventana = meses.map(m => m.total)
  let llegaEn: string | null = acumulado > tope ? 'ya' : null
  for (let i = 1; i <= 24 && !llegaEn && tope > 0; i++) {
    ventana = [...ventana.slice(1), ritmo]
    if (ventana.reduce((t, v) => t + v, 0) > tope) {
      const d = new Date(desde.getFullYear(), desde.getMonth() + i, 1)
      llegaEn = `${MESES_L[d.getMonth()].replace(/^./, x => x.toUpperCase())} ${d.getFullYear()}`
    }
  }
  return { acumulado, tope, queda: Math.max(0, tope - acumulado), pct: tope ? Math.round((acumulado / tope) * 100) : 0, ritmo, llegaEn }
}

/** ¿Toca recategorizar? (enero y julio; se avisa en diciembre/enero y junio/julio). */
export const mesDeRecategorizacion = (d = new Date()) => [11, 0, 5, 6].includes(d.getMonth())
