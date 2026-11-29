// Esperas de transferencia con varias cajas (multi-local, desde 3.8.0). Puro (sin base de datos ni
// Deno): lo usan mp-esperas, mp-reclamar y mp-sin-venta, y lo prueba scripts/sync/probar-esperas.ts.
//  - Una espera está abierta mientras no se asignó, no se canceló y no venció (10 minutos).
//  - Un pago va a la espera abierta MÁS ANTIGUA con el mismo monto exacto.
//  - Si otra caja de la licencia espera el mismo monto, la detección automática pide confirmar.

export const ESPERA_MS = 10 * 60_000

export interface Espera {
  id: number
  dispositivo_id: number
  monto: number
  inicio: string
  vence: string
  estado: 'abierta' | 'asignada' | 'cancelada'
  payment_id?: string | null
}

export const abierta = (e: Espera, ahora: number) => e.estado === 'abierta' && Date.parse(e.vence) > ahora

/** La espera a la que va un pago de `monto`: la abierta más antigua con ese monto exacto (o null). */
export function esperaParaPago(esperas: Espera[], monto: number, ahora: number): Espera | null {
  return esperas.filter(e => abierta(e, ahora) && e.monto === monto)
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio) || a.id - b.id)[0] ?? null
}

/** ¿Hay otra caja esperando el mismo monto? (la segunda ve el aviso y confirma con un toque) */
export function otrasEsperandoMismoMonto(esperas: Espera[], dispositivoId: number, monto: number, ahora: number): number {
  return new Set(esperas.filter(e => abierta(e, ahora) && e.monto === monto && e.dispositivo_id !== dispositivoId).map(e => e.dispositivo_id)).size
}

export type DecisionReclamo =
  | { tipo: 'asignar'; espera: Espera | null }
  /** El pago le corresponde a otra caja que espera desde antes: hace falta que confirmen a mano. */
  | { tipo: 'confirmar'; otraCaja: number }

/**
 * Una caja quiere tomar un pago de `monto`. Si no hay esperas con ese monto (o la más antigua es
 * la suya), se asigna. Si la más antigua es de otra caja, solo con `confirmado` (la persona eligió).
 */
export function decidirReclamo(esperas: Espera[], dispositivoId: number, monto: number, ahora: number, confirmado: boolean): DecisionReclamo {
  const primera = esperaParaPago(esperas, monto, ahora)
  if (!primera || primera.dispositivo_id === dispositivoId) return { tipo: 'asignar', espera: primera }
  const mia = esperas.filter(e => abierta(e, ahora) && e.monto === monto && e.dispositivo_id === dispositivoId)
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))[0] ?? null
  if (confirmado) return { tipo: 'asignar', espera: mia }
  return { tipo: 'confirmar', otraCaja: primera.dispositivo_id }
}

/**
 * De qué caja es una transferencia que nadie tomó (para el cierre): la que la esperaba con ese
 * monto cuando entró (cualquier estado menos asignada a otro pago). null = sin caja (lista común).
 */
export function cajaDeTransferencia(esperas: Espera[], monto: number, fecha: string): number | null {
  const t = Date.parse(fecha)
  const e = esperas.filter(x => x.monto === monto && x.estado !== 'asignada' && Date.parse(x.inicio) - 5000 <= t && t <= Date.parse(x.vence))
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))[0]
  return e?.dispositivo_id ?? null
}
