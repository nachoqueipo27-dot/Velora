import { create } from 'zustand'
import { getDb } from '../db'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { alcanceEfectivo, esMultilocal, useAlcanceStore, type Pantalla } from './alcance'
import { leerInfoCajas, type InfoCajas } from './miCaja'
import { rehacerStock, stockPorMovimientos } from '../sync/stock'

// Qué comparte cada local con los demás (46, docs/MAPA-COMPARTIR.md).
//  - Cada dispositivo tiene siempre lo suyo: su caja, su cierre y sus ventas del día.
//  - Las cajas de un mismo local comparten todo: lo que se elige es por local.
//  - Todo sigue viajando a todas las PCs; cada consulta filtra por local (como los turnos, 39d). Al
//    cambiar lo que se comparte no se copia ni se borra nada: ir y volver no duplica ni pierde.
//  - locales_compartir guarda solo lo que el dueño eligió; sin fila vale el valor por defecto del
//    módulo, que es como funcionaba antes de la 46 (nada cambia para quien no toca nada).
//  - Productos, proveedores y empleados quedan siempre compartidos (ver el mapa: choques 1 a 4).
//  - El dueño con "Todos los locales" ve todo. Con 1 PC no se filtra nada.

export type Modulo = 'productos' | 'stock' | 'clientes' | 'turnos' | 'presupuestos' | 'ot' | 'tareas' | 'proveedores' | 'empleados'

export interface DefModulo {
  id: Modulo
  titulo: string
  /** La línea de ayuda debajo del interruptor. */
  descripcion: string
  /** Para el resumen "Comparte: …" (en minúscula, plural). */
  corto: string
  /** Cómo funcionaba antes de la 46 (sin fila en locales_compartir). */
  porDefecto: boolean
  /** Si es null se puede separar; si no, por qué queda siempre compartido. */
  siempre: string | null
}

export const MODULOS: DefModulo[] = [
  { id: 'productos', titulo: 'Productos y precios', descripcion: 'El mismo catálogo, códigos y precios.', corto: 'productos y precios', porDefecto: true,
    siempre: 'Siempre compartido: un mismo código de barras no puede ser dos productos distintos.' },
  { id: 'stock', titulo: 'Inventario y stock', descripcion: 'Un solo stock para todos. Apagado, cada uno cuenta el suyo.', corto: 'stock', porDefecto: false, siempre: null },
  { id: 'clientes', titulo: 'Clientes y fidelidad', descripcion: 'Las mismas fichas, visitas y premios.', corto: 'clientes', porDefecto: true, siempre: null },
  { id: 'turnos', titulo: 'Turnos y agenda', descripcion: 'Una agenda con los mismos profesionales.', corto: 'turnos', porDefecto: false, siempre: null },
  { id: 'presupuestos', titulo: 'Presupuestos', descripcion: 'Ver y seguir presupuestos de cualquier local.', corto: 'presupuestos', porDefecto: true, siempre: null },
  { id: 'ot', titulo: 'Órdenes de trabajo', descripcion: 'Las OTs se pueden abrir y cerrar desde cualquiera.', corto: 'OTs', porDefecto: true, siempre: null },
  { id: 'tareas', titulo: 'Tareas', descripcion: 'Una sola lista de tareas del equipo.', corto: 'tareas', porDefecto: false, siempre: null },
  { id: 'proveedores', titulo: 'Proveedores y recepción', descripcion: 'Los mismos proveedores, pedidos y recepciones.', corto: 'proveedores', porDefecto: true,
    siempre: 'Siempre compartido: los pedidos salen del catálogo, que es de todos.' },
  { id: 'empleados', titulo: 'Empleados y usuarios', descripcion: 'El mismo equipo puede entrar con su PIN.', corto: 'empleados', porDefecto: true,
    siempre: 'Siempre compartido: el DNI y el PIN valen en todas las PCs de la licencia.' },
]

const DEF = new Map(MODULOS.map(m => [m.id, m]))
export const esSeparable = (m: Modulo) => DEF.get(m)?.siempre === null
export type Valores = Record<Modulo, boolean>

/** Accesos rápidos del paso 2 (VincularDispositivo.dc.html). Lo que no se separa queda prendido. */
export const PRESETS: { id: string; titulo: string; valores: (m: Modulo) => boolean }[] = [
  { id: 'todo', titulo: 'Compartir todo', valores: () => true },
  { id: 'productos', titulo: 'Solo productos y precios', valores: m => m === 'productos' },
  { id: 'independiente', titulo: 'Local independiente', valores: () => false },
]
export const aplicarPreset = (p: (m: Modulo) => boolean): Valores =>
  Object.fromEntries(MODULOS.map(m => [m.id, m.siempre !== null ? true : p(m.id)])) as Valores

