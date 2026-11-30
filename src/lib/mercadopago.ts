import { create } from 'zustand'
import { openUrl } from '@tauri-apps/plugin-opener'
import { getDb } from '../db'
import { llamarConLicencia, soporteVigente } from './licencia'

// Mercado Pago (desde 3.0.0). Cada comercio conecta su propia cuenta; Velora nunca toca el dinero
// ni ve los tokens: todo pasa por las Edge Functions de Supabase con el token de licencia.
// Necesita internet y el soporte al día.

export interface CuentaMP {
  conectada: boolean; nickname: string | null; email: string | null; alias: string | null; conectadoEn: string | null
  /** Ya tiene sucursal en Mercado Pago (si no, falta la dirección del local para el QR). */
  sucursal: boolean
  /** Titular de la cuenta tal como lo ve el cliente al transferir (desde 3.4.0). Lo escribe el dueño
   *  y queda solo en esta PC: Mercado Pago no lo informa y puede no coincidir con el nombre del negocio. */
  titular: string | null
}
const SIN_CUENTA: CuentaMP = { conectada: false, nickname: null, email: null, alias: null, conectadoEn: null, sucursal: false, titular: null }

/** Mensaje en español para cada error de las funciones de Mercado Pago. */
export function mensajeMP(error: string | undefined): string {
  switch (error) {
    case 'sin_conexion': return 'No hay conexión a internet.'
    case 'sin_soporte': return 'Mercado Pago necesita el soporte al día. Renovalo en Configuración → Licencia.'
    case 'licencia_invalida': return 'Esta PC no tiene una licencia activa.'
    case 'mp_no_conectado': return 'Mercado Pago no está conectado: conectalo en Configuración → Formas de cobro.'
    case 'ya_usado': return 'Esa transferencia ya se usó en otra venta.'
    case 'no_encontrado': return 'Mercado Pago no encontró ese cobro.'
    case 'demasiados_intentos': return 'Mercado Pago pidió esperar un momento. Probá de nuevo en unos segundos.'
    case 'mp_error': return 'Mercado Pago no respondió bien. Probá de nuevo.'
    case 'sin_sucursal': return 'Falta la dirección del local para cobrar con QR: cargala en Configuración → Formas de cobro.'
    case 'direccion_rechazada': return 'Mercado Pago no aceptó la dirección. Revisá la localidad y la provincia.'
    case 'datos_invalidos': return 'Faltan datos o hay alguno mal escrito.'
    case 'pin_incorrecto': return 'El PIN del dueño no es correcto.'
    case 'pin_bloqueado': return 'El PIN del dueño quedó bloqueado unos minutos por intentos fallidos.'
    case 'otra_caja': return 'Otra caja está esperando el mismo monto desde antes. Confirmá vos de qué venta es.'
    default: return 'No se pudo completar con Mercado Pago. Probá de nuevo.'
  }
}

export class ErrorMP extends Error {
  constructor(public codigo: string, public datos: Record<string, unknown> = {}) { super(mensajeMP(codigo)) }
}

