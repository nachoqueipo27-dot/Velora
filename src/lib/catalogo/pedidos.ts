import { create } from 'zustand'
import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { uidsDe } from '../uids'
import { normalizarTelefono } from '../whatsapp/telefono'
import { sonarDingDing } from '../pantalla/sonido'
import { puede } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { mensajeError } from '../agenda/reservasOnline'
import { reintegrarMP } from '../mercadopago'
import { permiteDecimales } from '../../types/inventario'
import {
  SITIO_CATALOGO, avisameMarcarRemoto, avisameRemoto, cambiarGuardadoCatalogo, estadoPedidoRemoto, leerGuardadoCatalogo, pagoPedidoRemoto,
  pasarAVentaRemoto, traerPedidosRemoto,
  type AvisameOnline, type CanalPedido, type EstadoPedido, type PedidoOnline,
} from './catalogoOnline'

// Pedidos online (52): los pedidos del catálogo, el mayorista, WhatsApp y la carta para llevar.
//  - Con el catálogo (o el mayorista) prendido, `traer` corre al abrir Velora, cada 60 s y al entrar
//    a Ventas → Pedidos online. Trae lo nuevo o cambiado desde el cursor de esta PC (de a 100).
//  - Cada PC guarda su copia en pedidos_online (no viaja): el estado vive en Supabase y le llega a
//    todas las cajas. La venta sí viaja (ventas_pos.pedido_online_id), así que otra caja sabe si un
//    pedido ya se pasó a venta.
//  - Un pedido nuevo (no cancelado) suena y muestra el aviso "Pedido nuevo · #1043"; un comprobante
//    de transferencia nuevo avisa "Comprobante de transferencia · Pedido #1042". No se crean
//    clientes al recibir: se busca el mayorista por su cliente y el resto por WhatsApp.
//  - El número rojo del menú cuenta los pedidos sin abrir (visto = 0).

const CADA_MS = 60_000

// ── Estado para el menú, el aviso y la pantalla ─────────────────────────────

export interface AvisoPedido { tipo: 'nuevo' | 'comprobante'; id: string; titulo: string; linea1: string; linea2: string }

export const usePedidosOnline = create<{
  /** Pedidos sin abrir (el número del menú). */
  sinVer: number
  /** El último aviso (Ver pedido / Más tarde). */
  aviso: AvisoPedido | null
  /** Sube con cada cambio: la pantalla vuelve a leer. */
  version: number
  /** El último error al traer (se ve en la pantalla). */
  error: string | null
  /** Recibiendo: el catálogo o el mayorista están prendidos. */
  recibiendo: boolean
}>(() => ({ sinVer: 0, aviso: null, version: 0, error: null, recibiendo: false }))

const cambio = () => usePedidosOnline.setState(s => ({ version: s.version + 1 }))

// ── Textos ───────────────────────────────────────────────────────────────────

export const ORIGEN: Record<CanalPedido, string> = { catalogo: 'Catálogo', mayorista: 'Mayorista', whatsapp: 'WhatsApp', carta_llevar: 'Carta · para llevar' }
export const ESTADOS: { id: EstadoPedido; nombre: string }[] = [
  { id: 'nuevo', nombre: 'Nuevo' }, { id: 'en_preparacion', nombre: 'En preparación' }, { id: 'listo', nombre: 'Listo' },
  { id: 'entregado', nombre: 'Entregado' }, { id: 'cancelado', nombre: 'Cancelado' },
]
export const nombreEstado = (e: EstadoPedido) => ESTADOS.find(x => x.id === e)?.nombre ?? e

export const nombreCliente = (p: PedidoOnline) => p.mayoristas?.razon_social?.trim() || p.cliente_nombre?.trim() || 'Cliente'

/** Unidades del pedido (lo que va por kg o metro cuenta como 1). */
export const unidadesPedido = (p: PedidoOnline) =>
  (p.pedidos_online_items ?? []).reduce((t, i) => t + (Number.isInteger(Number(i.cantidad)) ? Number(i.cantidad) : 1), 0)

export function textoPago(p: PedidoOnline): string {
  if (p.pago_estado === 'devuelto') return 'Pago devuelto'
  if (p.pago === 'mp') return p.pago_estado === 'pagado' ? 'Pagado con Mercado Pago' : 'Mercado Pago · sin pagar'
  if (p.pago === 'transferencia') {
    return p.pago_estado === 'pagado' ? 'Transferencia · confirmada' : p.pago_estado === 'informado' ? 'Transferencia · comprobante para revisar'
      : p.pago_estado === 'rechazado' ? 'Transferencia · no llegó' : 'Transferencia · sin comprobante'
  }
  if (p.pago === 'al_retirar') return p.entrega === 'retiro' ? 'Paga al retirar' : 'Paga al recibir'
  return 'Pago a coordinar'
}
export const pagado = (p: PedidoOnline) => p.pago_estado === 'pagado'

