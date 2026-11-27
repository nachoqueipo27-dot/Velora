import { porCantidad, aplicarPorcentaje } from '../dinero'

// Motor de promociones automáticas (desde 2.9.0). Puro: recibe el carrito y las promos, devuelve
// cuánto ahorra cada ítem. Lo usan el POS (posStore) y la vista previa del formulario.
//
// Reglas:
//  - Por producto (o categoría): NxM (llevás N, pagás M), segunda unidad al X% y precio mayorista
//    (desde N unidades). Con una categoría, cada producto de la categoría cuenta por separado.
//  - Combo: un grupo de productos a precio fijo (se aplica tantas veces como entre completo).
//  - Si dos promos aplican al mismo producto se usa la que más ahorra: no se acumulan. Un combo
//    gana solo si ahorra más que lo que ahorrarían sus productos por separado.
//  - Medio de pago: X% del total al pagar con ese medio (se suma a las de producto).
// Plata en centavos; cantidades decimales (kg) cuentan como unidades enteras en NxM y 2da unidad.

export type TipoPromo = 'nxm' | 'segunda' | 'combo' | 'mayorista' | 'medio_pago'

export interface ConfigNxM { productos: number[]; categoriaId: number | null; n: number; m: number }
export interface ConfigSegunda { productos: number[]; categoriaId: number | null; /** La segunda unidad cuesta este % del precio. */ pct: number }
export interface ConfigCombo { items: { productoId: number; cantidad: number }[]; /** Precio del combo completo (centavos). */ precio: number }
export interface ConfigMayorista { productos: number[]; categoriaId: number | null; desde: number; /** Precio unitario mayorista (centavos). */ precio: number }
export interface ConfigMedioPago { formas: string[]; pct: number }

export type Promocion =
  | { id: number; nombre: string; tipo: 'nxm'; config: ConfigNxM; desde: string | null; hasta: string | null; diasSemana: number[] | null; activa: boolean }
  | { id: number; nombre: string; tipo: 'segunda'; config: ConfigSegunda; desde: string | null; hasta: string | null; diasSemana: number[] | null; activa: boolean }
  | { id: number; nombre: string; tipo: 'combo'; config: ConfigCombo; desde: string | null; hasta: string | null; diasSemana: number[] | null; activa: boolean }
  | { id: number; nombre: string; tipo: 'mayorista'; config: ConfigMayorista; desde: string | null; hasta: string | null; diasSemana: number[] | null; activa: boolean }
  | { id: number; nombre: string; tipo: 'medio_pago'; config: ConfigMedioPago; desde: string | null; hasta: string | null; diasSemana: number[] | null; activa: boolean }

export interface LineaPromo {
  productoId: number
  cantidad: number
  /** Centavos. */
  precioUnitario: number
  categoriaId: number | null
}

export interface PromoAplicada { promoId: number; nombre: string; etiqueta: string; ahorro: number }

const fechaLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** ¿Vale hoy? (activa, dentro de las fechas y en un día de la semana elegido) */
export function vigente(p: Promocion, ahora = new Date()): boolean {
  if (!p.activa) return false
  const hoy = fechaLocal(ahora)
  if (p.desde && hoy < p.desde) return false
  if (p.hasta && hoy > p.hasta) return false
  if (p.diasSemana && p.diasSemana.length > 0 && !p.diasSemana.includes(ahora.getDay())) return false
  return true
}

export function etiquetaPromo(p: Promocion): string {
  switch (p.tipo) {
    case 'nxm': return `${p.config.n}x${p.config.m}`
    case 'segunda': return `2da al ${p.config.pct}%`
    case 'combo': return 'Combo'
    case 'mayorista': return `Mayorista desde ${p.config.desde}`
    case 'medio_pago': return `${p.config.pct}% ${p.config.formas.join(' o ')}`
  }
}

const aplicaA = (c: { productos: number[]; categoriaId: number | null }, l: LineaPromo) =>
  c.productos.includes(l.productoId) || (c.categoriaId !== null && l.categoriaId === c.categoriaId)

