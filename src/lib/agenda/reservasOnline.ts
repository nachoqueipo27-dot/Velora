import { create } from 'zustand'
import { getDb } from '../../db'
import { llamarConLicencia } from '../licencia'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { ejecutarScript, entero, enteroONull, textoSql } from '../finanzas/sql'
import { LOCAL_ORIGEN, leerInfoCajas } from '../miCaja'
import { esMultilocal } from '../alcance'
import { uidsDe } from '../uids'
import { normalizarTelefono } from '../whatsapp/telefono'
import { valoresDelNegocio } from '../whatsapp/plantillas'
import { sonarDingDing } from '../pantalla/sonido'
import { toast } from '../../store/toastStore'
import { sincronizarPronto } from '../../sync/motor'
import { useConfigAgenda, leerConfigAgenda } from './config'
import { jornadas, listarBloqueos, listarProfesionales } from './profesionales'
import { listarServicios } from './servicios'
import { cargarTurno, cargarTurnos, local, ocupa, planDe, sumarMin } from './turnos'
import { pagarSena, resolverSena } from './senas'
import { alCambiarAgenda, type ParteReservas } from './cambiosAgenda'

// Reservas online (48): los clientes reservan solos en https://reservas.velorasistema.com.ar/<dirección>.
// Esa página es otro proyecto; Velora hace tres cosas, todas con la función `reservas-pc` de Supabase
// (llamarConLicencia: token de la licencia + id de esta PC):
//  1. La ficha del local (dirección, logo, portada, color) y las reglas: Configuración → Reservas online.
//  2. Publicar lo que hace falta para calcular los horarios libres: servicios, profesionales, sus
//     jornadas por día (ya sin descansos, ausencias, bloqueos ni feriados) y los horarios ocupados por
//     los turnos de la PC. NUNCA datos de clientes.
//  3. Traer las reservas que llegan por internet a la Agenda (origen 'online') y avisar a Supabase lo
//     que hizo el local con ellas (atendida, no vino, cancelada, o si la movió: acción `mover`, 49).
// Sin internet o sin respuesta de la licencia, todo sigue andando en la PC: se reintenta después, sin
// molestar. Los errores se ven solo en la pantalla de Reservas online.
// Multi-local: publica y trae cada local con su PC (la función resuelve el local por la PC); si hay
// varias PCs en el mismo local, solo la caja con el número más bajo (la caja 1). Los turnos que crea
// viajan a las demás PCs con la sincronización, como cualquier turno.

export const CLAVE_RESERVAS = 'reservas_online'
export const SITIO_RESERVAS = 'reservas.velorasistema.com.ar'

// ── Configuración ────────────────────────────────────────────────────────────

/** Las reglas de la página (con los nombres que usa Supabase). */
export interface Reglas {
  anticipacion_dias: number
  minimo_horas: number
  cancelar_horas: number
  devolver_auto: boolean
  minutos_pago: number
  cualquiera: boolean
  /** La franja de la Agenda. */
  franja_min: number
}

export const REGLAS_FABRICA: Reglas = {
  anticipacion_dias: 30, minimo_horas: 2, cancelar_horas: 24, devolver_auto: true, minutos_pago: 15, cualquiera: true, franja_min: 15,
}

/** La ficha pública del local (como la devuelve Supabase). */
export interface LocalReservas {
  slug: string | null
  nombre_publico: string | null
  direccion: string | null
  logo_url: string | null
  portada_url: string | null
  color: string | null
  whatsapp: string | null
  horario_texto: string | null
  reservas_activas: boolean
  reservas_config: Partial<Reglas> | null
  url: string | null
}

/** Lo que se sabe de cada reserva traída: cómo la tiene Supabase, qué se le avisó y de qué día es. */
interface Seguimiento {
  /** inicio|profesional como lo tiene Supabase (para saber si el cliente la cambió). */
  s: string
  /** Lo último que se le avisó a Supabase: 'creada' (con el turno), 'atendida', 'no_vino' o 'cancelada'. */
  i?: string
  /** 'YYYY-MM-DD' del turno (se olvida a los 90 días). */
  f: string
  /** inicio|fin|profesional como lo tiene Supabase (49): si el turno ya no coincide, el local lo movió. */
  m?: string
  /** Horario que Supabase rechazó por ocupado (49): no se reintenta ni se vuelve a avisar. */
  r?: string
}

export interface ConfigReservas {
  activas: boolean
  /** La ficha del local, como la devolvió Supabase la última vez. */
  local: LocalReservas | null
  reglas: Reglas
  /** Por dónde va `traer`. */
  cursor: number
  publicadoEn: string | null
  /** Turnos que llegaron por internet y nadie abrió todavía (ids de citas). */
  nuevas: number[]
  seguimiento: Record<string, Seguimiento>
}

const FABRICA: ConfigReservas = { activas: false, local: null, reglas: REGLAS_FABRICA, cursor: 0, publicadoEn: null, nuevas: [], seguimiento: {} }

export async function leerConfigReservas(): Promise<ConfigReservas> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_RESERVAS])
  try {
    const c = f[0] ? JSON.parse(f[0].valor) as Partial<ConfigReservas> : {}
    return { ...FABRICA, ...c, reglas: { ...REGLAS_FABRICA, ...(c.reglas ?? {}) }, nuevas: c.nuevas ?? [], seguimiento: c.seguimiento ?? {} }
  } catch { return { ...FABRICA } }
}

// Varias tareas escriben la configuración (traer, publicar, la pantalla): una a la vez.
let cola: Promise<unknown> = Promise.resolve()
export function cambiarConfigReservas(f: (c: ConfigReservas) => ConfigReservas | void): Promise<ConfigReservas> {
  const p = cola.then(async () => {
    const actual = await leerConfigReservas()
    const nueva = f(actual) ?? actual
    const db = await getDb()
    await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_RESERVAS, JSON.stringify(nueva)])
    useReservasOnline.setState({ nuevas: nueva.nuevas, activas: nueva.activas, publicadoEn: nueva.publicadoEn })
    return nueva
  })
  cola = p.catch(() => {})
  return p
}

// ── Estado para las pantallas ────────────────────────────────────────────────

export const useReservasOnline = create<{
  activas: boolean
  nuevas: number[]
  publicadoEn: string | null
  /** El último error (solo se muestra en Configuración → Reservas online). */
  error: string | null
}>(() => ({ activas: false, nuevas: [], publicadoEn: null, error: null }))

/** Alguien abrió el turno: deja de estar marcado como nuevo. */
export function verReservaNueva(citaId: number): void {
  if (!useReservasOnline.getState().nuevas.includes(citaId)) return
  void cambiarConfigReservas(c => ({ ...c, nuevas: c.nuevas.filter(x => x !== citaId) })).catch(e => console.error('reservas online: nuevas', e))
}