export function textoEntrega(p: PedidoOnline): string {
  if (p.entrega === 'envio') return `Envío${p.zona ? ` · ${p.zona}` : ''}`
  if (p.entrega === 'flete') return 'Flete a coordinar'
  return 'Retira en el local'
}
const entregaCorta = (p: PedidoOnline) => (p.entrega === 'envio' ? 'Envío' : p.entrega === 'flete' ? 'Flete' : 'Retira')

/** Lo que descontó el cupón: el descuento del pedido menos el de las promos. */
export const descuentoCupon = (p: PedidoOnline) => (p.cupon ? Math.max(0, p.descuento - (p.promos ?? []).reduce((t, x) => t + (Number(x.descuento) || 0), 0)) : 0)

/** "9 productos · Retira". */
export const resumenPedido = (p: PedidoOnline) => {
  const n = unidadesPedido(p)
  return `${n.toLocaleString('es-AR')} producto${n === 1 ? '' : 's'} · ${entregaCorta(p)}`
}

/** "hace 5 min", "hace 2 h", "ayer", "hace 3 días". */
export function haceTanto(iso: string | null, ahora = Date.now()): string {
  if (!iso) return ''
  const min = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60_000))
  if (min < 1) return 'recién'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24)
  return d === 1 ? 'ayer' : `hace ${d} días`
}

/** "Hoy 13:52", "Ayer 10:05" o "12/12 18:30". */
export function horaPedido(iso: string): string {
  const d = new Date(iso)
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
  const dia = new Date(d); dia.setHours(0, 0, 0, 0)
  const dias = Math.round((hoy.getTime() - dia.getTime()) / 86_400_000)
  return dias === 0 ? `Hoy ${hora}` : dias === 1 ? `Ayer ${hora}` : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${hora}`
}

// ── La copia de esta PC ──────────────────────────────────────────────────────

export interface PedidoGuardado {
  pedido: PedidoOnline
  clienteId: number | null
  visto: boolean
  /** La venta de Velora (de esta PC o de otra caja, sincronizada). */
  venta: { id: number; numero: number; forma: string; caja: number | null } | null
}

const parsear = (datos: string): PedidoOnline | null => { try { return JSON.parse(datos) as PedidoOnline } catch { return null } }

/** Los pedidos guardados, del más nuevo al más viejo (los últimos 500). */
export async function listarPedidos(): Promise<PedidoGuardado[]> {
  const db = await getDb()
  const filas = await db.select<{ datos: string; cliente_id: number | null; visto: number; v_id: number | null; v_numero: number | null; v_forma: string | null; v_caja: number | null }[]>(
    `SELECT p.datos, p.cliente_id, p.visto, v.id AS v_id, v.numero AS v_numero, v.forma_pago AS v_forma, v.caja AS v_caja
     FROM pedidos_online p
     LEFT JOIN ventas_pos v ON v.id = COALESCE(p.venta_id, (SELECT x.id FROM ventas_pos x WHERE x.pedido_online_id = p.id ORDER BY x.id LIMIT 1))
     ORDER BY p.creado_en DESC LIMIT 500`)
  return filas.flatMap(f => {
    const pedido = parsear(f.datos)
    return pedido ? [{ pedido, clienteId: f.cliente_id, visto: !!f.visto, venta: f.v_id ? { id: f.v_id, numero: f.v_numero ?? 0, forma: f.v_forma ?? '', caja: f.v_caja } : null }] : []
  })
}

export async function leerPedido(id: string): Promise<PedidoGuardado | null> {
  return (await listarPedidos()).find(x => x.pedido.id === id) ?? null
}

async function contarSinVer(): Promise<void> {
  const db = await getDb()
  const [f] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM pedidos_online WHERE visto = 0 AND estado <> 'cancelado'`)
  usePedidosOnline.setState({ sinVer: Number(f?.n ?? 0) })
}

export async function marcarVisto(id: string): Promise<void> {
  const db = await getDb()
  await db.execute('UPDATE pedidos_online SET visto = 1 WHERE id = ? AND visto = 0', [id])
  await contarSinVer()
}

