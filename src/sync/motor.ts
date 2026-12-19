import { create } from 'zustand'
import { ESQUEMA, ORDEN_SYNC, TABLAS_SYNC, USUARIOS_MASTER } from './esquema'
import { ejecutar, hayDisparadores, instalarDisparadores, quitarDisparadores, sqlSellar, type BaseSync } from './disparadores'
import { aplicarLote, huellaUsuario, lit, resolverPendientes, serializar, usuariosParaSubir, type FilaRemota, type FilaSync } from './filas'
import { asegurarStockInicial, empezarStockPorMovimientos, productosTocados, rehacerStock, stockPorMovimientos } from './stock'

// Motor de sincronización multi-local (desde 3.7.0).
//  - Ciclo cada 15 s con internet, enseguida después de cobrar una venta o cerrar una caja, y con
//    «Sincronizar ahora». Un ciclo a la vez, en segundo plano: nunca frena la caja (20 s de espera).
//  - Cada ciclo SUBE antes de BAJAR (gana la última escritura que llega al servidor).
//  - Subir: lo anotado en _sync_salida, agrupado por fila (el último estado gana), con las
//    referencias como uid; se borra de la salida solo lo que el servidor confirmó.
//  - Bajar: en una transacción con aplicando = 1, por uid; se repite mientras haya más.
//  - Errores: reintento con espera creciente (15 s a 5 min). Sin internet no hace nada y la salida
//    se acumula.
//  - Primera vez: si el servidor está vacío, esta PC sube todo; si no, se une: con datos propios
//    primero un backup, después se vacían las tablas que viajan y se baja lo compartido.
// Con licencia de 1 PC no corre nada de esto (y no hay disparadores).

export type FaseSync =
  | 'apagado' | 'esperando' | 'sincronizando' | 'ok' | 'sin_conexion' | 'error' | 'sin_local'
  | 'requiere_union' | 'subiendo_inicial' | 'bajando_inicial'

export interface EstadoSyncUI {
  fase: FaseSync
  ultimaSync: string | null
  /** Cambios de esta PC que faltan subir. */
  pendientes: number
  error: string | null
  /** Primera subida o bajada: 0 a 100. */
  progreso: number | null
  /** Sin local: los locales de la licencia, para elegir uno. */
  locales: { id: string; nombre: string; direccion: string | null }[]
  /** 46 · Bajando lo compartido (PC que se suma): filas bajadas y cuántas hay en el servidor (si lo dice). */
  bajadas: number
  totalBajar: number | null
}

export const useSyncStore = create<EstadoSyncUI>(() => ({ fase: 'apagado', ultimaSync: null, pendientes: 0, error: null, progreso: null, locales: [], bajadas: 0, totalBajar: null }))
const set = (p: Partial<EstadoSyncUI>) => useSyncStore.setState(p)

type Respuesta = Record<string, unknown> & { ok?: boolean; error?: string }

/** Lo que el motor necesita de afuera (la app usa los de siempre; las pruebas, los suyos). */
export interface DepsSync {
  db: () => Promise<BaseSync>
  master: () => Promise<BaseSync>
  llamar: (funcion: string, cuerpo: Record<string, unknown>) => Promise<Respuesta>
  /** Backup antes de unirse (con datos propios). false si falló. */
  backup: () => Promise<boolean>
  alDesvincular: () => Promise<void>
  /** El servidor dice que la licencia ya no es multi-local. */
  alCambiarPlan: () => Promise<void>
}

let deps: DepsSync | null = null
export function configurarSync(d: DepsSync) { deps = d }
const D = () => { if (!deps) throw new Error('Sincronización sin configurar'); return deps }

const MAX_FILAS = 500
const MAX_BYTES = 1_800_000
const ESPERAS = [15, 30, 60, 120, 300]
let corriendo: Promise<void> | null = null
let fallos = 0
let otraVez = false

interface Estado {
  cursor: number; inicializado: number; usuarios_hash: string | null; ultima_sync: string | null
  /** Esta caja y su local (3.8.0): 'local' hasta el primer contacto. */
  dispositivo_uid: string; local_id: string; nro_caja: number | null; cajas: string | null; locales: string | null
}
async function leerEstado(db: BaseSync): Promise<Estado> {
  const f = await db.select<Estado[]>('SELECT cursor, inicializado, usuarios_hash, ultima_sync, dispositivo_uid, local_id, nro_caja, cajas, locales FROM _sync_estado WHERE id = 1')
  return f[0] ?? { cursor: 0, inicializado: 0, usuarios_hash: null, ultima_sync: null, dispositivo_uid: 'local', local_id: 'local', nro_caja: null, cajas: null, locales: null }
}