// ── Supabase ─────────────────────────────────────────────────────────────────

export class ErrorReservas extends Error {
  constructor(readonly codigo: string, readonly campo?: string) {
    super(mensajeError(codigo, campo))
    this.name = 'ErrorReservas'
  }
}

export function mensajeError(codigo: string | undefined, campo?: string): string {
  switch (codigo) {
    case 'sin_conexion': return 'No hay conexión a internet. Velora lo vuelve a intentar sola.'
    case 'slug_ocupado': return 'Esa dirección ya la usa otro comercio. Probá con otra.'
    case 'datos_invalidos':
      if (campo === 'slug') return 'La dirección va en minúsculas, sin acentos ni espacios (letras, números y guiones), de 3 a 40 letras.'
      if (campo === 'color') return 'El color tiene que ser un código como #2F5D50.'
      return 'Supabase no aceptó los datos. Revisalos y probá de nuevo.'
    case 'demasiado':
      if (campo === 'catalogo') return 'Hay demasiados datos para publicar en el catálogo.'
      return 'Hay demasiados datos para publicar (más de 400 servicios o 80 profesionales).'
    case 'no_encontrado': return campo === 'mayorista' ? 'Ese cliente comercial ya no está en internet.' : campo === 'pedido' ? 'Ese pedido (o su comprobante) ya no está en internet.' : 'Esa reserva ya no está en internet.'
    // 51: catálogo online y mayorista.
    case 'sin_direccion': return 'Primero elegí la dirección de tu página.'
    case 'cuit_repetido': return 'Ya hay un cliente comercial con ese CUIT.'
    case 'licencia_invalida': case 'licencia_revocada': case 'licencia_suspendida': case 'equipo_no_autorizado': case 'equipo_desvinculado':
      return `La licencia no respondió: ${campo === 'pedido' ? 'los pedidos online' : 'las reservas online'} se retoman cuando vuelva a estar al día.`
    default: return `No se pudo hablar con el servidor de ${campo === 'pedido' ? 'pedidos' : 'reservas'}. Velora lo vuelve a intentar sola.`
  }
}

async function pedir<T = Record<string, unknown>>(accion: string, datos: Record<string, unknown> = {}): Promise<T> {
  const r = await llamarConLicencia('reservas-pc', { accion, ...datos }, { esperaMs: 30_000 })
  if (!r.ok) throw new ErrorReservas(r.error ?? 'error', typeof r.campo === 'string' ? r.campo : undefined)
  return r as T
}

export const estadoLocal = async (nombre?: string) => (await pedir<{ local: LocalReservas }>('estado', nombre ? { nombre } : {})).local
export const guardarLocal = async (local: Partial<Omit<LocalReservas, 'url'>>) => (await pedir<{ local: LocalReservas }>('guardar_local', { local })).local

/** Sube una imagen (ya recortada y en WebP, con Ajustar imagen) y devuelve su dirección pública. */
export async function subirImagen(tipo: 'logo' | 'portada' | 'equipo', imagen: Blob): Promise<string> {
  const r = await pedir<{ subida_url: string; url: string }>('subir_imagen', { tipo, ext: 'webp' })
  let resp: Response
  try { resp = await fetch(r.subida_url, { method: 'PUT', headers: { 'Content-Type': 'image/webp' }, body: imagen }) } catch { throw new ErrorReservas('sin_conexion') }
  if (!resp.ok) throw new ErrorReservas('error')
  return r.url
}

/** El link "Mi turno" nuevo de una reserva (el anterior deja de andar). */
export const nuevoLinkTurno = async (id: string) => (await pedir<{ url: string }>('nuevo_link', { id })).url

/**
 * El link "Mi turno" de una reserva, listo para mandar por WhatsApp:
 * "Hola <nombre>, este es el link de tu turno en <local>: <url>".
 */
export async function whatsappLinkTurno(reservaId: string, clienteNombre: string | null, telefono: string | null): Promise<string> {
  const { linkWhatsApp } = await import('../whatsapp')
  if (!normalizarTelefono(telefono)) throw new Error('El cliente no tiene un WhatsApp cargado.')
  const url = await nuevoLinkTurno(reservaId)
  const c = await leerConfigReservas()
  const negocio = c.local?.nombre_publico || (await valoresDelNegocio()).negocio
  const texto = `Hola ${primerNombre(clienteNombre) || ''}, este es el link de tu turno en ${negocio}: ${url}`.replace('Hola , ', 'Hola, ')
  return linkWhatsApp(telefono, texto)!
}

// ── Ayudas ───────────────────────────────────────────────────────────────────

/** "Don Lucho Barbería" → "don-lucho-barberia". */
export function sugerirSlug(nombre: string): string {
  return nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/ñ/g, 'n').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
}
export const slugValido = (s: string) => /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(s)

/** Texto negro o blanco sobre el color del local (el mismo cálculo que la página). */
export function tintaSobre(color: string): 'negro' | 'blanco' {
  const m = /^#?([0-9a-f]{6})$/i.exec(color)
  if (!m) return 'blanco'
  const n = parseInt(m[1], 16)
  const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return L > 0.18 ? 'negro' : 'blanco'
}

const DIA_MS = 86_400_000
const hoy = () => local(new Date()).slice(0, 10)
const sumarDias = (fecha: string, n: number) => local(new Date(new Date(`${fecha}T12:00:00`).getTime() + n * DIA_MS)).slice(0, 10)
/** Hora local guardada ('2026-12-11T15:30:00') → ISO de Argentina ('2026-12-11T15:30:00-03:00'). */
const conZona = (iso: string) => `${iso.slice(0, 19)}-03:00`
const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
/** "vie 11/12 15:30". */
export function cuandoCorto(isoLocal: string): string {
  const d = new Date(isoLocal)
  return `${DIAS_CORTOS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1} ${isoLocal.slice(11, 16)}`
}
const primerNombre = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] ?? ''

/** id → uid de una tabla (completa los uid que falten). */
async function mapaUids(tabla: string, ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map()
  const db = await getDb()
  await uidsDe(db, tabla, ids)
  const f = await db.select<{ id: number; uid: string }[]>(`SELECT id, uid FROM ${tabla} WHERE id IN (${[...new Set(ids)].map(i => entero(i, 'id')).join(', ')})`)
  return new Map(f.map(x => [x.id, x.uid]))
}

/**
 * ¿Esta PC publica y trae las reservas? Con 1 PC, sí. Con varias en el mismo local, solo la de número
 * de caja más bajo (la caja 1).
 */
export async function esPublicador(): Promise<boolean> {
  const info = await leerInfoCajas()
  if (!esMultilocal(info)) return true
  const otras = info.cajas.filter(c => c.equipo !== info.yo && c.localId === info.localId && c.nroCaja !== null)
  if (info.nroCaja === null) return otras.length === 0
  return !otras.some(c => (c.nroCaja ?? 99) < info.nroCaja!)
}