/** Cambia la copia local (después de avisarle a Supabase): estado, pago y lo que vino. */
async function guardarCopia(p: PedidoOnline): Promise<void> {
  const db = await getDb()
  await db.execute('UPDATE pedidos_online SET estado = ?, pago = ?, pago_estado = ?, total = ?, datos = ? WHERE id = ?',
    [p.estado, p.pago, p.pago_estado, p.total, JSON.stringify(p), p.id])
  cambio()
}

/** El cliente de Velora del pedido: el mayorista por su cliente; el resto, por WhatsApp. No crea clientes. */
export async function clienteDelPedido(p: PedidoOnline): Promise<number | null> {
  const db = await getDb()
  if (p.mayoristas?.cliente_uid) {
    const [c] = await db.select<{ id: number }[]>('SELECT id FROM clientes WHERE uid = ? LIMIT 1', [p.mayoristas.cliente_uid])
    if (c) return c.id
  }
  const crudo = (p.cliente_whatsapp ?? '').replace(/\D/g, '')
  if (!crudo) return null
  const n = normalizarTelefono(`+${crudo}`) ?? normalizarTelefono(crudo) ?? crudo
  const conTel = await db.select<{ id: number; telefono: string }[]>(`SELECT id, telefono FROM clientes WHERE telefono IS NOT NULL AND telefono <> '' ORDER BY id`)
  return conTel.find(c => normalizarTelefono(c.telefono) === n || c.telefono.replace(/\D/g, '') === crudo)?.id ?? null
}

const ventaDelPedido = async (p: PedidoOnline): Promise<number | null> => {
  const db = await getDb()
  const [v] = await db.select<{ id: number }[]>('SELECT id FROM ventas_pos WHERE pedido_online_id = ? OR (? IS NOT NULL AND uid = ?) ORDER BY id LIMIT 1', [p.id, p.venta_uid, p.venta_uid])
  return v?.id ?? null
}

// ── Traer ───────────────────────────────────────────────────────────────────

const avisoNuevo = (p: PedidoOnline): AvisoPedido => {
  const n = unidadesPedido(p)
  return {
    tipo: 'nuevo', id: p.id, titulo: `Pedido nuevo · #${p.numero}`,
    linea1: `${nombreCliente(p)} · ${n} producto${n === 1 ? '' : 's'} · ${formatearPesos(p.total, { sinCentavosSiCero: true })}`,
    linea2: `${textoPago(p)} · ${textoEntrega(p)}`,
  }
}
const avisoComprobante = (p: PedidoOnline): AvisoPedido => ({
  tipo: 'comprobante', id: p.id, titulo: `Comprobante de transferencia · Pedido #${p.numero}`,
  linea1: `${nombreCliente(p)} · ${formatearPesos(p.total, { sinCentavosSiCero: true })}`,
  linea2: 'Fijate en tu banco que haya entrado y confirmá el pago.',
})

