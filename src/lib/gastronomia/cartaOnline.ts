import { create } from 'zustand'
import { getDb } from '../../db'
import { llamarConLicencia } from '../licencia'
import { entero } from '../finanzas/sql'
import { uidsDe } from '../uids'
import { ErrorReservas, esPublicador } from '../agenda/reservasOnline'
import { sincronizarPronto } from '../../sync/motor'

// Carta online (54): los clientes del restaurante ven la carta y piden desde el celular, en
// https://carta.velorasistema.com.ar/<dirección> (QR general: mirar y pedir para llevar) y
// …/<dirección>/m/<código> (QR de cada mesa). Esa web es otro proyecto.
// Todo pasa por la función `carta-pc` de Supabase (llamarConLicencia, como catalogo-pc). Los platos
// y las categorías van con el catálogo (lib/catalogo/publicar.ts, catalogo-pc → publicar, con
// en_carta); acá se arma lo propio de la carta: las opciones de los platos (mod_grupos y
// mod_opciones) y lo agotado. La ficha del local (dirección, logo, color) es la de Reservas online.
// Este archivo no importa publicar.ts (publicar.ts lo importa a él): lo que junta las dos cosas
// está en ./cartaPublicar.ts.

export const CLAVE_CARTA = 'carta_online'
export const SITIO_CARTA = 'carta.velorasistema.com.ar'

// ── Configuración (con los nombres que usa Supabase: _shared/carta.ts) ───────

/** Días 1 (lunes) a 7 (domingo). Si `hasta` es menor que `desde`, cruza la medianoche. */
export interface Horario { dias: number[]; desde: string; hasta: string }
/** Un turno con nombre ("Mediodía", "Noche"): vive en esta PC; a Supabase va la unión de sus horarios. */
export interface Turno extends Horario { nombre: string }

export type Division = 'todo' | 'iguales' | 'lo_suyo' | 'monto'

/** 58: los minutos para que el cronómetro pase a amarillo y a rojo. */
export interface Limites { amarillo: number; rojo: number }
/**
 * 58: una estación (cocina, barra o las que arme el dueño). `uid` no cambia aunque se renombre:
 * es el `sector` de los platos publicados y la `estacion` de cada comanda en Supabase.
 */
export interface EstacionCarta extends Limites { uid: string; nombre: string }

export const UID_ESTACION = /^[A-Za-z0-9_.:-]{1,40}$/
/** Cocina y Barra vienen de fábrica: se les cambia el nombre y los tiempos, pero no se sacan. */
export const ESTACIONES_FABRICA: EstacionCarta[] = [
  { uid: 'cocina', nombre: 'Cocina', amarillo: 20, rojo: 30 },
  { uid: 'barra', nombre: 'Barra', amarillo: 5, rojo: 10 },
]
export const esDeFabrica = (uid: string) => uid === 'cocina' || uid === 'barra'

const minutos = (v: unknown, def: number, min: number, max: number) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== null && v !== '' ? Math.max(min, Math.min(max, n)) : def
}
/** Amarillo y rojo válidos (rojo nunca antes que amarillo), como los deja Supabase. */
export function limitesDe(v: unknown, amarillo: number, rojo: number): Limites {
  const o = (v ?? {}) as Partial<Limites>
  const a = minutos(o.amarillo, amarillo, 1, 120)
  return { amarillo: a, rojo: Math.max(a, minutos(o.rojo, rojo, 1, 180)) }
}

