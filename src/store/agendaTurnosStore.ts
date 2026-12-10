import { create } from 'zustand'
import { cambiarConfigAgenda, leerConfigAgenda, CONFIG_AGENDA_FABRICA, type ConfigAgenda, type VistaTurnos } from '../lib/agenda/config'
import { jornadas, listarBloqueos, listarProfesionales, listarRecursosAgenda, type Bloqueo, type Jornada, type Profesional, type Recurso } from '../lib/agenda/profesionales'
import { listarServicios, type Servicio } from '../lib/agenda/servicios'
import { cargarTurnos, gestionaAgenda, listaDeEspera, local, ocupa, type EnEspera, type Turno } from '../lib/agenda/turnos'
import { revisarLinkSena } from '../lib/agenda/senas'
import { localVisto } from '../lib/agenda/localTurnos'
import { verReservaNueva } from '../lib/agenda/reservasOnline'

// Agenda de turnos (39b): lo que se ve en las 5 vistas (Día por profesional, Semana, Línea de
// tiempo, Mes y Lista). La vista elegida se recuerda por PC (Configuración → Agenda).
// 39d: lo de qué local (el alcance de la Agenda: el dueño o una PC de "Casa" eligen; los demás, el suyo).

const fechaDe = (d: Date) => local(d).slice(0, 10)

// 39e: la agenda nueva se ve siempre. Sin profesionales (o para las citas de antes y los turnos sin
// profesional) hay una columna "Sin profesional" (id 0), con todo el horario de la agenda libre.
export const SIN_PROFESIONAL = 0
export const COLUMNA_SIN_PROFESIONAL: Profesional = { id: SIN_PROFESIONAL, nombre: 'Sin profesional', color: 'pizarra', orden: 9999, comisionPct: null, locales: null, servicios: [] }
/** La columna de un turno: su profesional, o "Sin profesional" (sin profesional o con alguien que no atiende turnos). */
export const columnaDe = (t: Pick<Turno, 'empleadoId'>, pros: Profesional[]) =>
  (t.empleadoId && pros.some(p => p.id === t.empleadoId) ? t.empleadoId : SIN_PROFESIONAL)
/** El empleado que queda al soltar un turno en una columna (la misma: el que tenía; "Sin profesional": ninguno). */
export const empleadoAlSoltar = (t: Pick<Turno, 'empleadoId'>, columna: number | null, pros: Profesional[]) =>
  (columna === null || columna === columnaDe(t, pros) ? t.empleadoId : columna === SIN_PROFESIONAL ? null : columna)

/** Días que muestra la vista (en orden). */
export function diasDeVista(vista: VistaTurnos, fecha: Date, primerDia: 0 | 1): Date[] {
  const d = new Date(fecha); d.setHours(12, 0, 0, 0)
  const sumar = (x: Date, n: number) => { const r = new Date(x); r.setDate(r.getDate() + n); return r }
  if (vista === 'dia' || vista === 'linea') return [d]
  if (vista === 'lista') return Array.from({ length: 15 }, (_, i) => sumar(d, i))
  if (vista === 'semana') {
    const ini = sumar(d, -((d.getDay() - primerDia + 7) % 7))
    return Array.from({ length: 7 }, (_, i) => sumar(ini, i))
  }
  const uno = new Date(d.getFullYear(), d.getMonth(), 1, 12)
  const ini = sumar(uno, -((uno.getDay() - primerDia + 7) % 7))
  return Array.from({ length: 42 }, (_, i) => sumar(ini, i))
}

interface Estado {
  listo: boolean
  cargando: boolean
  config: ConfigAgenda
  vista: VistaTurnos
  fecha: Date
  pros: Profesional[]
  /** Las columnas de Día, Semana y Línea: los profesionales y, si hace falta, "Sin profesional". */
  columnas: Profesional[]
  recursos: Recurso[]
  servicios: Servicio[]
  turnos: Turno[]
  bloqueos: Bloqueo[]
  /** fecha 'YYYY-MM-DD' → jornada de cada profesional. */
  jornadas: Record<string, Map<number, Jornada>>
  espera: EnEspera[]
  /** El local que se mira (null = todos, o 1 PC). */
  local: string | null
  gestiona: boolean
  seleccionado: number | null
  /** Filtro de profesional (Semana y Lista). */
  filtroPro: number | 'todos'
  iniciar: () => Promise<void>
  recargar: () => Promise<void>
  setVista: (v: VistaTurnos) => void
  irA: (fecha: Date, vista?: VistaTurnos) => void
  mover: (delta: -1 | 1) => void
  seleccionar: (id: number | null) => void
  setFiltroPro: (p: number | 'todos') => void
}

