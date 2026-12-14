import { partesNumero } from '../numeracion'
import { formatearPesos, porCantidad } from '../dinero'
import { UNIDAD_ABREVIADA, permiteDecimales, type UnidadMedida } from '../../types/inventario'
import { ETIQUETA_FORMA } from '../../types/pos'
import type { Bloque, Raster } from './escpos'
import type { TicketConfig } from './config'
import { linkResenas } from './resenas'

// Qué dice cada ticket (desde 2.8.0), como lista de bloques. Lo usan la impresora (escpos.ts), la
// vista previa en HTML (VistaTicket) y el PDF del plan B, así los tres coinciden.

export interface ItemTicket {
  nombre: string
  cantidad: number
  unidadMedida: UnidadMedida
  /** Centavos. */
  precioUnitario: number
  /** Centavos, ya con el descuento del ítem. */
  subtotal: number
  /** Número de serie (garantía impresa). */
  serie?: string | null
  /** Meses de garantía del producto (null = el general de Configuración → Ticket). */
  garantiaMeses?: number | null
  /** Promoción automática del ítem ("2x1 · Gaseosas") y su ahorro, ya restado del subtotal. */
  promo?: { texto: string; ahorro: number } | null
}

export interface VentaTicket {
  numero: number
  /** ISO. */
  fecha: string
  cajero: string | null
  cliente: { nombre: string; telefono: string | null; id?: number | null } | null
  items: ItemTicket[]
  /** Suma de los ítems (centavos). */
  subtotal: number
  /** Descuento de la venta (centavos). */
  descuento: number
  total: number
  formaPago: string
  credito: number
  saldoUsado: number
  /** Lo que se cobró de verdad (total − crédito − saldo). */
  cobrado: number
  /** Efectivo que entregó el cliente (para el vuelto), si se sabe. */
  recibido: number | null
  cuponUsado?: { codigo: string; pct: number } | null
  /** Promo por medio de pago (incluida en `descuento`). */
  promoMedio?: { nombre: string; ahorro: number } | null
  /** Cupón para la próxima compra que se generó con esta venta. */
  cuponNuevo?: { codigo: string; pct: number; vence: string } | null
}

export interface NegocioTicket {
  nombre: string
  direccion: string
  telefono: string
  linkResenas: string
  logo: Raster | null
  /** El logo como imagen (vista previa y PDF). */
  logoUrl: string | null
}

export interface ExtrasTicket {
  reimpresion?: boolean
  /** Días para cambios (Configuración → Punto de venta). */
  plazoCambioDias: number
  /** 42c: tarjeta de sellos, puntos y nivel de la clienta (cada bloque: el título y sus renglones). */
  fidelidad?: string[][]
}

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const dd = (n: number) => String(n).padStart(2, '0')
const fechaCorta = (iso: string) => { const d = new Date(iso); return `${dd(d.getDate())}/${dd(d.getMonth() + 1)}/${d.getFullYear()}` }
const fechaHora = (iso: string) => { const d = new Date(iso); return `${dd(d.getDate())}/${dd(d.getMonth() + 1)}/${d.getFullYear()} ${dd(d.getHours())}:${dd(d.getMinutes())}` }
/** "#0142" con 1 PC; con multi-local "Caja 2 · N.º 000142" (el número lleva la caja: lib/numeracion). */
export const numeroVenta = (n: number) => {
  const p = partesNumero(n)
  return p.caja ? `Caja ${p.caja} · N.º ${String(p.numero).padStart(6, '0')}` : `#${String(n).padStart(4, '0')}`
}

/**
 * Lo que trae el código de barras del ticket: "VTA" + número (solo letras y números, así cualquier
 * lector lo tipea igual). Con 1 PC VTA000142 (6 dígitos); con multi-local VTA2000142 (caja + 6): el
 * número ya lleva la caja adelante, y el lector distingue por la longitud (7 dígitos = con caja).
 */
export const codigoVenta = (numero: number) => `VTA${String(numero).padStart(6, '0')}`
export const numeroDeCodigoVenta = (codigo: string): number | null => {
  const m = /^VTA(\d{6,7})$/.exec(codigo.trim().toUpperCase())
  return m ? Number(m[1]) : null
}