// ── Publicar ─────────────────────────────────────────────────────────────────

export const TODO: ParteReservas[] = ['servicios', 'profesionales', 'jornadas', 'ocupado']

interface ProfesionalPublicado { id: number; uid: string }

/** Los profesionales que se muestran (atienden turnos en este local y "Mostrar en la web"). */
async function profesionalesPublicados(): Promise<{ id: number; nombre: string; rol: string | null; foto: string | null; orden: number; servicios: number[] }[]> {
  const db = await getDb()
  const pros = await listarProfesionales()
  if (!pros.length) return []
  const extra = await db.select<{ id: number; rol_publico: string | null; foto_url: string | null; mostrar_online: number | null }[]>(
    `SELECT id, rol_publico, foto_url, mostrar_online FROM empleados WHERE id IN (${pros.map(p => entero(p.id, 'empleado')).join(', ')})`)
  return pros
    .filter(p => (extra.find(e => e.id === p.id)?.mostrar_online ?? 1) !== 0)
    .map(p => { const e = extra.find(x => x.id === p.id); return { id: p.id, nombre: p.nombre, rol: e?.rol_publico ?? null, foto: e?.foto_url ?? null, orden: p.orden, servicios: p.servicios } })
}

/** Arma lo que se publica (solo las partes pedidas). Puro de red: lee la base de esta PC. */
export async function armarPublicacion(partes: ParteReservas[], reglas: Reglas, seguimiento: Record<string, Seguimiento> = {}): Promise<Record<string, unknown>> {
  const datos: Record<string, unknown> = {}
  const servicios = (await listarServicios()).filter(s => s.activo && s.reservaOnline && s.duracion >= 5 && s.duracion <= 720)
  const uidServ = await mapaUids('productos', servicios.map(s => s.id))
  const pros = await profesionalesPublicados()
  const uidPro = await mapaUids('empleados', pros.map(p => p.id))
  if (partes.includes('servicios')) {
    datos.servicios = servicios.filter(s => uidServ.has(s.id)).map((s, i) => ({
      uid: uidServ.get(s.id)!, nombre: s.nombre.slice(0, 80), categoria: s.categoriaNombre || null, descripcion: s.descripcionOnline || null,
      duracion_min: s.duracion, preparacion_min: Math.min(240, s.preparacionMin), precio: s.precio, sena_tipo: s.senaTipo,
      sena_valor: s.senaTipo === 'pct' || s.senaTipo === 'fijo' ? s.senaValor : 0, popular: s.popularOnline, orden: i,
    }))
  }
  if (partes.includes('profesionales')) {
    datos.profesionales = pros.filter(p => uidPro.has(p.id)).map(p => ({
      uid: uidPro.get(p.id)!, nombre: p.nombre.slice(0, 60), rol: p.rol, foto_url: p.foto, orden: p.orden,
      servicios: p.servicios.map(id => uidServ.get(id)).filter((u): u is string => !!u),
    }))
  }
  const publicados: ProfesionalPublicado[] = pros.filter(p => uidPro.has(p.id)).map(p => ({ id: p.id, uid: uidPro.get(p.id)! }))
  const desde = hoy(), hasta = sumarDias(desde, reglas.anticipacion_dias)
  if (partes.includes('jornadas')) {
    const filas: { profesional_uid: string; fecha: string; desde_min: number; hasta_min: number }[] = []
    if (publicados.length) {
      const bloqueos = await listarBloqueos(desde, hasta)
      for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
        const js = await jornadas(publicados.map(p => p.id), f, bloqueos, { desde: 0, hasta: 1440 })
        for (const p of publicados) {
          for (const r of js.get(p.id)?.trabaja ?? []) {
            const a = Math.max(0, Math.round(r.desde)), b = Math.min(1440, Math.round(r.hasta))
            if (b > a) filas.push({ profesional_uid: p.uid, fecha: f, desde_min: a, hasta_min: b })
          }
        }
      }
    }
    datos.jornadas = filas
  }
  if (partes.includes('ocupado')) {
    const filas: { profesional_uid: string; inicio: string; fin: string }[] = []
    if (publicados.length) {
      const uid = new Map(publicados.map(p => [p.id, p.uid]))
      // Todos los locales: un profesional que atiende en dos no puede estar en los dos a la vez.
      for (const t of await cargarTurnos(desde, hasta, null)) {
        if (!ocupa(t) || !t.empleadoId || !uid.has(t.empleadoId)) continue
        // Las reservas online ya las cuenta Supabase, salvo que el local las haya movido.
        if (t.reservaOnlineId) {
          const s = seguimiento[t.reservaOnlineId]?.s
          if (!s || s === firmaLocal(t.inicio, uid.get(t.empleadoId)!)) continue
        }
        const fin = sumarMin(t.fin, t.preparacionMin)
        if (fin > t.inicio) filas.push({ profesional_uid: uid.get(t.empleadoId)!, inicio: conZona(t.inicio), fin: conZona(fin) })
      }
    }
    datos.ocupado = filas
  }
  return datos
}

const firmaLocal = (inicioLocal: string, profesionalUid: string) => `${inicioLocal.slice(0, 16)}|${profesionalUid}`
const firmaReserva = (r: Reserva) => firmaLocal(local(new Date(r.inicio)), r.profesional_uid)
/** inicio|fin|profesional (49): lo que hace falta para saber si el local movió el turno o le cambió la duración. */
const firmaMover = (inicioLocal: string, finLocal: string, profesionalUid: string) => `${inicioLocal.slice(0, 16)}|${finLocal.slice(0, 16)}|${profesionalUid}`
const firmaMoverReserva = (r: Reserva) => firmaMover(local(new Date(r.inicio)), local(new Date(r.fin)), r.profesional_uid)

let pendientes = new Set<ParteReservas>()
let reloj: ReturnType<typeof setTimeout> | null = null
let cuando = 0
let publicando: Promise<void> | null = null

/**
 * Publica pronto (a los `demoraMs`). Una sola publicación a la vez: lo que se pide mientras tanto se
 * junta y sale después.
 */
export function publicarPronto(partes: ParteReservas[], demoraMs = 10_000): void {
  for (const p of partes) pendientes.add(p)
  if (publicando) return
  const objetivo = Date.now() + demoraMs
  if (reloj && cuando <= objetivo) return
  if (reloj) clearTimeout(reloj)
  cuando = objetivo
  reloj = setTimeout(() => { reloj = null; void correrPublicacion() }, demoraMs)
}

async function correrPublicacion(): Promise<void> {
  if (publicando) return publicando
  publicando = (async () => {
    while (pendientes.size) {
      const partes = [...pendientes]
      pendientes = new Set()
      try { await publicarAhora(partes) } catch (e) {
        // Se reintenta en la próxima vuelta (cada 5 minutos), sin molestar.
        for (const p of partes) pendientes.add(p)
        useReservasOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) })
        break
      }
    }
  })().finally(() => { publicando = null })
  return publicando
}