// ── Lo guardado ──────────────────────────────────────────────────────────────

type Filas = Record<string, Partial<Valores>>

interface EstadoCompartir {
  filas: Filas
  cargado: boolean
  cargar: () => Promise<Filas>
}

export const useCompartirStore = create<EstadoCompartir>(set => ({
  filas: {},
  cargado: false,
  cargar: async () => {
    const db = await getDb()
    const r = await db.select<{ local_ref: string; modulo: string; compartido: number }[]>('SELECT local_ref, modulo, compartido FROM locales_compartir')
    const filas: Filas = {}
    for (const f of r) if (DEF.has(f.modulo as Modulo)) (filas[f.local_ref] ??= {})[f.modulo as Modulo] = f.compartido === 1
    set({ filas, cargado: true })
    return filas
  },
}))

const filasActuales = () => useCompartirStore.getState().filas
async function asegurar(): Promise<Filas> {
  const s = useCompartirStore.getState()
  return s.cargado ? s.filas : s.cargar()
}

/** ¿El local comparte el módulo? (lo que no se separa, siempre). */
export function comparte(local: string, m: Modulo, filas: Filas = filasActuales()): boolean {
  const d = DEF.get(m)
  if (!d || d.siempre !== null) return true
  return filas[local]?.[m] ?? d.porDefecto
}

export function valoresDe(local: string, filas: Filas = filasActuales()): Valores {
  return Object.fromEntries(MODULOS.map(m => [m.id, comparte(local, m.id, filas)])) as Valores
}

/** Los locales (de la lista) que comparten el módulo. */
export const localesQueComparten = (m: Modulo, locales: string[], filas: Filas = filasActuales()) => locales.filter(l => comparte(l, m, filas))

const ID = /^[0-9a-z-]{1,80}$/i
const lit = (s: string) => { if (!ID.test(s)) throw new Error('Local inválido.'); return `'${s}'` }
const lista = (xs: string[]) => xs.map(lit).join(', ')
const idsDe = (info: InfoCajas | null) => (info?.locales ?? []).map(l => l.id)

/**
 * Condición SQL de las filas con local_origen (OT, presupuestos, turnos, tareas) que ve un local:
 * las de los locales que comparten el módulo con él (o solo las suyas) y las sin local (de 1 PC o
 * de antes, se ven en todos). `local` null: todos los locales.
 */
export function sqlDocumentosDelLocal(m: Modulo, local: string | null, alias: string, locales: string[] = idsDe(useAlcanceStore.getState().info), filas: Filas = filasActuales()): string {
  if (!local) return '1'
  const c = `${alias}.local_origen`
  if (!comparte(local, m, filas)) return `(${c} IS NULL OR ${c} = ${lit(local)})`
  const grupo = [...new Set([local, ...localesQueComparten(m, locales, filas)])]
  return `(${c} IS NULL OR ${c} IN (${lista(grupo)}))`
}

/**
 * Condición SQL de los clientes que ve un local (alias de clientes). NULL = del grupo que comparte.
 * Separado: los suyos y los que ya atendió (ventas, turnos, OT o presupuestos en ese local), con su
 * historia, su saldo y sus deudas: no se copian.
 */
export function sqlClientesDelLocal(local: string | null, alias: string, locales: string[] = idsDe(useAlcanceStore.getState().info), filas: Filas = filasActuales()): string {
  if (!local) return '1'
  const c = `${alias}.local_origen`, L = lit(local)
  if (comparte(local, 'clientes', filas)) {
    const grupo = [...new Set([local, ...localesQueComparten('clientes', locales, filas)])]
    return `(${c} IS NULL OR ${c} IN (${lista(grupo)}))`
  }
  return `(${c} = ${L} OR ${sqlAtendidoEn(alias, L)})`
}

