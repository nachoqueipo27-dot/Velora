import { create } from 'zustand'
import { getDb } from '../../db'

// Configuración → Agenda (39b). Se guarda en `configuracion` (de esta PC), como el resto de la
// configuración de cada caja; la vista elegida también se recuerda por PC.

export type VistaTurnos = 'dia' | 'semana' | 'linea' | 'mes' | 'lista'
/** Qué se hace con la seña si cancelan: elegir cada vez, o la regla de las 24 h. */
export type ReglaCancelacion = 'preguntar' | 'devolver_24h' | 'saldo_24h'

export interface ConfigAgenda {
  vista: VistaTurnos
  /** Franja de la grilla (minutos): 5, 10, 15 o 30. */
  franja: 5 | 10 | 15 | 30
  /** Horario visible (horas enteras). */
  desde: number
  hasta: number
  /** 1 = lunes, 0 = domingo. */
  primerDia: 0 | 1
  sobreturnos: boolean
  /** Minutos de tolerancia antes de poder marcar "No vino". */
  toleranciaNoVino: number
  /** Horas que espera un link de seña antes de avisar y liberar el horario. */
  venceLinkHoras: number
  reglaCancelacion: ReglaCancelacion
}

export const CONFIG_AGENDA_FABRICA: ConfigAgenda = {
  vista: 'dia', franja: 15, desde: 8, hasta: 21, primerDia: 1, sobreturnos: true,
  toleranciaNoVino: 15, venceLinkHoras: 2, reglaCancelacion: 'preguntar',
}

export const CLAVE_AGENDA = 'agenda_turnos'
const CLAVE = CLAVE_AGENDA

export async function leerConfigAgenda(): Promise<ConfigAgenda> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  try { return { ...CONFIG_AGENDA_FABRICA, ...(f[0] ? JSON.parse(f[0].valor) : {}) } } catch { return { ...CONFIG_AGENDA_FABRICA } }
}

export async function guardarConfigAgenda(c: ConfigAgenda): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE, JSON.stringify(c)])
  useConfigAgenda.setState({ config: c, listo: true })
}

export const useConfigAgenda = create<{ config: ConfigAgenda; listo: boolean; cargar: () => Promise<ConfigAgenda> }>((set) => ({
  config: CONFIG_AGENDA_FABRICA,
  listo: false,
  cargar: async () => {
    const c = await leerConfigAgenda()
    set({ config: c, listo: true })
    return c
  },
}))

/** Cambia una opción y la guarda (la vista elegida, por ejemplo). */
export async function cambiarConfigAgenda(cambio: Partial<ConfigAgenda>): Promise<void> {
  const actual = useConfigAgenda.getState().listo ? useConfigAgenda.getState().config : await leerConfigAgenda()
  await guardarConfigAgenda({ ...actual, ...cambio })
}

// ── Aviso para empezar (39e) ──────────────────────────────────────────────────
// Mientras no haya profesionales, arriba de la agenda: "marcá quién atiende turnos y cargá tus
// servicios". Se cierra una vez y no vuelve (avisos_ignorados, de esta PC).

/** tipo y clave en avisos_ignorados (no es una clave de configuración). */
const AVISO_EMPEZAR = ['agenda', 'empezar']

export async function avisoEmpezarCerrado(): Promise<boolean> {
  const db = await getDb()
  return ((await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM avisos_ignorados WHERE tipo = ? AND clave = ?`, AVISO_EMPEZAR))[0]?.n ?? 0) > 0
}

export async function cerrarAvisoEmpezar(): Promise<void> {
  const db = await getDb()
  await db.execute(`INSERT OR IGNORE INTO avisos_ignorados (tipo, clave, creado_en) VALUES (?, ?, ?)`, [...AVISO_EMPEZAR, new Date().toISOString()])
}