/** Ahorro de una promo de producto sobre una línea (0 si no aplica). */
export function ahorroEnLinea(p: Promocion, l: LineaPromo): number {
  const enteras = Math.floor(l.cantidad + 1e-9)
  switch (p.tipo) {
    case 'nxm': {
      const { n, m } = p.config
      if (!aplicaA(p.config, l) || n <= m || m < 0) return 0
      return Math.floor(enteras / n) * (n - m) * l.precioUnitario
    }
    case 'segunda': {
      if (!aplicaA(p.config, l)) return 0
      return Math.floor(enteras / 2) * aplicarPorcentaje(l.precioUnitario, 100 - p.config.pct)
    }
    case 'mayorista': {
      if (!aplicaA(p.config, l) || l.cantidad < p.config.desde || p.config.precio >= l.precioUnitario) return 0
      return porCantidad(l.precioUnitario - p.config.precio, l.cantidad)
    }
    default: return 0
  }
}

/** Promos de producto y combos del carrito: la mejor para cada producto (por productoId). */
export function promosDelCarrito(lineas: LineaPromo[], promos: Promocion[], ahora = new Date()): Map<number, PromoAplicada> {
  const vigentes = promos.filter(p => vigente(p, ahora))
  const res = new Map<number, PromoAplicada>()
  // 1. Por producto: la que más ahorra.
  for (const l of lineas) {
    let mejor: PromoAplicada | null = null
    for (const p of vigentes) {
      if (p.tipo === 'combo' || p.tipo === 'medio_pago') continue
      const ahorro = Math.max(0, Math.min(ahorroEnLinea(p, l), porCantidad(l.precioUnitario, l.cantidad)))
      if (ahorro > 0 && (!mejor || ahorro > mejor.ahorro)) mejor = { promoId: p.id, nombre: p.nombre, etiqueta: etiquetaPromo(p), ahorro }
    }
    if (mejor) res.set(l.productoId, mejor)
  }
  // 2. Combos: el que más ahorra primero; gana si supera lo que ahorran sus productos por separado.
  const combos = vigentes.filter((p): p is Extract<Promocion, { tipo: 'combo' }> => p.tipo === 'combo')
    .map(p => {
      const items = p.config.items.filter(i => i.cantidad > 0)
      if (items.length === 0) return null
      const ls = items.map(i => ({ i, l: lineas.find(x => x.productoId === i.productoId) }))
      if (ls.some(x => !x.l)) return null
      const veces = Math.min(...ls.map(x => Math.floor((x.l!.cantidad + 1e-9) / x.i.cantidad)))
      if (veces < 1) return null
      const lista = ls.reduce((t, x) => t + porCantidad(x.l!.precioUnitario, x.i.cantidad), 0)
      const ahorro = (lista - p.config.precio) * veces
      return ahorro > 0 ? { p, ls, ahorro } : null
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.ahorro - a.ahorro)
  const enCombo = new Set<number>()
  for (const c of combos) {
    const ids = c.ls.map(x => x.i.productoId)
    if (ids.some(id => enCombo.has(id))) continue
    const porSeparado = ids.reduce((t, id) => t + (res.get(id)?.ahorro ?? 0), 0)
    if (c.ahorro <= porSeparado) continue
    // Reparte el ahorro del combo entre sus productos, según lo que pesa cada uno en la lista.
    const pesos = c.ls.map(x => porCantidad(x.l!.precioUnitario, x.i.cantidad))
    const totalPeso = pesos.reduce((a, b) => a + b, 0) || 1
    let asignado = 0
    c.ls.forEach((x, k) => {
      const parte = k === c.ls.length - 1 ? c.ahorro - asignado : Math.floor(c.ahorro * pesos[k] / totalPeso)
      asignado += parte
      res.set(x.i.productoId, { promoId: c.p.id, nombre: c.p.nombre, etiqueta: 'Combo', ahorro: parte })
      enCombo.add(x.i.productoId)
    })
  }
  return res
}

/** La promo por medio de pago que corresponde (la de mayor %), con su ahorro sobre `base`. */
export function promoMedioPago(base: number, forma: string, promos: Promocion[], ahora = new Date()): PromoAplicada | null {
  let mejor: PromoAplicada | null = null
  for (const p of promos) {
    if (p.tipo !== 'medio_pago' || !vigente(p, ahora) || !p.config.formas.includes(forma)) continue
    const ahorro = aplicarPorcentaje(Math.max(0, base), p.config.pct)
    if (ahorro > 0 && (!mejor || ahorro > mejor.ahorro)) mejor = { promoId: p.id, nombre: p.nombre, etiqueta: etiquetaPromo(p), ahorro }
  }
  return mejor
}