export const useAgendaTurnos = create<Estado>((set, get) => ({
  listo: false, cargando: false, config: CONFIG_AGENDA_FABRICA, vista: 'dia', fecha: new Date(),
  pros: [], columnas: [], recursos: [], servicios: [], turnos: [], bloqueos: [], jornadas: {}, espera: [], local: null, gestiona: false,
  seleccionado: null, filtroPro: 'todos',

  iniciar: async () => {
    const config = await leerConfigAgenda()
    const local = await localVisto('agenda')
    const [pros, recursos, servicios, gestiona] = await Promise.all([listarProfesionales({ local }), listarRecursosAgenda({ local }), listarServicios(), gestionaAgenda()])
    set({ config, vista: get().listo ? get().vista : config.vista, pros, recursos, servicios: servicios.filter(s => s.activo), gestiona, local, listo: true })
    await get().recargar()
  },

  recargar: async () => {
    const { vista, fecha, config, pros, local } = get()
    const dias = diasDeVista(vista, fecha, config.primerDia)
    const desde = fechaDe(dias[0]), hasta = fechaDe(dias[dias.length - 1])
    set({ cargando: true })
    try {
      const [turnos, bloqueos, espera] = await Promise.all([cargarTurnos(desde, hasta, local), listarBloqueos(desde, hasta), listaDeEspera(local)])
      const visible = { desde: config.desde * 60, hasta: config.hasta * 60 }
      const js: Record<string, Map<number, Jornada>> = {}
      // El mes calcula la ocupación de sus días (sin los de los meses de al lado).
      const conJornada = vista === 'mes' ? dias.filter(d => d.getMonth() === fecha.getMonth()) : dias
      for (const d of conJornada) js[fechaDe(d)] = await jornadas(pros.map(p => p.id), fechaDe(d), bloqueos, visible)
      // Sin profesionales, la columna "Sin profesional" tiene todo el horario de la agenda para cargar turnos.
      if (!pros.length) for (const f of Object.keys(js)) js[f].set(SIN_PROFESIONAL, { trabaja: [visible], no: [], texto: 'Agenda general' })
      const columnas = !pros.length || turnos.some(t => columnaDe(t, pros) === SIN_PROFESIONAL) ? [...pros, COLUMNA_SIN_PROFESIONAL] : pros
      set({ turnos, bloqueos, espera, jornadas: js, columnas })
      // Links de seña esperando: se revisan al cargar (el pago puede haber llegado).
      for (const t of turnos.filter(x => x.sena?.estado === 'esperando' && x.sena.forma === 'link' && ocupa(x))) {
        revisarLinkSena(t.sena!, t).then(e => { if (e !== 'esperando') void get().recargar() }).catch(() => { /* sin internet: se revisa después */ })
      }
    } finally { set({ cargando: false }) }
  },

  setVista: (v) => {
    set({ vista: v })
    void cambiarConfigAgenda({ vista: v }).catch(e => console.error('vista de la agenda', e))
    void get().recargar()
  },
  irA: (fecha, vista) => { set({ fecha, ...(vista ? { vista } : {}) }); if (vista) void cambiarConfigAgenda({ vista }).catch(() => {}); void get().recargar() },
  mover: (delta) => {
    const { vista, fecha } = get()
    const f = new Date(fecha)
    if (vista === 'mes') f.setMonth(f.getMonth() + delta)
    else f.setDate(f.getDate() + delta * (vista === 'semana' ? 7 : vista === 'lista' ? 14 : 1))
    set({ fecha: f }); void get().recargar()
  },
  seleccionar: (id) => { set({ seleccionado: id }); if (id) verReservaNueva(id) },
  setFiltroPro: (p) => set({ filtroPro: p }),
}))

/** Minutos ocupados y disponibles de un día (para la ocupación de Semana y Mes). */
export function ocupacionDia(fecha: string, turnos: Turno[], js: Map<number, Jornada> | undefined): { turnos: number; pct: number | null } {
  const delDia = turnos.filter(t => t.inicio.slice(0, 10) === fecha && ocupa(t))
  if (!js) return { turnos: delDia.length, pct: null }
  const disponible = [...js.values()].reduce((a, j) => a + j.trabaja.reduce((b, r) => b + (r.hasta - r.desde), 0), 0)
  if (!disponible) return { turnos: delDia.length, pct: null }
  const usado = delDia.reduce((a, t) => a + (new Date(t.fin).getTime() - new Date(t.inicio).getTime()) / 60000, 0)
  return { turnos: delDia.length, pct: Math.min(100, Math.round((usado / disponible) * 100)) }
}