/** Las estaciones válidas (como configCarta de Supabase): Cocina y Barra siempre están. */
export function normalizarEstaciones(v: unknown): EstacionCarta[] {
  const lista: EstacionCarta[] = []
  for (const x of Array.isArray(v) ? v.slice(0, 20) : []) {
    const e = (x ?? {}) as Partial<EstacionCarta>
    const uid = String(e.uid ?? '').trim().slice(0, 40)
    if (!UID_ESTACION.test(uid) || lista.some(o => o.uid === uid)) continue
    const fab = ESTACIONES_FABRICA.find(f => f.uid === uid)
    const amarillo = minutos(e.amarillo, fab?.amarillo ?? 15, 1, 240)
    lista.push({ uid, nombre: String(e.nombre ?? '').trim().slice(0, 30) || fab?.nombre || uid, amarillo, rojo: Math.max(amarillo, minutos(e.rojo, fab?.rojo ?? 25, 1, 240)) })
  }
  if (!lista.some(e => e.uid === 'cocina')) lista.unshift({ ...ESTACIONES_FABRICA[0] })
  if (!lista.some(e => e.uid === 'barra')) lista.splice(1, 0, { ...ESTACIONES_FABRICA[1] })
  return lista
}

export interface ConfigCarta {
  mesas: { cliente_abre: boolean; pedir_nombre: boolean }
  horarios: Horario[]
  ver_fuera_horario: boolean
  pedidos: {
    activo: boolean; mozo_confirma: boolean; observaciones: boolean; sugerencias: boolean
    agotados: 'mostrar' | 'ocultar'; otra_igual: boolean; dietas: boolean; ingles: boolean
  }
  demoras: { ronda_min: number; cocina_min: number }
  /** 58: las estaciones con sus tiempos (Configuración → Gastronomía → Estaciones). */
  estaciones: EstacionCarta[]
  /** 58: la ronda que espera que el mozo la confirme y el plato listo que espera que lo lleven. */
  tiempos: { confirmar: Limites; llevar: Limites }
  /** 58: lo que ve el cliente en el celular. */
  cliente: { cronometro: boolean; aviso_demora: boolean }
  mozo: { activo: boolean; a_quien: 'mesa' | 'cualquiera'; motivos: string[] }
  llevar: { activo: boolean; minutos: number }
  cuenta: {
    activa: boolean
    modos: Record<Division, boolean>
    de_entrada: Division
    propina: { opciones: number[]; sugerida: number | null; otro: boolean; destino: 'mozo' | 'turno' }
    pagos: { mp: boolean; mesa: boolean }
    liberar_sola: boolean
    resena_url: string | null
  }
}

/** Los mismos valores de fábrica que usa Supabase (configCarta). */
export const CARTA_FABRICA: ConfigCarta = {
  mesas: { cliente_abre: false, pedir_nombre: true },
  horarios: [],
  ver_fuera_horario: true,
  pedidos: { activo: true, mozo_confirma: true, observaciones: true, sugerencias: true, agotados: 'mostrar', otra_igual: true, dietas: true, ingles: false },
  demoras: { ronda_min: 5, cocina_min: 25 },
  estaciones: ESTACIONES_FABRICA.map(e => ({ ...e })),
  tiempos: { confirmar: { amarillo: 3, rojo: 5 }, llevar: { amarillo: 3, rojo: 5 } },
  cliente: { cronometro: true, aviso_demora: true },
  mozo: { activo: true, a_quien: 'mesa', motivos: ['Hielo', 'Servilletas', 'Cubiertos', 'Otra cosa'] },
  llevar: { activo: false, minutos: 30 },
  cuenta: {
    activa: true, modos: { todo: true, iguales: true, lo_suyo: true, monto: false }, de_entrada: 'todo',
    propina: { opciones: [0, 10, 15], sugerida: 10, otro: true, destino: 'mozo' },
    pagos: { mp: true, mesa: true }, liberar_sola: true, resena_url: null,
  },
}

export const DIVISIONES: { id: Division; nombre: string; ayuda: string }[] = [
  { id: 'todo', nombre: 'Pago todo yo', ayuda: 'Uno paga toda la mesa' },
  { id: 'iguales', nombre: 'En partes iguales', ayuda: 'Eligen entre cuántos y cada uno paga lo mismo' },
  { id: 'lo_suyo', nombre: 'Cada uno lo suyo', ayuda: 'Cada uno paga lo que pidió, según su nombre' },
  { id: 'monto', nombre: 'Por montos', ayuda: 'Cada uno pone lo que quiere hasta cubrir el total' },
]
export const PROPINAS = [0, 5, 10, 15, 20]

