import { getDb } from '../../db'
import { sincronizarPronto } from '../../sync/motor'
import { useSessionStore } from '../../store/sessionStore'
import { registrarActividad } from '../registrarActividad'
import { exigirEditar } from '../permisos'
import { formatearPesos } from '../dinero'
import { CUENTA_CAJA, ejecutarScript, entero, enteroONull, fechaSql, textoSql } from '../finanzas/sql'
import type { ResumenCaja } from '../../types/caja'
import { hoyCaja, type AperturaCaja } from './apertura'
import { MI_CAJA, MI_LOCAL, deMiCaja } from '../miCaja'

// Cierre de caja ciego (desde 2.9.0):
//  1. El cajero cuenta (efectivo, con ayuda por billete; Mercado Pago/QR, transferencias y tarjeta
//     según su app o el posnet) sin ver cuánto debería haber.
//  2. Al confirmar se calcula, por medio, esperado vs. contado y la diferencia (ok / ámbar / error
//     según el umbral). Con diferencia, motivo obligatorio (para quien puede verla).
//  3. Fondo para mañana: lo que queda; el resto es un retiro a una cuenta de Finanzas o del dueño.
//  4. La diferencia de efectivo va a Finanzas como ajuste en la cuenta Caja, así el saldo de la
//     cuenta queda igual a lo contado.
// Mercado Pago (desde 3.0.0): lo esperado sale de los cobros verificados con Mercado Pago (QR y
// transferencias al alias reclamadas), aparte de las transferencias cargadas a mano.

export const BILLETES = [2000000, 1000000, 200000, 100000, 50000, 20000, 10000] // centavos
export const UMBRAL_POR_DEFECTO = 100000 // $ 1.000
const CLAVE_UMBRAL = 'cierre_umbral_diferencia'

const ESPERA_EFECTIVO = `COALESCE((SELECT cuenta_id FROM medios_pago WHERE forma_pago = 'efectivo'), ${CUENTA_CAJA})`

export interface Esperado {
  fondoInicial: number
  efectivo: number
  transferencia: number
  tarjeta: number
  /** QR + transferencias verificadas con Mercado Pago. */
  mercadopago: number
}

export interface Conteo {
  efectivo: number
  transferencia: number
  tarjeta: number
  mercadopago: number
  /** Cantidad por billete (centavos → unidades) y monedas, si se usó la ayuda. */
  billetes: Record<string, number> | null
}

export type Tono = 'ok' | 'alerta' | 'error'
export interface Diferencias { efectivo: number; transferencia: number; tarjeta: number; mercadopago: number }

export const tonoDiferencia = (d: number, umbral: number): Tono => (d === 0 ? 'ok' : Math.abs(d) <= umbral ? 'alerta' : 'error')

/** Gastos pagados con la plata de la caja (sin cuenta, o con la cuenta del efectivo). */
export const gastosEnEfectivo = (r: ResumenCaja, cajaCuentaId: number | null) =>
  r.gastos.filter(g => g.cuentaId === null || g.cuentaId === cajaCuentaId).reduce((t, g) => t + g.monto, 0)

export function esperadoDelDia(r: ResumenCaja, apertura: AperturaCaja | null, cajaCuentaId: number | null): Esperado {
  const fondoInicial = apertura?.fondoInicial ?? 0
  return {
    fondoInicial,
    efectivo: fondoInicial + r.totalEfectivo - gastosEnEfectivo(r, cajaCuentaId),
    transferencia: r.totalTransferencia - (r.totalTransferenciaMp ?? 0),
    tarjeta: r.totalTarjeta,
    mercadopago: (r.totalQr ?? 0) + (r.totalTransferenciaMp ?? 0),
  }
}

export function calcularDiferencias(e: Esperado, c: Conteo): Diferencias {
  return {
    efectivo: c.efectivo - e.efectivo,
    transferencia: c.transferencia - e.transferencia,
    tarjeta: c.tarjeta - e.tarjeta,
    mercadopago: c.mercadopago - e.mercadopago,
  }
}

