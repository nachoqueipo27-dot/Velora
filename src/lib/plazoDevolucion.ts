import { getDb } from '../db'
import { exigirEditar } from './permisos'
import { registrarActividad } from './registrarActividad'

// Configuración → Punto de venta → "Días para cambios y devoluciones" (configuracion, clave
// 'dias_devolucion'). Fuera de ese plazo se avisa, pero se puede seguir: queda registrado
// quién lo autorizó.

const CLAVE = 'dias_devolucion'
export const DIAS_DEVOLUCION_DEFAULT = 30

export async function leerDiasDevolucion(): Promise<number> {
  const db = await getDb()
  const filas = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  const n = Number(filas[0]?.valor)
  return Number.isInteger(n) && n >= 0 ? n : DIAS_DEVOLUCION_DEFAULT
}

export async function guardarDiasDevolucion(dias: number): Promise<void> {
  exigirEditar('configuracion')
  if (!Number.isInteger(dias) || dias < 0 || dias > 3650) throw new Error('Poné una cantidad de días entre 0 y 3650.')
  const db = await getDb()
  await db.execute(
    `INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [CLAVE, String(dias)])
  await registrarActividad({ modulo: 'Configuración', accion: 'Cambió los días para cambios y devoluciones', detalle: `${dias} días` })
}

/** Días enteros (calendario) desde la venta hasta hoy. */
export function diasDesde(fechaIso: string, hoy = new Date()): number {
  const d = new Date(fechaIso)
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  const b = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  return Math.max(0, Math.round((b - a) / 86400000))
}