export function cantidadTicket(i: Pick<ItemTicket, 'cantidad' | 'unidadMedida'>): string {
  const n = i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })
  return permiteDecimales(i.unidadMedida) ? `${n} ${UNIDAD_ABREVIADA[i.unidadMedida]}` : n
}

function encabezado(neg: NegocioTicket, reimpresion: boolean | undefined): Bloque[] {
  const b: Bloque[] = []
  if (reimpresion) b.push({ tipo: 'texto', texto: '*** REIMPRESIÓN ***', alinear: 'centro', negrita: true }, { tipo: 'espacio' })
  if (neg.logo) b.push({ tipo: 'imagen', raster: neg.logo, url: neg.logoUrl ?? undefined })
  b.push({ tipo: 'texto', texto: neg.nombre || 'Mi negocio', alinear: 'centro', negrita: true, grande: true })
  const contacto = [neg.direccion, neg.telefono && `Tel. ${neg.telefono}`].filter(Boolean).join(' · ')
  if (contacto) b.push({ tipo: 'texto', texto: contacto, alinear: 'centro', gris: true })
  b.push({ tipo: 'separador' })
  return b
}

function pie(cfg: TicketConfig): Bloque[] {
  const b: Bloque[] = []
  if (cfg.mensajeDia.trim()) b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: cfg.mensajeDia.trim(), alinear: 'centro' })
  b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: 'DOCUMENTO NO VÁLIDO COMO FACTURA', alinear: 'centro', negrita: true })
  if (cfg.sistemaVelora) b.push({ tipo: 'texto', texto: 'Sistema velora', alinear: 'centro', chico: true, gris: true })
  return b
}

function vencimientoGarantia(fecha: string, meses: number): string {
  const d = new Date(fecha)
  d.setMonth(d.getMonth() + meses)
  return fechaCorta(d.toISOString())
}

/** 42c: la tarjeta de fidelidad (título en negrita y sus renglones, centrados). */
export function bloquesFidelidad(fidelidad: string[][] | undefined): Bloque[] {
  if (!fidelidad?.length) return []
  const b: Bloque[] = [{ tipo: 'separador' }]
  for (const bloque of fidelidad) bloque.forEach((t, i) => b.push({ tipo: 'texto', texto: t, alinear: 'centro', ...(i === 0 ? { negrita: true } : {}) }))
  b.push({ tipo: 'separador' })
  return b
}

/** 56: el ticket de una parte de la mesa (lo que pagó una persona, o el resto cobrado en la caja). */
export interface ParteTicket {
  numeroVenta: number
  /** ISO, la de la venta. */
  fecha: string
  /** "Mesa 7 · Salón". */
  mesa: string | null
  /** "Parte de Martín" o "Resto de la mesa · 1 de 3". */
  titulo: string
  modo: 'todo' | 'iguales' | 'lo_suyo' | 'monto'
  /** En iguales: entre cuántos. */
  partes: number | null
  /** Sus platos (lo_suyo). */
  platos: { nombre: string; cantidad: number; precio: number; importe: number }[] | null
  /** Centavos, sin la propina. */
  monto: number
  propina: number
  /** El total de la mesa (la venta). */
  totalMesa: number
  medio: string | null
}

/** "Consumo mesa 7" (con "Mesa 7 · Salón"). */
export const conceptoConsumo = (mesa: string | null) => {
  const m = (mesa ?? '').split(' · ')[0].trim()
  return m ? `Consumo ${m.charAt(0).toLowerCase()}${m.slice(1)}` : 'Consumo de la mesa'
}

