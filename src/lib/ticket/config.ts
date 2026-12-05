import { create } from 'zustand'
import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import type { Ancho, PaginaCodigos } from './escpos'
import { HOJAS, type TipoHoja } from './hoja'

// Configuración → Ticket (desde 2.8.0). Un JSON en `configuracion` (clave ticket_config).

export type AlConfirmar = 'siempre' | 'preguntar' | 'no'
export type ModoImpresion = 'directa' | 'ventana'

export interface TicketConfig {
  /** Impresora térmica (nombre de Windows); null = sin elegir. */
  impresora: string | null
  ancho: Ancho
  pagina: PaginaCodigos
  /** QR con el comando de la impresora; si no lo soporta, como imagen. */
  qrNativo: boolean
  /** Directa (ESC/POS) o "con la ventana de Windows" (PDF del ticket, plan B). */
  modo: ModoImpresion
  cajon: boolean
  alConfirmar: AlConfirmar
  mensajeDia: string
  regalo: 'no' | 'siempre' | 'preguntar'
  garantia: boolean
  garantiaMeses: number
  cupon: boolean
  cuponPct: number
  cuponDias: number
  resena: boolean
  /** 1 = en todas las ventas; N = una de cada N. */
  resenaCada: number
  cierre: boolean
  /** Línea "Sistema velora" al pie (apagada por defecto). */
  sistemaVelora: boolean
  /** 4.0.4: el papel. 'rollo' = la térmica; una hoja = impresora común, con el ticket ubicado en la hoja. */
  hoja: TipoHoja
  /** En hoja: tamaño del ticket en % (100 = el ancho real del rollo elegido). */
  escala: number
  /** En hoja: dónde va el ticket, en mm desde el borde izquierdo y desde arriba de la hoja. */
  posX: number
  posY: number
}

export const TICKET_POR_DEFECTO: TicketConfig = {
  impresora: null, ancho: 80, pagina: 'pc858', qrNativo: true, modo: 'directa', cajon: false, alConfirmar: 'siempre',
  mensajeDia: '', regalo: 'no', garantia: false, garantiaMeses: 6, cupon: false, cuponPct: 10, cuponDias: 30,
  resena: false, resenaCada: 1, cierre: false, sistemaVelora: false,
  hoja: 'rollo', escala: 100, posX: 10, posY: 10,
}

const CLAVE = 'ticket_config'

/** Cuánto se puede achicar o agrandar el ticket en la hoja (%). */
export const ESCALA_MIN = 50
export const ESCALA_MAX = 250

function sano(c: Partial<TicketConfig>): TicketConfig {
  const t = { ...TICKET_POR_DEFECTO, ...c }
  const entero = (n: unknown, min: number, max: number, def: number) => (Number.isInteger(n) && (n as number) >= min && (n as number) <= max ? n as number : def)
  return {
    ...t,
    ancho: t.ancho === 58 ? 58 : 80,
    pagina: t.pagina === 'pc850' ? 'pc850' : 'pc858',
    modo: t.modo === 'ventana' ? 'ventana' : 'directa',
    alConfirmar: (['siempre', 'preguntar', 'no'] as const).includes(t.alConfirmar) ? t.alConfirmar : 'siempre',
    regalo: (['no', 'siempre', 'preguntar'] as const).includes(t.regalo) ? t.regalo : 'no',
    mensajeDia: String(t.mensajeDia ?? '').slice(0, 120),
    garantiaMeses: entero(t.garantiaMeses, 1, 120, 6),
    cuponPct: entero(t.cuponPct, 1, 90, 10),
    cuponDias: entero(t.cuponDias, 1, 365, 30),
    resenaCada: entero(t.resenaCada, 1, 100, 1),
    sistemaVelora: t.sistemaVelora === true,
    hoja: t.hoja in HOJAS ? t.hoja : 'rollo',
    escala: Number.isFinite(t.escala) ? Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, Math.round(t.escala))) : 100,
    posX: Number.isFinite(t.posX) ? Math.min(400, Math.max(0, Math.round(t.posX * 10) / 10)) : 10,
    posY: Number.isFinite(t.posY) ? Math.min(400, Math.max(0, Math.round(t.posY * 10) / 10)) : 10,
  }
}

export async function leerTicketConfig(): Promise<TicketConfig> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  if (!f[0]) return TICKET_POR_DEFECTO
  try { return sano(JSON.parse(f[0].valor)) } catch { return TICKET_POR_DEFECTO }
}

interface TicketStore {
  config: TicketConfig
  cargado: boolean
  cargar: () => Promise<void>
  guardar: (cambios: Partial<TicketConfig>) => Promise<void>
}

export const useTicketStore = create<TicketStore>((set, get) => ({
  config: TICKET_POR_DEFECTO,
  cargado: false,
  cargar: async () => set({ config: await leerTicketConfig(), cargado: true }),
  guardar: async (cambios) => {
    exigirEditar('configuracion')
    const config = sano({ ...get().config, ...cambios })
    const db = await getDb()
    await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
      [CLAVE, JSON.stringify(config)])
    set({ config, cargado: true })
  },
}))

/** La configuración cargada (la carga si hace falta). */
export async function ticketConfig(): Promise<TicketConfig> {
  const s = useTicketStore.getState()
  if (!s.cargado) await s.cargar()
  return useTicketStore.getState().config
}