/** Caja de la licencia como la informa el servidor (para mostrar "Caja 2 · Local Norte"). */
export interface CajaLicencia { equipo: string; nro_caja: number | null; local_id: string | null; nombre: string | null }

/** Lo que el servidor dice de esta PC (en cada respuesta): la guarda y, si cambió, sella las filas. */
async function actualizarIdentidad(db: BaseSync, r: Respuesta): Promise<{ cambioLocal: boolean }> {
  const yo = r.yo as { equipo?: unknown; nro_caja?: unknown } | undefined
  const local = typeof r.local_id === 'string' ? r.local_id : null
  if (!yo || typeof yo.equipo !== 'string' || !local) return { cambioLocal: false }
  const e = await leerEstado(db)
  const nro = typeof yo.nro_caja === 'number' ? yo.nro_caja : null
  const cajas = Array.isArray(r.cajas) ? JSON.stringify(r.cajas) : e.cajas
  const locales = Array.isArray(r.todos_los_locales) ? JSON.stringify(r.todos_los_locales) : e.locales
  const s: string[] = []
  const cambioLocal = e.local_id !== local
  if (e.dispositivo_uid !== yo.equipo || cambioLocal) s.push(...sqlSellar(yo.equipo, local))
  if (nro !== e.nro_caja || cajas !== e.cajas || locales !== e.locales) {
    s.push(`UPDATE _sync_estado SET nro_caja = ${lit(nro)}, cajas = ${lit(cajas)}, locales = ${lit(locales)} WHERE id = 1;`)
  }
  if (s.length) await ejecutar(db, ['BEGIN;', ...s, 'COMMIT;'])
  // Cambió de local: la caché de stock pasa a ser la del local nuevo.
  if (s.length && cambioLocal && await stockPorMovimientos(db)) await rehacerStock(db, { todos: true })
  if (s.length && cambioLocal) alCambiarLocal?.()
  return { cambioLocal }
}

/** Lo que se hace después de cada ciclo que terminó bien (38b: publicar la configuración). */
let despues: (() => Promise<void>) | null = null
export function despuesDeCadaCiclo(f: () => Promise<void>) { despues = f }

/** Lo que se hace cuando llega un cambio de lo que comparten los locales (46, lib/compartir). */
let alCambiarCompartir: (() => Promise<void>) | null = null
export function alCambiarLoQueSeComparte(f: () => Promise<void>) { alCambiarCompartir = f }

/** Lo que hay que rehacer cuando esta PC cambia de local (el stock de su local, desde 3.8.0). */
let alCambiarLocal: (() => void) | null = null
export function alCambiarElLocal(f: () => void) { alCambiarLocal = f }

export async function contarPendientes(db: BaseSync): Promise<number> {
  const f = await db.select<{ n: number }[]>('SELECT COUNT(DISTINCT tabla || \':\' || id_local) AS n FROM _sync_salida')
  return f[0]?.n ?? 0
}

class ErrorSync extends Error { constructor(public codigo: string, public datos: Respuesta = {}) { super(codigo) } }

async function llamarSync(cuerpo: Record<string, unknown>): Promise<Respuesta> {
  const r = await D().llamar('sync', cuerpo)
  if (!r.ok) throw new ErrorSync(r.error ?? 'error_interno', r)
  return r
}

// ── Subir ────────────────────────────────────────────────────────────────────

interface Lote { filas: FilaSync[]; ids: number[]; quedan: boolean }

/**
 * Lo próximo para subir: agrupado por fila, padres primero, hasta `lugar` filas o ~1,8 MB. El servidor
 * rechaza el pedido entero si pasa de 500 filas: los usuarios que van en el mismo pedido ocupan lugar.
 */