async function mp<T = Record<string, unknown>>(funcion: string, cuerpo: Record<string, unknown> = {}): Promise<T> {
  const r = await llamarConLicencia(funcion, cuerpo)
  if (!r.ok) throw new ErrorMP(r.error ?? 'error_interno', r as unknown as Record<string, unknown>)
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

export const useMPStore = create<{
  cuenta: CuentaMP; cargada: boolean; cargar: () => Promise<void>; actualizar: (alias?: string) => Promise<CuentaMP>
  guardarTitular: (titular: string) => Promise<void>
}>((set) => ({
  cuenta: SIN_CUENTA,
  cargada: false,
  cargar: async () => set({ cuenta: await leerCuentaLocal(), cargada: true }),
  actualizar: async (alias) => {
    const r = await mp<{ conectada: boolean; nickname?: string; email?: string; alias?: string; conectado_en?: string; sucursal?: boolean }>('mp-estado-cuenta', alias !== undefined ? { alias } : {})
    // El titular no viene de Supabase: se conserva el guardado en la PC.
    const titular = (await leerCuentaLocal()).titular
    const cuenta: CuentaMP = r.conectada
      ? { conectada: true, nickname: r.nickname ?? null, email: r.email ?? null, alias: r.alias ?? null, conectadoEn: r.conectado_en ?? null, sucursal: r.sucursal ?? false, titular }
      : SIN_CUENTA
    await guardarCuentaLocal(cuenta)
    set({ cuenta, cargada: true })
    return cuenta
  },
  guardarTitular: async (titular) => {
    const cuenta = { ...(await leerCuentaLocal()), titular: titular.trim() || null }
    await guardarCuentaLocal(cuenta)
    set({ cuenta })
  },
}))

/** ¿Se puede cobrar con Mercado Pago ahora? (cuenta conectada y soporte al día) */
export const mpDisponible = () => useMPStore.getState().cuenta.conectada && soporteVigente()

/** La transferencia verificada necesita el alias y el titular (la pantalla de espera los muestra al cliente). */
export const transferenciaMPLista = (c: CuentaMP) => c.conectada && !!c.alias?.trim() && !!c.titular?.trim()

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

/**
 * Marca la transferencia como usada por la venta (una sola vez; si ya se usó, ErrorMP 'ya_usado').
 * Multi-local: si otra caja espera ese monto desde antes, ErrorMP 'otra_caja' salvo con
 * `confirmado` (la persona confirmó que es de esta venta).
 */
export async function reclamarTransferencia(paymentId: string, ventaRef: string, confirmado = false): Promise<{ monto: number; comision: number; payerName: string | null }> {
  const r = await reclamarCobro({ paymentId, orderId: null }, ventaRef, 'venta', undefined, confirmado)
  return { monto: r.monto, comision: r.comision, payerName: r.payerName }
}

/**
 * Multi-local (3.8.0): esta caja empieza a esperar una transferencia de `monto`. `otras`: cuántas
 * otras cajas esperan el mismo monto (si hay, la detección automática pide confirmar). Vence sola a
 * los 10 minutos. Con 1 PC no se llama.
 */
export async function abrirEspera(monto: number): Promise<{ otras: number }> {
  const r = await mp<{ otras?: number }>('mp-esperas', { accion: 'abrir', monto })
  return { otras: r.otras ?? 0 }
}
export async function cancelarEspera(): Promise<void> { await mp('mp-esperas', { accion: 'cancelar' }) }

// ── Cobros sin venta (desde 3.2.0) ───────────────────────────────────────────

/** Un cobro que entró a Mercado Pago y nadie tomó: solo monto, hora y medio (nada de quien paga). */
export interface CobroSinVenta {
  paymentId: string | null
  orderId: string | null
  monto: number
  fecha: string
  medio: 'transferencia' | 'qr'
  paymentMethodId: string | null
  comision: number
}

/** Cobros de hoy sin venta: los de Mercado Pago que nadie tomó, menos los que ya están en la caja de esta PC. */
export async function cobrosSinVenta(o: { comunes?: boolean; dias?: number } = {}): Promise<CobroSinVenta[]> {
  const inicio = new Date(); inicio.setHours(0, 0, 0, 0)
  if (o.dias) inicio.setDate(inicio.getDate() - o.dias)
  // Multi-local: los de esta caja; con comunes, los que no son de ninguna caja (Finanzas).
  const r = await mp<{ cobros: any[] }>('mp-sin-venta', { desde: inicio.toISOString(), ...(o.comunes ? { comunes: true } : {}) })
  const db = await getDb()
  const enCaja = await db.select<{ mp_payment_id: string | null; mp_order_id: string | null }[]>(
    'SELECT mp_payment_id, mp_order_id FROM cobros_caja WHERE (mp_payment_id IS NOT NULL OR mp_order_id IS NOT NULL) AND creado_en >= ?',
    [new Date(inicio.getTime() - 86_400_000).toISOString()])
  const pagos = new Set(enCaja.map(c => c.mp_payment_id).filter(Boolean))
  const ordenes = new Set(enCaja.map(c => c.mp_order_id).filter(Boolean))
  return r.cobros
    .map(c => ({
      paymentId: c.payment_id ?? null, orderId: c.order_id ?? null, monto: c.monto, fecha: c.fecha,
      medio: c.medio === 'qr' ? 'qr' as const : 'transferencia' as const, paymentMethodId: c.payment_method_id ?? null, comision: c.comision ?? 0,
    }))
    .filter(c => !(c.paymentId && pagos.has(c.paymentId)) && !(c.orderId && ordenes.has(c.orderId)))
}

/** Toma un cobro de Mercado Pago (una sola vez; si ya se tomó, ErrorMP 'ya_usado').
 *  uso: 'venta' (una venta o deuda), 'suelto' (con concepto) o 'ignorado' (con motivo). */
export async function reclamarCobro(
  c: { paymentId: string | null; orderId: string | null }, ventaRef: string, uso: 'venta' | 'suelto' | 'ignorado', motivo?: string, confirmado = false,
): Promise<{ paymentId: string | null; orderId: string | null; monto: number; comision: number; payerName: string | null }> {
  const r = await mp<{ payment_id: string | null; order_id: string | null; monto: number; comision: number; payer_name: string | null }>('mp-reclamar', {
    ...(c.paymentId && !c.orderId ? { payment_id: c.paymentId } : { order_id: c.orderId }), venta_ref: ventaRef, uso, ...(motivo ? { motivo } : {}), ...(confirmado ? { confirmado: true } : {}),
  })
  return { paymentId: r.payment_id ?? c.paymentId, orderId: r.order_id ?? c.orderId, monto: r.monto, comision: r.comision ?? 0, payerName: r.payer_name }
}

// ── Sucursal con la dirección del local (desde 3.2.0) ────────────────────────

/** Provincias como las acepta Mercado Pago (CABA es "Capital Federal"). */
export const PROVINCIAS_MP = [
  'Capital Federal', 'Buenos Aires', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy',
  'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe',
  'Santiago del Estero', 'Tierra del Fuego', 'Tucumán',
]

export interface DireccionMP { calle: string; numero: string; localidad: string; provincia: string }
export const DIRECCION_VACIA: DireccionMP = { calle: '', numero: '', localidad: '', provincia: '' }

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

const ALIAS_PROVINCIA: Record<string, string> = {
  'caba': 'Capital Federal', 'c a b a': 'Capital Federal', 'capital': 'Capital Federal', 'capital federal': 'Capital Federal',
  'ciudad autonoma de buenos aires': 'Capital Federal', 'ciudad de buenos aires': 'Capital Federal', 'cdad de buenos aires': 'Capital Federal',
  'cdad autonoma de buenos aires': 'Capital Federal', 'bs as': 'Buenos Aires', 'bsas': 'Buenos Aires', 'pba': 'Buenos Aires',
  'provincia de buenos aires': 'Buenos Aires', 'pcia de buenos aires': 'Buenos Aires', 'pcia de bs as': 'Buenos Aires', 'prov de buenos aires': 'Buenos Aires',
  'tierra del fuego antartida e islas del atlantico sur': 'Tierra del Fuego',
}

/** Provincia de Mercado Pago a partir de un texto ("CABA", "Pcia. de Bs. As.", "Córdoba"…). */
export function provinciaMP(texto: string): string | null {
  const t = sinAcentos(texto)
  if (!t) return null
  return ALIAS_PROVINCIA[t] ?? PROVINCIAS_MP.find(p => sinAcentos(p) === t) ?? null
}

/** Lo que se pueda sacar de la dirección libre de Datos del negocio ("Av. Corrientes 1234, San Nicolás, CABA"). */
export function parsearDireccion(texto: string): DireccionMP {
  const partes = texto.split(/[,\n]/).map(p => p.trim()).filter(Boolean)
  const d: DireccionMP = { ...DIRECCION_VACIA }
  const primera = partes.shift() ?? ''
  // "Calle 7 N° 1120": el número es el que sigue a N°; si no hay N°, el primero ("Belgrano 450 - Local 2").
  const m = /^(.*?)\s+n[°º.]\s*(\d+[A-Za-z]?)\b/i.exec(primera) ?? /^(.*?)\s+(\d+[A-Za-z]?)\b/.exec(primera)
  if (m) { d.calle = m[1].trim(); d.numero = m[2] } else d.calle = primera
  for (const p of partes) {
    const limpio = p.replace(/\b[A-Z]?\d{4}[A-Z]{0,3}\b/gi, '').replace(/\(.*?\)/g, '').trim()  // sin código postal
    if (!limpio) continue
    const prov = provinciaMP(limpio)
    if (prov) { if (!d.provincia) d.provincia = prov; continue }
    if (!d.localidad && !/piso|depto|dpto|local|of\b|oficina/i.test(limpio)) d.localidad = limpio
  }
  // En CABA, "Ciudad de Buenos Aires" también puede venir como localidad.
  if (!d.provincia && d.localidad && provinciaMP(d.localidad)) { d.provincia = provinciaMP(d.localidad)!; d.localidad = '' }
  return d
}

export const direccionCompleta = (d: DireccionMP) => !!(d.calle.trim() && /^\d+[A-Za-z]?$/.test(d.numero.trim()) && d.localidad.trim() && d.provincia.trim())

const CLAVE_DIRECCION = 'mp_direccion'

/** La última dirección que aceptó Mercado Pago (se guarda en esta PC). */
export async function leerDireccionMP(): Promise<DireccionMP | null> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_DIRECCION])
  try { return f[0] ? { ...DIRECCION_VACIA, ...JSON.parse(f[0].valor) } : null } catch { return null }
}

