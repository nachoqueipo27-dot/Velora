import { getDb } from '../../db'
import { llamarConLicencia } from '../licencia'
import { LOCAL_ORIGEN } from '../miCaja'
import { ejecutarScript, textoSql } from '../finanzas/sql'
import { nuevoUid } from '../../sync/uid'
import { CLAVE_PLANO, conSalon, leerConfigGastronomia } from './config'

// El plano del salón (53, PlanoSalon.dc.html): salones con sus mesas y sus lugares (barra, cocina…).
//  - Todo se mide en unidades de la cuadrícula (CELDA px a escala 1): el lienzo de fábrica es de
//    82 × 48 (820 × 480 px, como el diseño). x, y, w, h son lo que se ve en el plano (girar de a 90°
//    intercambia w y h); rot dice para dónde mira la pieza (0, 90, 180 o 270).
//  - Salones y mesas son del local: local_origen (NULL con 1 PC). Al guardar, las filas quedan del
//    local de esta PC. Si varias PCs del mismo local editan el plano, gana la última que guarda.
//  - Publicar (carta-pc `plano`): Supabase guarda el plano y devuelve el QR de cada mesa, que no
//    cambia nunca (lo mantiene por uid). Una mesa que se saca y se vuelve a crear es otra mesa.
//    Sin internet se guarda acá y se publica después (publicarPlanoPendiente).

export const CELDA = 10
export const ANCHO_SALON = 82
export const ALTO_SALON = 48
/** Tamaño mínimo de una pieza (unidades). */
export const MINIMO = 2

export type FormaMesa = 'cuadrada' | 'redonda' | 'rectangular' | 'banqueta'
export type TipoLugar = 'barra' | 'cocina' | 'entrada' | 'salida' | 'banos' | 'caja' | 'pared' | 'planta' | 'texto'

export interface Lugar { id: string; tipo: TipoLugar; x: number; y: number; w: number; h: number; rot: number; texto: string | null }
export interface SalonPlano { uid: string; nombre: string; orden: number; ancho: number; alto: number; lugares: Lugar[] }
export interface MesaPlano {
  uid: string; salonUid: string; numero: string; personas: number; forma: FormaMesa
  x: number; y: number; w: number; h: number; rot: number; nombre: string | null; qr: string | null; qrUrl: string | null
}
export interface Plano { salones: SalonPlano[]; mesas: MesaPlano[] }

export const FORMAS: { id: FormaMesa; nombre: string }[] = [
  { id: 'cuadrada', nombre: 'Cuadrada' }, { id: 'redonda', nombre: 'Redonda' },
  { id: 'rectangular', nombre: 'Larga' }, { id: 'banqueta', nombre: 'Banqueta' },
]

/** Los botones de mesas: forma, tamaño y personas con que aparece cada una. */
export const PALETA_MESAS: { nombre: string; forma: FormaMesa; w: number; h: number; personas: number }[] = [
  { nombre: 'Cuadrada', forma: 'cuadrada', w: 8, h: 8, personas: 4 },
  { nombre: 'Redonda', forma: 'redonda', w: 8, h: 8, personas: 4 },
  { nombre: 'Larga', forma: 'rectangular', w: 16, h: 8, personas: 6 },
  { nombre: 'Para 2', forma: 'cuadrada', w: 6, h: 6, personas: 2 },
  { nombre: 'Banqueta', forma: 'banqueta', w: 4, h: 4, personas: 1 },
]