/** Publica ya (lo usa la pantalla al guardar). Solo con las reservas activadas y en la PC que publica. */
export async function publicarAhora(partes: ParteReservas[] = TODO): Promise<boolean> {
  const c = await leerConfigReservas()
  if (!c.activas || !(await esPublicador())) return false
  const reglas = { ...c.reglas, franja_min: (await leerConfigAgenda()).franja }
  const datos = await armarPublicacion(partes, reglas, c.seguimiento)
  await pedir('publicar', datos)
  const ahora = new Date().toISOString()
  await cambiarConfigReservas(x => ({ ...x, publicadoEn: ahora }))
  useReservasOnline.setState({ error: null })
  return true
}

// ── Traer las reservas ───────────────────────────────────────────────────────

export interface Reserva {
  id: string
  servicio_uid: string
  servicio_nombre: string
  duracion_min: number
  preparacion_min: number
  precio: number
  profesional_uid: string
  profesional_nombre: string
  inicio: string
  fin: string
  cliente_nombre: string | null
  cliente_whatsapp: string | null
  nota: string | null
  estado: 'confirmada' | 'cancelada' | 'vencida' | 'atendida' | 'no_vino' | 'esperando_pago'
  sena_monto: number
  sena_estado: 'no' | 'pendiente' | 'pagada' | 'devuelta' | 'retenida'
  mp_payment_id: string | null
  cancelada_por: 'cliente' | 'local' | 'sistema' | null
  reprogramaciones: number
  cita_uid: string | null
  cambio: number
}

let trayendo: Promise<number> | null = null

/** Trae las reservas nuevas o cambiadas y las pasa a la Agenda. Devuelve cuántas cambiaron algo. */
export function traerAhora(): Promise<number> {
  if (trayendo) return trayendo
  trayendo = (async () => {
    let c = await leerConfigReservas()
    if (!c.activas || !(await esPublicador())) return 0
    let cambiaron = 0
    try {
      for (let vuelta = 0; vuelta < 20; vuelta++) {
        const r = await pedir<{ reservas: Reserva[]; cursor_nuevo: number; hay_mas: boolean }>('traer', { cursor: c.cursor })
        for (const x of r.reservas) {
          // Una que falla corta la tanda (el cursor queda en la anterior: se reintenta).
          if (await aplicarReserva(x, c)) cambiaron++
          c = await cambiarConfigReservas(k => ({ ...k, cursor: Math.max(k.cursor, Number(x.cambio) || 0) }))
        }
        if (!r.reservas.length && r.cursor_nuevo > c.cursor) c = await cambiarConfigReservas(k => ({ ...k, cursor: r.cursor_nuevo }))
        if (!r.hay_mas) break
      }
      await informarAhora()
      useReservasOnline.setState({ error: null })
    } catch (e) {
      useReservasOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) })
    }
    if (cambiaron) { sincronizarPronto(); void import('../../store/agendaTurnosStore').then(m => { if (m.useAgendaTurnos.getState().listo) void m.useAgendaTurnos.getState().recargar() }) }
    return cambiaron
  })().finally(() => { trayendo = null })
  return trayendo
}

async function idPorUid(tabla: 'productos' | 'empleados', uid: string): Promise<number | null> {
  const db = await getDb()
  const [f] = await db.select<{ id: number }[]>(`SELECT id FROM ${tabla} WHERE uid = ?`, [uid])
  return f?.id ?? null
}

/** El cliente por su WhatsApp; si no existe, se crea con el nombre y el WhatsApp. */
async function clienteDe(nombre: string | null, whatsapp: string | null): Promise<number | null> {
  const db = await getDb()
  const n = normalizarTelefono(whatsapp ? `+${whatsapp.replace(/\D/g, '')}` : null) ?? (whatsapp ? whatsapp.replace(/\D/g, '') : null)
  if (n) {
    const conTel = await db.select<{ id: number; telefono: string }[]>(`SELECT id, telefono FROM clientes WHERE telefono IS NOT NULL AND telefono <> ''`)
    const ya = conTel.find(c => normalizarTelefono(c.telefono) === n || c.telefono.replace(/\D/g, '') === n)
    if (ya) return ya.id
  }
  if (!nombre?.trim() && !n) return null
  const ahora = new Date().toISOString()
  const r = await db.execute(
    `INSERT INTO clientes (nombre, telefono, categoria, notas, creado_en, actualizado_en) VALUES (?, ?, 'General', 'Llegó por las reservas online', ?, ?)`,
    [(nombre?.trim() || 'Cliente online').slice(0, 120), n ? `+${n}` : null, ahora, ahora])
  return Number(r.lastInsertId)
}

/** Crea el turno de una reserva (origen 'online', confirmado). Devuelve el id. */
async function crearTurnoOnline(r: Reserva): Promise<number> {
  const db = await getDb()
  const servicioId = await idPorUid('productos', r.servicio_uid)
  const empleadoId = await idPorUid('empleados', r.profesional_uid)
  const servicio = servicioId ? (await listarServicios()).find(s => s.id === servicioId) ?? null : null
  const plan = servicio ? planDe([servicio]) : null
  const clienteId = await clienteDe(r.cliente_nombre, r.cliente_whatsapp)
  const inicio = local(new Date(r.inicio))
  const dur = Math.max(5, Math.round(r.duracion_min) || 30)
  const ahora = new Date().toISOString()
  const nombre = servicio?.nombre ?? r.servicio_nombre
  await ejecutarScript(db, [
    `INSERT INTO citas (titulo, cliente_id, empleado_id, fecha_inicio, fecha_fin, descripcion, color, creado_por, creado_en, actualizado_en, local_origen,
                        estado, origen, sobreturno, recurso_id, recurso_desde, recurso_hasta, preparacion_min, precio, reserva_online_id)
     VALUES (${textoSql(nombre)}, ${enteroONull(clienteId, 'cliente')}, ${enteroONull(empleadoId, 'profesional')}, ${textoSql(inicio)}, ${textoSql(sumarMin(inicio, dur))},
             ${textoSql(r.nota?.trim() || null)}, ${textoSql(plan?.color ?? 'azul')}, 'Reserva online', ${textoSql(ahora)}, ${textoSql(ahora)}, ${LOCAL_ORIGEN},
             'confirmado', 'online', 0, ${enteroONull(plan?.recursoId ?? null, 'recurso')},
             ${textoSql(plan?.recurso ? sumarMin(inicio, plan.recurso.desde) : null)}, ${textoSql(plan?.recurso ? sumarMin(inicio, plan.recurso.hasta) : null)},
             ${entero(Math.max(0, Math.round(r.preparacion_min) || 0), 'limpieza')}, ${entero(Math.max(0, Math.round(r.precio) || 0), 'precio')}, ${textoSql(r.id)});`,
    `INSERT INTO cita_servicios (cita_id, servicio_id, empleado_id, nombre, duracion_min, preparacion_min, precio, orden, local_origen)
     VALUES ((SELECT id FROM citas WHERE reserva_online_id = ${textoSql(r.id)}), ${enteroONull(servicioId, 'servicio')}, ${enteroONull(empleadoId, 'profesional')}, ${textoSql(nombre)},
             ${entero(dur, 'duración')}, ${entero(Math.max(0, Math.round(r.preparacion_min) || 0), 'limpieza')}, ${entero(Math.max(0, Math.round(r.precio) || 0), 'precio')}, 0, ${LOCAL_ORIGEN});`,
  ])
  const [f] = await db.select<{ id: number }[]>('SELECT id FROM citas WHERE reserva_online_id = ?', [r.id])
  await registrarActividad({ modulo: 'Agenda', accion: 'Llegó una reserva online', detalle: `${nombre} · ${inicio.slice(0, 16).replace('T', ' ')}`, entidadTipo: 'cita', entidadId: f.id })
  return f.id
}

