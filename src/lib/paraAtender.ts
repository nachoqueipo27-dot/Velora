import { getDb } from '../db'
import { filtroAlcance, stockEnAlcance, useAlcanceStore, esMultilocal } from './alcance'
import { localVisto, sqlTurnosDelLocal } from './agenda/localTurnos'
import { cargarTurnos, local, ocupa } from './agenda/turnos'
import { leerInfoCajas } from './miCaja'
import { formatearPesos } from './dinero'
import type { ModuleId } from '../store/navigationStore'

// Inicio · "Para atender" (45, Inicio.dc.html): lo que hay que resolver hoy, ordenado por urgencia.
// Cada aviso tiene su etiqueta (CAJA, STOCK, TURNOS, OT, RECEPCIÓN, PRESUPUESTOS…), el texto, una
// acción y la pantalla donde se resuelve. Junta lo que ya calculaban el Inicio de antes ("Para hacer
// hoy"), los números rojos del menú y los avisos por WhatsApp: no se pierde ninguno.
//  - `recolectar` lee la base (cada parte por separado: si una falla, las demás siguen).
//  - `armarAvisos` es puro: arma y ordena la lista (se prueba en scripts/sync/probar-inicio.ts).
// Los de un local (turnos, OT, presupuestos, recepciones, cierres) respetan el alcance de Inicio.

export type TonoAviso = 'error' | 'alerta' | 'acento' | 'neutro'
export type Etiqueta = 'CAJA' | 'STOCK' | 'TURNOS' | 'OT' | 'RECEPCIÓN' | 'PRESUPUESTOS' | 'ARCA' | 'FINANZAS' | 'AVISOS' | 'COMPRAS' | 'GARANTÍAS' | 'VENCIMIENTOS' | 'LICENCIA'

/** Lo que hace la acción: ir a una pantalla o abrir algo del Inicio. */
export type DestinoAviso = { ir: ModuleId; seccion?: string; id?: number } | { abrir: 'whatsapp' | 'vencidos' | 'porVencer' }

export interface AvisoInicio {
  clave: string
  etiqueta: Etiqueta
  tono: TonoAviso
  texto: string
  accion: string
  destino: DestinoAviso
  /** Menor = más urgente. */
  urgencia: number
}

/** Qué módulos ve quien mira el Inicio (los avisos de un módulo que no ve no aparecen). */
export interface VeModulos {
  caja: boolean; agenda: boolean; inventario: boolean; proveedores: boolean; ot: boolean
  presupuestos: boolean; finanzas: boolean; configuracion: boolean
  /** 47: el aviso de la licencia mensual (solo el dueño y el encargado). */
  licencia?: 'dueno' | 'encargado' | null
}

export interface DatosAtender {
  /** Cierres de hoy con diferencia (centavos, con signo). `caja`: "Caja 2" con multi-local. */
  cierresConDiferencia: { caja: string | null; diferencia: number }[]
  stockBajo: number
  stockNegativo: number
  quePedir: number
  borradores: number
  ingresoAbierto: boolean
  turnosSinConfirmar: number
  avisosWhatsapp: number
  senas: { pendientes: number; vencidas: number } | null
  /** 48: turnos cancelados (por internet) con la seña todavía cobrada: hay que devolverla. */
  senasADevolver: number
  /** OT que se entregan hoy y siguen en recepción o en proceso (la primera, para "OT #118"). */
  otsEntreganHoy: { cantidad: number; primera: { id: number; numero: number } | null }
  otsListas: number
  otsEntregaVencida: number
  otsSinMovimiento: number
  recepcionesAbiertas: number
  ordenesParciales: number
  presupuestosVencenSemana: number
  presupuestosVencidos: number
  garantiasPorVencer: number
  arca: { pendientes: number; rechazadas: number; diasCert: number | null } | null
  cobrarVencidas: number
  pagarVencidas: number
  perdieronMargen: number
  lotes: { porVencer: number; vencidos: number }
  enCamino: number
  /** 47: la licencia mensual por vencer (el texto ya armado y los días que faltan). */
  licencia: { texto: string; dias: number } | null
}

