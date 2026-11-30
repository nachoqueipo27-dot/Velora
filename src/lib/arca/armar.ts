import { CONCEPTO, ID_IVA, type Alicuota, type Letra } from './tipos'

// Importes del comprobante (40), en centavos y exactos: la suma de lo que se manda a ARCA es
// igual al total de Velora. Los precios de Velora tienen el IVA incluido.
//  - El descuento de la venta se reparte entre los ítems en proporción (resto mayor).
//  - Por alícuota: neto = redondeo(bruto / (1 + alícuota)) e IVA = bruto − neto, así cierra al centavo.
//  - Clase C (monotributo y exento): sin array de IVA, ImpIVA = 0, ImpNeto = total.
//  - Exento: ImpOpEx. 0 %: va en el array con importe 0.

export interface ItemFiscal { nombre: string; cantidad: number; subtotal: number; alicuota: Alicuota; servicio: boolean }

export interface Importes {
  impTotal: number; impNeto: number; impIva: number; impOpEx: number; impNoGravado: number
  iva: { id: number; alicuota: Alicuota; base: number; importe: number }[]
  /** Cada ítem con lo que se cobra (ya con el descuento repartido) y, en A, su neto e IVA. */
  items: (ItemFiscal & { total: number; neto: number; ivaImporte: number })[]
  concepto: number
}

const tasa = (a: Alicuota) => (a === 'exento' ? 0 : Number(a))

/** Reparte `total` entre los pesos (enteros), sin perder centavos. */
export function repartir(pesos: number[], total: number): number[] {
  const suma = pesos.reduce((a, b) => a + b, 0)
  if (!suma) return pesos.map((_, i) => (i === 0 ? total : 0))
  const exactos = pesos.map(p => (p * total) / suma)
  const base = exactos.map(Math.floor)
  let falta = total - base.reduce((a, b) => a + b, 0)
  const orden = exactos.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r)
  for (const o of orden) { if (falta <= 0) break; base[o.i]++; falta-- }
  return base
}

export function calcularImportes(items: ItemFiscal[], total: number, letra: Letra, concepto: 'auto' | 'productos' | 'servicios' = 'auto'): Importes {
  const totales = repartir(items.map(i => Math.max(0, i.subtotal)), total)
  const conTotal = items.map((it, k) => {
    const t = totales[k]
    const neto = it.alicuota === 'exento' ? t : Math.round(t / (1 + tasa(it.alicuota) / 100))
    return { ...it, total: t, neto, ivaImporte: t - neto }
  })
  const hayServ = items.some(i => i.servicio), hayProd = items.some(i => !i.servicio)
  const conc = concepto === 'productos' ? CONCEPTO.PRODUCTOS : concepto === 'servicios' ? CONCEPTO.SERVICIOS
    : hayServ && hayProd ? CONCEPTO.AMBOS : hayServ ? CONCEPTO.SERVICIOS : CONCEPTO.PRODUCTOS
  if (letra === 'C') {
    return { impTotal: total, impNeto: total, impIva: 0, impOpEx: 0, impNoGravado: 0, iva: [], items: conTotal.map(i => ({ ...i, neto: i.total, ivaImporte: 0 })), concepto: conc }
  }
  const grupos = new Map<Alicuota, number>()
  for (const i of conTotal) grupos.set(i.alicuota, (grupos.get(i.alicuota) ?? 0) + i.total)
  const iva: Importes['iva'] = []
  let impOpEx = 0
  for (const [a, bruto] of grupos) {
    if (a === 'exento') { impOpEx += bruto; continue }
    const base = Math.round(bruto / (1 + tasa(a) / 100))
    iva.push({ id: ID_IVA[a], alicuota: a, base, importe: bruto - base })
  }
  iva.sort((x, y) => x.id - y.id)
  const impNeto = iva.reduce((t, i) => t + i.base, 0)
  const impIva = iva.reduce((t, i) => t + i.importe, 0)
  return { impTotal: impNeto + impIva + impOpEx, impNeto, impIva, impOpEx, impNoGravado: 0, iva, items: conTotal, concepto: conc }
}

/** 'YYYYMMDD' (hora de Argentina). */
export const fechaArca = (d = new Date()) => {
  const ar = new Date(d.getTime() - 3 * 3600000)
  return ar.toISOString().slice(0, 10).replace(/-/g, '')
}
export const fechaLegible = (f: string) => (f.length === 8 ? `${f.slice(6, 8)}/${f.slice(4, 6)}/${f.slice(0, 4)}` : f)