export function completarCarta(c: Partial<ConfigCarta> | null | undefined): ConfigCarta {
  const f = CARTA_FABRICA
  const x = (c ?? {}) as Partial<ConfigCarta>
  const cu: Partial<ConfigCarta['cuenta']> = x.cuenta ?? {}
  const modos = { ...f.cuenta.modos, ...(cu.modos ?? {}) }
  if (!Object.values(modos).some(Boolean)) modos.todo = true
  const entrada = cu.de_entrada && modos[cu.de_entrada] ? cu.de_entrada : (Object.keys(modos) as Division[]).find(k => modos[k])!
  return {
    mesas: { ...f.mesas, ...(x.mesas ?? {}) },
    horarios: Array.isArray(x.horarios) ? x.horarios : [],
    ver_fuera_horario: x.ver_fuera_horario ?? f.ver_fuera_horario,
    pedidos: { ...f.pedidos, ...(x.pedidos ?? {}) },
    demoras: { ...f.demoras, ...(x.demoras ?? {}) },
    estaciones: normalizarEstaciones(x.estaciones),
    tiempos: {
      confirmar: limitesDe(x.tiempos?.confirmar, f.tiempos.confirmar.amarillo, f.tiempos.confirmar.rojo),
      llevar: limitesDe(x.tiempos?.llevar, f.tiempos.llevar.amarillo, f.tiempos.llevar.rojo),
    },
    cliente: { ...f.cliente, ...(x.cliente ?? {}) },
    mozo: { ...f.mozo, ...(x.mozo ?? {}), motivos: x.mozo?.motivos?.length ? x.mozo.motivos : f.mozo.motivos },
    llevar: { ...f.llevar, ...(x.llevar ?? {}) },
    cuenta: {
      ...f.cuenta, ...cu, modos, de_entrada: entrada,
      propina: { ...f.cuenta.propina, ...(cu.propina ?? {}) },
      pagos: { ...f.cuenta.pagos, ...(cu.pagos ?? {}) },
      resena_url: cu.resena_url ?? null,
    },
  }
}

/** La ficha del local y la configuración de la carta, como las devuelve Supabase. */
export interface LocalCarta {
  slug: string | null
  nombre_publico: string | null
  logo_url: string | null
  portada_url: string | null
  carta_portada_url: string | null
  color: string | null
  carta_activa: boolean
  carta_config: ConfigCarta
  url: string | null
}

/** Lo que guarda esta PC (Configuración, clave carta_online). */
export interface GuardadoCarta {
  activa: boolean
  local: LocalCarta | null
  /** Carta por horario: los turnos con nombre. */
  porHorario: boolean
  turnos: Turno[]
  /** "Marcar en rojo lo que se demora" (lo usa El salón, en esta PC). */
  avisosDemora: boolean
  /** Todos los motivos para llamar al mozo (los prendidos van en carta_config.mozo.motivos). */
  motivos: string[]
  /** Las propinas elegidas, para cuando se vuelve a prender "Ofrecer propina". */
  propina: { opciones: number[]; otro: boolean }
  /** La última publicación. */
  publicadoEn: string | null
  /** Huella de las opciones publicadas (para no mandar lo mismo dos veces). */
  huellaMods: string | null
  /** El día de la carta (cambia a las 05:00) en que se borraron las sugerencias viejas. */
  diaSugerencias: string | null
  /** 55: hasta qué cambio del salón trajo esta PC (carta-pc traer). */
  cursor: number
  /** 55: el canal del timbre (Realtime) que devolvió `estado`. */
  timbre: { canal: string; evento: string } | null
  /** 61: «Carta en inglés» cambiada en el editor y sin publicar (sin nada = como está publicada). */
  inglesBorrador?: boolean | null
  /** 58: el cursor volvió a 0 para traer las comandas (la migración): no es la primera vez de esta PC. */
  recargar?: boolean
}

