import { create } from 'zustand'
import { getDb } from '../db'
import { exigirEditar } from './permisos'

// Opciones de seguridad de Configuración → General (desde 2.7.0). Viven en la tabla
// configuracion de velora.db.
//  - bloqueo_minutos: minutos sin uso hasta que Velora se bloquea (0 = nunca).

const CLAVE_BLOQUEO = 'bloqueo_minutos'
export const BLOQUEO_POR_DEFECTO = 10
export const BLOQUEO_MAXIMO = 240

async function leerNumero(clave: string, porDefecto: number): Promise<number> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [clave])
  if (!f[0]) return porDefecto
  const n = Number(f[0].valor)
  return Number.isInteger(n) && n >= 0 ? n : porDefecto
}

async function escribir(clave: string, valor: number) {
  const db = await getDb()
  await db.execute(
    `INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [clave, String(valor)])
}

interface SeguridadStore {
  bloqueoMinutos: number
  cargado: boolean
  cargar: () => Promise<void>
  guardarBloqueo: (minutos: number) => Promise<void>
}

export const useSeguridadStore = create<SeguridadStore>((set) => ({
  bloqueoMinutos: BLOQUEO_POR_DEFECTO,
  cargado: false,
  cargar: async () => {
    set({ bloqueoMinutos: await leerNumero(CLAVE_BLOQUEO, BLOQUEO_POR_DEFECTO), cargado: true })
  },
  guardarBloqueo: async (minutos) => {
    exigirEditar('configuracion')
    if (!Number.isInteger(minutos) || minutos < 0 || minutos > BLOQUEO_MAXIMO) throw new Error(`Elegí entre 0 y ${BLOQUEO_MAXIMO} minutos.`)
    await escribir(CLAVE_BLOQUEO, minutos)
    set({ bloqueoMinutos: minutos })
  },
}))
