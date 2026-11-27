import { create } from 'zustand'
import { openUrl } from '@tauri-apps/plugin-opener'
import { getDb } from '../db'
import { llamarConLicencia, soporteVigente } from './licencia'

// Mercado Pago (desde 3.0.0). Cada comercio conecta su propia cuenta; Velora nunca toca el dinero
// ni ve los tokens: todo pasa por las Edge Functions de Supabase con el token de licencia.
// Necesita internet y el soporte al día.

export interface CuentaMP { conectada: boolean; nickname: string | null; email: string | null; alias: string | null; conectadoEn: string | null }
const SIN_CUENTA: CuentaMP = { conectada: false, nickname: null, email: null, alias: null, conectadoEn: null }

/** Mensaje en español para cada error de las funciones de Mercado Pago. */
export function mensajeMP(error: string | undefined): string {
  switch (error) {
    case 'sin_conexion': return 'No hay conexión a internet.'
    case 'sin_soporte': return 'Mercado Pago necesita el soporte al día. Renovalo en Configuración → Licencia.'
    case 'licencia_invalida': return 'Esta PC no tiene una licencia activa.'
    case 'mp_no_conectado': return 'Mercado Pago no está conectado: conectalo en Configuración → Conectores.'
    case 'ya_usado': return 'Esa transferencia ya se usó en otra venta.'
    case 'no_encontrado': return 'Mercado Pago no encontró ese cobro.'
    case 'demasiados_intentos': return 'Mercado Pago pidió esperar un momento. Probá de nuevo en unos segundos.'
    case 'mp_error': return 'Mercado Pago no respondió bien. Probá de nuevo.'
    default: return 'No se pudo completar con Mercado Pago. Probá de nuevo.'
  }
}

export class ErrorMP extends Error { constructor(public codigo: string) { super(mensajeMP(codigo)) } }

async function mp<T = Record<string, unknown>>(funcion: string, cuerpo: Record<string, unknown> = {}): Promise<T> {
  const r = await llamarConLicencia(funcion, cuerpo)
  if (!r.ok) throw new ErrorMP(r.error ?? 'error_interno')
  return r as unknown as T
}

// ── La cuenta (se recuerda en la base para saber, sin internet, si hay QR) ───

const CLAVE = 'mp_cuenta'

async function guardarCuentaLocal(c: CuentaMP) {
  const db = await getDb()
  await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE, JSON.stringify(c)])
}

async function leerCuentaLocal(): Promise<CuentaMP> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  try { return f[0] ? { ...SIN_CUENTA, ...JSON.parse(f[0].valor) } : SIN_CUENTA } catch { return SIN_CUENTA }
}

export const useMPStore = create<{ cuenta: CuentaMP; cargada: boolean; cargar: () => Promise<void>; actualizar: (alias?: string) => Promise<CuentaMP> }>((set) => ({
  cuenta: SIN_CUENTA,
  cargada: false,
  cargar: async () => set({ cuenta: await leerCuentaLocal(), cargada: true }),
  actualizar: async (alias) => {
    const r = await mp<{ conectada: boolean; nickname?: string; email?: string; alias?: string; conectado_en?: string }>('mp-estado-cuenta', alias !== undefined ? { alias } : {})
    const cuenta: CuentaMP = r.conectada
      ? { conectada: true, nickname: r.nickname ?? null, email: r.email ?? null, alias: r.alias ?? null, conectadoEn: r.conectado_en ?? null }
      : SIN_CUENTA
    await guardarCuentaLocal(cuenta)
    set({ cuenta, cargada: true })
    return cuenta
  },
}))

/** ¿Se puede cobrar con Mercado Pago ahora? (cuenta conectada y soporte al día) */
export const mpDisponible = () => useMPStore.getState().cuenta.conectada && soporteVigente()

/** "Conectar Mercado Pago": abre el navegador en la autorización de Mercado Pago. */
export async function conectarMP(): Promise<void> {
  const r = await mp<{ url: string }>('mp-conectar')
  await openUrl(r.url)
}

export async function desconectarMP(): Promise<void> {
  await mp('mp-desconectar')
  await guardarCuentaLocal(SIN_CUENTA)
  useMPStore.setState({ cuenta: SIN_CUENTA })
}

// ── QR por monto ─────────────────────────────────────────────────────────────

export interface OrdenQR { orderId: string; qrData: string; vence: string }
export interface EstadoQR {
  estado: 'created' | 'processed' | 'canceled' | 'expired' | 'refunded' | 'failed' | string
  estadoDetalle: string | null
  paymentId: string | null
  pagado: number
  payerName: string | null
  comision: number | null
}

const aEstado = (r: any): EstadoQR => ({
  estado: r.estado, estadoDetalle: r.estado_detalle ?? null, paymentId: r.payment_id ?? null,
  pagado: r.pagado ?? 0, payerName: r.payer_name ?? null, comision: r.comision ?? null,
})

export async function crearQR(monto: number, ventaRef: string, descripcion: string): Promise<OrdenQR> {
  const r = await mp<{ order_id: string; qr_data: string; vence: string }>('mp-crear-qr', { monto, venta_ref: ventaRef, descripcion })
  return { orderId: r.order_id, qrData: r.qr_data, vence: r.vence }
}
export const estadoQR = async (orderId: string) => aEstado(await mp('mp-estado-qr', { order_id: orderId }))
export const cancelarQR = async (orderId: string) => aEstado(await mp('mp-cancelar-qr', { order_id: orderId }))

// ── Transferencias al alias ──────────────────────────────────────────────────

export interface TransferenciaMP {
  paymentId: string
  monto: number
  fecha: string
  payerName: string | null
  operationType: string
  paymentMethodId: string | null
  descripcion: string | null
  comision: number
}

export async function transferenciasDesde(desde: string): Promise<TransferenciaMP[]> {
  const r = await mp<{ transferencias: any[] }>('mp-transferencias', { desde })
  return r.transferencias.map(t => ({
    paymentId: t.payment_id, monto: t.monto, fecha: t.fecha, payerName: t.payer_name ?? null, operationType: t.operation_type,
    paymentMethodId: t.payment_method_id ?? null, descripcion: t.descripcion ?? null, comision: t.comision ?? 0,
  }))
}

/** Marca la transferencia como usada por la venta (una sola vez; si ya se usó, ErrorMP 'ya_usado'). */
export async function reclamarTransferencia(paymentId: string, ventaRef: string): Promise<{ monto: number; comision: number; payerName: string | null }> {
  const r = await mp<{ monto: number; comision: number; payer_name: string | null }>('mp-reclamar', { payment_id: paymentId, venta_ref: ventaRef })
  return { monto: r.monto, comision: r.comision, payerName: r.payer_name }
}

/** Devolución por Mercado Pago de un cobro con QR (order_id) o de un pago (payment_id). */
export async function reintegrarMP(d: { orderId?: string | null; paymentId?: string | null; monto: number }): Promise<void> {
  await mp('mp-reintegrar', { order_id: d.orderId ?? undefined, payment_id: d.paymentId ?? undefined, monto: d.monto })
}

/** Referencia de la venta para Mercado Pago (external_reference: letras, números, guiones). */
export const refVenta = (prefijo = 'VTA') => `${prefijo}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
