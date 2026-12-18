import { create } from 'zustand'
import { getDb } from '../db'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { toast } from '../store/toastStore'
import type { ModuleId } from '../store/navigationStore'
import type { NivelPermiso } from '../types/empleados'
import { rolDeFabrica } from './roles'
import { AJUSTES, HEREDA, SOLO_DUENO_ANTES, SOLO_DUENO_FABRICA, type AjusteId } from './configuracion/ajustes'

// Permisos por rol. La tabla `permisos` usa los ids de MODULES (los que ya guardaba la
// pantalla de roles). 'devoluciones' es un módulo del menú desde 2.1.0 (antes solo se
// registraba desde Órdenes de Trabajo); su permiso ya existía.
export type ModuloPermiso = ModuleId | 'devoluciones'
export type Niveles = Record<ModuloPermiso, NivelPermiso>

export const AYUDA_SOLO_VER = 'Tu rol solo puede ver esta sección'

// Valores para los roles que el comercio todavía no configuró (sin filas en `permisos`).
// Desde 2.7.0 (tabla del prompt 25):
//  - Encargado: todo menos Finanzas (y con eso los reportes de ganancia) y la licencia.
//  - Cajero: punto de venta, caja del día, clientes y devoluciones; stock solo para ver (sin costos).
//  - Técnico: órdenes de trabajo, agenda y clientes; stock solo para ver (sin costos).
// 54: Gastronomía (la carta del día: agotados y sugerencias): Encargado y Cajero la editan.
const ENCARGADO: Niveles = {
  'punto-venta': 'editar', 'caja-diaria': 'editar',
  clientes: 'editar', presupuestos: 'editar', 'ordenes-trabajo': 'editar', agenda: 'editar', devoluciones: 'editar',
  gastronomia: 'editar',
  inventario: 'editar', proveedores: 'editar', 'lista-precios': 'editar',
  dashboard: 'editar', reportes: 'solo_ver',
  empleados: 'editar', configuracion: 'editar',
  finanzas: 'sin_acceso', // datos sensibles: solo el dueño y los admin (los da el rol)
  documentos: 'editar', ayuda: 'solo_ver', // 42b: Documentos (antes PDFs) y Ayuda (antes Uso)
}
const MODULOS = Object.keys(ENCARGADO) as ModuloPermiso[]
const todos = (nivel: NivelPermiso) => Object.fromEntries(MODULOS.map(m => [m, nivel])) as Niveles
const CAJERO: Niveles = {
  ...todos('sin_acceso'),
  'punto-venta': 'editar', 'caja-diaria': 'editar', clientes: 'editar', devoluciones: 'editar', gastronomia: 'editar',
  inventario: 'solo_ver', ayuda: 'solo_ver',
}
const TECNICO: Niveles = {
  ...todos('sin_acceso'),
  'ordenes-trabajo': 'editar', agenda: 'editar', clientes: 'editar',
  inventario: 'solo_ver', ayuda: 'solo_ver',
}

// 42b: los roles guardados antes usan los ids viejos ('pdfs' y 'uso'). Se leen igual, sin migrar.
const ID_VIEJO: Partial<Record<ModuloPermiso, string>> = { documentos: 'pdfs', ayuda: 'uso' }

const DE_FABRICA = { encargado: ENCARGADO, cajero: CAJERO, tecnico: TECNICO }

const esNivel = (v: unknown): v is NivelPermiso => v === 'sin_acceso' || v === 'solo_ver' || v === 'editar'

/** Niveles efectivos de un rol: lo que configuró el comercio o, si no configuró nada, los de fábrica. */
export async function nivelesDeRol(rol: { id: number; nombre: string }): Promise<Niveles> {
  const db = await getDb()
  const filas = await db.select<{ modulo: string; nivel: string }[]>(
    'SELECT modulo, nivel FROM permisos WHERE rol_id = ?', [rol.id]
  )
  if (filas.length === 0) return DE_FABRICA[rolDeFabrica(rol.nombre)]

  const guardados = new Map(filas.map(f => [f.modulo, f.nivel]))
  const niveles = todos('sin_acceso')
  for (const modulo of MODULOS) {
    // Los roles configurados antes de que existiera 'devoluciones' usan el de OT; antes de
    // 'gastronomia' (54), el del Punto de venta.
    const valor = guardados.get(modulo) ?? (modulo === 'devoluciones' ? guardados.get('ordenes-trabajo') : undefined)
      ?? (modulo === 'gastronomia' ? guardados.get('punto-venta') : undefined)
      ?? (ID_VIEJO[modulo] ? guardados.get(ID_VIEJO[modulo]!) : undefined)
    if (esNivel(valor)) niveles[modulo] = valor
  }
  return niveles
}