export const SIN_DATOS: DatosAtender = {
  cierresConDiferencia: [], stockBajo: 0, stockNegativo: 0, quePedir: 0, borradores: 0, ingresoAbierto: false,
  turnosSinConfirmar: 0, avisosWhatsapp: 0, senas: null, senasADevolver: 0, otsEntreganHoy: { cantidad: 0, primera: null }, otsListas: 0,
  otsEntregaVencida: 0, otsSinMovimiento: 0, recepcionesAbiertas: 0, ordenesParciales: 0, presupuestosVencenSemana: 0,
  presupuestosVencidos: 0, garantiasPorVencer: 0, arca: null, cobrarVencidas: 0, pagarVencidas: 0, perdieronMargen: 0,
  lotes: { porVencer: 0, vencidos: 0 }, enCamino: 0, licencia: null,
}

const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`
const DIA_MS = 86400000
/** 'YYYY-MM-DD' en hora local. */
export const fechaLocal = (d = new Date()) => local(d).slice(0, 10)
/** El día de la caja (UTC, como la Caja y el punto de venta). */
const diaCaja = () => new Date().toISOString().slice(0, 10)

/** Arma la lista de avisos, ordenada por urgencia (puro). */
export function armarAvisos(d: DatosAtender, ve: VeModulos): AvisoInicio[] {
  const l: AvisoInicio[] = []
  const add = (a: AvisoInicio) => l.push(a)

  // 47: la licencia mensual vence en 5 días o menos (arriba de todo el último día).
  if (ve.licencia && d.licencia) {
    add({
      clave: 'licencia', etiqueta: 'LICENCIA', tono: d.licencia.dias <= 1 ? 'error' : 'alerta', urgencia: d.licencia.dias <= 1 ? 5 : 25,
      accion: ve.licencia === 'dueno' ? 'Ver cómo pagar' : 'Entendido', destino: ve.licencia === 'dueno' ? { ir: 'configuracion', seccion: 'licencia' } : { ir: 'dashboard' },
      texto: d.licencia.texto,
    })
  }

  if (ve.caja && d.cierresConDiferencia.length) {
    const c = d.cierresConDiferencia
    const total = c.reduce((s, x) => s + x.diferencia, 0)
    const signo = (n: number) => (n > 0 ? `+${formatearPesos(n, { sinCentavosSiCero: true })}` : formatearPesos(n, { sinCentavosSiCero: true }).replace('-', '−'))
    add({
      clave: 'caja-diferencia', etiqueta: 'CAJA', tono: 'error', urgencia: 10, accion: 'Ver el cierre', destino: { ir: 'caja-diaria', seccion: 'historial' },
      texto: c.length === 1 ? `${c[0].caja ?? 'La caja'} cerró con diferencia de ${signo(c[0].diferencia)}` : `${c.length} cajas cerraron con diferencia (${signo(total)} en total)`,
    })
  }
  if (d.arca?.rechazadas) add({ clave: 'arca-rech', etiqueta: 'ARCA', tono: 'error', urgencia: 12, accion: 'Corregir y reintentar', destino: { ir: 'configuracion', seccion: 'facturacion' }, texto: `${plural(d.arca.rechazadas, 'factura rechazada', 'facturas rechazadas')} por ARCA` })
  if (d.arca && d.arca.diasCert !== null && d.arca.diasCert < 7) add({ clave: 'arca-cert', etiqueta: 'ARCA', tono: 'error', urgencia: 13, accion: 'Renovar el certificado', destino: { ir: 'configuracion', seccion: 'facturacion' }, texto: d.arca.diasCert < 0 ? 'El certificado de ARCA venció' : `El certificado de ARCA vence en ${plural(d.arca.diasCert, 'día')}` })
  if (ve.ot && d.otsEntregaVencida) add({ clave: 'ot-vencida', etiqueta: 'OT', tono: 'error', urgencia: 15, accion: 'Ver las órdenes', destino: { ir: 'ordenes-trabajo' }, texto: `${plural(d.otsEntregaVencida, 'orden', 'órdenes')} con la entrega vencida` })
  if (ve.inventario && d.stockNegativo) add({ clave: 'stock-negativo', etiqueta: 'STOCK', tono: 'error', urgencia: 18, accion: 'Revisar', destino: { ir: 'inventario' }, texto: `${plural(d.stockNegativo, 'producto')} con stock negativo` })
  if (ve.finanzas && d.cobrarVencidas) add({ clave: 'cobrar', etiqueta: 'FINANZAS', tono: 'error', urgencia: 20, accion: 'Ver cuentas', destino: { ir: 'finanzas' }, texto: plural(d.cobrarVencidas, 'cuenta por cobrar vencida', 'cuentas por cobrar vencidas') })
  if (ve.finanzas && d.pagarVencidas) add({ clave: 'pagar', etiqueta: 'FINANZAS', tono: 'error', urgencia: 21, accion: 'Ver cuentas', destino: { ir: 'finanzas' }, texto: plural(d.pagarVencidas, 'cuenta por pagar vencida', 'cuentas por pagar vencidas') })
  if (ve.finanzas && d.perdieronMargen) add({ clave: 'margen', etiqueta: 'FINANZAS', tono: 'error', urgencia: 22, accion: 'Revisar precios', destino: { ir: 'finanzas' }, texto: `${plural(d.perdieronMargen, 'producto perdió', 'productos perdieron')} margen` })
  if (ve.inventario && d.lotes.vencidos) add({ clave: 'lotes-vencidos', etiqueta: 'VENCIMIENTOS', tono: 'error', urgencia: 23, accion: 'Ver los lotes', destino: { abrir: 'vencidos' }, texto: `${plural(d.lotes.vencidos, 'lote vencido', 'lotes vencidos')} con stock` })

  if (ve.agenda && d.turnosSinConfirmar) add({ clave: 'turnos', etiqueta: 'TURNOS', tono: 'alerta', urgencia: 30, accion: 'Avisar por WhatsApp', destino: { abrir: 'whatsapp' }, texto: `${plural(d.turnosSinConfirmar, 'turno')} de hoy sin confirmar` })
  if (ve.agenda && d.senasADevolver) add({ clave: 'senas-devolver', etiqueta: 'TURNOS', tono: 'error', urgencia: 30, accion: 'Abrir la agenda', destino: { ir: 'agenda' }, texto: `Devolver seña: ${plural(d.senasADevolver, 'turno cancelado', 'turnos cancelados')} con la seña cobrada` })
  if (ve.agenda && d.senas?.pendientes) add({ clave: 'senas', etiqueta: 'TURNOS', tono: d.senas.vencidas ? 'error' : 'alerta', urgencia: 31, accion: 'Abrir la agenda', destino: { ir: 'agenda' }, texto: `${plural(d.senas.pendientes, 'seña pendiente', 'señas pendientes')}${d.senas.vencidas ? ` (${d.senas.vencidas} con el link vencido)` : ''}` })
  if (ve.ot && d.otsEntreganHoy.cantidad) {
    const p = d.otsEntreganHoy.primera
    add({
      clave: 'ot-hoy', etiqueta: 'OT', tono: 'acento', urgencia: 32,
      accion: d.otsEntreganHoy.cantidad === 1 ? 'Abrir la orden' : 'Ver las órdenes',
      destino: d.otsEntreganHoy.cantidad === 1 && p ? { ir: 'ordenes-trabajo', seccion: 'ficha', id: p.id } : { ir: 'ordenes-trabajo' },
      texto: d.otsEntreganHoy.cantidad === 1 && p ? `OT #${p.numero} se entrega hoy y sigue en curso` : `${d.otsEntreganHoy.cantidad} órdenes se entregan hoy y siguen en curso`,
    })
  }
  if (ve.ot && d.otsListas) add({ clave: 'ot-listas', etiqueta: 'OT', tono: 'acento', urgencia: 34, accion: 'Ver las órdenes', destino: { ir: 'ordenes-trabajo' }, texto: `${plural(d.otsListas, 'orden lista', 'órdenes listas')} para entregar` })
  if (ve.inventario && d.stockBajo) add({ clave: 'stock', etiqueta: 'STOCK', tono: 'alerta', urgencia: 40, accion: 'Armar pedido', destino: { ir: 'inventario', seccion: 'que-pedir' }, texto: `${plural(d.stockBajo, 'producto')} con stock bajo` })
  if (ve.inventario && d.quePedir) add({ clave: 'que-pedir', etiqueta: 'STOCK', tono: 'alerta', urgencia: 41, accion: 'Armar pedido', destino: { ir: 'inventario', seccion: 'que-pedir' }, texto: `${plural(d.quePedir, 'producto se queda', 'productos se quedan')} sin stock en los próximos días` })
  if (ve.proveedores && d.recepcionesAbiertas) add({ clave: 'recepcion', etiqueta: 'RECEPCIÓN', tono: 'alerta', urgencia: 45, accion: 'Seguir controlando', destino: { ir: 'proveedores', seccion: 'recepciones' }, texto: d.recepcionesAbiertas === 1 ? 'Hay una recepción sin confirmar' : `${d.recepcionesAbiertas} recepciones sin confirmar` })
  if (ve.inventario && d.ingresoAbierto) add({ clave: 'ingreso', etiqueta: 'STOCK', tono: 'alerta', urgencia: 46, accion: 'Seguir el ingreso', destino: { ir: 'inventario' }, texto: 'Hay un ingreso de stock sin confirmar' })
  if (ve.presupuestos && d.presupuestosVencenSemana) add({ clave: 'presup-semana', etiqueta: 'PRESUPUESTOS', tono: 'alerta', urgencia: 50, accion: 'Ver presupuestos', destino: { ir: 'presupuestos' }, texto: `${plural(d.presupuestosVencenSemana, 'presupuesto vence', 'presupuestos vencen')} esta semana` })
  if (ve.presupuestos && d.presupuestosVencidos) add({ clave: 'presup-vencidos', etiqueta: 'PRESUPUESTOS', tono: 'neutro', urgencia: 52, accion: 'Ver presupuestos', destino: { ir: 'presupuestos' }, texto: `${plural(d.presupuestosVencidos, 'presupuesto vencido', 'presupuestos vencidos')} sin respuesta` })
  if (d.avisosWhatsapp) add({ clave: 'whatsapp', etiqueta: 'AVISOS', tono: 'acento', urgencia: 55, accion: 'Mandar por WhatsApp', destino: { abrir: 'whatsapp' }, texto: `${plural(d.avisosWhatsapp, 'aviso', 'avisos')} para mandar por WhatsApp` })
  if (ve.ot && d.garantiasPorVencer) add({ clave: 'garantias', etiqueta: 'GARANTÍAS', tono: 'alerta', urgencia: 56, accion: 'Ver garantías', destino: { ir: 'ordenes-trabajo', seccion: 'garantias' }, texto: `${plural(d.garantiasPorVencer, 'garantía vence', 'garantías vencen')} en 7 días o menos` })
  if (d.arca?.pendientes) add({ clave: 'arca-cola', etiqueta: 'ARCA', tono: 'alerta', urgencia: 58, accion: 'Ver la cola', destino: { ir: 'configuracion', seccion: 'facturacion' }, texto: `${plural(d.arca.pendientes, 'factura', 'facturas')} en cola de ARCA` })
  if (d.arca && d.arca.diasCert !== null && d.arca.diasCert >= 7 && d.arca.diasCert <= 30) add({ clave: 'arca-cert-pronto', etiqueta: 'ARCA', tono: 'alerta', urgencia: 59, accion: 'Renovar el certificado', destino: { ir: 'configuracion', seccion: 'facturacion' }, texto: `El certificado de ARCA vence en ${d.arca.diasCert} días` })
  if (ve.proveedores && d.ordenesParciales) add({ clave: 'oc', etiqueta: 'COMPRAS', tono: 'alerta', urgencia: 60, accion: 'Ver órdenes de compra', destino: { ir: 'proveedores', seccion: 'ordenes' }, texto: `${plural(d.ordenesParciales, 'orden de compra parcial', 'órdenes de compra parciales')}` })
  if (ve.inventario && d.lotes.porVencer) add({ clave: 'lotes-por-vencer', etiqueta: 'VENCIMIENTOS', tono: 'alerta', urgencia: 62, accion: 'Ver los lotes', destino: { abrir: 'porVencer' }, texto: `${plural(d.lotes.porVencer, 'lote', 'lotes')} por vencer` })
  if (ve.inventario && d.enCamino) add({ clave: 'en-camino', etiqueta: 'STOCK', tono: 'acento', urgencia: 65, accion: 'Recibir', destino: { ir: 'inventario', seccion: 'locales' }, texto: `${plural(d.enCamino, 'envío', 'envíos')} de otro local en camino` })
  if (ve.inventario && d.borradores) add({ clave: 'borradores', etiqueta: 'STOCK', tono: 'acento', urgencia: 70, accion: 'Completar', destino: { ir: 'inventario', seccion: 'por-completar' }, texto: `${plural(d.borradores, 'producto cargado', 'productos cargados')} como borrador` })
  if (ve.ot && d.otsSinMovimiento) add({ clave: 'ot-quietas', etiqueta: 'OT', tono: 'acento', urgencia: 75, accion: 'Ver las órdenes', destino: { ir: 'ordenes-trabajo' }, texto: `${plural(d.otsSinMovimiento, 'orden', 'órdenes')} sin movimiento` })

  return l.sort((a, b) => a.urgencia - b.urgencia)
}