export function armarTicketParte(p: ParteTicket, cfg: TicketConfig, neg: NegocioTicket, extras: Pick<ExtrasTicket, 'reimpresion'>): Bloque[] {
  const b: Bloque[] = encabezado(neg, extras.reimpresion)
  if (p.mesa) b.push({ tipo: 'texto', texto: p.mesa, negrita: true })
  b.push({ tipo: 'texto', texto: `${fechaHora(p.fecha)} · VENTA ${numeroVenta(p.numeroVenta)}` })
  b.push({ tipo: 'texto', texto: p.titulo, negrita: true })
  b.push({ tipo: 'separador' })
  if (p.modo === 'lo_suyo' && p.platos?.length) {
    for (const i of p.platos) {
      b.push({ tipo: 'fila', izq: `${i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })} ${i.nombre}`, der: $(i.importe) })
      if (i.cantidad !== 1) b.push({ tipo: 'texto', texto: `  ${$(i.precio)} c/u`, gris: true })
    }
  } else {
    b.push({ tipo: 'fila', izq: conceptoConsumo(p.mesa), der: $(p.monto) })
    b.push({
      tipo: 'texto', chico: true, gris: true,
      texto: p.modo === 'iguales' && p.partes ? `Total de la mesa ${$(p.totalMesa)} · dividido entre ${p.partes}` : `Pagó ${$(p.monto)} del total de ${$(p.totalMesa)}`,
    })
  }
  b.push({ tipo: 'separador' })
  b.push({ tipo: 'fila', izq: 'SUBTOTAL', der: $(p.monto) })
  if (p.propina > 0) {
    b.push({ tipo: 'fila', izq: 'PROPINA', der: $(p.propina) })
    b.push({ tipo: 'texto', texto: '(no está en la factura)', chico: true, gris: true })
  }
  b.push({ tipo: 'fila', izq: 'TOTAL PAGADO', der: $(p.monto + p.propina), negrita: true, grande: true })
  if (p.medio) b.push({ tipo: 'fila', izq: 'PAGADO CON', der: p.medio.toUpperCase() })
  b.push(...pie(cfg))
  return b
}

/** ¿Esta venta lleva el QR de reseña? (todas, o una de cada N) */
export const llevaResena = (cfg: TicketConfig, neg: Pick<NegocioTicket, 'linkResenas'>, numero: number) =>
  cfg.resena && !!neg.linkResenas.trim() && numero % Math.max(1, cfg.resenaCada) === 0