/** Registra la seña pagada por Mercado Pago (una sola vez). */
async function registrarSena(citaId: number, r: Reserva): Promise<void> {
  if (!['pagada', 'devuelta', 'retenida'].includes(r.sena_estado) || !(r.sena_monto > 0)) return
  const db = await getDb()
  const ya = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM senas_turno WHERE cita_id = ? AND estado NOT IN ('pendiente', 'vencida')`, [citaId])
  if (ya[0]?.n) return
  const t = await cargarTurno(citaId)
  if (!t) return
  await db.execute(`DELETE FROM senas_turno WHERE cita_id = ? AND estado IN ('pendiente', 'vencida')`, [citaId])
  const ins = await db.execute(`INSERT INTO senas_turno (cita_id, cliente_id, monto, forma, estado, creado_en) VALUES (?, ?, ?, 'link', 'pendiente', ?)`,
    [citaId, t.clienteId, Math.round(r.sena_monto), new Date().toISOString()])
  await pagarSena(Number(ins.lastInsertId), t, { forma: 'link', referencia: r.mp_payment_id, mp: { paymentId: r.mp_payment_id, verificado: true } }, { automatico: true })
}

/** El cliente canceló por internet: el turno pasa a cancelado y la seña sigue lo que pasó en la página. */
async function cancelarPorCliente(citaId: number, r: Reserva): Promise<void> {
  await registrarSena(citaId, r)
  const t = await cargarTurno(citaId)
  if (!t) return
  if (t.sena?.estado === 'pagada') {
    if (r.sena_estado === 'devuelta') await resolverSena(t, 'devolver', 'mp', { automatico: true, yaDevuelta: true })
    else if (r.sena_estado === 'retenida') await resolverSena(t, 'retener', 'efectivo', { automatico: true })
    // 'pagada': la página no la pudo devolver sola: queda el aviso "Devolver seña".
  }
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute(`UPDATE senas_turno SET estado = 'vencida' WHERE cita_id = ? AND estado IN ('pendiente', 'esperando')`, [citaId])
  await db.execute(`UPDATE citas SET estado = 'cancelado', motivo_cancelacion = 'Lo canceló el cliente (reserva online)', cancelado_en = ?, actualizado_en = ? WHERE id = ?`,
    [local(new Date()), ahora, citaId])
  await registrarActividad({ modulo: 'Agenda', accion: 'Turno: Cancelado', detalle: `${t.clienteNombre ?? t.titulo} · lo canceló por internet`, entidadTipo: 'cita', entidadId: citaId })
}

/** El cliente cambió el día, la hora o el profesional por internet. */
async function reprogramar(citaId: number, r: Reserva): Promise<void> {
  const t = await cargarTurno(citaId)
  if (!t) return
  const db = await getDb()
  const inicio = local(new Date(r.inicio))
  const empleadoId = await idPorUid('empleados', r.profesional_uid)
  const delta = new Date(inicio).getTime() - new Date(t.inicio).getTime()
  const mover = (iso: string | null) => (iso ? local(new Date(new Date(iso).getTime() + delta)) : null)
  const dur = Math.max(5, Math.round(r.duracion_min) || 30)
  await ejecutarScript(db, [
    `UPDATE citas SET fecha_inicio = ${textoSql(inicio)}, fecha_fin = ${textoSql(sumarMin(inicio, dur))}, empleado_id = ${enteroONull(empleadoId, 'profesional')},
       recurso_desde = ${textoSql(mover(t.recursoDesde))}, recurso_hasta = ${textoSql(mover(t.recursoHasta))}, actualizado_en = ${textoSql(new Date().toISOString())}
     WHERE id = ${entero(citaId, 'turno')};`,
    `UPDATE cita_servicios SET empleado_id = ${enteroONull(empleadoId, 'profesional')} WHERE cita_id = ${entero(citaId, 'turno')};`,
  ])
  await registrarActividad({ modulo: 'Agenda', accion: 'Movió un turno', detalle: `${t.clienteNombre ?? t.titulo} · lo cambió por internet a ${inicio.slice(0, 16).replace('T', ' ')}`, entidadTipo: 'cita', entidadId: citaId })
}

function avisar(tipo: 'nueva' | 'cancelada' | 'cambiada', r: Reserva, antes?: string): void {
  const que = `${r.servicio_nombre}${r.profesional_nombre ? ` con ${primerNombre(r.profesional_nombre)}` : ''} · ${cuandoCorto(local(new Date(r.inicio)))}${r.cliente_nombre ? ` · ${primerNombre(r.cliente_nombre)}` : ''}`
  const texto = tipo === 'nueva' ? `Reserva online: ${que}`
    : tipo === 'cancelada' ? `Reserva online cancelada: ${que}${r.sena_estado === 'pagada' ? ' · hay que devolver la seña' : ''}`
      : `Reserva online cambiada: ${que}${antes ? ` (era ${antes})` : ''}`
  if (tipo === 'cancelada') toast.warning(texto); else toast.info(texto)
  sonarDingDing(70)
}

/** Pasa una reserva a la Agenda. true si cambió algo. */
async function aplicarReserva(r: Reserva, c: ConfigReservas): Promise<boolean> {
  const db = await getDb()
  const [cita] = await db.select<{ id: number; estado: string | null; fecha_inicio: string; empleado_id: number | null }[]>(
    `SELECT id, estado, fecha_inicio, empleado_id FROM citas WHERE reserva_online_id = ? OR (? IS NOT NULL AND uid = ?) LIMIT 1`, [r.id, r.cita_uid, r.cita_uid])
  const firma = firmaReserva(r)
  const fecha = local(new Date(r.inicio)).slice(0, 10)
  const previo = c.seguimiento[r.id]
  const seguir = (i?: string, nuevaCita?: number) => cambiarConfigReservas(k => ({
    ...k, seguimiento: { ...k.seguimiento, [r.id]: {
      s: firma, f: fecha, m: firmaMoverReserva(r), ...(i ?? k.seguimiento[r.id]?.i ? { i: i ?? k.seguimiento[r.id]?.i } : {}),
      ...(k.seguimiento[r.id]?.r ? { r: k.seguimiento[r.id]!.r } : {}),
    } },
    nuevas: nuevaCita ? [...k.nuevas.filter(x => x !== nuevaCita), nuevaCita] : k.nuevas,
  }))

  if (!cita) {
    if (r.estado === 'vencida' || r.estado === 'esperando_pago') return false
    // Cancelada antes de llegar a la PC: solo se carga si quedó plata de por medio.
    if (r.estado === 'cancelada' && !['retenida', 'pagada'].includes(r.sena_estado)) { await seguir('cancelada'); return false }
    const id = await crearTurnoOnline(r)
    await registrarSena(id, r)
    if (r.estado === 'cancelada') {
      await cancelarPorCliente(id, r)
      await seguir('cancelada')
      avisar('cancelada', r)
    } else {
      await seguir(undefined, id)
      avisar('nueva', r)
    }
    return true
  }

  // Ya está en la Agenda.
  const estado = cita.estado ?? 'reservado'
  const cerrado = ['cobrado', 'no_vino', 'cancelado'].includes(estado)
  if (r.estado === 'cancelada' && r.cancelada_por === 'cliente' && !cerrado) {
    await cancelarPorCliente(cita.id, r)
    await seguir('cancelada')
    avisar('cancelada', r)
    return true
  }
  if (r.estado === 'cancelada' && r.cancelada_por === 'cliente' && estado === 'cancelado') {
    // Ya estaba cancelado: la seña puede haber cambiado (devuelta después).
    const t = await cargarTurno(cita.id)
    if (t?.sena?.estado === 'pagada' && r.sena_estado !== 'pagada') await cancelarPorCliente(cita.id, r)
    await seguir('cancelada')
    return false
  }
  if (['confirmada', 'atendida', 'no_vino'].includes(r.estado) && !cerrado) {
    await registrarSena(cita.id, r)
    // Cambió en internet (no la movió el local): sin seguimiento, solo si ya la reprogramaron.
    const cambioEnInternet = previo ? previo.s !== firma : r.reprogramaciones > 0
    const empleadoId = await idPorUid('empleados', r.profesional_uid)
    const distinta = cita.fecha_inicio.slice(0, 16) !== local(new Date(r.inicio)).slice(0, 16) || cita.empleado_id !== empleadoId
    if (cambioEnInternet && distinta) {
      const antes = cuandoCorto(cita.fecha_inicio)
      await reprogramar(cita.id, r)
      await seguir(undefined, cita.id)
      avisar('cambiada', r, antes)
      return true
    }
  }
  await seguir()
  return false
}

// ── Avisarle a Supabase lo que hizo el local ─────────────────────────────────

const OBJETIVO: Record<string, string> = { cobrado: 'atendida', no_vino: 'no_vino', cancelado: 'cancelada' }

/**
 * Para cada turno que vino por internet: que Supabase sepa qué turno lo tiene (cita_uid) y si se
 * atendió, no vino o lo canceló el local. Se fija en los datos (no en lo que se tocó), así también
 * cubre lo que se hizo en otra PC o sin internet.
 */
export async function informarAhora(): Promise<void> {
  const db = await getDb()
  const desde = sumarDias(hoy(), -90)
  const filas = await db.select<{ id: number; uid: string | null; estado: string | null; reserva_online_id: string; fecha_inicio: string }[]>(
    `SELECT id, uid, estado, reserva_online_id, fecha_inicio FROM citas WHERE reserva_online_id IS NOT NULL AND substr(fecha_inicio, 1, 10) >= ?`, [desde])
  const c = await leerConfigReservas()
  const faltan = filas.filter(f => c.seguimiento[f.reserva_online_id]?.i !== (OBJETIVO[f.estado ?? ''] ?? 'creada'))
  if (faltan.length) {
    const uids = await mapaUids('citas', faltan.map(f => f.id))
    for (const f of faltan) {
      const objetivo = OBJETIVO[f.estado ?? ''] ?? 'creada'
      const previo = c.seguimiento[f.reserva_online_id]?.i
      // Lo canceló el cliente (ya se anotó) o ya se avisó algo más final: nada que avisar.
      if (objetivo === 'creada' && previo) continue
      try {
        await pedir('marcar', { id: f.reserva_online_id, cita_uid: uids.get(f.id), ...(objetivo === 'creada' ? {} : { estado: objetivo }) })
      } catch (e) {
        if (!(e instanceof ErrorReservas) || e.codigo !== 'no_encontrado') throw e
      }
      await cambiarConfigReservas(k => ({
        ...k, seguimiento: { ...k.seguimiento, [f.reserva_online_id]: { ...k.seguimiento[f.reserva_online_id], s: k.seguimiento[f.reserva_online_id]?.s ?? '', f: f.fecha_inicio.slice(0, 10), i: objetivo } },
      }))
    }
  }
  await moverAhora(filas)
  // Se olvidan las de hace más de 90 días.
  if (Object.values(c.seguimiento).some(s => s.f < desde)) {
    await cambiarConfigReservas(k => ({ ...k, seguimiento: Object.fromEntries(Object.entries(k.seguimiento).filter(([, s]) => s.f >= desde)) }))
  }
}

/** Mueve en Supabase una reserva que el local cambió de horario, de duración o de profesional (49). */
export async function mover(id: string, inicioLocal: string, finLocal: string, profesionalUid?: string): Promise<void> {
  await pedir('mover', { id, inicio: conZona(inicioLocal), fin: conZona(finLocal), ...(profesionalUid ? { profesional_uid: profesionalUid } : {}) })
}

/**
 * Los turnos online que el local movió (otro horario, otra duración u otro profesional), para que el
 * link "Mi turno" del cliente muestre lo nuevo. Como informar: se fija en los turnos, no en lo que se
 * tocó, así también cubre lo hecho en otra caja o sin internet.
 */
async function moverAhora(filas: { id: number; estado: string | null; reserva_online_id: string }[]): Promise<void> {
  const abiertas = filas.filter(f => !OBJETIVO[f.estado ?? ''])
  if (!abiertas.length) return
  const db = await getDb()
  const citas = await db.select<{ id: number; fecha_inicio: string; fecha_fin: string | null; empleado_id: number | null }[]>(
    `SELECT id, fecha_inicio, fecha_fin, empleado_id FROM citas WHERE id IN (${abiertas.map(f => entero(f.id, 'turno')).join(', ')})`)
  const uidEmp = await mapaUids('empleados', citas.flatMap(x => (x.empleado_id ? [x.empleado_id] : [])))
  let c = await leerConfigReservas()
  for (const f of abiertas) {
    const seg = c.seguimiento[f.reserva_online_id]
    const cita = citas.find(x => x.id === f.id)
    // Sin seguimiento no se sabe cómo la tiene Supabase; cancelada por el cliente: ya no se mueve.
    if (!seg?.s || !cita?.fecha_fin || !cita.empleado_id || seg.i === 'cancelada') continue
    const pro = uidEmp.get(cita.empleado_id)
    if (!pro) continue
    const ahora = firmaMover(cita.fecha_inicio, cita.fecha_fin, pro)
    const previa = seg.m
    // Antes del 49 no se guardaba la duración: si el horario y el profesional coinciden, se toma como base.
    if (!previa && seg.s === firmaLocal(cita.fecha_inicio, pro)) {
      c = await cambiarConfigReservas(k => ({ ...k, seguimiento: { ...k.seguimiento, [f.reserva_online_id]: { ...k.seguimiento[f.reserva_online_id]!, m: ahora } } }))
      continue
    }
    if (previa === ahora || seg.r === ahora) continue
    const proAntes = (previa ?? seg.s).split('|').pop()
    let rechazo = false
    try {
      await mover(f.reserva_online_id, cita.fecha_inicio, cita.fecha_fin, proAntes !== pro ? pro : undefined)
    } catch (e) {
      if (!(e instanceof ErrorReservas)) throw e
      if (e.codigo === 'ocupado') {
        rechazo = true
        const [t] = await db.select<{ titulo: string | null; nombre: string | null }[]>(
          'SELECT c.titulo, cl.nombre FROM citas c LEFT JOIN clientes cl ON cl.id = c.cliente_id WHERE c.id = ?', [f.id])
        toast.warning(`Ese horario ya lo tomó otra reserva online: ${t?.nombre ?? t?.titulo ?? 'el turno'} (${cuandoCorto(cita.fecha_inicio)}) sigue con el horario anterior en su link.`)
      } else if (e.codigo !== 'no_encontrado') throw e
    }
    c = await cambiarConfigReservas(k => {
      const s = k.seguimiento[f.reserva_online_id]
      if (!s) return k
      const nuevo = rechazo ? { ...s, r: ahora } : { ...s, s: firmaLocal(cita.fecha_inicio, pro), m: ahora, f: cita.fecha_inicio.slice(0, 10), r: undefined }
      return { ...k, seguimiento: { ...k.seguimiento, [f.reserva_online_id]: nuevo } }
    })
  }
}

let informando: ReturnType<typeof setTimeout> | null = null
function informarPronto(): void {
  if (informando) return
  informando = setTimeout(() => {
    informando = null
    void (async () => { if ((await leerConfigReservas()).activas && (await esPublicador())) await informarAhora() })()
      .catch(e => useReservasOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) }))
  }, 5_000)
}

// ── La pantalla ──────────────────────────────────────────────────────────────

/** Lo que Supabase tiene del local (crea el local con el nombre del negocio si hace falta). */
export async function cargarLocal(): Promise<LocalReservas> {
  const { negocio } = await valoresDelNegocio()
  const l = await estadoLocal(negocio && negocio !== 'el negocio' ? negocio : undefined)
  await cambiarConfigReservas(c => ({
    ...c, local: l, activas: l.reservas_activas, reglas: { ...c.reglas, ...(l.reservas_config ?? {}) },
  }))
  return l
}

/**
 * Guarda la ficha y las reglas en Supabase (y en esta PC) y, con las reservas activadas, publica todo.
 * Lo que falte de la ficha (nombre, dirección, WhatsApp, horario) sale de Datos del negocio.
 */
export async function guardarReservas(cambio: Partial<Omit<LocalReservas, 'url' | 'reservas_config'>>, reglas: Reglas): Promise<LocalReservas> {
  exigirEditar('configuracion')
  const c = await leerConfigReservas()
  const v = await valoresDelNegocio()
  const { useNegocioStore } = await import('../../store/negocioStore')
  const telefono = useNegocioStore.getState().datos.telefono
  const previo = c.local
  const franja = (await leerConfigAgenda()).franja
  const completar: Partial<LocalReservas> = {}
  if (!previo?.nombre_publico && v.negocio && v.negocio !== 'el negocio') completar.nombre_publico = v.negocio
  if (!previo?.direccion && v.direccion) completar.direccion = v.direccion
  if (!previo?.whatsapp && normalizarTelefono(telefono)) completar.whatsapp = normalizarTelefono(telefono)
  if (!previo?.horario_texto && v.horario) completar.horario_texto = v.horario
  const l = await guardarLocal({ ...completar, ...cambio, reservas_config: { ...reglas, franja_min: franja } })
  await cambiarConfigReservas(k => ({ ...k, local: l, activas: l.reservas_activas, reglas: { ...reglas, franja_min: franja } }))
  if (l.reservas_activas) {
    await publicarAhora(TODO)
    void traerAhora()
  }
  await registrarActividad({ modulo: 'Configuración', accion: 'Guardó las reservas online', detalle: l.slug ? `${SITIO_RESERVAS}/${l.slug}${l.reservas_activas ? '' : ' (desactivadas)'}` : undefined })
  return l
}

/**
 * Guarda solo la ficha del local (dirección, color, WhatsApp), sin tocar las reglas de reservas.
 * La usa el Catálogo online (51): la ficha es una sola para las dos páginas. Lo que falte de la
 * ficha (nombre, dirección, WhatsApp, horario) sale de Datos del negocio, como en Reservas.
 */
export async function guardarFichaLocal(cambio: Partial<Pick<LocalReservas, 'slug' | 'color' | 'whatsapp'>>): Promise<LocalReservas> {
  exigirEditar('configuracion')
  const c = await leerConfigReservas()
  const v = await valoresDelNegocio()
  const { useNegocioStore } = await import('../../store/negocioStore')
  const telefono = useNegocioStore.getState().datos.telefono
  const previo = c.local
  const completar: Partial<LocalReservas> = {}
  if (!previo?.nombre_publico && v.negocio && v.negocio !== 'el negocio') completar.nombre_publico = v.negocio
  if (!previo?.direccion && v.direccion) completar.direccion = v.direccion
  if (!previo?.whatsapp && normalizarTelefono(telefono)) completar.whatsapp = normalizarTelefono(telefono)
  if (!previo?.horario_texto && v.horario) completar.horario_texto = v.horario
  const l = await guardarLocal({ ...completar, ...cambio })
  await cambiarConfigReservas(k => ({ ...k, local: l }))
  return l
}

/** Cambia el logo o la portada del local (la imagen ya subida). */
export async function guardarImagenLocal(campo: 'logo_url' | 'portada_url', url: string | null): Promise<LocalReservas> {
  exigirEditar('configuracion')
  const l = await guardarLocal({ [campo]: url })
  await cambiarConfigReservas(k => ({ ...k, local: l }))
  return l
}

/** Foto, rol público y "Mostrar en la web" de un profesional. */
export async function guardarProfesionalOnline(empleadoId: number, cambio: { fotoUrl?: string | null; rolPublico?: string | null; mostrar?: boolean }): Promise<void> {
  exigirEditar('configuracion')
  const db = await getDb()
  const sets: string[] = [], vals: unknown[] = []
  if (cambio.fotoUrl !== undefined) { sets.push('foto_url = ?'); vals.push(cambio.fotoUrl) }
  if (cambio.rolPublico !== undefined) { sets.push('rol_publico = ?'); vals.push(cambio.rolPublico?.trim().slice(0, 60) || null) }
  if (cambio.mostrar !== undefined) { sets.push('mostrar_online = ?'); vals.push(cambio.mostrar ? 1 : 0) }
  if (!sets.length) return
  await db.execute(`UPDATE empleados SET ${sets.join(', ')}, actualizado_en = ? WHERE id = ?`, [...vals, new Date().toISOString(), empleadoId])
  sincronizarPronto()
  publicarPronto(['profesionales'], 2_000)
}

/** Qué servicios se pueden reservar por internet. */
export async function guardarServiciosOnline(reservables: number[]): Promise<void> {
  exigirEditar('configuracion')
  const db = await getDb()
  const ids = reservables.map(i => entero(i, 'servicio'))
  await db.execute(`UPDATE productos SET reserva_online = CASE WHEN id IN (${ids.length ? ids.join(', ') : 'NULL'}) THEN 1 ELSE 0 END WHERE tipo = 'servicio'`)
  sincronizarPronto()
  publicarPronto(['servicios', 'profesionales'], 2_000)
}

export interface MiembroOnline { id: number; nombre: string; rolPublico: string; fotoUrl: string | null; mostrar: boolean; /** Ids de los servicios que hace (servicio_profesionales). */ servicios: number[] }

/** Los que atienden turnos en este local, con su foto, su rol público y si se muestran. */
export async function listarEquipoOnline(): Promise<MiembroOnline[]> {
  const pros = await listarProfesionales()
  if (!pros.length) return []
  const db = await getDb()
  const extra = await db.select<{ id: number; rol_publico: string | null; foto_url: string | null; mostrar_online: number | null }[]>(
    `SELECT id, rol_publico, foto_url, mostrar_online FROM empleados WHERE id IN (${pros.map(p => entero(p.id, 'empleado')).join(', ')})`)
  return pros.map(p => {
    const e = extra.find(x => x.id === p.id)
    return { id: p.id, nombre: p.nombre, rolPublico: e?.rol_publico ?? '', fotoUrl: e?.foto_url ?? null, mostrar: (e?.mostrar_online ?? 1) !== 0, servicios: p.servicios }
  })
}

/** Guarda el QR del link como PNG (para imprimir o compartir). */
export async function descargarQr(url: string, nombre: string): Promise<boolean> {
  const { matrizQr } = await import('../ticket/escpos')
  const m = matrizQr(url)
  const n = m.length, margen = 4, escala = 16
  const lado = (n + margen * 2) * escala
  const lienzo = document.createElement('canvas')
  lienzo.width = lado; lienzo.height = lado
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo armar el QR.')
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, lado, lado)
  ctx.fillStyle = '#000000'
  m.forEach((fila, y) => fila.forEach((oscuro, x) => { if (oscuro) ctx.fillRect((x + margen) * escala, (y + margen) * escala, escala, escala) }))
  const blob = await new Promise<Blob | null>(res => lienzo.toBlob(res, 'image/png'))
  if (!blob) throw new Error('No se pudo armar el QR.')
  const { save } = await import('@tauri-apps/plugin-dialog')
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  const ruta = await save({ defaultPath: `${nombre}.png`, filters: [{ name: 'Imagen PNG', extensions: ['png'] }] })
  if (!ruta) return false
  await writeFile(ruta, new Uint8Array(await blob.arrayBuffer()))
  return true
}

// ── En marcha ────────────────────────────────────────────────────────────────

/** Al abrir la Agenda: trae las reservas (si toca). */
export const traerAlAbrirAgenda = () => { void traerAhora().catch(() => {}) }

/** Mira en Supabase si el local tiene las reservas activas (multi-local: las pudo activar otra PC). */
async function refrescarEstado(): Promise<void> {
  const c = await leerConfigReservas()
  if (!(await esPublicador())) return
  // Con 1 PC solo se activan desde esta PC: sin activarlas, no se le pregunta nada a Supabase.
  if (!c.activas && !esMultilocal(await leerInfoCajas())) return
  const l = await estadoLocal()
  await cambiarConfigReservas(k => ({ ...k, local: l, activas: l.reservas_activas, reglas: { ...k.reglas, ...(l.reservas_config ?? {}) } }))
}

/**
 * Arranca las reservas online (App, con la licencia activa): al abrir publica todo y trae; cada 60 s
 * trae; cada 5 minutos mira si siguen activas y publica las jornadas y lo ocupado; y a los 10 s de un
 * cambio en la agenda publica lo que cambió. Devuelve con qué pararlas.
 */
export function iniciarReservasOnline(): () => void {
  let vivo = true
  const silencio = (e: unknown) => useReservasOnline.setState({ error: e instanceof Error ? e.message : mensajeError(undefined) })
  void (async () => {
    const c = await leerConfigReservas()
    useReservasOnline.setState({ activas: c.activas, nuevas: c.nuevas, publicadoEn: c.publicadoEn })
    if (!useConfigAgenda.getState().listo) await useConfigAgenda.getState().cargar()
    await refrescarEstado().catch(silencio)
    if (!vivo || !(await leerConfigReservas()).activas) return
    publicarPronto(TODO, 0)
    await traerAhora()
  })().catch(silencio)
  const t1 = setInterval(() => { void traerAhora().catch(silencio) }, 60_000)
  const t2 = setInterval(() => {
    void (async () => { await refrescarEstado(); if ((await leerConfigReservas()).activas) publicarPronto(['jornadas', 'ocupado'], 0) })().catch(silencio)
  }, 5 * 60_000)
  const quitar = alCambiarAgenda(partes => {
    if (!useReservasOnline.getState().activas) return
    publicarPronto(partes, 10_000)
    if (partes.includes('ocupado')) informarPronto()
  })
  return () => { vivo = false; clearInterval(t1); clearInterval(t2); quitar() }
}