export const LUGARES: { tipo: TipoLugar; nombre: string; w: number; h: number; ayuda: string }[] = [
  { tipo: 'barra', nombre: 'Barra', w: 8, h: 22, ayuda: 'Donde se preparan los tragos. Las comandas de bebidas van a la barra.' },
  { tipo: 'cocina', nombre: 'Cocina', w: 16, h: 10, ayuda: 'Solo de referencia, para que el mozo se ubique.' },
  { tipo: 'entrada', nombre: 'Entrada', w: 16, h: 5, ayuda: 'Por dónde entra la gente.' },
  { tipo: 'salida', nombre: 'Salida', w: 12, h: 5, ayuda: 'Salida o salida de emergencia.' },
  { tipo: 'banos', nombre: 'Baños', w: 14, h: 6, ayuda: 'Solo de referencia.' },
  { tipo: 'caja', nombre: 'Caja', w: 8, h: 6, ayuda: 'Solo de referencia.' },
  { tipo: 'pared', nombre: 'Pared o columna', w: 2, h: 12, ayuda: 'Paredes, columnas o lo que no se puede mover. El texto es opcional.' },
  { tipo: 'planta', nombre: 'Plantas', w: 12, h: 6, ayuda: 'Canteros, plantas o decoración.' },
  { tipo: 'texto', nombre: 'Texto', w: 12, h: 4, ayuda: 'Un cartel en el plano: "Patio", "Escalera", "VIP".' },
]
export const lugarDe = (tipo: TipoLugar) => LUGARES.find(l => l.tipo === tipo) ?? LUGARES[0]
/** El texto que se ve en el plano (la pared no lleva, salvo que le pongan uno). */
export const textoDeLugar = (l: Lugar) => (l.texto?.trim() || (l.tipo === 'pared' ? '' : lugarDe(l.tipo).nombre))

// ── Puro: validar, numerar, resumir y armar lo que va a Supabase ──────────────

const claveNumero = (m: MesaPlano) => `${m.salonUid}|${m.numero.trim().toUpperCase()}`

/** Las mesas (uid) con el número repetido dentro de su salón. */
export function numerosRepetidos(mesas: MesaPlano[]): Set<string> {
  const cuenta = new Map<string, number>()
  for (const m of mesas) if (m.numero.trim()) cuenta.set(claveNumero(m), (cuenta.get(claveNumero(m)) ?? 0) + 1)
  return new Set(mesas.filter(m => (cuenta.get(claveNumero(m)) ?? 0) > 1).map(m => m.uid))
}

/** El número siguiente libre (el mayor de todos los salones + 1). */
export function siguienteNumero(mesas: MesaPlano[]): string {
  const nums = mesas.map(m => parseInt(m.numero, 10)).filter(n => Number.isFinite(n))
  return String(Math.max(0, ...nums) + 1)
}

/** Qué impide guardar el plano (o null). */
export function validarPlano(p: Plano): string | null {
  if (!p.salones.length) return 'Tiene que haber al menos un salón.'
  if (p.salones.some(s => !s.nombre.trim())) return 'Cada salón necesita un nombre.'
  const sinNumero = p.mesas.find(m => !m.numero.trim())
  if (sinNumero) return 'Hay una mesa sin número. Poné uno para guardar.'
  const rep = numerosRepetidos(p.mesas)
  if (rep.size) {
    const m = p.mesas.find(x => rep.has(x.uid))!
    const salon = p.salones.find(s => s.uid === m.salonUid)?.nombre ?? 'el salón'
    return `Ya hay otra mesa ${m.numero.trim()} en ${salon}. Usá otro número.`
  }
  return null
}

/** "2 salones · 18 mesas · 64 personas". */
export function resumenPlano(p: Plano): string {
  const personas = p.mesas.reduce((t, m) => t + m.personas, 0)
  const n = (x: number, uno: string, varios: string) => `${x.toLocaleString('es-AR')} ${x === 1 ? uno : varios}`
  return `${n(p.salones.length, 'salón', 'salones')} · ${n(p.mesas.length, 'mesa', 'mesas')} · ${n(personas, 'persona', 'personas')}`
}

const r1 = (v: number) => Math.round(v * 10) / 10

/** Lo que se manda a carta-pc `plano` (solo las mesas activas, que son las del plano). */
export function armarPlano(p: Plano) {
  return {
    salones: p.salones.map((s, i) => ({
      uid: s.uid, nombre: s.nombre.trim().slice(0, 40), orden: i, ancho: s.ancho, alto: s.alto,
      lugares: s.lugares.map(l => ({ id: l.id, tipo: l.tipo, x: r1(l.x), y: r1(l.y), w: r1(l.w), h: r1(l.h), rot: l.rot, texto: l.texto?.trim() || null })),
    })),
    mesas: p.mesas.map(m => ({
      uid: m.uid, salon_uid: m.salonUid, numero: m.numero.trim(), personas: m.personas, forma: m.forma,
      x: r1(m.x), y: r1(m.y), w: r1(m.w), h: r1(m.h), rot: m.rot,
    })),
  }
}