export function armarTicketVenta(v: VentaTicket, cfg: TicketConfig, neg: NegocioTicket, extras: ExtrasTicket): Bloque[] {
  const b: Bloque[] = encabezado(neg, extras.reimpresion)
  b.push({ tipo: 'texto', texto: `VENTA ${numeroVenta(v.numero)} · ${fechaHora(v.fecha)}` })
  if (v.cajero) b.push({ tipo: 'texto', texto: `CAJERO: ${v.cajero.toUpperCase()}` })
  if (v.cliente) b.push({ tipo: 'texto', texto: `CLIENTE: ${v.cliente.nombre}` })
  b.push({ tipo: 'separador' })

  for (const i of v.items) {
    b.push({ tipo: 'fila', izq: `${cantidadTicket(i)} ${i.nombre}`, der: $(i.subtotal) })
    const bruto = porCantidad(i.precioUnitario, i.cantidad)
    const unidad = permiteDecimales(i.unidadMedida) ? `/${UNIDAD_ABREVIADA[i.unidadMedida]}` : ' c/u'
    const ahorroPromo = i.promo?.ahorro ?? 0
    if (i.cantidad !== 1 || bruto - ahorroPromo !== i.subtotal) {
      const desc = bruto - ahorroPromo - i.subtotal
      b.push({ tipo: 'texto', texto: `  ${$(i.precioUnitario)}${unidad}${desc > 0 ? ` · desc. ${$(desc)}` : ''}`, gris: true })
    }
    if (i.promo && i.promo.ahorro > 0) b.push({ tipo: 'texto', texto: `  ${i.promo.texto}: -${$(i.promo.ahorro)}` })
    if (cfg.garantia && i.serie) {
      b.push({ tipo: 'texto', texto: `  Serie ${i.serie} · garantía hasta ${vencimientoGarantia(v.fecha, i.garantiaMeses ?? cfg.garantiaMeses)}`, gris: true })
    }
  }
  b.push({ tipo: 'separador' })

  if (v.descuento > 0) {
    const medio = v.promoMedio?.ahorro ?? 0
    b.push({ tipo: 'fila', izq: 'SUBTOTAL', der: $(v.subtotal) })
    if (v.descuento - medio > 0) b.push({ tipo: 'fila', izq: v.cuponUsado ? `CUPÓN ${v.cuponUsado.codigo} (${v.cuponUsado.pct}%)` : 'DESCUENTO', der: `-${$(v.descuento - medio)}` })
    if (v.promoMedio && medio > 0) b.push({ tipo: 'fila', izq: v.promoMedio.nombre.toUpperCase(), der: `-${$(medio)}` })
  }
  b.push({ tipo: 'fila', izq: 'TOTAL', der: $(v.total), negrita: true, grande: true })
  if (v.credito > 0) b.push({ tipo: 'fila', izq: 'CRÉDITO DE CAMBIO', der: `-${$(v.credito)}` })
  if (v.saldoUsado > 0) b.push({ tipo: 'fila', izq: 'SALDO A FAVOR', der: `-${$(v.saldoUsado)}` })
  if (v.credito > 0 || v.saldoUsado > 0) b.push({ tipo: 'fila', izq: 'A PAGAR', der: $(v.cobrado), negrita: true })
  if (v.cobrado > 0) {
    const forma = (ETIQUETA_FORMA[v.formaPago] ?? v.formaPago).toUpperCase()
    const efectivo = v.formaPago === 'efectivo' && v.recibido !== null && v.recibido >= v.cobrado
    b.push({ tipo: 'fila', izq: forma, der: $(efectivo ? v.recibido! : v.cobrado) })
    if (efectivo && v.recibido! > v.cobrado) b.push({ tipo: 'fila', izq: 'VUELTO', der: $(v.recibido! - v.cobrado) })
  } else {
    b.push({ tipo: 'fila', izq: 'PAGADO CON', der: (ETIQUETA_FORMA[v.formaPago] ?? v.formaPago).toUpperCase() })
  }

  const ahorrado = v.items.reduce((t, i) => t + (i.promo?.ahorro ?? 0), 0) + (v.promoMedio?.ahorro ?? 0)
  if (ahorrado > 0) b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: `AHORRASTE ${$(ahorrado)} CON LAS PROMOS`, alinear: 'centro', negrita: true })
  b.push({ tipo: 'espacio' }, { tipo: 'barras', datos: codigoVenta(v.numero) },
    { tipo: 'texto', texto: 'Escaneá para cambios o devoluciones', alinear: 'centro', gris: true })

  // 42c: la tarjeta de fidelidad de la clienta (los premios con "Mostrarlo en el ticket").
  b.push(...bloquesFidelidad(extras.fidelidad))
  if (v.cuponNuevo) {
    b.push({ tipo: 'espacio' }, {
      tipo: 'recuadro', bloques: [
        { tipo: 'texto', texto: `${v.cuponNuevo.pct}% EN TU PRÓXIMA COMPRA`, alinear: 'centro', negrita: true },
        { tipo: 'texto', texto: `CÓDIGO ${v.cuponNuevo.codigo} · VENCE ${fechaCorta(v.cuponNuevo.vence).slice(0, 5)}`, alinear: 'centro' },
        { tipo: 'barras', datos: v.cuponNuevo.codigo },
        { tipo: 'texto', texto: 'Un solo uso. Presentalo al pagar.', alinear: 'centro', gris: true },
      ],
    })
  }
  if (llevaResena(cfg, neg, v.numero)) {
    b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: '¿Te atendimos bien? Dejanos tu reseña en Google', alinear: 'centro' },
      { tipo: 'qr', datos: linkResenas(neg.linkResenas), mm: 25 })
  }
  b.push(...pie(cfg))
  return b
}

/** Ticket de cambio o regalo: los productos sin precios, con el código para el cambio. */
export function armarTicketCambio(v: VentaTicket, cfg: TicketConfig, neg: NegocioTicket, extras: ExtrasTicket): Bloque[] {
  const b: Bloque[] = encabezado(neg, extras.reimpresion)
  b.push({ tipo: 'texto', texto: 'TICKET DE CAMBIO', alinear: 'centro', negrita: true, grande: true })
  b.push({ tipo: 'texto', texto: `Venta ${numeroVenta(v.numero)} · ${fechaCorta(v.fecha)} · válido ${extras.plazoCambioDias} días`, alinear: 'centro' })
  b.push({ tipo: 'separador' })
  for (const i of v.items) b.push({ tipo: 'texto', texto: `${cantidadTicket(i)} ${i.nombre}` })
  b.push({ tipo: 'separador' })
  b.push({ tipo: 'barras', datos: codigoVenta(v.numero) }, { tipo: 'texto', texto: 'Escaneá para cambios o devoluciones', alinear: 'centro', gris: true })
  b.push(...pie(cfg))
  return b
}