async function loteDeSalida(db: BaseSync, lugar = MAX_FILAS): Promise<Lote> {
  const anotados = await db.select<{ id: number; tabla: string; id_local: number; uid: string | null; op: string }[]>(
    'SELECT id, tabla, id_local, uid, op FROM _sync_salida ORDER BY id LIMIT 3000')
  const grupos = new Map<string, { tabla: string; id_local: number; ids: number[]; ultimo: string; borrados: Set<string>; primero: number }>()
  for (const a of anotados) {
    const k = `${a.tabla}:${a.id_local}`
    const g = grupos.get(k) ?? { tabla: a.tabla, id_local: a.id_local, ids: [], ultimo: a.op, borrados: new Set<string>(), primero: a.id }
    g.ids.push(a.id); g.ultimo = a.op
    if (a.op === 'borrar' && a.uid) g.borrados.add(a.uid)
    grupos.set(k, g)
  }
  const orden = [...grupos.values()].sort((x, y) => ORDEN_SYNC.indexOf(x.tabla) - ORDEN_SYNC.indexOf(y.tabla) || x.primero - y.primero)
  const filas: FilaSync[] = []
  const ids: number[] = []
  let bytes = 0
  let tomados = 0
  for (const g of orden) {
    // Una fila borrada y vuelta a crear ocupa más de un lugar: se corta antes de pasarse.
    if (filas.length + g.borrados.size + (g.ultimo === 'guardar' ? 1 : 0) > lugar || bytes >= MAX_BYTES) break
    tomados++
    const actual = g.ultimo === 'guardar' ? await serializar(db, g.tabla, g.id_local) : null
    for (const u of g.borrados) if (u !== actual?.uid) filas.push({ tabla: g.tabla, uid: u, datos: {}, borrado: true, con_local: ESQUEMA[g.tabla]?.alcance === 'dispositivo' })
    if (actual) { filas.push(actual); bytes += JSON.stringify(actual.datos).length }
    ids.push(...g.ids)
  }
  return { filas, ids, quedan: tomados < orden.length || anotados.length === 3000 }
}

async function borrarConfirmados(db: BaseSync, ids: number[]) {
  for (let i = 0; i < ids.length; i += 500) await db.execute(`DELETE FROM _sync_salida WHERE id IN (${ids.slice(i, i + 500).join(', ')})`)
}

/** Usuarios de la base maestra que cambiaron desde la última subida (y los que ya no están). */
async function usuariosCambiados(db: BaseSync, estado: Estado): Promise<{ filas: FilaSync[]; mapa: Record<string, string> }> {
  const actuales = await usuariosParaSubir(await D().master())
  let previo: Record<string, string> = {}
  try { previo = estado.usuarios_hash ? JSON.parse(estado.usuarios_hash) : {} } catch { previo = {} }
  const mapa: Record<string, string> = {}
  const filas: FilaSync[] = []
  for (const f of actuales) {
    const h = huellaUsuario(f)
    mapa[f.uid] = h
    if (previo[f.uid] !== h) filas.push(f)
  }
  for (const uid of Object.keys(previo)) if (!mapa[uid]) filas.push({ tabla: USUARIOS_MASTER.tabla, uid, datos: {}, borrado: true })
  void db
  return { filas, mapa }
}

async function guardarHuellaUsuarios(db: BaseSync, mapa: Record<string, string>) {
  await db.execute('UPDATE _sync_estado SET usuarios_hash = ? WHERE id = 1', [JSON.stringify(mapa)])
}

// ── Primera vez ──────────────────────────────────────────────────────────────

