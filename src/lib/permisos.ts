import { create } from 'zustand'
import { getDb } from '../db'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { toast } from '../store/toastStore'
import type { ModuleId } from '../store/navigationStore'
import type { NivelPermiso } from '../types/empleados'
import { rolDeFabrica } from './roles'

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
const ENCARGADO: Niveles = {
  'punto-venta': 'editar', 'caja-diaria': 'editar',
  clientes: 'editar', presupuestos: 'editar', 'ordenes-trabajo': 'editar', agenda: 'editar', devoluciones: 'editar',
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
  'punto-venta': 'editar', 'caja-diaria': 'editar', clientes: 'editar', devoluciones: 'editar',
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
    // Los roles configurados antes de que existiera 'devoluciones' usan el de OT.
    const valor = guardados.get(modulo) ?? (modulo === 'devoluciones' ? guardados.get('ordenes-trabajo') : undefined)
      ?? (ID_VIEJO[modulo] ? guardados.get(ID_VIEJO[modulo]!) : undefined)
    if (esNivel(valor)) niveles[modulo] = valor
  }
  return niveles
}

interface PermisosStore {
  niveles: Niveles
  /** false mientras se calculan los permisos de quien acaba de ingresar (todo cerrado). */
  listo: boolean
}

export const usePermisosStore = create<PermisosStore>(() => ({ niveles: todos('sin_acceso'), listo: false }))

let calculo = 0
let dniActual: string | null = null

async function recalcular(): Promise<void> {
  const mio = ++calculo
  const usuario = useAuthGlobalStore.getState().usuario
  const aplicar = (niveles: Niveles, listo: boolean) => {
    if (mio === calculo) usePermisosStore.setState({ niveles, listo })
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
    if (!rol) aplicar(CAJERO, true)
    else if (rol.es_admin === 1) aplicar(todos('editar'), true)
    else aplicar(await nivelesDeRol(rol), true)
  } catch (e) {
    console.error('permisos: no se pudieron leer', e)
    aplicar(CAJERO, true) // ante un error, el rol de menor permiso (ver acceso.ts)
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