const GUARDADO_FABRICA: GuardadoCarta = {
  activa: false, local: null, porHorario: false, turnos: [], avisosDemora: true, motivos: [],
  propina: { opciones: [0, 10, 15], otro: true }, publicadoEn: null, huellaMods: null, diaSugerencias: null,
  cursor: 0, timbre: null,
}

export async function leerGuardadoCarta(): Promise<GuardadoCarta> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_CARTA])
  try {
    const c = f[0] ? JSON.parse(f[0].valor) as Partial<GuardadoCarta> : {}
    return { ...GUARDADO_FABRICA, ...c, turnos: Array.isArray(c.turnos) ? c.turnos : [], motivos: Array.isArray(c.motivos) ? c.motivos : [] }
  } catch { return { ...GUARDADO_FABRICA } }
}

let cola: Promise<unknown> = Promise.resolve()
/** Cambia lo guardado (una escritura a la vez). */
export function cambiarGuardadoCarta(f: (c: GuardadoCarta) => GuardadoCarta | void): Promise<GuardadoCarta> {
  const p = cola.then(async () => {
    const actual = await leerGuardadoCarta()
    const nueva = f(actual) ?? actual
    const db = await getDb()
    await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_CARTA, JSON.stringify(nueva)])
    useCartaOnline.setState({ activa: nueva.activa, publicadoEn: nueva.publicadoEn, ingles: !!nueva.local?.carta_config.pedidos.ingles })
    return nueva
  })
  cola = p.catch(() => {})
  return p
}

/** Estado para las pantallas. */
export const useCartaOnline = create<{
  activa: boolean
  publicadoEn: string | null
  /** "Carta en inglés" prendida (Gastronomía → Carta muestra los nombres en inglés). */
  ingles: boolean
  /** El último error de la publicación en segundo plano (solo se muestra en la pantalla). */
  error: string | null
}>(() => ({ activa: false, publicadoEn: null, ingles: false, error: null }))

// ── Horarios (puro) ──────────────────────────────────────────────────────────

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/
export const DIAS_SEMANA: [number, string][] = [[1, 'Lu'], [2, 'Ma'], [3, 'Mi'], [4, 'Ju'], [5, 'Vi'], [6, 'Sá'], [7, 'Do']]