/** ¿Esta PC tiene datos de negocio propios? (para avisar y hacer el backup antes de unirse) */
export async function tieneDatosPropios(db: BaseSync): Promise<boolean> {
  for (const [t, cond] of [['productos', "tipo <> 'libre'"], ['clientes', '1'], ['proveedores', '1'], ['ventas_pos', '1'], ['ordenes_trabajo', '1'], ['presupuestos', '1'], ['cobros_caja', '1']] as const) {
    const f = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${t} WHERE ${cond}`)
    if ((f[0]?.n ?? 0) > 0) return true
  }
  return false
}

/** Anota todas las filas para subir (primera PC de la licencia). */
async function encolarTodo(db: BaseSync): Promise<number> {
  const s = ['BEGIN;']
  for (const t of ORDEN_SYNC) {
    const f = ESQUEMA[t].filtro
    s.push(`INSERT INTO _sync_salida (tabla, id_local, op) SELECT '${t}', rowid, 'guardar' FROM ${t}${f ? ` WHERE ${f('')}` : ''};`)
  }
  s.push('UPDATE _sync_estado SET inicializado = 1, cursor = 0 WHERE id = 1;', 'COMMIT;')
  await ejecutar(db, s)
  return contarPendientes(db)
}

/**
 * Vacía las tablas que viajan (sin eco) para bajar las compartidas. Las de local_solo quedan, salvo
 * las que apuntan a filas por id (ventas en espera, cambios pendientes de una devolución, adjuntos,
 * importaciones): esas filas dejan de existir y quedan en el backup (3.8.0).
 */
async function vaciarTablasSync(db: BaseSync) {
  const s = ['BEGIN;', 'UPDATE _sync_estado SET aplicando = 1 WHERE id = 1;',
    'DELETE FROM cambios_pendientes;', 'DELETE FROM ventas_en_espera;', 'DELETE FROM adjuntos;',
    'DELETE FROM importaciones_items;', 'DELETE FROM importaciones;']
  for (const t of [...ORDEN_SYNC].reverse()) {
    const f = ESQUEMA[t].filtro
    s.push(`DELETE FROM ${t}${f ? ` WHERE ${f('')}` : ''};`)
  }
  s.push('DELETE FROM _sync_salida;', 'DELETE FROM _sync_pendientes_fk;',
    "UPDATE _sync_estado SET aplicando = 0, cursor = 0, inicializado = 2, usuarios_hash = NULL WHERE id = 1;", 'COMMIT;')
  await ejecutar(db, s)
}

let unionConfirmada = false
/** La persona aceptó «Esta PC tiene datos propios…»: en el próximo ciclo se une. */
export function confirmarUnion() { unionConfirmada = true; sincronizarPronto() }

async function inicializar(db: BaseSync, estado: Estado): Promise<boolean> {
  if (estado.inicializado === 2) return true // estaba bajando lo compartido: sigue
  const r = await llamarSync({ solo_estado: true, cursor: 0 })
  await actualizarIdentidad(db, r)
  if (!r.hay_datos) {
    // Primera PC de la licencia: sube todo.
    await instalarDisparadores(db)
    const total = await encolarTodo(db)
    set({ fase: 'subiendo_inicial', progreso: 0, pendientes: total })
    totalInicial = Math.max(1, total)
    return true
  }
  const propios = await tieneDatosPropios(db)
  if (propios && !unionConfirmada) { set({ fase: 'requiere_union' }); return false }
  if (propios) {
    set({ fase: 'bajando_inicial', progreso: 0 })
    if (!(await D().backup())) throw new ErrorSync('backup', { mensaje: 'No se pudo hacer el backup antes de unirse. No se cambió nada.' })
  }
  await quitarDisparadores(db)
  await vaciarTablasSync(db)
  set({ fase: 'bajando_inicial', progreso: 0, bajadas: 0, totalBajar: null })
  return true
}

/**
 * 39d: hasta el 39c los turnos de otro local no se aplicaban (y el cursor ya pasó). Una vez, después
 * de actualizar, se vuelven a bajar desde el principio SOLO esas tablas (lo demás no se toca).
 */
export const TABLAS_TURNOS = ['citas', 'cita_servicios', 'agenda_bloqueos', 'lista_espera', 'senas_turno']
async function rebajarTurnos(db: BaseSync): Promise<void> {
  const [f] = await db.select<{ rebajar: string | null }[]>('SELECT rebajar FROM _sync_estado WHERE id = 1')
  if (f?.rebajar !== 'turnos') return
  let cursor = 0
  for (let vuelta = 0; vuelta < 400; vuelta++) {
    const r = await llamarSync({ subir: [], cursor })
    const filas = ((r.filas as FilaRemota[]) ?? []).filter(x => TABLAS_TURNOS.includes(x.tabla))
    if (filas.length) {
      const res = await aplicarLote(db, null, filas, null)
      if (res.errores.length) console.error('sync: turnos con error al volver a bajarlos', res.errores)
    }
    const nuevo = Number(r.cursor_nuevo) || cursor
    if (!r.hay_mas || nuevo === cursor) break
    cursor = nuevo
  }
  await db.execute('UPDATE _sync_estado SET rebajar = NULL WHERE id = 1')
}

let totalInicial = 0
/** Los disparadores ya se reinstalaron en esta sesión (con las tablas y columnas de esta versión). */
let disparadoresAlDia = false

// ── El ciclo ─────────────────────────────────────────────────────────────────

async function unCiclo(): Promise<void> {
  const db = await D().db()
  let estado = await leerEstado(db)
  if (estado.inicializado !== 1) {
    if (!(await inicializar(db, estado))) return
    estado = await leerEstado(db)
  }
  // Una vez por sesión se reinstalan: después de actualizar Velora puede haber tablas o columnas
  // nuevas (39: avisos_whatsapp, acepta_avisos…) que los disparadores viejos no anotan.
  if (estado.inicializado === 1 && (!disparadoresAlDia || (await hayDisparadores(db)) === 0)) {
    await instalarDisparadores(db)
    disparadoresAlDia = true
  }

  const bajandoTodo = estado.inicializado === 2
  let usuarios = bajandoTodo ? null : await usuariosCambiados(db, estado)
  for (let vuelta = 0; vuelta < 400; vuelta++) {
    const deUsuarios = usuarios?.filas ?? []
    const lote: Lote = bajandoTodo ? { filas: [], ids: [], quedan: false } : await loteDeSalida(db, MAX_FILAS - deUsuarios.length)
    const subir = [...deUsuarios, ...lote.filas]
    const r = await llamarSync({ subir, cursor: estado.cursor, incluir_propios: bajandoTodo })
    await borrarConfirmados(db, lote.ids)
    await actualizarIdentidad(db, r)
    if (usuarios) { await guardarHuellaUsuarios(db, usuarios.mapa); usuarios = null }
    const filas = (r.filas as FilaRemota[]) ?? []
    const nuevo = Number(r.cursor_nuevo) || estado.cursor
    const res = await aplicarLote(db, await D().master(), filas, nuevo)
    if (res.errores.length) console.error('sync: filas con error', res.errores)
    // Stock por local (3.8.0): lo que vendió o recibió otra caja de este local cambia el stock de acá.
    const tocados = productosTocados(filas)
    if (tocados.length && await stockPorMovimientos(db)) await rehacerStock(db, { uids: tocados })
    // 46: cambió lo que comparte algún local (desde otra PC): se recarga y se rehace el stock de acá.
    if (filas.some(f => f.tabla === 'locales_compartir') && alCambiarCompartir) await alCambiarCompartir().catch(e => console.error('sync: compartir', e))
    if (filas.some(f => f.tabla === USUARIOS_MASTER.tabla)) {
      // Lo que llegó a la base maestra no tiene que volver a subir.
      const ahora = await usuariosCambiados(db, await leerEstado(db))
      await guardarHuellaUsuarios(db, ahora.mapa)
    }
    estado = await leerEstado(db)
    const pend = await contarPendientes(db)
    if (useSyncStore.getState().fase === 'subiendo_inicial') set({ progreso: Math.round(100 * (1 - pend / totalInicial)), pendientes: pend })
    else if (bajandoTodo) {
      // 46: el avance real ("1.240 de 1.580") si el servidor dice cuántas filas tiene la licencia.
      const total = typeof r.total_filas === 'number' && r.total_filas > 0 ? r.total_filas : null
      const bajadas = useSyncStore.getState().bajadas + filas.length
      const pct = total ? Math.min(99, Math.round(100 * bajadas / total)) : Math.min(95, (useSyncStore.getState().progreso ?? 0) + 5)
      set({ bajadas, totalBajar: total, progreso: r.hay_mas ? pct : 100 })
    }
    else set({ pendientes: pend })
    if (!lote.quedan && !r.hay_mas) break
  }
  if (!bajandoTodo) await rebajarTurnos(db)
  await resolverPendientes(db, await D().master())
  if (bajandoTodo) {
    // Terminó de bajar lo compartido: desde ahora anota sus cambios.
    await db.execute('UPDATE _sync_estado SET inicializado = 1 WHERE id = 1')
    // Se sumó (lo suyo se vació): su stock sale de los movimientos de su local, sin respaldar nada.
    await empezarStockPorMovimientos(db)
    await db.execute('UPDATE _sync_estado SET rebajar = NULL WHERE id = 1') // ya bajó todo
    await instalarDisparadores(db)
    const m = await usuariosCambiados(db, await leerEstado(db))
    await guardarHuellaUsuarios(db, {}) // sus usuarios propios suben en el próximo ciclo
    void m
  }
  // Primera caja de su local: respalda con un "Stock inicial" lo que ya tenía (una vez; sube en el
  // próximo ciclo). Si otra caja del local ya lo hizo, arranca de los movimientos.
  if (!bajandoTodo && (await asegurarStockInicial(db)) > 0) sincronizarPronto()
  const final = await leerEstado(db)
  set({ fase: 'ok', progreso: null, error: null, ultimaSync: final.ultima_sync ?? new Date().toISOString(), pendientes: await contarPendientes(db) })
}

/** Un ciclo (si ya hay uno corriendo, espera ese y hace otro después). Nunca lanza. */
export function sincronizar(): Promise<void> {
  if (corriendo) { otraVez = true; return corriendo }
  if (useSyncStore.getState().fase === 'apagado') set({ fase: 'esperando' })
  const fase = useSyncStore.getState().fase
  if (fase !== 'subiendo_inicial' && fase !== 'bajando_inicial' && fase !== 'requiere_union') set({ fase: 'sincronizando' })
  corriendo = (async () => {
    try {
      await unCiclo()
      fallos = 0
      // Después de un ciclo bien (38b: subir la foto de la configuración si cambió). Nunca frena.
      if (useSyncStore.getState().fase === 'ok' && despues) await despues().catch(e => console.error('sync: después del ciclo', e))
    } catch (e) {
      const codigo = e instanceof ErrorSync ? e.codigo : 'error_interno'
      if (codigo === 'sin_conexion') set({ fase: 'sin_conexion', error: null })
      else if (codigo === 'desvinculado') { detener(); await D().alDesvincular() }
      else if (codigo === 'no_multilocal') { detener(); await quitarDisparadores(await D().db()).catch(() => {}); await D().alCambiarPlan() }
      else if (codigo === 'sin_local') set({ fase: 'sin_local', locales: e instanceof ErrorSync && Array.isArray(e.datos.locales) ? e.datos.locales as EstadoSyncUI['locales'] : [] })
      else {
        fallos++
        const detalle = e instanceof ErrorSync ? String(e.datos.mensaje ?? codigo) : e instanceof Error ? e.message : String(e)
        console.error('sync', e)
        set({ fase: 'error', error: detalle })
        try { await (await D().db()).execute('UPDATE _sync_estado SET ultimo_error = ? WHERE id = 1', [detalle.slice(0, 500)]) } catch { /* sin base */ }
      }
      try { set({ pendientes: await contarPendientes(await D().db()) }) } catch { /* sin base */ }
    } finally {
      corriendo = null
      if (otraVez) { otraVez = false; void sincronizar() }
    }
  })()
  return corriendo
}

// ── Temporizador ─────────────────────────────────────────────────────────────

let temporizador: ReturnType<typeof setTimeout> | null = null
let activo = false

function programar() {
  if (!activo) return
  if (temporizador) clearTimeout(temporizador)
  const espera = (fallos ? ESPERAS[Math.min(fallos, ESPERAS.length - 1)] : ESPERAS[0]) * 1000
  temporizador = setTimeout(async () => {
    const fase = useSyncStore.getState().fase
    if (fase !== 'requiere_union' && fase !== 'sin_local' && (typeof navigator === 'undefined' || navigator.onLine !== false)) await sincronizar()
    else if (typeof navigator !== 'undefined' && navigator.onLine === false) set({ fase: 'sin_conexion' })
    programar()
  }, espera)
}

/** Arranca el ciclo (licencia multi-local). */
export function iniciarSync() {
  if (activo) return
  activo = true
  void sincronizar().then(programar)
}

/** Para el ciclo (1 PC, desvinculada o al cerrar sesión de la licencia). */
export function detener() {
  activo = false
  if (temporizador) clearTimeout(temporizador)
  temporizador = null
  set({ fase: 'apagado', progreso: null })
}

/** Ya eligió el local (sin local): vuelve a intentar. */
export function reintentarSync() { if (activo) { set({ fase: 'esperando' }); void sincronizar() } }

/** Después de cobrar una venta o cerrar una caja: sincroniza ya (si está activo). */
export function sincronizarPronto() {
  if (!activo) return
  void sincronizar()
}

/** Para las pruebas: ¿hay tablas sin uid? (después de instalar) */
export async function filasSinUid(db: BaseSync): Promise<number> {
  let n = 0
  for (const t of TABLAS_SYNC) n += (await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${t} WHERE uid IS NULL`))[0]?.n ?? 0
  return n
}

export { lit }