/** Guarda o actualiza un pedido. Devuelve el aviso que corresponde (o null). */
export async function aplicarPedido(p: PedidoOnline): Promise<AvisoPedido | null> {
  const db = await getDb()
  const [ya] = await db.select<{ pago_estado: string | null; venta_id: number | null }[]>('SELECT pago_estado, venta_id FROM pedidos_online WHERE id = ?', [p.id])
  if (!ya) {
    const cancelado = p.estado === 'cancelado'
    const ventaId = await ventaDelPedido(p)
    const clienteId = cancelado ? null : await clienteDelPedido(p)
    const avisar = !cancelado && p.estado !== 'entregado' && !ventaId
    await db.execute(
      `INSERT INTO pedidos_online (id, numero, canal, estado, pago, pago_estado, total, datos, cliente_id, venta_id, visto, creado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
      [p.id, p.numero, p.canal, p.estado, p.pago, p.pago_estado, p.total, JSON.stringify(p), clienteId, ventaId, avisar ? 0 : 1, p.creado_en])
    return avisar ? avisoNuevo(p) : null
  }
  const ventaId = ya.venta_id ?? await ventaDelPedido(p)
  const comprobante = ya.pago_estado !== 'informado' && p.pago_estado === 'informado' && p.estado !== 'cancelado'
  await db.execute(
    `UPDATE pedidos_online SET numero = ?, canal = ?, estado = ?, pago = ?, pago_estado = ?, total = ?, datos = ?, venta_id = ?,
       visto = CASE WHEN ? = 1 THEN 0 ELSE visto END WHERE id = ?`,
    [p.numero, p.canal, p.estado, p.pago, p.pago_estado, p.total, JSON.stringify(p), ventaId, comprobante ? 1 : 0, p.id])
  // La venta se hizo en esta PC y Supabase todavía no lo sabe (sin internet en ese momento): se reintenta.
  if (ya.venta_id && !p.venta_uid) void informarVenta(p.id, ya.venta_id).catch(e => console.error('pedidos online: informar venta', e))
  return comprobante ? avisoComprobante(p) : null
}

let enCurso: Promise<void> | null = null

/** Trae lo nuevo de Supabase (una vez a la vez). Con el catálogo apagado, no hace nada. */
export function traerPedidos(): Promise<void> {
  if (!enCurso) enCurso = traer().finally(() => { enCurso = null })
  return enCurso
}

async function traer(): Promise<void> {
  const g = await leerGuardadoCatalogo()
  const recibiendo = g.activo || g.mayorista
  usePedidosOnline.setState({ recibiendo })
  if (!recibiendo) { await contarSinVer(); return }
  let cursor = g.cursor ?? 0
  const avisos: AvisoPedido[] = []
  try {
    for (let vuelta = 0; vuelta < 50; vuelta++) {
      const r = await traerPedidosRemoto(cursor)
      for (const p of r.pedidos ?? []) {
        const a = await aplicarPedido(p)
        if (a) avisos.push(a)
      }
      if (r.cursor_nuevo !== cursor) {
        cursor = r.cursor_nuevo
        await cambiarGuardadoCatalogo(c => ({ ...c, cursor }))
      }
      if (!r.hay_mas || !r.pedidos?.length) break
    }
    usePedidosOnline.setState({ error: null })
  } catch (e) {
    usePedidosOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) })
  } finally {
    cambio()
    await contarSinVer()
  }
  // El aviso, solo para quien puede vender (el último de la tanda; el resto queda marcado en el menú).
  if (avisos.length && puede('punto-venta', 'ver')) {
    usePedidosOnline.setState({ aviso: avisos[avisos.length - 1] })
    sonarDingDing(70)
  }
}

/** Arranca los pedidos online (App, con la licencia activa): al abrir y cada 60 s. Devuelve con qué pararlos. */
export function iniciarPedidosOnline(): () => void {
  void traerPedidos()
  const t = setInterval(() => { void traerPedidos() }, CADA_MS)
  return () => clearInterval(t)
}

// ── Acciones ────────────────────────────────────────────────────────────────

export async function cambiarEstadoPedido(p: PedidoOnline, estado: EstadoPedido, motivo?: string): Promise<PedidoOnline> {
  await estadoPedidoRemoto(p.id, estado, motivo)
  const nuevo: PedidoOnline = { ...p, estado, ...(estado === 'cancelado' ? { motivo: motivo ?? null } : {}) }
  await guardarCopia(nuevo)
  await registrarActividad({
    modulo: 'Pedidos online', accion: estado === 'cancelado' ? 'Canceló un pedido online' : 'Cambió el estado de un pedido online',
    detalle: `Pedido #${p.numero} · ${nombreEstado(estado)}${motivo ? ` · ${motivo}` : ''}`,
  })
  return nuevo
}

export async function confirmarPagoPedido(p: PedidoOnline, estado: 'pagado' | 'rechazado' = 'pagado'): Promise<PedidoOnline> {
  await pagoPedidoRemoto(p.id, estado)
  const nuevo: PedidoOnline = { ...p, pago_estado: estado }
  await guardarCopia(nuevo)
  await registrarActividad({ modulo: 'Pedidos online', accion: 'Confirmó el pago de un pedido online', detalle: `Pedido #${p.numero} · transferencia de ${formatearPesos(p.total)}` })
  return nuevo
}

/** Devuelve por Mercado Pago lo que pagó el cliente (pedido cancelado sin pasar a venta). */
export async function devolverPagoMP(p: PedidoOnline): Promise<void> {
  if (!p.mp_payment_id) throw new Error('El pedido no tiene el pago de Mercado Pago para devolverlo.')
  await reintegrarMP({ paymentId: p.mp_payment_id, monto: p.total })
  await guardarCopia({ ...p, pago_estado: 'devuelto' })
  await registrarActividad({ modulo: 'Pedidos online', accion: 'Devolvió el pago de un pedido online', detalle: `Pedido #${p.numero} · ${formatearPesos(p.total)} por Mercado Pago` })
}