/** El cliente tiene ventas, turnos, OT o presupuestos en el local (SQL ya validado). */
const sqlAtendidoEn = (alias: string, L: string) => `(EXISTS (SELECT 1 FROM ventas_pos v_ WHERE v_.cliente_id = ${alias}.id AND v_.local_id = ${L})
    OR EXISTS (SELECT 1 FROM citas c_ WHERE c_.cliente_id = ${alias}.id AND c_.local_origen = ${L})
    OR EXISTS (SELECT 1 FROM ordenes_trabajo o_ WHERE o_.cliente_id = ${alias}.id AND o_.local_origen = ${L})
    OR EXISTS (SELECT 1 FROM presupuestos p_ WHERE p_.cliente_id = ${alias}.id AND p_.local_origen = ${L}))`

/** El local que se mira: el de la pantalla (si el dueño eligió "Todos", null) o el de esta PC. */
async function localQueMira(p?: Pantalla): Promise<string | null> {
  const s = useAlcanceStore.getState().info ? useAlcanceStore.getState() : (await useAlcanceStore.getState().cargar(), useAlcanceStore.getState())
  if (!esMultilocal(s.info)) return null
  if (p) { const a = alcanceEfectivo(p, s); return a.tipo === 'todos' ? null : a.localId }
  // Sin selector en la pantalla: el dueño ve todo; los demás, lo de su local.
  return useAuthGlobalStore.getState().usuario?.esAdminGeneral ? null : s.info!.localId
}

/**
 * La condición SQL del módulo para una consulta (alias de la tabla): lo que ve el local que se mira.
 * `pantalla`: la del selector de alcance (Clientes, Agenda…); sin pantalla, el dueño ve todo y los
 * demás lo de su local. Con 1 PC, '1'. El stock no se filtra por filas: ver stockEnAlcance.
 */
export async function filtroModulo(m: Exclude<Modulo, 'stock'>, alias: string, pantalla?: Pantalla): Promise<string> {
  if (!esSeparable(m)) return '1'
  const local = await localQueMira(pantalla)
  if (!local) return '1'
  const filas = await asegurar()
  const locales = idsDe(useAlcanceStore.getState().info)
  return m === 'clientes' ? sqlClientesDelLocal(local, alias, locales, filas) : sqlDocumentosDelLocal(m, local, alias, locales, filas)
}

/** Para consultas que ya saben qué local miran (la Agenda, las tareas): con lo guardado cargado. */
export async function sqlDelLocal(m: Exclude<Modulo, 'stock'>, local: string | null, alias: string): Promise<string> {
  if (!local || !esSeparable(m)) return '1'
  const filas = await asegurar()
  const locales = idsDe(useAlcanceStore.getState().info)
  return m === 'clientes' ? sqlClientesDelLocal(local, alias, locales, filas) : sqlDocumentosDelLocal(m, local, alias, locales, filas)
}

/** Los locales cuyo stock se suma para el local (él y los que comparten stock con él). */
export function localesDelStock(local: string, locales: string[] = idsDe(useAlcanceStore.getState().info), filas: Filas = filasActuales()): string[] {
  if (!comparte(local, 'stock', filas)) return [local]
  return [...new Set([local, ...localesQueComparten('stock', locales, filas)])]
}

/** ¿Algún local tiene el módulo separado? (para mostrar el selector de alcance en Inventario y Clientes). */
export function haySeparados(m: Modulo, info: InfoCajas | null = useAlcanceStore.getState().info, filas: Filas = filasActuales()): boolean {
  const ids = idsDe(info)
  return ids.length > 1 && ids.some(l => !comparte(l, m, filas))
}

// ── Textos ───────────────────────────────────────────────────────────────────

const unir = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "Productos y precios, clientes, presupuestos, OTs y tareas. Stock y turnos separados." */
export function textoComparte(v: Valores): string {
  const si = MODULOS.filter(m => v[m.id]).map(m => m.corto)
  const no = MODULOS.filter(m => !v[m.id]).map(m => m.corto)
  if (!no.length) return 'Todo con los demás locales.'
  if (!si.length) return 'Nada: es un local independiente.'
  return `${mayuscula(unir(si))}. ${mayuscula(unir(no))} separado${no.length === 1 && !/s$/.test(no[0]) ? '' : 's'}.`
}

/** Para el paso 3 ("Comparte: productos y precios, clientes y fidelidad…"). */
export const resumenCorto = (v: Valores): string => unir(MODULOS.filter(m => v[m.id]).map(m => m.titulo.toLowerCase()))

// ── Cambiar lo que comparte un local ─────────────────────────────────────────

const n = async (sql: string, params: unknown[] = []) => (await (await getDb()).select<{ n: number }[]>(sql, params))[0]?.n ?? 0
const miles = (x: number) => x.toLocaleString('es-AR')