export async function leerUmbral(): Promise<number> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_UMBRAL])
  const n = Number(f[0]?.valor)
  return f[0] && Number.isInteger(n) && n >= 0 ? n : UMBRAL_POR_DEFECTO
}

export async function guardarUmbral(centavos: number): Promise<void> {
  exigirEditar('configuracion')
  if (!Number.isInteger(centavos) || centavos < 0) throw new Error('Poné un monto válido.')
  const db = await getDb()
  await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE_UMBRAL, String(centavos)])
}

export interface DatosCierre {
  resumen: ResumenCaja
  esperado: Esperado
  conteo: Conteo
  motivo: string | null
  notas: string | null
  /** Efectivo que queda en la caja para mañana (centavos). */
  fondoManana: number
  /** Cuenta de Finanzas que recibe el retiro, o 'dueno' (retiro del dueño). */
  retiroDestino: number | 'dueno'
}

/** Registra el cierre (con el ajuste de la diferencia y el retiro en Finanzas) en una sola transacción. */
export async function registrarCierre(d: DatosCierre): Promise<{ diferencias: Diferencias; retiro: number }> {
  exigirEditar('caja-diaria')
  const db = await getDb()
  const hoy = hoyCaja()
  const ya = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM cierres_caja WHERE fecha = ? AND ${deMiCaja()}`, [hoy])
  if ((ya[0]?.n ?? 0) > 0) throw new Error('La caja de hoy ya está cerrada.')
  const dif = calcularDiferencias(d.esperado, d.conteo)
  if (d.fondoManana < 0 || d.fondoManana > d.conteo.efectivo) throw new Error('El fondo para mañana no puede ser mayor que el efectivo contado.')
  const retiro = d.conteo.efectivo - d.fondoManana
  const quien = useSessionStore.getState().usuario
  const nombre = quien?.nombre ?? 'Sistema'
  const ahora = new Date().toISOString()
  const r = d.resumen
  const idCierre = `(SELECT id FROM cierres_caja WHERE fecha = ${fechaSql(hoy)} AND ${deMiCaja()})`
  const emp = enteroONull(quien?.id, 'empleado')
  const s: string[] = [
    `INSERT INTO cierres_caja (fecha, total_efectivo, total_transferencia, total_tarjeta, total_ingresos, total_gastos, saldo_neto, cerrado_por, notas, creado_en,
       fondo_inicial, efectivo_esperado, efectivo_contado, transferencia_contado, tarjeta_contado, mp_contado,
       diferencia_efectivo, diferencia_transferencia, diferencia_tarjeta, motivo_diferencia, fondo_manana, retiro, retiro_destino, contado_por, billetes,
       mp_esperado, diferencia_mp, dispositivo_uid, local_id)
     VALUES (${fechaSql(hoy)}, ${entero(r.totalEfectivo, 'efectivo')}, ${entero(r.totalTransferencia, 'transferencia')}, ${entero(r.totalTarjeta, 'tarjeta')},
       ${entero(r.totalIngresos - r.totalDevoluciones, 'ingresos')}, ${entero(r.totalGastos, 'gastos')}, ${entero(r.saldoNeto, 'neto')}, ${textoSql(nombre)},
       ${textoSql(d.notas)}, ${fechaSql(ahora)},
       ${entero(d.esperado.fondoInicial, 'fondo')}, ${entero(d.esperado.efectivo, 'esperado')}, ${entero(d.conteo.efectivo, 'contado')},
       ${entero(d.conteo.transferencia, 'transferencia contada')}, ${entero(d.conteo.tarjeta, 'tarjeta contada')}, ${entero(d.conteo.mercadopago, 'mp contado')},
       ${entero(dif.efectivo, 'dif')}, ${entero(dif.transferencia, 'dif')}, ${entero(dif.tarjeta, 'dif')}, ${textoSql(d.motivo)},
       ${entero(d.fondoManana, 'fondo mañana')}, ${entero(retiro, 'retiro')}, ${textoSql(String(d.retiroDestino))}, ${textoSql(nombre)},
       ${textoSql(d.conteo.billetes ? JSON.stringify(d.conteo.billetes) : null)},
       ${entero(d.esperado.mercadopago, 'mp esperado')}, ${entero(dif.mercadopago, 'dif mp')}, ${MI_CAJA}, ${MI_LOCAL});`,
    `UPDATE aperturas_caja SET cierre_id = ${idCierre} WHERE fecha = ${fechaSql(hoy)} AND ${deMiCaja()};`,
  ]
  // La diferencia de efectivo: ajuste en la cuenta Caja, así Finanzas queda igual a lo contado.
  if (dif.efectivo !== 0) {
    s.push(`INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
      VALUES (${fechaSql(ahora)}, ${ESPERA_EFECTIVO}, 'ajuste', ${entero(dif.efectivo, 'dif')}, 0, 'ajuste', ${idCierre}, 'Diferencia de caja',
              ${textoSql(`${dif.efectivo < 0 ? 'Faltante' : 'Sobrante'} del cierre${d.motivo ? `: ${d.motivo}` : ''}`)}, ${emp}, ${fechaSql(ahora)});`)
  }
  // El retiro: a otra cuenta (transferencia) o del dueño (egreso).
  if (retiro > 0) {
    if (d.retiroDestino === 'dueno') {
      s.push(`INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
        VALUES (${fechaSql(ahora)}, ${ESPERA_EFECTIVO}, 'egreso', ${entero(retiro, 'retiro')}, 0, 'manual', ${idCierre}, 'Retiro del dueño',
                'Retiro al cerrar la caja', ${emp}, ${fechaSql(ahora)});`)
    } else {
      s.push(
        `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, categoria, descripcion, empleado_id, creado_en)
          VALUES (${fechaSql(ahora)}, ${ESPERA_EFECTIVO}, 'transferencia_salida', ${entero(retiro, 'retiro')}, 0, 'transferencia', 'Transferencia',
                  'Retiro al cerrar la caja', ${emp}, ${fechaSql(ahora)});`,
        `UPDATE movimientos_fin SET origen_id = id WHERE id = last_insert_rowid();`,
        `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
          VALUES (${fechaSql(ahora)}, ${entero(d.retiroDestino, 'cuenta')}, 'transferencia_entrada', ${entero(retiro, 'retiro')}, 0, 'transferencia',
                  (SELECT MAX(id) FROM movimientos_fin WHERE tipo = 'transferencia_salida'), 'Transferencia', 'Retiro al cerrar la caja', ${emp}, ${fechaSql(ahora)});`)
    }
  }
  await ejecutarScript(db, s)
  // Multi-local: el cierre sube enseguida.
  sincronizarPronto()
  // 41: después del cierre es un momento tranquilo para instalar una actualización lista.
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('velora:cierre-caja'))
  await registrarActividad({
    modulo: 'Caja Diaria', accion: 'Cerró la caja del día',
    detalle: `${hoy} · contado ${formatearPesos(d.conteo.efectivo)} en efectivo · diferencia ${formatearPesos(dif.efectivo)}${d.motivo ? ` (${d.motivo})` : ''}${retiro > 0 ? ` · retiro ${formatearPesos(retiro)}` : ''}`,
  })
  return { diferencias: dif, retiro }
}

/** Quien ve las diferencias completa el motivo que el cajero no pudo poner. */
export async function anotarMotivo(cierreId: number, motivo: string): Promise<void> {
  exigirEditar('caja-diaria')
  if (!motivo.trim()) throw new Error('Escribí el motivo.')
  const db = await getDb()
  await db.execute('UPDATE cierres_caja SET motivo_diferencia = ? WHERE id = ?', [motivo.trim(), cierreId])
  await db.execute(`UPDATE movimientos_fin SET descripcion = ? WHERE origen = 'ajuste' AND categoria = 'Diferencia de caja' AND origen_id = ?`,
    [`Diferencia del cierre: ${motivo.trim()}`, cierreId])
  await registrarActividad({ modulo: 'Caja Diaria', accion: 'Anotó el motivo de una diferencia de caja', detalle: motivo.trim(), entidadTipo: 'cierre_caja', entidadId: cierreId })
}