/** Un salón vacío (el primero se llama "Salón"). */
export const salonNuevo = (nombre: string, orden: number): SalonPlano =>
  ({ uid: nuevoUid(), nombre, orden, ancho: ANCHO_SALON, alto: ALTO_SALON, lugares: [] })

// ── En la base ────────────────────────────────────────────────────────────────

/** Condición SQL: las filas del local de esta PC (las sin local, de antes de multi-local, también). */
const DEL_LOCAL = (alias: string) => `(${alias}.local_origen IS NULL OR ${alias}.local_origen = ${LOCAL_ORIGEN})`

const FORMAS_OK = new Set<string>(FORMAS.map(f => f.id))
const TIPOS_OK = new Set<string>(LUGARES.map(l => l.tipo))
const num = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? v : def)

function lugaresDe(json: string): Lugar[] {
  try {
    const a = JSON.parse(json)
    if (!Array.isArray(a)) return []
    return a.filter(l => l && TIPOS_OK.has(l.tipo)).map((l, i) => ({
      id: typeof l.id === 'string' && l.id ? l.id : `l${i}`, tipo: l.tipo as TipoLugar,
      x: num(l.x, 0), y: num(l.y, 0), w: num(l.w, 8), h: num(l.h, 8), rot: num(l.rot, 0), texto: typeof l.texto === 'string' ? l.texto : null,
    }))
  } catch { return [] }
}

/** El plano del local. La primera vez, un salón "Salón" vacío (sin guardar todavía). */
export async function leerPlano(): Promise<Plano> {
  const db = await getDb()
  const ss = await db.select<{ uid: string | null; id: number; nombre: string; orden: number; ancho: number; alto: number; lugares: string }[]>(
    `SELECT s.id, s.uid, s.nombre, s.orden, s.ancho, s.alto, s.lugares FROM salones s WHERE ${DEL_LOCAL('s')} ORDER BY s.orden, s.id`)
  // Con 1 PC el uid puede no estar (se completa al pasar a multi-local): se lo pone ahora.
  for (const s of ss) if (!s.uid) { s.uid = nuevoUid(); await db.execute('UPDATE salones SET uid = ? WHERE id = ?', [s.uid, s.id]) }
  const ms = await db.select<{ id: number; uid: string | null; salon_uid: string; numero: string; personas: number; forma: string; x: number; y: number; w: number; h: number; rot: number; nombre: string | null; qr: string | null; qr_url: string | null }[]>(
    `SELECT m.id, m.uid, s.uid AS salon_uid, m.numero, m.personas, m.forma, m.x, m.y, m.w, m.h, m.rot, m.nombre, m.qr, m.qr_url
     FROM mesas m JOIN salones s ON s.id = m.salon_id WHERE m.activa = 1 AND ${DEL_LOCAL('m')} ORDER BY m.id`)
  for (const m of ms) if (!m.uid) { m.uid = nuevoUid(); await db.execute('UPDATE mesas SET uid = ? WHERE id = ?', [m.uid, m.id]) }
  const salones: SalonPlano[] = ss.map((s, i) => ({ uid: s.uid!, nombre: s.nombre, orden: i, ancho: s.ancho || ANCHO_SALON, alto: s.alto || ALTO_SALON, lugares: lugaresDe(s.lugares) }))
  const mesas: MesaPlano[] = ms.filter(m => salones.some(s => s.uid === m.salon_uid)).map(m => ({
    uid: m.uid!, salonUid: m.salon_uid, numero: m.numero, personas: m.personas, forma: (FORMAS_OK.has(m.forma) ? m.forma : 'cuadrada') as FormaMesa,
    x: m.x, y: m.y, w: m.w, h: m.h, rot: m.rot ?? 0, nombre: m.nombre, qr: m.qr, qrUrl: m.qr_url,
  }))
  return { salones: salones.length ? salones : [salonNuevo('Salón', 0)], mesas }
}