/** Un medio del cierre ciego: lo esperado (null si no se sabe), lo contado y la diferencia. */
export interface MedioCierre { nombre: string; esperado: number | null; contado: number; diferencia: number | null }

export interface CierreTicket {
  fecha: string
  cerradoPor: string
  ventas: number
  devoluciones: number
  gastos: number
  fondoInicial: number
  medios: MedioCierre[]
  /** Sin el permiso "Ver diferencias del cierre" el ticket muestra solo lo contado. */
  verDiferencias: boolean
  motivo: string | null
  fondoManana: number
  retiro: number
  /** "a Banco Galicia" o "del dueño". */
  retiroDestino: string
  notas: string | null
}

const conSigno = (d: number) => (d === 0 ? $(0) : `${d > 0 ? '+' : '-'}${$(Math.abs(d))}`)

/** Ticket de cierre de caja (cierre ciego): esperado, contado y diferencia por medio. */
export function armarTicketCierre(c: CierreTicket, neg: NegocioTicket): Bloque[] {
  const b: Bloque[] = encabezado(neg, false)
  b.push({ tipo: 'texto', texto: 'CIERRE DE CAJA', alinear: 'centro', negrita: true, grande: true })
  b.push({ tipo: 'texto', texto: `${fechaHora(c.fecha)} · ${c.cerradoPor}`, alinear: 'centro' }, { tipo: 'separador' })
  b.push({ tipo: 'fila', izq: 'VENTAS DEL DÍA', der: String(c.ventas) })
  if (c.devoluciones > 0) b.push({ tipo: 'fila', izq: 'DEVOLUCIONES', der: `-${$(c.devoluciones)}` })
  b.push({ tipo: 'fila', izq: 'GASTOS', der: `-${$(c.gastos)}` }, { tipo: 'fila', izq: 'FONDO INICIAL', der: $(c.fondoInicial) }, { tipo: 'separador' })
  for (const m of c.medios) {
    b.push({ tipo: 'texto', texto: m.nombre.toUpperCase(), negrita: true })
    if (c.verDiferencias && m.esperado !== null) b.push({ tipo: 'fila', izq: 'Esperado', der: $(m.esperado), sangria: true })
    b.push({ tipo: 'fila', izq: 'Contado', der: $(m.contado), sangria: true })
    if (c.verDiferencias && m.diferencia !== null) {
      b.push({ tipo: 'fila', izq: m.diferencia === 0 ? 'Diferencia' : m.diferencia < 0 ? 'Faltante' : 'Sobrante', der: conSigno(m.diferencia), sangria: true, negrita: m.diferencia !== 0 })
    }
  }
  if (c.verDiferencias && c.motivo) b.push({ tipo: 'texto', texto: `Motivo: ${c.motivo}` })
  b.push({ tipo: 'separador' }, { tipo: 'fila', izq: 'FONDO PARA MAÑANA', der: $(c.fondoManana), negrita: true })
  if (c.retiro > 0) b.push({ tipo: 'fila', izq: `RETIRO ${c.retiroDestino.toUpperCase()}`, der: $(c.retiro) })
  if (c.notas) b.push({ tipo: 'separador' }, { tipo: 'texto', texto: `Notas: ${c.notas}` })
  b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: 'Firma: ____________________' })
  b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: 'DOCUMENTO NO VÁLIDO COMO FACTURA', alinear: 'centro', negrita: true })
  return b
}