/** Le dice a Supabase qué venta salió del pedido; si seguía Nuevo, pasa a En preparación. */
export async function informarVenta(pedidoId: string, ventaId: number): Promise<void> {
  const db = await getDb()
  const [uid] = await uidsDe(db, 'ventas_pos', [ventaId])
  if (!uid) return
  await pasarAVentaRemoto(pedidoId, uid)
  const [f] = await db.select<{ datos: string }[]>('SELECT datos FROM pedidos_online WHERE id = ?', [pedidoId])
  const p = f ? parsear(f.datos) : null
  if (!p) return
  let nuevo: PedidoOnline = { ...p, venta_uid: uid }
  if (p.estado === 'nuevo') {
    await estadoPedidoRemoto(p.id, 'en_preparacion')
    nuevo = { ...nuevo, estado: 'en_preparacion' }
  }
  await guardarCopia(nuevo)
}

/** Después de confirmar la venta en el POS (lo llama posStore). Sin internet, se reintenta al traer. */
export async function despuesDePasarAVenta(pedidoId: string, ventaId: number): Promise<void> {
  try { await informarVenta(pedidoId, ventaId) } catch (e) { console.error('pedidos online: pasar a venta', e) }
  await contarSinVer()
  cambio()
}

// ── Stock y productos ───────────────────────────────────────────────────────

/** Stock de cada producto del pedido (por uid). null = no lleva stock (servicio, conjunto) o no está. */
export async function stockDeProductos(uids: string[]): Promise<Map<string, { id: number; stock: number | null; nombre: string }>> {
  const lista = [...new Set(uids.filter(Boolean))]
  if (!lista.length) return new Map()
  const db = await getDb()
  const f = await db.select<{ id: number; uid: string; stock: number; tipo: string; nombre: string; unidad_medida: string | null; controla_stock: number | null }[]>(
    `SELECT id, uid, stock, tipo, nombre, unidad_medida, controla_stock FROM productos WHERE uid IN (${lista.map(() => '?').join(', ')})`, lista)
  return new Map(f.map(x => [x.uid, { id: x.id, nombre: x.nombre, stock: x.tipo === 'simple' && x.controla_stock !== 0 ? (permiteDecimales((x.unidad_medida ?? 'unidad') as never) ? Math.round(x.stock * 1000) / 1000 : x.stock) : null }]))
}

/** Último pedido (no cancelado) de cada cliente de Velora, por uid del cliente (pestaña Mayorista). */
export async function ultimosPedidos(): Promise<Map<string, { creadoEn: string; total: number }>> {
  const db = await getDb()
  const f = await db.select<{ uid: string; creado_en: string; total: number }[]>(
    `SELECT c.uid, p.creado_en, p.total FROM pedidos_online p JOIN clientes c ON c.id = p.cliente_id
     WHERE p.estado <> 'cancelado' AND c.uid IS NOT NULL ORDER BY p.creado_en DESC`)
  const m = new Map<string, { creadoEn: string; total: number }>()
  for (const x of f) if (!m.has(x.uid)) m.set(x.uid, { creadoEn: x.creado_en, total: x.total })
  return m
}

// ── Avisame cuando llegue ───────────────────────────────────────────────────

export interface GrupoAvisame {
  productoUid: string
  nombre: string
  /** Stock de Velora ahora (null = no está o no lleva stock). */
  stock: number | null
  pedidos: AvisameOnline[]
}

export async function listarAvisame(): Promise<GrupoAvisame[]> {
  const lista = await avisameRemoto()
  const productos = await stockDeProductos(lista.map(a => a.producto_uid))
  const grupos = new Map<string, GrupoAvisame>()
  for (const a of lista) {
    const g = grupos.get(a.producto_uid) ?? { productoUid: a.producto_uid, nombre: productos.get(a.producto_uid)?.nombre ?? 'Producto que ya no está', stock: productos.get(a.producto_uid)?.stock ?? null, pedidos: [] }
    g.pedidos.push(a)
    grupos.set(a.producto_uid, g)
  }
  return [...grupos.values()].sort((a, b) => b.pedidos.length - a.pedidos.length)
}

/** El link del producto en el catálogo. */
export async function linkProductoCatalogo(productoUid: string): Promise<string | null> {
  const g = await leerGuardadoCatalogo()
  return g.local?.slug ? `https://${SITIO_CATALOGO}/${g.local.slug}?producto=${encodeURIComponent(productoUid)}` : null
}

export async function nombreDelLocal(): Promise<string> {
  const g = await leerGuardadoCatalogo()
  if (g.local?.nombre_publico?.trim()) return g.local.nombre_publico.trim()
  const { useNegocioStore } = await import('../../store/negocioStore')
  return useNegocioStore.getState().datos.nombreNegocio.trim() || 'el local'
}

export const marcarAvisados = (ids: number[]) => avisameMarcarRemoto(ids)

/** ¿El contacto es un email? */
export const esEmail = (c: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.trim())