const n1 = (v: number, que: string) => { if (!Number.isFinite(v)) throw new Error(`Dato inválido (${que}).`); return String(r1(v)) }
const ent = (v: number, que: string) => { if (!Number.isInteger(v)) throw new Error(`Dato inválido (${que}).`); return String(v) }

/** Guarda el plano en esta PC (una transacción). qrs: los QR que devolvió Supabase, por uid de mesa. */
export async function guardarPlanoLocal(p: Plano, qrs?: Map<string, { qr: string; url: string | null }>): Promise<void> {
  const db = await getDb()
  const ahora = new Date().toISOString()
  const fecha = textoSql(ahora)
  const salonesAntes = await db.select<{ id: number; uid: string | null }[]>(`SELECT s.id, s.uid FROM salones s WHERE ${DEL_LOCAL('s')}`)
  const mesasAntes = await db.select<{ uid: string | null; activa: number }[]>(`SELECT m.uid, m.activa FROM mesas m WHERE ${DEL_LOCAL('m')}`)
  const salonYa = new Set(salonesAntes.map(s => s.uid))
  const mesaYa = new Set(mesasAntes.map(m => m.uid))
  const s: string[] = []
  p.salones.forEach((x, i) => {
    const lugares = textoSql(JSON.stringify(armarPlano({ salones: [x], mesas: [] }).salones[0].lugares))
    if (salonYa.has(x.uid)) {
      s.push(`UPDATE salones SET nombre = ${textoSql(x.nombre.trim().slice(0, 40))}, orden = ${i}, ancho = ${ent(x.ancho, 'ancho')}, alto = ${ent(x.alto, 'alto')},
        lugares = ${lugares}, local_origen = ${LOCAL_ORIGEN}, actualizado_en = ${fecha} WHERE uid = ${textoSql(x.uid)};`)
    } else {
      s.push(`INSERT INTO salones (uid, nombre, orden, ancho, alto, lugares, local_origen, creado_en, actualizado_en)
        VALUES (${textoSql(x.uid)}, ${textoSql(x.nombre.trim().slice(0, 40))}, ${i}, ${ent(x.ancho, 'ancho')}, ${ent(x.alto, 'alto')}, ${lugares}, ${LOCAL_ORIGEN}, ${fecha}, ${fecha});`)
    }
  })
  // Salones que se borraron: sus mesas quedan inactivas (su QR deja de funcionar al publicar).
  const quedan = new Set(p.salones.map(x => x.uid))
  for (const x of salonesAntes.filter(x => !!x.uid && !quedan.has(x.uid))) {
    s.push(`UPDATE mesas SET activa = 0, actualizado_en = ${fecha} WHERE salon_id = ${ent(x.id, 'salón')};`, `DELETE FROM salones WHERE id = ${ent(x.id, 'salón')};`)
  }
  for (const m of p.mesas) {
    const q = qrs?.get(m.uid)
    const salon = `(SELECT id FROM salones WHERE uid = ${textoSql(m.salonUid)} LIMIT 1)`
    const campos = `numero = ${textoSql(m.numero.trim().slice(0, 10))}, personas = ${ent(m.personas, 'personas')}, forma = ${textoSql(m.forma)},
      x = ${n1(m.x, 'x')}, y = ${n1(m.y, 'y')}, w = ${n1(m.w, 'w')}, h = ${n1(m.h, 'h')}, rot = ${ent(m.rot, 'rot')}, nombre = ${textoSql(m.nombre?.trim().slice(0, 24) || null)}`
    if (mesaYa.has(m.uid)) {
      s.push(`UPDATE mesas SET salon_id = ${salon}, ${campos}, activa = 1, local_origen = ${LOCAL_ORIGEN}, actualizado_en = ${fecha}
        ${q ? `, qr = ${textoSql(q.qr)}, qr_url = ${textoSql(q.url)}` : ''} WHERE uid = ${textoSql(m.uid)};`)
    } else {
      s.push(`INSERT INTO mesas (uid, salon_id, numero, personas, forma, x, y, w, h, rot, nombre, qr, qr_url, activa, local_origen, creado_en, actualizado_en)
        VALUES (${textoSql(m.uid)}, ${salon}, ${textoSql(m.numero.trim().slice(0, 10))}, ${ent(m.personas, 'personas')}, ${textoSql(m.forma)},
          ${n1(m.x, 'x')}, ${n1(m.y, 'y')}, ${n1(m.w, 'w')}, ${n1(m.h, 'h')}, ${ent(m.rot, 'rot')}, ${textoSql(m.nombre?.trim().slice(0, 24) || null)},
          ${textoSql(q?.qr ?? null)}, ${textoSql(q?.url ?? null)}, 1, ${LOCAL_ORIGEN}, ${fecha}, ${fecha});`)
    }
  }
  // Mesas que se sacaron del plano: quedan inactivas (no se borran: las ventas de la 55 las nombran).
  const siguen = new Set(p.mesas.map(m => m.uid))
  for (const m of mesasAntes.filter(m => m.activa === 1 && m.uid && !siguen.has(m.uid))) {
    s.push(`UPDATE mesas SET activa = 0, actualizado_en = ${fecha} WHERE uid = ${textoSql(m.uid)};`)
  }
  await ejecutarScript(db, s)
}