/** Las tarjetas que entran (4): si hay más, las 3 primeras y "y N más". */
export function tarjetasVisibles(avisos: AvisoInicio[], max = 4): { tarjetas: AvisoInicio[]; resto: number } {
  if (avisos.length <= max) return { tarjetas: avisos, resto: 0 }
  return { tarjetas: avisos.slice(0, max - 1), resto: avisos.length - (max - 1) }
}

/** Corre una parte; si falla, deja el valor de antes (y lo anota). */
async function parte<T>(nombre: string, f: () => Promise<T>, def: T): Promise<T> {
  try { return await f() } catch (e) { console.error(`inicio: ${nombre}`, e); return def }
}

/** Lee de la base lo que hace falta para los avisos (solo lo de los módulos que se ven). */
export async function recolectar(ve: VeModulos, extra: { avisosWhatsapp?: () => Promise<number>; licencia?: () => DatosAtender['licencia'] } = {}): Promise<DatosAtender> {
  const db = await getDb()
  const n = async (sql: string, p: unknown[] = []) => Number((await db.select<{ n: number | null }[]>(sql, p))[0]?.n ?? 0)
  const hoy = fechaLocal()
  const semana = fechaLocal(new Date(Date.now() + 7 * DIA_MS))
  const delLocal = await parte('local', () => localVisto('inicio'), null)
  const d: DatosAtender = { ...SIN_DATOS }
  if (ve.licencia && extra.licencia) d.licencia = extra.licencia()

  if (ve.caja) {
    d.cierresConDiferencia = await parte('cierres', async () => {
      if (!useAlcanceStore.getState().info) await useAlcanceStore.getState().cargar()
      const info = useAlcanceStore.getState().info ?? await leerInfoCajas()
      const multi = esMultilocal(info)
      const filas = await db.select<{ d: string | null; dif: number }[]>(
        `SELECT dispositivo_uid AS d, COALESCE(diferencia_efectivo, 0) + COALESCE(diferencia_transferencia, 0) + COALESCE(diferencia_tarjeta, 0) + COALESCE(diferencia_mp, 0) AS dif
           FROM cierres_caja WHERE fecha = ? AND ${await filtroAlcance('inicio')} ORDER BY id`, [diaCaja()])
      return filas.filter(f => f.dif !== 0).map(f => {
        const c = multi ? info.cajas.find(x => x.equipo === f.d) : null
        return { caja: c ? (c.nroCaja ? `Caja ${c.nroCaja}` : c.nombre ?? 'Una caja') : null, diferencia: f.dif }
      })
    }, [])
  }
  if (ve.inventario) {
    const stock = await parte('stock', () => stockEnAlcance('inicio'), 'productos.stock')
    d.stockBajo = await parte('stock bajo', () => n(`SELECT COUNT(*) AS n FROM productos WHERE tipo = 'simple' AND COALESCE(activo, 1) = 1 AND COALESCE(borrador, 0) = 0 AND ${stock} <= stock_minimo`), 0)
    d.stockNegativo = await parte('stock negativo', () => n(`SELECT COUNT(*) AS n FROM productos WHERE tipo = 'simple' AND COALESCE(activo, 1) = 1 AND ${stock} < 0`), 0)
    d.borradores = await parte('borradores', () => n(`SELECT COUNT(*) AS n FROM productos WHERE COALESCE(borrador, 0) = 1 AND COALESCE(activo, 1) = 1`), 0)
    d.ingresoAbierto = await parte('ingreso', async () => (await n(`SELECT COUNT(*) AS n FROM ingresos_stock WHERE estado = 'abierto' AND ${await filtroAlcance('inicio')}`)) > 0, false)
    d.quePedir = await parte('qué pedir', async () => (await (await import('./quePedir')).contarParaPedir()) ?? 0, 0)
    d.lotes = await parte('lotes', async () => { const l = await (await import('./lotes')).lotesPorVencer(); return { porVencer: l.porVencer.length, vencidos: l.vencidos.length } }, { porVencer: 0, vencidos: 0 })
    d.enCamino = await parte('en camino', async () => (await (await import('./traspasos')).traspasosEnCamino()).length, 0)
  }
  if (ve.agenda) {
    d.turnosSinConfirmar = await parte('turnos', async () => {
      const ahora = local(new Date())
      return (await cargarTurnos(hoy, hoy, delLocal)).filter(t => ocupa(t) && t.estado === 'reservado' && t.inicio >= ahora).length
    }, 0)
    d.senasADevolver = await parte('señas a devolver', () => n(
      `SELECT COUNT(*) AS n FROM senas_turno s JOIN citas c ON c.id = s.cita_id WHERE s.estado = 'pagada' AND c.estado = 'cancelado' AND ${sqlTurnosDelLocal(delLocal, 'c')}`), 0)
    d.senas = await parte('señas', async () => {
      const { hayProfesionales } = await import('./agenda/profesionales')
      if (!(await hayProfesionales())) return null
      return (await import('./agenda/senas')).senasPendientes()
    }, null)
  }
  if (ve.ot) {
    const ot = sqlTurnosDelLocal(delLocal, 'o')
    const filas = await parte('OT de hoy', () => db.select<{ id: number; numero: number }[]>(
      `SELECT o.id, o.numero FROM ordenes_trabajo o WHERE substr(o.fecha_entrega, 1, 10) = ? AND o.estado IN ('recepcion', 'en_proceso') AND ${ot} ORDER BY o.numero`, [hoy]), [])
    d.otsEntreganHoy = { cantidad: filas.length, primera: filas[0] ?? null }
    d.otsListas = await parte('OT listas', () => n(`SELECT COUNT(*) AS n FROM ordenes_trabajo o WHERE o.estado = 'finalizado' AND ${ot}`), 0)
    d.otsEntregaVencida = await parte('OT vencidas', () => n(`SELECT COUNT(*) AS n FROM ordenes_trabajo o WHERE o.fecha_entrega IS NOT NULL AND substr(o.fecha_entrega, 1, 10) < ? AND o.estado NOT IN ('entregado', 'cancelado') AND ${ot}`, [hoy]), 0)
    d.otsSinMovimiento = await parte('OT sin movimiento', () => n(
      `SELECT COUNT(*) AS n FROM ordenes_trabajo o WHERE o.estado IN ('recepcion', 'en_proceso', 'finalizado') AND o.actualizado_en < ? AND ${ot}`, [new Date(Date.now() - 3 * DIA_MS).toISOString()]), 0)
    d.garantiasPorVencer = await parte('garantías', () => n(`SELECT COUNT(*) AS n FROM garantias WHERE activa = 1 AND fecha_vence >= ? AND fecha_vence <= ?`,
      [new Date().toISOString(), new Date(Date.now() + 7 * DIA_MS).toISOString()]), 0)
  }
  if (ve.proveedores) {
    d.recepcionesAbiertas = await parte('recepciones', async () => n(`SELECT COUNT(*) AS n FROM recepciones WHERE estado = 'abierta' AND ${await filtroAlcance('inicio')}`), 0)
    d.ordenesParciales = await parte('OC', () => n(`SELECT COUNT(*) AS n FROM ordenes_compra WHERE estado = 'parcial'`), 0)
  }
  if (ve.presupuestos) {
    const p = sqlTurnosDelLocal(delLocal, 'p')
    d.presupuestosVencenSemana = await parte('presupuestos', () => n(
      `SELECT COUNT(*) AS n FROM presupuestos p WHERE p.estado = 'enviado' AND substr(p.fecha_vigencia, 1, 10) BETWEEN ? AND ? AND ${p}`, [hoy, semana]), 0)
    d.presupuestosVencidos = await parte('presupuestos vencidos', () => n(
      `SELECT COUNT(*) AS n FROM presupuestos p WHERE p.estado = 'enviado' AND p.fecha_vigencia IS NOT NULL AND substr(p.fecha_vigencia, 1, 10) < ? AND ${p}`, [hoy]), 0)
  }
  if (ve.finanzas) {
    const f = await parte('finanzas', async () => {
      const [{ resumenDeudas }, { alertasReposicion, leerRedondeo }] = await Promise.all([import('./finanzas/resumen'), import('./finanzas/avisos')])
      const [deudas, alertas] = await Promise.all([resumenDeudas(), leerRedondeo().then(alertasReposicion)])
      return { cobrar: deudas.cobrar.vencidas, pagar: deudas.pagar.vencidas, margen: alertas.length }
    }, { cobrar: 0, pagar: 0, margen: 0 })
    d.cobrarVencidas = f.cobrar; d.pagarVencidas = f.pagar; d.perdieronMargen = f.margen
  }
  // ARCA: la cola de esta caja y el certificado (solo si factura con ARCA).
  d.arca = await parte('arca', async () => {
    const { leerConexion, leerFacturacion, factura } = await import('./arca/config')
    const [con, fac] = await Promise.all([leerConexion(), leerFacturacion()])
    if (!factura(con, fac)) return null
    const { colaArca } = await import('./arca/emitir')
    const { estadoCertificado, diasParaVencer } = await import('./arca/certificado')
    const c = await colaArca()
    const e = await estadoCertificado().catch(() => null)
    return { pendientes: c.pendientes.length, rechazadas: c.rechazados.length, diasCert: diasParaVencer(e?.vence ?? con.certVence) }
  }, null)
  if (extra.avisosWhatsapp) d.avisosWhatsapp = await parte('whatsapp', extra.avisosWhatsapp, 0)
  return d
}