/**
 * Lo que va a pasar antes de aplicar ("Antes de aplicar se muestra un resumen"): una línea por
 * módulo que cambia. No cambia nada.
 */
export async function resumenDelCambio(local: string, nuevos: Valores, info?: InfoCajas): Promise<string[]> {
  const inf = info ?? await leerInfoCajas()
  const filas = await asegurar()
  const locales = idsDe(inf)
  const nombre = inf.locales.find(l => l.id === local)?.nombre ?? 'Este local'
  const otros = (grupo: string[]) => grupo.filter(l => l !== local)
  const nombres = (ids: string[]) => unir(ids.map(id => inf.locales.find(l => l.id === id)?.nombre ?? 'otro local'))
  const L = lit(local)
  const lineas: string[] = []
  // Cómo queda el grupo de cada módulo con el cambio.
  const despues: Filas = { ...filas, [local]: { ...(filas[local] ?? {}), ...nuevos } }
  for (const m of MODULOS) {
    if (m.siempre !== null) continue
    const antes = comparte(local, m.id, filas), ahora = nuevos[m.id]
    if (antes === ahora) continue
    const grupo = otros(localesQueComparten(m.id, locales, despues))
    if (m.id === 'stock') {
      lineas.push(ahora
        ? (grupo.length ? `Stock: ${nombre} va a sumar su stock con ${nombres(grupo)} (un solo stock). No se mueve ninguna unidad.` : `Stock: ${nombre} va a compartir el stock con los locales que también lo compartan. Por ahora sigue contando el suyo.`)
        : `Stock: ${nombre} vuelve a contar solo su stock (lo que vendió y recibió ahí). No se mueve ninguna unidad.`)
      continue
    }
    if (m.id === 'clientes') {
      const total = await n('SELECT COUNT(*) AS n FROM clientes')
      if (!ahora) {
        const ve = await n(`SELECT COUNT(*) AS n FROM clientes c WHERE ${sqlClientesDelLocal(local, 'c', locales, despues)}`)
        lineas.push(`Clientes: ${nombre} sigue viendo ${miles(ve)} (los suyos y los que ya atendió, con su historia y su saldo) y deja de ver ${miles(Math.max(0, total - ve))} de los otros locales. No se copia ni se borra ninguno; los clientes nuevos de ${nombre} van a ser solo suyos.`)
      } else {
        const propios = await n(`SELECT COUNT(*) AS n FROM clientes WHERE local_origen = ${L}`)
        const repetidos = await n(`SELECT COUNT(*) AS n FROM clientes a WHERE a.local_origen = ${L} AND EXISTS (SELECT 1 FROM clientes b WHERE b.id <> a.id AND (b.local_origen IS NULL OR b.local_origen <> ${L})
            AND ((TRIM(COALESCE(a.documento, '')) <> '' AND REPLACE(REPLACE(a.documento, '.', ''), '-', '') = REPLACE(REPLACE(b.documento, '.', ''), '-', ''))
              OR (TRIM(COALESCE(a.telefono, '')) <> '' AND a.telefono = b.telefono)))`)
        lineas.push(`Clientes: ${nombre} vuelve a ver los de ${grupo.length ? nombres(grupo) : 'los locales que comparten'}${propios ? ` y sus ${miles(propios)} clientes propios pasan a verse ahí` : ''}. No se duplica ninguno.${repetidos ? ` Hay ${miles(repetidos)} con el mismo documento o teléfono que otro: revisalos en Clientes.` : ''}`)
      }
      continue
    }
    const tabla = m.id === 'ot' ? 'ordenes_trabajo' : m.id === 'turnos' ? 'citas' : m.id
    const cosa = m.id === 'ot' ? 'OTs' : m.id === 'turnos' ? 'turnos' : m.id
    const ajenos = (gr: string[]) => (gr.length ? n(`SELECT COUNT(*) AS n FROM ${tabla} WHERE local_origen IN (${lista(gr)})`) : Promise.resolve(0))
    if (ahora) {
      const ve = await ajenos(grupo)
      lineas.push(`${m.titulo}: ${nombre} va a ver ${grupo.length ? `también ${miles(ve)} ${cosa} de ${nombres(grupo)}` : `los ${cosa} de los locales que también lo compartan`}, y los demás los suyos. No se copia nada.`)
    } else {
      const antesGrupo = otros(localesQueComparten(m.id, locales, filas))
      const deja = await ajenos(antesGrupo)
      const propios = await n(`SELECT COUNT(*) AS n FROM ${tabla} WHERE local_origen = ${L}`)
      lineas.push(`${m.titulo}: ${nombre} se queda con sus ${miles(propios)} ${cosa}${deja ? ` y deja de ver ${miles(deja)} de ${nombres(antesGrupo)}` : ''}. No se borra nada.`)
    }
  }
  return lineas
}