// ── Mesas abiertas (las abre el salón en vivo, desde el prompt 55) ─────────────

/** Las mesas (uid) que tienen gente (abiertas o con la cuenta pedida, según la copia del salón): no se
 *  pueden sacar del plano ni borrar su salón. Supabase igual lo controla al publicar (mesa_abierta). */
export async function mesasAbiertas(): Promise<Set<string>> {
  const db = await getDb()
  const f = await db.select<{ mesa_uid: string | null }[]>(`SELECT mesa_uid FROM carta_sesiones WHERE estado IN ('abierta', 'cuenta')`)
  return new Set(f.map(x => x.mesa_uid).filter((x): x is string => !!x))
}

// ── Publicar en Supabase ───────────────────────────────────────────────────────

interface EstadoPublicacion { pendiente: boolean; error: string | null }

export async function leerEstadoPlano(): Promise<EstadoPublicacion> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_PLANO])
  try { const c = f[0] ? JSON.parse(f[0].valor) : {}; return { pendiente: c.pendiente === true, error: typeof c.error === 'string' ? c.error : null } } catch { return { pendiente: false, error: null } }
}
async function guardarEstadoPlano(e: EstadoPublicacion): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_PLANO, JSON.stringify(e)])
}

/** Un problema al guardar o publicar que hay que mostrar (el plano NO se guardó). */
export class ErrorPlano extends Error {}

type Respuesta = { ok: boolean; error?: string; campo?: unknown; numero?: unknown; mesas?: unknown }

/** Texto de un error de carta-pc `plano`. numeros: uid de mesa → número (para "La mesa 7…"). */
export function mensajePlano(r: Respuesta, numeros: Map<string, string>): { texto: string; bloquea: boolean } {
  if (r.error === 'mesa_abierta') {
    const uids = Array.isArray(r.mesas) ? r.mesas.filter((u): u is string => typeof u === 'string') : []
    const n = uids.map(u => numeros.get(u)).filter((x): x is string => !!x)
    const texto = n.length > 1 ? `Las mesas ${n.slice(0, -1).join(', ')} y ${n[n.length - 1]} están abiertas: cerralas antes de sacarlas del plano.`
      : n.length === 1 ? `La mesa ${n[0]} está abierta: cerrala antes de sacarla del plano.`
        : 'Una mesa que sacaste está abierta: cerrala antes de sacarla del plano.'
    return { texto, bloquea: true }
  }
  if (r.error === 'datos_invalidos' && r.campo === 'numero_repetido') return { texto: `Ya hay otra mesa ${String(r.numero ?? '')}. Usá otro número.`, bloquea: true }
  if (r.error === 'sin_conexion') return { texto: 'Sin internet: el plano quedó guardado en esta PC y se publica solo cuando vuelva la conexión. El QR de las mesas nuevas se crea al conectarse.', bloquea: false }
  if (r.error === 'sin_direccion') return { texto: 'El plano quedó guardado. Para que los QR lleven a tu carta, elegí la dirección de tu página (Configuración → Gastronomía → Carta QR).', bloquea: false }
  if (r.error && /^licencia|equipo/.test(r.error)) return { texto: 'El plano quedó guardado en esta PC. Se publica cuando la licencia vuelva a estar al día.', bloquea: false }
  return { texto: 'El plano quedó guardado en esta PC. No se pudo publicar ahora: Velora lo vuelve a intentar sola.', bloquea: false }
}