/** La venta de ejemplo de la vista previa y de "Imprimir prueba" (como en Ticket.dc.html). */
export function ventaDeEjemplo(cfg: TicketConfig): VentaTicket {
  const items: ItemTicket[] = [
    { nombre: 'Gaseosa cola 1,5 L', cantidad: 2, unidadMedida: 'unidad', precioUnitario: 300000, subtotal: 300000, promo: { texto: '2x1 · Gaseosas', ahorro: 300000 } },
    { nombre: 'Pan lactal grande', cantidad: 1, unidadMedida: 'unidad', precioUnitario: 250000, subtotal: 250000 },
    { nombre: 'Jamón cocido', cantidad: 0.25, unidadMedida: 'kilogramo', precioUnitario: 1600000, subtotal: 400000 },
    { nombre: 'Auriculares inalámbricos', cantidad: 1, unidadMedida: 'unidad', precioUnitario: 480000, subtotal: 480000, serie: 'A82-4417' },
  ]
  const total = items.reduce((t, i) => t + i.subtotal, 0)
  const vence = new Date(); vence.setDate(vence.getDate() + cfg.cuponDias)
  return {
    numero: 142, fecha: new Date().toISOString(), cajero: 'Lucía', cliente: null, items,
    subtotal: total, descuento: 0, total, formaPago: 'efectivo', credito: 0, saldoUsado: 0, cobrado: total, recibido: 2000000,
    cuponNuevo: cfg.cupon ? { codigo: 'VLR8K2QX', pct: cfg.cuponPct, vence: vence.toISOString() } : null,
  }
}

export interface OTTicket {
  numero: number
  fecha: string
  cliente: string
  tecnico: string | null
  trabajo: string
  descripcion: string | null
  precio: number
  total: number
  saldoUsado: number
  formaPago: string
  recibido: number | null
  garantiaVence: string | null
}

/** Lo que trae el código de barras del ticket de una OT: "OTR" + número. */
export const codigoOT = (numero: number) => `OTR${String(numero).padStart(6, '0')}`
export const numeroDeCodigoOT = (codigo: string): number | null => {
  const m = /^OTR(\d{6,})$/.exec(codigo.trim().toUpperCase())
  return m ? Number(m[1]) : null
}

/** Ticket del cobro de una orden de trabajo. */
export function armarTicketOT(o: OTTicket, cfg: TicketConfig, neg: NegocioTicket, extras: ExtrasTicket): Bloque[] {
  const b: Bloque[] = encabezado(neg, extras.reimpresion)
  b.push({ tipo: 'texto', texto: `ORDEN DE TRABAJO ${numeroVenta(o.numero)} · ${fechaHora(o.fecha)}` })
  b.push({ tipo: 'texto', texto: `CLIENTE: ${o.cliente}` })
  if (o.tecnico) b.push({ tipo: 'texto', texto: `TÉCNICO: ${o.tecnico.toUpperCase()}` })
  b.push({ tipo: 'separador' }, { tipo: 'fila', izq: o.trabajo, der: $(o.precio) })
  if (o.descripcion) b.push({ tipo: 'texto', texto: `  ${o.descripcion}`, gris: true })
  b.push({ tipo: 'separador' })
  if (o.precio > o.total) b.push({ tipo: 'fila', izq: 'DESCUENTO', der: `-${$(o.precio - o.total)}` })
  b.push({ tipo: 'fila', izq: 'TOTAL', der: $(o.total), negrita: true, grande: true })
  const cobrado = Math.max(0, o.total - o.saldoUsado)
  if (o.saldoUsado > 0) b.push({ tipo: 'fila', izq: 'SALDO A FAVOR', der: `-${$(o.saldoUsado)}` }, { tipo: 'fila', izq: 'A PAGAR', der: $(cobrado), negrita: true })
  if (cobrado > 0) {
    const efectivo = o.formaPago === 'efectivo' && o.recibido !== null && o.recibido >= cobrado
    b.push({ tipo: 'fila', izq: (ETIQUETA_FORMA[o.formaPago] ?? o.formaPago).toUpperCase(), der: $(efectivo ? o.recibido! : cobrado) })
    if (efectivo && o.recibido! > cobrado) b.push({ tipo: 'fila', izq: 'VUELTO', der: $(o.recibido! - cobrado) })
  }
  if (o.garantiaVence) b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: `Garantía del trabajo hasta ${fechaCorta(o.garantiaVence)}`, alinear: 'centro' })
  b.push({ tipo: 'espacio' }, { tipo: 'barras', datos: codigoOT(o.numero) }, { tipo: 'texto', texto: 'Escaneá para reclamos o devoluciones', alinear: 'centro', gris: true })
  if (llevaResena(cfg, neg, o.numero)) {
    b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: '¿Te atendimos bien? Dejanos tu reseña en Google', alinear: 'centro' },
      { tipo: 'qr', datos: linkResenas(neg.linkResenas), mm: 25 })
  }
  b.push(...pie(cfg))
  return b
}