/** Crea o actualiza la sucursal de Mercado Pago con la dirección del local. Si la rechaza:
 *  ErrorMP 'direccion_rechazada' con datos.campo ('localidad' | 'provincia') y datos.opciones. */
export async function guardarSucursalMP(d: DireccionMP, nombreNegocio: string): Promise<void> {
  const direccion = { calle: d.calle.trim(), numero: d.numero.trim(), localidad: d.localidad.trim(), provincia: d.provincia.trim() }
  await mp('mp-sucursal', { direccion, nombre: nombreNegocio.trim() || 'Velora' })
  const db = await getDb()
  await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE_DIRECCION, JSON.stringify(direccion)])
  const s = useMPStore.getState()
  const cuenta = { ...s.cuenta, sucursal: true }
  await guardarCuentaLocal(cuenta)
  useMPStore.setState({ cuenta })
}

/** Devolución por Mercado Pago de un cobro con QR (order_id) o de un pago (payment_id). */
/** Multi-local (3.9.0): el reintegro de una venta de otro local lleva el DNI y el PIN del dueño. */
export async function reintegrarMP(d: { orderId?: string | null; paymentId?: string | null; monto: number; dueno?: { dni: string; pin: string } }): Promise<void> {
  await mp('mp-reintegrar', { order_id: d.orderId ?? undefined, payment_id: d.paymentId ?? undefined, monto: d.monto, ...(d.dueno ?? {}) })
}