/** Guarda lo que comparte un local (todas las filas, en una transacción) y rehace lo que depende. */
export async function guardarCompartir(local: string, valores: Valores, ahora = new Date().toISOString()): Promise<void> {
  lit(local)
  const db = await getDb()
  const antes = await asegurar()
  const stockCambia = comparte(local, 'stock', antes) !== valores.stock
  const s = ['BEGIN;']
  for (const m of MODULOS) {
    if (m.siempre !== null) continue
    s.push(`INSERT INTO locales_compartir (local_ref, modulo, compartido, actualizado_en) VALUES (${lit(local)}, '${m.id}', ${valores[m.id] ? 1 : 0}, '${ahora.replace(/'/g, '')}')
      ON CONFLICT(local_ref, modulo) DO UPDATE SET compartido = excluded.compartido, actualizado_en = excluded.actualizado_en
      WHERE locales_compartir.compartido IS NOT excluded.compartido;`)
  }
  s.push('COMMIT;')
  try { await db.execute(s.join('\n')) } catch (e) { try { await db.execute('ROLLBACK') } catch { /* nada */ } throw e }
  await useCompartirStore.getState().cargar()
  if (stockCambia && await stockPorMovimientos(db)) await rehacerStock(db, { todos: true })
}

/** Llegó un cambio de otra PC (la sincronización): se recarga y se rehace el stock de esta PC. */
export async function alCambiarCompartir(): Promise<void> {
  const db = await getDb()
  await useCompartirStore.getState().cargar()
  if (await stockPorMovimientos(db)) await rehacerStock(db, { todos: true })
}

// ── Lo que un local comparte entre sus cajas (61) ────────────────────────────
// Además de los interruptores, la fila del local lleva un valor (JSON): la carta publicada y el rubro
// con sus módulos. Viaja como lo demás; con 1 PC no se usa.

export type ValorLocal = 'carta_publicada' | 'rubro'

export async function leerValorLocal<T>(que: ValorLocal): Promise<T | null> {
  const db = await getDb()
  const [f] = await db.select<{ valor: string | null }[]>('SELECT valor FROM locales_compartir WHERE local_ref = (SELECT local_id FROM _sync_estado WHERE id = 1) AND modulo = ?', [que])
  try { return f?.valor ? JSON.parse(f.valor) as T : null } catch { return null }
}

export async function guardarValorLocal(que: ValorLocal, valor: unknown, en = new Date().toISOString()): Promise<void> {
  const db = await getDb()
  await db.execute(
    `INSERT INTO locales_compartir (local_ref, modulo, compartido, actualizado_en, valor) VALUES ((SELECT local_id FROM _sync_estado WHERE id = 1), ?, 1, ?, ?)
     ON CONFLICT(local_ref, modulo) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`, [que, en, JSON.stringify(valor)])
}

// ── PC nueva (Vincular, paso 2) ──────────────────────────────────────────────
// La PC nueva todavía no bajó lo compartido (y al bajarlo se vacían las tablas que viajan): lo
// elegido queda en configuracion (solo en esta PC) y se guarda cuando terminó de bajar.

const PENDIENTE = 'compartir_pendiente'

export async function guardarPendiente(local: string, valores: Valores): Promise<void> {
  lit(local)
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [PENDIENTE, JSON.stringify({ local, valores })])
}

/** Si quedó algo elegido al vincular y ya se bajó lo compartido, lo guarda (una vez). */
export async function aplicarPendiente(): Promise<boolean> {
  const db = await getDb()
  const [f] = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', ['compartir_pendiente'])
  if (!f) return false
  const [e] = await db.select<{ inicializado: number }[]>('SELECT inicializado FROM _sync_estado WHERE id = 1')
  if (e?.inicializado !== 1) return false
  let p: { local: string; valores: Valores } | null = null
  try { p = JSON.parse(f.valor) } catch { p = null }
  if (p?.local && p.valores) await guardarCompartir(p.local, aplicarPreset(m => p!.valores[m] ?? true))
  await db.execute('DELETE FROM configuracion WHERE clave = ?', [PENDIENTE])
  return true
}