// ── Menú simple (42d) ───────────────────────────────────────────────────────
// Por rol, en permisos_accion ('menu_simple': 'puede' = prendido). Sin fila: prendido solo para el
// rol de fábrica Cajero. El dueño y los admin nunca lo tienen.
export const ACCION_MENU_SIMPLE = 'menu_simple'
const esCajero = (nombre: string) => ['cajero', 'cajera'].includes(nombre.trim().toLowerCase())

export async function menuSimpleRol(rolId: number): Promise<boolean> {
  const db = await getDb()
  const [rol] = await db.select<{ nombre: string; es_admin: number | null }[]>('SELECT nombre, es_admin FROM roles WHERE id = ?', [rolId])
  if (!rol || rol.es_admin === 1) return false
  const f = await db.select<{ nivel: string }[]>('SELECT nivel FROM permisos_accion WHERE rol_id = ? AND accion = ?', [rolId, ACCION_MENU_SIMPLE])
  return f[0] ? f[0].nivel === 'puede' : esCajero(rol.nombre)
}

export async function guardarMenuSimpleRol(rolId: number, prendido: boolean): Promise<void> {
  const db = await getDb()
  await db.execute(`INSERT INTO permisos_accion (rol_id, accion, nivel) VALUES (?, ?, ?) ON CONFLICT(rol_id, accion) DO UPDATE SET nivel = excluded.nivel`,
    [rolId, ACCION_MENU_SIMPLE, prendido ? 'puede' : 'no_puede'])
}

// ── Ajustes de Configuración por rol (42d) ─────────────────────────────────
// En permisos_accion ('ajuste:<id>': 'puede' | 'no_puede'). Sin filas de ajustes:
//  - rol de fábrica (sin permisos guardados): lo nuevo, los ajustes "solo dueño" quedan para el dueño;
//  - rol que el comercio ya había configurado antes de 42d: ve lo mismo que veía (todo menos
//    Licencia y Locales y computadoras, que ya eran solo del dueño). No se le saca nada.
// El nivel del módulo Configuración sigue mandando: sin acceso (el Cajero) no ve ninguno.
const ACCION_AJUSTE = 'ajuste:'