/** Referencia de la venta para Mercado Pago (external_reference: letras, números, guiones). */
export const refVenta = (prefijo = 'VTA') => `${prefijo}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

// ── Links de pago de las señas (39b) ─────────────────────────────────────────

/** Crea el link de pago (Checkout) de una seña. `ref`: la referencia del turno (su uid). */
export async function crearLinkPago(d: { monto: number; ref: string; descripcion: string; venceMin: number }): Promise<{ preferenciaId: string; link: string; vence: string }> {
  const r = await mp<{ preferencia_id: string; link: string; vence: string }>('mp-link-pago', { accion: 'crear', monto: d.monto, ref: d.ref, descripcion: d.descripcion, vence_min: d.venceMin })
  return { preferenciaId: r.preferencia_id, link: r.link, vence: r.vence }
}

/** ¿Ya pagaron el link? Si pagó, el pago queda tomado para esta referencia (una sola vez). */
export async function estadoLinkPago(ref: string): Promise<{ pagado: boolean; vencido?: boolean; paymentId?: string; monto?: number; comision?: number; pagador?: string | null }> {
  const r = await mp<{ pagado: boolean; vencido?: boolean; payment_id?: string; monto?: number; comision?: number; payer_name?: string | null }>('mp-link-pago', { accion: 'estado', ref })
  return { pagado: r.pagado, vencido: r.vencido, paymentId: r.payment_id, monto: r.monto, comision: r.comision, pagador: r.payer_name ?? null }
}
