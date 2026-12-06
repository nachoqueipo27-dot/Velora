// Licencia mensual (47): las reglas del vencimiento, sin red ni base (se prueban en
// scripts/sync/probar-licencia-mensual.ts). licencia.ts las usa con el token firmado.
//  - La licencia mensual vence según la fecha firmada en el token (`vence`, el último día de uso):
//    el día siguiente queda bloqueada, haya internet o no.
//  - Si el reloj de la PC vuelve atrás, se usa la fecha más nueva conocida: la última vez que se
//    usó Velora o cuándo se emitió el token (firmado por el servidor).
//  - Los planes de pago único nunca vencen (su soporte vencido no bloquea nada).

/** $ 50.000 por mes, en centavos. */
export const PRECIO_MENSUAL = 5_000_000
/** Cada mes pagado son 30 días. */
export const DIAS_POR_MES = 30
/** Desde cuántos días antes se avisa en el Inicio. */
export const DIAS_AVISO = 5

const MIN = 60_000
const HORA = 60 * MIN
const DIA = 24 * HORA
/** Cada cuánto se mira si hay que validar (y si venció). */
export const REVISAR_CADA_MS = 10 * MIN

export interface DatosPlan {
  plan_pago?: 'mensual' | 'unico'
  /** 'YYYY-MM-DD' (Argentina). */
  vence?: string | null
  plan?: 'multilocal' | 'una_pc'
  emitido?: string
}

export const esMensual = (d: DatosPlan | null | undefined) => d?.plan_pago === 'mensual'

/** 'YYYY-MM-DD' de un instante, en hora local de la PC. */
export function diaLocal(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const aMs = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) ? t : 0
}

/** El "ahora" que vale: el reloj de la PC, salvo que haya vuelto atrás. */
export function ahoraConfiable(relojMs: number, ultimaVista: string | null | undefined, emitido: string | null | undefined): number {
  return Math.max(relojMs, aMs(ultimaVista), aMs(emitido))
}

/** Días entre dos fechas 'YYYY-MM-DD' (b − a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / DIA)
}

export function sumarDias(iso: string, dias: number): string {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + dias * DIA)
  return d.toISOString().slice(0, 10)
}

export interface Vencimiento {
  /** Solo el plan mensual vence. */
  mensual: boolean
  vence: string | null
  /** Días que faltan (0: vence hoy; negativo: vencida). null si no vence. */
  dias: number | null
  vencida: boolean
}

/** ¿Está vencida? `ahora`: el de ahoraConfiable. */
export function vencimiento(d: DatosPlan | null | undefined, ahora: number): Vencimiento {
  if (!esMensual(d)) return { mensual: false, vence: null, dias: null, vencida: false }
  // Mensual sin fecha (no debería pasar): se trata como vencida, para no regalar el uso.
  if (!d!.vence || !/^\d{4}-\d{2}-\d{2}$/.test(d!.vence)) return { mensual: true, vence: null, dias: null, vencida: true }
  const dias = diasEntre(diaLocal(ahora), d!.vence)
  return { mensual: true, vence: d!.vence, dias, vencida: dias < 0 }
}

/**
 * La regla de renovación (igual que nuevo_vence() en Supabase): pagar antes de que venza suma desde
 * el vencimiento; con la licencia vencida, cuenta desde hoy. 30 días por mes.
 */
export function nuevoVence(vence: string | null, hoy: string, meses: number): string {
  const desde = vence && vence >= hoy ? vence : hoy
  return sumarDias(desde, DIAS_POR_MES * Math.max(1, Math.floor(meses) || 1))
}

/**
 * Cada cuánto se valida con internet (además de "Verificar ahora"):
 *  - pago único: cada 7 días, como siempre;
 *  - mensual bloqueada: cada 10 minutos (se desbloquea sola apenas se registra el pago);
 *  - mensual con 1 PC (todavía no sincroniza): cada 30 minutos, para enterarse rápido si el dueño
 *    vinculó otro dispositivo (la PC que tiene los datos es la que los sube);
 *  - mensual a 5 días o menos: una vez por día;
 *  - si no, cada 7 días.
 */
export function cadaCuantoValidar(d: DatosPlan | null | undefined, v: Vencimiento): number {
  if (!esMensual(d)) return 7 * DIA
  if (v.vencida) return REVISAR_CADA_MS
  if (d!.plan !== 'multilocal') return 30 * MIN
  if (v.dias !== null && v.dias <= DIAS_AVISO) return DIA
  return 7 * DIA
}

/** ¿Toca validar? `ultimaValidacion`: ms de la última validación con respuesta. */
export function tocaValidar(d: DatosPlan | null | undefined, v: Vencimiento, ultimaValidacion: number | null, ahora: number): boolean {
  if (!ultimaValidacion) return true
  // Reloj atrasado respecto de la última validación: se valida (no se confía en la cuenta).
  if (ahora < ultimaValidacion) return true
  return ahora - ultimaValidacion >= cadaCuantoValidar(d, v) - 30_000
}

// ── Textos ───────────────────────────────────────────────────────────────────

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const fechaDe = (iso: string) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))

/** "viernes 12". */
export const diaCorto = (iso: string) => `${DIAS_SEMANA[fechaDe(iso).getDay()]} ${+iso.slice(8, 10)}`
/** "viernes 12 de diciembre". */
export const fechaLarga = (iso: string) => `${diaCorto(iso)} de ${MESES[+iso.slice(5, 7) - 1]}`

/** El aviso del Inicio: "Tu licencia vence el viernes 12. Transferí $ 50.000 para seguir". */
export function textoAviso(v: Vencimiento, precio: string, dueno: boolean): string | null {
  if (!v.mensual || v.vencida || v.dias === null || v.dias > DIAS_AVISO || !v.vence) return null
  const cuando = v.dias === 0 ? 'hoy' : v.dias === 1 ? 'mañana' : `el ${diaCorto(v.vence)}`
  return dueno
    ? `Tu licencia vence ${cuando}. Transferí ${precio} para seguir`
    : `La licencia de Velora vence ${cuando}. Avisale al dueño: hay que transferir ${precio}`
}
