import { create } from 'zustand'
import { getDb } from '../db'

// Segunda opción de transferencia (4.0.4): una cuenta de otro banco al que Velora no se conecta.
// Se carga en Configuración → Formas de cobro y en el punto de venta aparece como «Transferencia a
// <banco>»: Velora le muestra los datos al cliente y el cajero confirma a mano que entró (se registra
// como transferencia sin verificar, igual que las cargadas a mano). Se guarda en `configuracion`.

export interface CuentaBanco {
  /** Nombre del banco o la billetera (ej. Galicia, Brubank). */
  banco: string
  alias: string
  /** CBU o CVU: 22 dígitos, o vacío. */
  cbu: string
  titular: string
}

export const CLAVE_TRANSFERENCIA_BANCO = 'transferencia_banco'
export const CUENTA_BANCO_VACIA: CuentaBanco = { banco: '', alias: '', cbu: '', titular: '' }

/** Lista para cobrar: banco, titular y el alias o el CBU. */
export const bancoListo = (c: CuentaBanco): boolean => !!(c.banco.trim() && c.titular.trim() && (c.alias.trim() || c.cbu.trim()))

/** Un CBU/CVU válido tiene 22 dígitos (vacío también vale: alcanza con el alias). */
export const cbuValido = (cbu: string): boolean => cbu === '' || /^\d{22}$/.test(cbu)

export async function leerCuentaBanco(): Promise<CuentaBanco> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_TRANSFERENCIA_BANCO])
  try { return { ...CUENTA_BANCO_VACIA, ...(f[0] ? JSON.parse(f[0].valor) : {}) } } catch { return { ...CUENTA_BANCO_VACIA } }
}

export async function guardarCuentaBanco(c: CuentaBanco): Promise<void> {
  const limpia: CuentaBanco = { banco: c.banco.trim(), alias: c.alias.trim(), cbu: c.cbu.replace(/\D/g, ''), titular: c.titular.trim() }
  const db = await getDb()
  if (!limpia.banco && !limpia.alias && !limpia.cbu && !limpia.titular) await db.execute('DELETE FROM configuracion WHERE clave = ?', [CLAVE_TRANSFERENCIA_BANCO])
  else await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_TRANSFERENCIA_BANCO, JSON.stringify(limpia)])
  useCuentaBanco.setState({ cuenta: limpia, listo: true })
}

export const useCuentaBanco = create<{ cuenta: CuentaBanco; listo: boolean; cargar: () => Promise<CuentaBanco> }>((set) => ({
  cuenta: CUENTA_BANCO_VACIA,
  listo: false,
  cargar: async () => {
    const c = await leerCuentaBanco()
    set({ cuenta: c, listo: true })
    return c
  },
}))
