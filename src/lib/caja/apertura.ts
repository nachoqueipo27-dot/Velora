import { create } from 'zustand'
import { getDb } from '../../db'
import { useSessionStore } from '../../store/sessionStore'
import { registrarActividad } from '../registrarActividad'
import { puede } from '../permisos'
import { formatearPesos } from '../dinero'
import { MI_CAJA, MI_LOCAL, deMiCaja } from '../miCaja'

// Apertura de caja (desde 2.9.0): la primera venta o cobro del día (o "Abrir caja") pide el fondo
// inicial en efectivo, precargado con el "fondo para mañana" del último cierre. Una caja por día y
// PC. El fondo entra en el efectivo esperado del cierre, pero no es una venta.
// Multi-local (3.8.0): todo es de ESTA caja (dispositivo_uid); las de otras cajas llegan sincronizadas.
// La fecha es la misma que usa la Caja (cobros y cierres): YYYY-MM-DD de toISOString.

export const hoyCaja = () => new Date().toISOString().split('T')[0]

export interface AperturaCaja {
  id: number
  fecha: string
  empleadoNombre: string
  /** Centavos. */
  fondoInicial: number
  abiertaEn: string
  cierreId: number | null
}

const mapear = (r: any): AperturaCaja => ({
  id: r.id, fecha: r.fecha, empleadoNombre: r.empleado_nombre ?? '', fondoInicial: r.fondo_inicial ?? 0,
  abiertaEn: r.abierta_en, cierreId: r.cierre_id ?? null,
})

export async function aperturaDelDia(fecha = hoyCaja()): Promise<AperturaCaja | null> {
  const db = await getDb()
  const f = await db.select<any[]>(`SELECT * FROM aperturas_caja WHERE fecha = ? AND ${deMiCaja()} ORDER BY id LIMIT 1`, [fecha])
  return f[0] ? mapear(f[0]) : null
}

/** Lo que quedó como "fondo para mañana" en el último cierre (0 si no hubo). */
export async function fondoSugerido(): Promise<number> {
  const db = await getDb()
  try {
    const f = await db.select<{ fondo_manana: number | null }[]>(
      `SELECT fondo_manana FROM cierres_caja WHERE fecha < ? AND ${deMiCaja()} ORDER BY fecha DESC LIMIT 1`, [hoyCaja()])
    return f[0]?.fondo_manana ?? 0
  } catch { return 0 }
}

async function cajaCerradaHoy(): Promise<boolean> {
  const db = await getDb()
  const f = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM cierres_caja WHERE fecha = ? AND ${deMiCaja()}`, [hoyCaja()])
  return (f[0]?.n ?? 0) > 0
}

export async function abrirCaja(fondoInicial: number): Promise<AperturaCaja> {
  if (!puede('caja-diaria', 'editar') && !puede('punto-venta', 'editar')) throw new Error('Tu rol no puede abrir la caja.')
  if (!Number.isInteger(fondoInicial) || fondoInicial < 0) throw new Error('El fondo tiene que ser un monto válido.')
  const ya = await aperturaDelDia()
  if (ya) return ya
  const db = await getDb()
  const u = useSessionStore.getState().usuario
  const ahora = new Date().toISOString()
  await db.execute(
    `INSERT OR IGNORE INTO aperturas_caja (fecha, empleado_id, empleado_nombre, fondo_inicial, abierta_en, dispositivo_uid, local_id)
     VALUES (?, ?, ?, ?, ?, ${MI_CAJA}, ${MI_LOCAL})`,
    [hoyCaja(), u?.id ?? null, u?.nombre ?? 'Sistema', fondoInicial, ahora])
  await registrarActividad({ modulo: 'Caja Diaria', accion: 'Abrió la caja', detalle: `Fondo inicial ${formatearPesos(fondoInicial)}` })
  return (await aperturaDelDia())!
}

interface AperturaStore {
  apertura: AperturaCaja | null
  cargada: boolean
  /** El diálogo "Abrir caja" está abierto (DialogoApertura, en Layout). */
  pidiendo: boolean
  resolver: ((ok: boolean) => void) | null
  cargar: () => Promise<void>
}

export const useAperturaStore = create<AperturaStore>((set) => ({
  apertura: null,
  cargada: false,
  pidiendo: false,
  resolver: null,
  cargar: async () => {
    const apertura = await aperturaDelDia()
    set({ apertura, cargada: true })
  },
}))

/** Abre el diálogo de apertura (botón "Abrir caja"). */
export function pedirApertura(): Promise<boolean> {
  return new Promise(resolver => useAperturaStore.setState({ pidiendo: true, resolver }))
}

/**
 * Antes de una venta o un cobro: si la caja de hoy no está abierta, pide el fondo inicial.
 * Devuelve false si la persona canceló. Con la caja de hoy ya cerrada no pide nada.
 */
export async function asegurarCajaAbierta(): Promise<boolean> {
  try {
    const s = useAperturaStore.getState()
    const actual = s.apertura?.fecha === hoyCaja() ? s.apertura : await aperturaDelDia()
    useAperturaStore.setState({ apertura: actual, cargada: true })
    if (actual) return true
    if (await cajaCerradaHoy()) return true
  } catch (e) {
    console.error('apertura de caja', e)
    return true // no se traba una venta por esto
  }
  return pedirApertura()
}