async function publicar(p: Plano, numeros: Map<string, string>): Promise<{ qrs: Map<string, { qr: string; url: string | null }> } | { texto: string; bloquea: boolean }> {
  const r = await llamarConLicencia('carta-pc', { accion: 'plano', ...armarPlano(p) }, { esperaMs: 45_000 }) as Respuesta & { mesas?: unknown }
  if (!r.ok) return mensajePlano(r, numeros)
  const lista = Array.isArray(r.mesas) ? r.mesas as { uid?: unknown; qr?: unknown; url?: unknown }[] : []
  const qrs = new Map<string, { qr: string; url: string | null }>()
  for (const m of lista) if (typeof m.uid === 'string' && typeof m.qr === 'string') qrs.set(m.uid, { qr: m.qr, url: typeof m.url === 'string' ? m.url : null })
  return { qrs }
}

/**
 * Guarda el plano. Con "Salón con mesas", lo publica antes: si Supabase dice que una mesa que se saca
 * está abierta o que hay un número repetido, no se guarda nada (ErrorPlano). Sin internet (u otro
 * problema), se guarda acá y queda para publicar después. Devuelve el aviso para mostrar (o null).
 */
export async function guardarPlano(p: Plano): Promise<{ aviso: string | null; plano: Plano }> {
  const error = validarPlano(p)
  if (error) throw new ErrorPlano(error)
  const antes = await leerPlano()
  const abiertas = await mesasAbiertas()
  const sacada = antes.mesas.find(m => abiertas.has(m.uid) && !p.mesas.some(x => x.uid === m.uid))
  if (sacada) throw new ErrorPlano(`La mesa ${sacada.numero} está abierta: cerrala antes de sacarla del plano.`)
  const config = await leerConfigGastronomia()
  let aviso: string | null = null
  let qrs: Map<string, { qr: string; url: string | null }> | undefined
  if (conSalon(config)) {
    const numeros = new Map([...antes.mesas, ...p.mesas].map(m => [m.uid, m.numero.trim()]))
    const r = await publicar(p, numeros)
    if ('bloquea' in r) {
      if (r.bloquea) throw new ErrorPlano(r.texto)
      aviso = r.texto
    } else qrs = r.qrs
  }
  await guardarPlanoLocal(p, qrs)
  // Sin publicar (sin internet, o sin "Salón con mesas"): se publica después, al volver la conexión o al prenderlo.
  await guardarEstadoPlano({ pendiente: !qrs, error: null })
  return { aviso, plano: await leerPlano() }
}

let publicando = false
/** Publica el plano que quedó guardado sin internet (al abrir Velora y cada tanto). */
export async function publicarPlanoPendiente(): Promise<void> {
  if (publicando) return
  publicando = true
  try {
    const estado = await leerEstadoPlano()
    if (!estado.pendiente) return
    if (!conSalon(await leerConfigGastronomia())) return
    const p = await leerPlano()
    const r = await publicar(p, new Map(p.mesas.map(m => [m.uid, m.numero])))
    if ('bloquea' in r) {
      // Sin conexión o la licencia: se reintenta después. Una mesa abierta o un número repetido: se avisa.
      await guardarEstadoPlano({ pendiente: true, error: r.bloquea ? r.texto : null })
      return
    }
    await guardarPlanoLocal(p, r.qrs)
    await guardarEstadoPlano({ pendiente: false, error: null })
  } catch (e) {
    console.error('plano: publicar pendiente', e)
  } finally {
    publicando = false
  }
}
