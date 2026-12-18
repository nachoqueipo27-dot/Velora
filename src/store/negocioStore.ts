import { create } from 'zustand'
import { getDb } from '../db'
import { useOnboardingStore } from './onboardingStore'
import type { OnboardingData } from '../types'
import {
  cambiarRubro, conOrigenes, convertirFunciones, esModulo, esRubro, prendidosDe, quitarSecundario, rubroParecido,
  type ModuloId, type Modulos, type RubroId, type RubrosDelNegocio,
} from '../lib/rubros'

// Datos del negocio (nombre, logo, contacto, rubro y módulos).
// Viven en velora.db → tabla `configuracion`, clave `datos_negocio` (JSON), así entran en
// el backup y no se pierden si se borran los datos del navegador.
// Hasta la 1.3.4 vivían en localStorage (velora-onboarding): `cargar()` los copia una vez.
// 59: el rubro y los módulos reemplazan a las funciones. `cargar()` convierte una vez a los comercios que
// ya usaban Velora (lib/rubros.ts → convertirFunciones), sin apagar nada; lo de antes queda guardado.

export interface DatosDelNegocio {
  nombreNegocio: string
  /** 59: el rubro principal ('' = todavía no se eligió). */
  rubro: RubroId | ''
  rubroSecundario: RubroId | null
  /** null = todavía no se eligió el rubro (vale lo de fábrica: lib/modulos.ts). */
  modulos: Modulos | null
  /** Ya contestó el aviso "Ahora Velora se ordena por rubro". */
  avisoRubroVisto: boolean
  /** 61: cuándo se cambió el rubro o un módulo en el local (multi-local: lib/rubroCompartido.ts). */
  rubroEn?: string
  direccion: string
  telefono: string
  email: string
  logo: string | null
  /** Horario del local (desde 2.5.0): lo usa la Agenda para la vista semana. */
  horario: HorarioLocal
  /** Link de Google para reseñas (desde 2.8.0): el QR del pie del ticket. */
  linkResenas: string
}

export interface HorarioLocal {
  /** Días que abre: 0 = domingo … 6 = sábado. */
  dias: number[]
  /** 'HH:MM' */
  desde: string
  hasta: string
}

export const HORARIO_POR_DEFECTO: HorarioLocal = { dias: [1, 2, 3, 4, 5, 6], desde: '09:00', hasta: '18:00' }

const CLAVE = 'datos_negocio'
const CAMPOS = ['nombreNegocio', 'rubro', 'rubroSecundario', 'direccion', 'telefono', 'email', 'logo', 'funcionesHabilitadas'] as const

export const DATOS_NEGOCIO_VACIOS: DatosDelNegocio = {
  nombreNegocio: '', rubro: '', rubroSecundario: null, modulos: null, avisoRubroVisto: false, direccion: '', telefono: '', email: '', logo: null,
  horario: HORARIO_POR_DEFECTO, linkResenas: '',
}

/** Los rubros y los módulos guardados, o null si todavía no se eligió. */
export const rubrosDe = (d: DatosDelNegocio): RubrosDelNegocio | null =>
  (esRubro(d.rubro) && d.modulos ? { rubro: d.rubro, rubroSecundario: d.rubroSecundario, modulos: d.modulos } : null)

/**
 * Toma los datos del negocio de lo que cargó el onboarding. Si se vuelve a correr en un negocio que ya
 * andaba (`actual`), lo que tenía prendido sigue igual: el rubro elegido solo suma.
 */
export function datosDesdeOnboarding(data: Partial<OnboardingData>, actual: RubrosDelNegocio | null = null): DatosDelNegocio {
  const rubro = esRubro(data.rubro) ? data.rubro : null
  const secundario = esRubro(data.rubroSecundario) && data.rubroSecundario !== rubro ? data.rubroSecundario : null
  let n: RubrosDelNegocio | null = rubro ? { rubro, rubroSecundario: secundario, modulos: prendidosDe(rubro, secundario) } : null
  if (rubro && actual) {
    n = cambiarRubro(quitarSecundario(actual), 'principal', rubro)
    if (secundario) n = cambiarRubro(n, 'secundario', secundario)
  }
  return {
    nombreNegocio: data.nombreNegocio ?? '',
    rubro: n?.rubro ?? '', rubroSecundario: n?.rubroSecundario ?? null, modulos: n?.modulos ?? null, avisoRubroVisto: !!n,
    direccion: data.direccion ?? '',
    telefono: data.telefono ?? '',
    email: data.email ?? '',
    logo: data.logo ?? null,
    horario: HORARIO_POR_DEFECTO,
    linkResenas: '',
  }
}

type Db = Awaited<ReturnType<typeof getDb>>