export async function ajustesDeRol(rolId: number): Promise<Set<AjusteId>> {
  const db = await getDb()
  const [rol] = await db.select<{ es_admin: number | null }[]>('SELECT es_admin FROM roles WHERE id = ?', [rolId])
  if (rol?.es_admin === 1) return new Set(AJUSTES.map(a => a.id))
  const filas = await db.select<{ accion: string; nivel: string }[]>(`SELECT accion, nivel FROM permisos_accion WHERE rol_id = ? AND accion LIKE '${ACCION_AJUSTE}%'`, [rolId])
  const configurado = (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM permisos WHERE rol_id = ?', [rolId]))[0]?.n > 0
  const guardados = new Map(filas.map(f => [f.accion.slice(ACCION_AJUSTE.length), f.nivel === 'puede']))
  const porDefecto = (id: AjusteId) => !(filas.length === 0 && configurado ? SOLO_DUENO_ANTES : SOLO_DUENO_FABRICA).has(id)
  return new Set(AJUSTES.map(a => a.id).filter(id => guardados.get(id) ?? (HEREDA[id] ? guardados.get(HEREDA[id]!) : undefined) ?? porDefecto(id)))
}

export async function guardarAjustesRol(rolId: number, visibles: Set<AjusteId>): Promise<void> {
  const db = await getDb()
  for (const a of AJUSTES) {
    await db.execute(`INSERT INTO permisos_accion (rol_id, accion, nivel) VALUES (?, ?, ?) ON CONFLICT(rol_id, accion) DO UPDATE SET nivel = excluded.nivel`,
      [rolId, ACCION_AJUSTE + a.id, visibles.has(a.id) ? 'puede' : 'no_puede'])
  }
}

interface PermisosStore {
  niveles: Niveles
  /** false mientras se calculan los permisos de quien acaba de ingresar (todo cerrado). */
  listo: boolean
  /** 42d: menú simple (mostrador) para el rol de quien entró. */
  menuSimple: boolean
  /** 42d: los ajustes de Configuración que ve (null = todos: el dueño y los admin). */
  ajustes: AjusteId[] | null
}

export const usePermisosStore = create<PermisosStore>(() => ({ niveles: todos('sin_acceso'), listo: false, menuSimple: false, ajustes: [] }))
export const useMenuSimple = () => usePermisosStore(s => s.menuSimple)

let calculo = 0
let dniActual: string | null = null

async function recalcular(): Promise<void> {
  const mio = ++calculo
  const usuario = useAuthGlobalStore.getState().usuario
  const aplicar = (niveles: Niveles, listo: boolean, menuSimple = false, ajustes: AjusteId[] | null = null) => {
    if (mio === calculo) usePermisosStore.setState({ niveles, listo, menuSimple, ajustes: niveles.configuracion === 'sin_acceso' ? [] : ajustes })
  }

  // Otra persona: se cierra todo hasta saber qué puede hacer.
  if ((usuario?.dni ?? null) !== dniActual) {
    dniActual = usuario?.dni ?? null
    aplicar(todos('sin_acceso'), false)
  }
  if (!usuario) return
  if (usuario.esAdminGeneral) { aplicar(todos('editar'), true); return }

  try {
    const db = await getDb()
    const roles = await db.select<{ id: number; nombre: string; es_admin: number | null }[]>(
      usuario.empleadoId !== null
        ? 'SELECT r.id, r.nombre, r.es_admin FROM empleados e JOIN roles r ON r.id = e.rol_id WHERE e.id = ?'
        : 'SELECT id, nombre, es_admin FROM roles WHERE nombre = ? AND es_admin = 0',
      [usuario.empleadoId ?? usuario.rol]
    )
    const rol = roles[0]
    if (!rol) aplicar(CAJERO, true, true, [])
    else if (rol.es_admin === 1) aplicar(todos('editar'), true)
    else aplicar(await nivelesDeRol(rol), true, await menuSimpleRol(rol.id).catch(() => false), [...await ajustesDeRol(rol.id).catch(() => new Set<AjusteId>())])
  } catch (e) {
    console.error('permisos: no se pudieron leer', e)
    aplicar(CAJERO, true, true, []) // ante un error, el rol de menor permiso (ver acceso.ts)
  }
}

// Cambio de usuario o sesión revalidada: se recalculan siempre.
useAuthGlobalStore.subscribe((s, previo) => {
  if (s.usuario !== previo.usuario) void recalcular()
})

export function puede(modulo: ModuloPermiso, accion: 'ver' | 'editar'): boolean {
  const nivel = usePermisosStore.getState().niveles[modulo]
  return accion === 'ver' ? nivel !== 'sin_acceso' : nivel === 'editar'
}

export function usePermiso(modulo: ModuloPermiso): NivelPermiso {
  return usePermisosStore(s => s.niveles[modulo])
}

/**
 * Props para los botones que crean, editan, borran o guardan: `<Button {...ed}>` (al final,
 * para que pisen `disabled` y `title`). Vacío si puede editar todos los módulos pedidos.
 */
export function useEdicion(...modulos: ModuloPermiso[]): { disabled?: true; title?: string } {
  const puedeEditar = usePermisosStore(s => modulos.every(m => s.niveles[m] === 'editar'))
  return puedeEditar ? {} : { disabled: true, title: AYUDA_SOLO_VER }
}

export class ErrorPermiso extends Error {}

/** Para las funciones de guardar de los stores: si el rol no puede editar, avisa y no guarda. */
export function exigirEditar(...modulos: ModuloPermiso[]): void {
  if (modulos.every(m => puede(m, 'editar'))) return
  toast.error(AYUDA_SOLO_VER)
  throw new ErrorPermiso(AYUDA_SOLO_VER)
}