/** Un horario válido (días del 1 al 7 sin repetir, en orden; horas HH:MM), o null. */
export function limpiarHorario(h: Horario): Horario | null {
  const dias = [...new Set((h.dias ?? []).map(Number).filter(d => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b)
  if (!dias.length || !HORA.test(h.desde) || !HORA.test(h.hasta) || h.desde === h.hasta) return null
  return { dias, desde: h.desde, hasta: h.hasta }
}

/**
 * La unión de los horarios de varios turnos, con el formato de carta_config.horarios: los de la
 * misma franja (desde y hasta) se juntan en uno con todos sus días. Los que cruzan la medianoche
 * (hasta < desde) quedan igual: Supabase los entiende así. Sin turnos válidos, [].
 */
export function unirHorarios(turnos: Horario[]): Horario[] {
  const porFranja = new Map<string, Set<number>>()
  for (const t of turnos) {
    const h = limpiarHorario(t)
    if (!h) continue
    const k = `${h.desde}|${h.hasta}`
    const dias = porFranja.get(k) ?? new Set<number>()
    for (const d of h.dias) dias.add(d)
    porFranja.set(k, dias)
  }
  return [...porFranja].map(([k, dias]) => {
    const [desde, hasta] = k.split('|')
    return { dias: [...dias].sort((a, b) => a - b), desde, hasta }
  }).sort((a, b) => a.desde.localeCompare(b.desde) || a.dias[0] - b.dias[0])
}

const TODOS_LOS_DIAS = [1, 2, 3, 4, 5, 6, 7]
/** 61: los horarios que ofrece el editor de la carta en cada categoría (sin ninguno: Todo el día). */
export const HORARIOS_FIJOS: Turno[] = [
  { nombre: 'Desayuno 8 a 12', dias: TODOS_LOS_DIAS, desde: '08:00', hasta: '12:00' },
  { nombre: 'Almuerzo 12 a 16', dias: TODOS_LOS_DIAS, desde: '12:00', hasta: '16:00' },
  { nombre: 'Merienda 16 a 20', dias: TODOS_LOS_DIAS, desde: '16:00', hasta: '20:00' },
  { nombre: 'Cena 20 a 0', dias: TODOS_LOS_DIAS, desde: '20:00', hasta: '00:00' },
]

/**
 * El horario de una categoría: la unión de sus turnos (por nombre). Sin turnos, null (= siempre). Los
 * turnos propios del local valen con «Carta por horario» prendida; los fijos del editor, siempre.
 */
export function horarioDeCategoria(nombres: string[], turnos: Turno[], porHorario = true): Horario[] | null {
  if (!nombres.length) return null
  const propios = porHorario ? turnos : []
  const fijos = HORARIOS_FIJOS.filter(f => !turnos.some(t => t.nombre === f.nombre))
  const h = unirHorarios([...propios, ...fijos].filter(t => nombres.includes(t.nombre)))
  return h.length ? h : null
}

/** "Lu a Vi · 12 a 16 h". */
export function textoTurno(t: Horario): string {
  const d = [...t.dias].sort((a, b) => a - b)
  const nombre = (n: number) => DIAS_SEMANA.find(x => x[0] === n)?.[1] ?? ''
  const seguidos = d.length > 2 && d.every((x, i) => i === 0 || x === d[i - 1] + 1)
  const dias = d.length === 7 ? 'Todos los días' : seguidos ? `${nombre(d[0])} a ${nombre(d[d.length - 1])}` : d.map(nombre).join(', ')
  const hora = (h: string) => (h.endsWith(':00') ? String(Number(h.slice(0, 2))) : h)
  return `${dias} · ${hora(t.desde)} a ${hora(t.hasta)} h`
}

/** El día de la carta: cambia a las 05:00 (lo de la noche sigue siendo del día anterior). */
export function diaCarta(ahora = new Date()): string {
  const d = new Date(ahora.getTime() - 5 * 3_600_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "Publicada hace 5 min". */
export function publicadaHace(iso: string | null, ahora = Date.now()): string {
  if (!iso) return 'Todavía no se publicó'
  const min = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60_000))
  if (min < 1) return 'Publicada recién'
  if (min < 60) return `Publicada hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `Publicada hace ${h} h`
  const d = Math.round(h / 24)
  return `Publicada hace ${d} día${d === 1 ? '' : 's'}`
}

// ── Supabase ─────────────────────────────────────────────────────────────────

async function pedir<T = Record<string, unknown>>(accion: string, datos: Record<string, unknown> = {}, campoError?: string): Promise<T> {
  const r = await llamarConLicencia('carta-pc', { accion, ...datos }, { esperaMs: 45_000 })
  if (!r.ok) throw new ErrorReservas(r.error ?? 'error', typeof r.campo === 'string' ? r.campo : campoError)
  return r as T
}

const normalizar = (l: LocalCarta): LocalCarta => ({ ...l, carta_config: completarCarta(l.carta_config) })

/** La configuración, el link y el canal del timbre (lo usa el 55). */
export async function estadoCarta(): Promise<{ local: LocalCarta; timbre: { canal: string; evento: string } | null }> {
  const r = await pedir<{ local: LocalCarta; timbre?: { canal: string; evento: string } }>('estado')
  return { local: normalizar(r.local), timbre: r.timbre ?? null }
}

/** Guarda lo que cambió. Error `sin_direccion` si se activa sin dirección. Devuelve la ficha como quedó. */
export async function guardarCartaRemoto(cambio: Partial<Pick<LocalCarta, 'carta_activa' | 'carta_config' | 'carta_portada_url'>>): Promise<LocalCarta> {
  const r = await pedir<{ local: Omit<LocalCarta, 'url'> }>('guardar', cambio)
  return normalizar({ ...r.local, url: r.local.slug ? `https://${SITIO_CARTA}/${r.local.slug}` : null })
}

export interface ModGrupo { uid: string; nombre: string; nombre_en: string | null; tipo: string; minimo: number; maximo: number; orden: number }
export interface ModOpcion { uid: string; grupo_uid: string; nombre: string; nombre_en: string | null; precio: number; agotado: boolean; orden: number }

export const publicarModsRemoto = async (mods: { mod_grupos: ModGrupo[]; mod_opciones: ModOpcion[] }) => { await pedir('publicar', { ...mods }, 'carta') }
/** La lista completa de lo agotado ahora (reemplaza la anterior). */
export const agotadosRemoto = async (a: { productos: string[]; opciones: string[] }) => { await pedir('agotados', { ...a }, 'carta') }

export interface SesionMesa { id: string; estado: string; abierta_por: string | null; personas: number | null; mozo: string | null; abierta_en: string }
export interface MesaRemota { uid: string; qr: string; url: string | null; numero: string; salon_uid: string | null; personas: number; forma: string; sesion: SesionMesa | null }
/** Las mesas con su QR, su link y su sesión (null = libre). */
export const mesasRemoto = async () => (await pedir<{ mesas: MesaRemota[] }>('mesas', {}, 'mesa')).mesas
/** Cierra la sesión de la mesa: los que están pidiendo ya no pueden pedir. */
export const cerrarMesaRemoto = async (mesaUid: string) => (await pedir<{ cerrada: boolean }>('mesa_cerrar', { mesa_uid: mesaUid }, 'mesa')).cerrada

// ── Qué va a la carta (lo usa también publicar.ts) ───────────────────────────

/**
 * Condición de los platos de la carta (sobre `productos p LEFT JOIN categorias c`): activos, no
 * borrador, no servicios, en una categoría que está en la carta y sin sacar de la carta.
 */
export const SQL_EN_CARTA = `COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0 AND p.tipo <> 'servicio'
    AND c.id IS NOT NULL AND COALESCE(c.en_carta, 0) = 1 AND COALESCE(p.en_carta, 1) = 1`

async function mapaUids(tabla: string, ids: number[]): Promise<Map<number, string>> {
  const db = await getDb()
  const m = new Map<number, string>()
  const unicos = [...new Set(ids.filter(n => Number.isInteger(n)))]
  for (let i = 0; i < unicos.length; i += 500) {
    const parte = unicos.slice(i, i + 500)
    await uidsDe(db, tabla, parte)
    const f = await db.select<{ id: number; uid: string }[]>(`SELECT id, uid FROM ${tabla} WHERE id IN (${parte.map(x => entero(x, 'id')).join(', ')})`)
    for (const x of f) m.set(x.id, x.uid)
  }
  return m
}

/** Los grupos de opciones que usa algún plato de la carta, con sus opciones (formato de carta-pc). */
export async function armarMods(): Promise<{ mod_grupos: ModGrupo[]; mod_opciones: ModOpcion[] }> {
  const db = await getDb()
  const grupos = await db.select<{ id: number; nombre: string; nombre_en: string | null; tipo: string; minimo: number; maximo: number; orden: number }[]>(
    `SELECT g.id, g.nombre, g.nombre_en, g.tipo, g.minimo, g.maximo, g.orden FROM opciones_grupos g
      WHERE g.id IN (SELECT pg.grupo_id FROM producto_opciones_grupos pg JOIN productos p ON p.id = pg.producto_id
                      LEFT JOIN categorias c ON c.id = p.categoria_id WHERE ${SQL_EN_CARTA})
      ORDER BY g.orden, g.id`)
  if (!grupos.length) return { mod_grupos: [], mod_opciones: [] }
  const ops = await db.select<{ id: number; grupo_id: number; nombre: string; nombre_en: string | null; precio: number; agotado: number | null; orden: number }[]>(
    `SELECT id, grupo_id, nombre, nombre_en, precio, agotado, orden FROM opciones WHERE grupo_id IN (${grupos.map(g => entero(g.id, 'grupo')).join(', ')}) ORDER BY grupo_id, orden, id`)
  const uidG = await mapaUids('opciones_grupos', grupos.map(g => g.id))
  const uidO = await mapaUids('opciones', ops.map(o => o.id))
  const recortar = (t: string | null) => (t?.trim() ? t.trim().slice(0, 60) : null)
  const mod_grupos = grupos.filter(g => uidG.has(g.id) && g.nombre.trim()).map(g => ({
    uid: uidG.get(g.id)!, nombre: recortar(g.nombre)!, nombre_en: recortar(g.nombre_en),
    tipo: ['elegir', 'agregar', 'sacar'].includes(g.tipo) ? g.tipo : 'elegir',
    minimo: Math.max(0, Math.round(Number(g.minimo) || 0)), maximo: Math.max(1, Math.round(Number(g.maximo) || 1)), orden: Math.round(Number(g.orden) || 0),
  }))
  const mod_opciones = ops.filter(o => uidO.has(o.id) && uidG.has(o.grupo_id) && o.nombre.trim()).map(o => ({
    uid: uidO.get(o.id)!, grupo_uid: uidG.get(o.grupo_id)!, nombre: recortar(o.nombre)!, nombre_en: recortar(o.nombre_en),
    precio: Math.max(0, Math.round(Number(o.precio) || 0)), agotado: o.agotado === 1, orden: Math.round(Number(o.orden) || 0),
  }))
  return { mod_grupos, mod_opciones }
}

/** Lo agotado ahora: los platos con agotado_carta y las opciones agotadas (uids). */
export async function armarAgotados(): Promise<{ productos: string[]; opciones: string[] }> {
  const db = await getDb()
  const p = await db.select<{ id: number }[]>('SELECT id FROM productos WHERE COALESCE(agotado_carta, 0) = 1 LIMIT 5000')
  const o = await db.select<{ id: number }[]>('SELECT id FROM opciones WHERE COALESCE(agotado, 0) = 1 LIMIT 5000')
  const up = await mapaUids('productos', p.map(x => x.id))
  const uo = await mapaUids('opciones', o.map(x => x.id))
  return { productos: [...up.values()], opciones: [...uo.values()] }
}

let agotando: Promise<boolean> | null = null
let otraVez = false
/**
 * Manda lo agotado (lista completa). Va después de cada publicación de productos, porque
 * `publicar` vuelve a dejar todo sin agotar. Solo con la carta activa y en la PC que publica.
 * Una a la vez: si se pide mientras manda, vuelve a mandar al terminar.
 */
export function publicarAgotadosAhora(): Promise<boolean> {
  if (agotando) { otraVez = true; return agotando }
  agotando = (async () => {
    let hecho = false
    do {
      otraVez = false
      const g = await leerGuardadoCarta()
      if (!g.activa || !(await esPublicador())) return hecho
      await agotadosRemoto(await armarAgotados())
      hecho = true
    } while (otraVez)
    return hecho
  })().finally(() => { agotando = null })
  return agotando
}

/** A la mañana (05:00): borra las sugerencias que no son del día de hoy. Devuelve cuántas borró. */
export async function limpiarSugerencias(ahora = new Date()): Promise<number> {
  const db = await getDb()
  const viejas = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM productos WHERE sugerido_hoy IS NOT NULL AND COALESCE(sugerido_fecha, '') <> ?`, [diaCarta(ahora)])
  const n = Number(viejas[0]?.n) || 0
  if (n) {
    await db.execute(`UPDATE productos SET sugerido_hoy = NULL, sugerido_fecha = NULL, actualizado_en = ? WHERE sugerido_hoy IS NOT NULL AND COALESCE(sugerido_fecha, '') <> ?`,
      [ahora.toISOString(), diaCarta(ahora)])
    sincronizarPronto()
  }
  return n
}