/** Lo guardado, y las funciones de antes de 59 si todavía no tiene módulos (`falta`). */
async function leer(db: Db): Promise<{ datos: DatosDelNegocio; falta: boolean } | null> {
  const filas = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  if (filas.length === 0) return null
  try {
    const d = { ...DATOS_NEGOCIO_VACIOS, ...JSON.parse(filas[0].valor) } as DatosDelNegocio
    if (!d.modulos || typeof d.modulos !== 'object') return { datos: { ...d, modulos: null }, falta: true }
    // Lo copiado de otra PC o tocado a mano: solo módulos y rubros que existen, con su origen al día.
    const modulos = Object.fromEntries(Object.entries(d.modulos).filter(([id, e]) => esModulo(id) && !!e)) as Modulos
    const rubro = esRubro(d.rubro) ? d.rubro : rubroParecido((Object.keys(modulos) as ModuloId[]).filter(id => modulos[id]!.prendido))
    const rubroSecundario = esRubro(d.rubroSecundario) && d.rubroSecundario !== rubro ? d.rubroSecundario : null
    return { datos: { ...d, ...conOrigenes({ rubro, rubroSecundario, modulos }) }, falta: false }
  } catch { return null }
}

/** Lo que está publicado en internet aunque su función estuviera apagada (para no apagarlo al convertir). */
async function enUso(db: Db): Promise<ModuloId[]> {
  const filas = await db.select<{ clave: string; valor: string }[]>("SELECT clave, valor FROM configuracion WHERE clave IN ('catalogo_online', 'reservas_online')")
  const de = (clave: string): Record<string, unknown> => { try { return JSON.parse(filas.find(f => f.clave === clave)?.valor ?? '{}') ?? {} } catch { return {} } }
  const c = de('catalogo_online'), r = de('reservas_online')
  return [...(c.activo ? ['tienda' as const] : []), ...(c.mayorista ? ['mayor' as const] : []), ...(r.activas ? ['reservas' as const] : [])]
}

/** 59: un comercio de antes → su rubro más parecido y sus módulos. No apaga nada ni borra lo guardado. */
async function convertir(db: Db, d: DatosDelNegocio): Promise<DatosDelNegocio> {
  const viejo = d as DatosDelNegocio & { funcionesHabilitadas?: unknown; rubroAnterior?: string }
  const funciones = Array.isArray(viejo.funcionesHabilitadas) ? viejo.funcionesHabilitadas.filter((f): f is string => typeof f === 'string') : null
  const n = convertirFunciones(funciones, await enUso(db))
  const texto = (viejo.rubro as string)?.trim()
  return { ...viejo, ...n, avisoRubroVisto: false, ...(texto && !esRubro(texto) ? { rubroAnterior: texto } : {}) } as DatosDelNegocio
}

async function escribir(db: Db, datos: DatosDelNegocio) {
  await db.execute(
    `INSERT INTO configuracion (clave, valor) VALUES (?, ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [CLAVE, JSON.stringify(datos)]
  )
}

/** Saca de localStorage los datos que ya están en la base (la base es la única fuente). */
function limpiarLocalStorage() {
  const { completado, relanzado } = useOnboardingStore.getState()
  if (!completado || relanzado) return // durante el onboarding se siguen usando
  useOnboardingStore.setState(s => {
    const data = { ...s.data }
    for (const c of CAMPOS) delete data[c]
    return { data }
  })
}

interface NegocioStore {
  datos: DatosDelNegocio
  cargado: boolean
  cargar: () => Promise<void>
  guardar: (cambios: Partial<DatosDelNegocio>) => Promise<void>
}

export const useNegocioStore = create<NegocioStore>((set, get) => ({
  datos: DATOS_NEGOCIO_VACIOS,
  cargado: false,

  cargar: async () => {
    const db = await getDb()
    const guardado = await leer(db)
    let datos = guardado?.datos ?? null
    if (!datos) {
      // Migración única desde localStorage (si el comercio ya había hecho el onboarding).
      const { completado, data } = useOnboardingStore.getState()
      const hayAlgo = CAMPOS.some(c => data[c] !== undefined && data[c] !== '')
      if (completado && hayAlgo) {
        datos = { ...datosDesdeOnboarding(data), ...('funcionesHabilitadas' in data ? { funcionesHabilitadas: data.funcionesHabilitadas } : {}) } as DatosDelNegocio
        await escribir(db, datos)
      } else if (completado) datos = DATOS_NEGOCIO_VACIOS // se perdieron los datos: igual necesita su rubro
    }
    // 59: los comercios de antes pasan a rubros (una vez: después ya tienen `modulos`).
    if (datos && !datos.modulos) {
      datos = await convertir(db, datos)
      await escribir(db, datos)
    }
    if (datos) limpiarLocalStorage()
    set({ datos: datos ?? DATOS_NEGOCIO_VACIOS, cargado: true })
  },

  guardar: async (cambios) => {
    const datos = { ...get().datos, ...cambios }
    await escribir(await getDb(), datos)
    set({ datos, cargado: true })
  },
}))
