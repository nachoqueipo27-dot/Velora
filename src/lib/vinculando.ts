import { create } from 'zustand'
import { getDb } from '../db'

// La PC nueva que se vinculó a una licencia que ya tenía dispositivos (46, VincularDispositivo.dc.html,
// paso 3): hasta que termina de bajar lo compartido se muestra "Listo" con el avance, en vez del
// onboarding de cero. Queda en configuracion (solo en esta PC): si se cierra Velora, sigue ahí.

export interface Vinculando {
  /** "Caja 3" o "Local Palermo". */
  nombre: string
  /** Lo que comparte (para "Comparte: …"). */
  resumen: string
  /** Dispositivos de la licencia contando esta PC, y el máximo. */
  usados: number
  max: number
}

const CLAVE = 'vinculando'

export const useVinculandoStore = create<{ datos: Vinculando | null; leido: boolean }>(() => ({ datos: null, leido: false }))

export async function leerVinculando(): Promise<Vinculando | null> {
  let datos: Vinculando | null = null
  try {
    const db = await getDb()
    const [f] = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
    datos = f ? JSON.parse(f.valor) as Vinculando : null
  } catch { datos = null }
  useVinculandoStore.setState({ datos, leido: true })
  return datos
}

export async function marcarVinculando(d: Vinculando): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE, JSON.stringify(d)])
  useVinculandoStore.setState({ datos: d, leido: true })
}

/** "Empezar a usar Velora": desde acá, el login de siempre (los usuarios ya bajaron). */
export async function terminarVinculando(): Promise<void> {
  const db = await getDb()
  await db.execute('DELETE FROM configuracion WHERE clave = ?', [CLAVE])
  useVinculandoStore.setState({ datos: null, leido: true })
}
