import { getDb } from '../db'

// Cupón para la próxima compra (desde 2.8.0, Configuración → Ticket). Se genera con la venta y se
// imprime en su ticket con un código escaneable ("VLR" + 5 letras/números). En la próxima compra
// se escanea en el POS y el descuento se aplica solo. Un solo uso y vence a los N días.

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // sin 0, O, 1 ni I
export const FORMATO_CUPON = /^VLR[A-HJ-NP-Z2-9]{5}$/

export interface Cupon { id: number; codigo: string; porcentaje: number; vence: string; usado: boolean }

export function codigoCuponAlAzar(): string {
  const azar = crypto.getRandomValues(new Uint8Array(5))
  return 'VLR' + Array.from(azar, b => ALFABETO[b % 32]).join('')
}

/** Crea el cupón de una venta (con reintento si el código ya existe). */
export async function crearCupon(ventaId: number, porcentaje: number, dias: number): Promise<Cupon> {
  const db = await getDb()
  const vence = new Date()
  vence.setDate(vence.getDate() + dias)
  vence.setHours(23, 59, 59, 0)
  for (let i = 0; i < 5; i++) {
    const codigo = codigoCuponAlAzar()
    try {
      const r = await db.execute(
        'INSERT INTO cupones (codigo, porcentaje, venta_origen_id, vence, creado_en) VALUES (?, ?, ?, ?, ?)',
        [codigo, porcentaje, ventaId, vence.toISOString(), new Date().toISOString()])
      return { id: Number(r.lastInsertId), codigo, porcentaje, vence: vence.toISOString(), usado: false }
    } catch (e) {
      if (i === 4) throw e
    }
  }
  throw new Error('No se pudo crear el cupón')
}

export type ResultadoCupon = { ok: true; cupon: Cupon } | { ok: false; mensaje: string }

/** ¿Se puede usar este cupón ahora? */
export async function validarCupon(codigo: string): Promise<ResultadoCupon> {
  const c = codigo.trim().toUpperCase()
  if (!FORMATO_CUPON.test(c)) return { ok: false, mensaje: 'Ese código no es un cupón de Velora.' }
  const db = await getDb()
  const [f] = await db.select<{ id: number; codigo: string; porcentaje: number; vence: string; usado_venta_id: number | null }[]>(
    'SELECT id, codigo, porcentaje, vence, usado_venta_id FROM cupones WHERE codigo = ?', [c])
  if (!f) return { ok: false, mensaje: 'No se encontró ese cupón.' }
  if (f.usado_venta_id != null) return { ok: false, mensaje: 'Ese cupón ya se usó.' }
  if (new Date(f.vence).getTime() < Date.now()) return { ok: false, mensaje: `Ese cupón venció el ${new Date(f.vence).toLocaleDateString('es-AR')}.` }
  return { ok: true, cupon: { id: f.id, codigo: f.codigo, porcentaje: f.porcentaje, vence: f.vence, usado: false } }
}
