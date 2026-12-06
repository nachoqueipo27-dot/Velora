import { create } from 'zustand'
import { getDb } from '../db'
import { getMasterDb, esDueno } from '../db/master'
import { ErrorValidacion, exigirDueno } from '../db/acceso'
import { verificarPin } from '../db/pin'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { toast } from '../store/toastStore'
import { registrarActividad } from './registrarActividad'
import { rolDeFabrica } from './roles'
import { ejecutarScript, entero, textoSql } from './finanzas/sql'

// Autorización en el momento (desde 2.7.0). Cada acción sensible se configura por rol en
// Usuarios y permisos: Puede / Con autorización / No puede. "Con autorización" abre el diálogo
// (Autorizacion.dc.html) para que un superior (cualquiera con esa acción en Puede) ponga su PIN,
// sin cerrar la sesión de quien la pidió. Queda en el Historial: quién la hizo y quién autorizó.
// El dueño y los roles Admin siempre pueden (reglas de 06 y 07); solo el dueño cambia la tabla.

export type AccionSensible =
  | 'descuento' | 'anular_venta' | 'devolucion_fuera_plazo' | 'ajustar_stock'
  | 'cambiar_precio_pos' | 'vender_sin_stock' | 'borrar_gasto'
  | 'sobreturno' | 'gestionar_agenda' | 'ver_fichas' | 'configurar_fidelidad'
export type NivelAccion = 'puede' | 'autorizacion' | 'no_puede'

export const ACCIONES: { id: AccionSensible; label: string; frase: string; boton: string; ayuda: string }[] = [
  { id: 'descuento', label: 'Descuento grande', frase: 'hacer descuentos grandes', boton: 'Autorizar descuento',
    ayuda: 'Un descuento en el POS mayor al porcentaje de acá abajo (sumando el de cada producto y el de la venta).' },
  { id: 'anular_venta', label: 'Anular una venta o borrar un cobro', frase: 'borrar cobros', boton: 'Autorizar',
    ayuda: 'Borrar un cobro de la Caja del día (una venta cobrada que no tenía que estar).' },
  { id: 'devolucion_fuera_plazo', label: 'Devolución fuera de plazo', frase: 'hacer devoluciones fuera de plazo', boton: 'Autorizar devolución',
    ayuda: 'Devolver o cambiar algo que pasó el plazo de Configuración → Punto de venta.' },
  { id: 'ajustar_stock', label: 'Ajustar stock', frase: 'ajustar el stock', boton: 'Autorizar ajuste',
    ayuda: 'Corregir a mano la cantidad de un producto desde su ficha en Inventario.' },
  { id: 'cambiar_precio_pos', label: 'Cambiar el precio en el POS', frase: 'cambiar precios en el punto de venta', boton: 'Autorizar precio',
    ayuda: 'Cobrar un producto a otro precio en una venta (el precio del inventario no cambia).' },
  { id: 'vender_sin_stock', label: 'Vender sin stock', frase: 'vender productos sin stock', boton: 'Autorizar venta',
    ayuda: 'Cobrar más unidades de las que figuran en el inventario.' },
  { id: 'borrar_gasto', label: 'Borrar un gasto', frase: 'borrar gastos', boton: 'Autorizar',
    ayuda: 'Eliminar un gasto cargado en la Caja del día.' },
  // 39b: agenda de turnos.
  { id: 'sobreturno', label: 'Dar un sobreturno', frase: 'dar sobreturnos', boton: 'Autorizar sobreturno',
    ayuda: 'Cargar o mover un turno encima de otro, fuera del horario del profesional o con un recurso ocupado.' },
  { id: 'gestionar_agenda', label: 'Gestionar la agenda', frase: 'gestionar la agenda', boton: 'Autorizar',
    ayuda: 'Cargar, mover y cancelar turnos de cualquier profesional. Sin esto, un profesional ve la agenda y solo cambia el estado de sus turnos.' },
  // 39c: ficha del cliente.
  { id: 'ver_fichas', label: 'Ver fichas y fotos de clientes', frase: 'ver las fichas técnicas y las fotos de los clientes', boton: 'Autorizar',
    ayuda: 'La ficha técnica (fórmulas, lo que hay que tener en cuenta), las fotos de antes y después y los consentimientos. De fábrica: dueño, encargado y quienes atienden turnos.' },
  // 42c: fidelidad.
  { id: 'configurar_fidelidad', label: 'Fidelidad: configurar premios', frase: 'configurar los premios de fidelidad', boton: 'Autorizar',
    ayuda: 'Crear, editar y pausar premios (sellos, puntos, niveles, cumpleaños), importar el historial y corregir a mano los sellos o puntos de una clienta. De fábrica: dueño y encargado.' },
]

export const NIVELES_ACCION: { id: NivelAccion; label: string }[] = [
  { id: 'puede', label: 'Puede' },
  { id: 'autorizacion', label: 'Con autorización' },
  { id: 'no_puede', label: 'No puede' },
]

const IDS = ACCIONES.map(a => a.id)
/** Acciones que solo confirma el dueño con su PIN (no se configuran por rol), desde 3.6.0. */
export type AccionDueno = 'desvincular_pc' | 'cambiar_local_pc' | 'archivar_local' | 'reintegro_otro_local' | 'copiar_configuracion' | 'compartir_local'
const ACCIONES_DUENO: Record<AccionDueno, { id: AccionDueno; label: string; frase: string; boton: string; ayuda: string }> = {
  desvincular_pc: { id: 'desvincular_pc', label: 'Desvincular una computadora', frase: 'desvincular una computadora de la licencia', boton: 'Desvincular', ayuda: '' },
  cambiar_local_pc: { id: 'cambiar_local_pc', label: 'Cambiar una computadora de local', frase: 'cambiar una computadora de local', boton: 'Cambiar de local', ayuda: '' },
  reintegro_otro_local: { id: 'reintegro_otro_local', label: 'Reintegro de Mercado Pago de otro local', frase: 'devolver por Mercado Pago una venta de otro local', boton: 'Autorizar reintegro', ayuda: '' },
  archivar_local: { id: 'archivar_local', label: 'Archivar un local', frase: 'archivar un local', boton: 'Archivar', ayuda: '' },
  copiar_configuracion: { id: 'copiar_configuracion', label: 'Copiar la configuración de otra PC', frase: 'copiar la configuración de otra computadora', boton: 'Copiar', ayuda: '' },
  compartir_local: { id: 'compartir_local', label: 'Cambiar qué comparte un local', frase: 'cambiar qué comparte un local con los demás', boton: 'Aplicar', ayuda: '' },
}
const etiqueta = (a: AccionSensible | AccionDueno) => ACCIONES.find(x => x.id === a) ?? ACCIONES_DUENO[a as AccionDueno]

/** Por defecto: encargado Puede; cajero Con autorización; técnico No puede (salvo ajustar stock). */
export function nivelesDeFabrica(rol: { nombre: string; esAdmin: boolean }): Record<AccionSensible, NivelAccion> {
  const tipo = rolDeFabrica(rol.nombre)
  return Object.fromEntries(IDS.map(id => [id,
    rol.esAdmin || tipo === 'encargado' ? 'puede'
      // 39b: gestionar la agenda, de fábrica solo el encargado y el dueño.
      : id === 'gestionar_agenda' ? 'no_puede'
      // 39c: ver fichas y fotos, de fábrica también el técnico (y quien atiende turnos, ver fichaCliente).
      : id === 'ver_fichas' ? (tipo === 'tecnico' ? 'puede' : 'no_puede')
      : tipo === 'tecnico' ? (id === 'ajustar_stock' ? 'autorizacion' : 'no_puede')
      : 'autorizacion',
  ])) as Record<AccionSensible, NivelAccion>
}

/** Niveles del rol: los guardados y, para lo que no está guardado, los de fábrica. Admin: todo Puede. */
export async function nivelesAccionRol(rolId: number): Promise<Record<AccionSensible, NivelAccion>> {
  const db = await getDb()
  const [rol] = await db.select<{ nombre: string; es_admin: number | null }[]>('SELECT nombre, es_admin FROM roles WHERE id = ?', [rolId])
  if (!rol) return nivelesDeFabrica({ nombre: 'Cajero', esAdmin: false })
  const base = nivelesDeFabrica({ nombre: rol.nombre, esAdmin: rol.es_admin === 1 })
  if (rol.es_admin === 1) return base
  const filas = await db.select<{ accion: string; nivel: string }[]>('SELECT accion, nivel FROM permisos_accion WHERE rol_id = ?', [rolId])
  for (const f of filas) {
    if (IDS.includes(f.accion as AccionSensible) && NIVELES_ACCION.some(n => n.id === f.nivel)) base[f.accion as AccionSensible] = f.nivel as NivelAccion
  }
  return base
}

export async function guardarNivelesAccionRol(rolId: number, niveles: Record<AccionSensible, NivelAccion>): Promise<void> {
  const actor = useAuthGlobalStore.getState().usuario?.dni ?? null
  await exigirDueno(actor, 'Solo el dueño puede cambiar qué acciones necesitan autorización.')
  const db = await getDb()
  const [rol] = await db.select<{ es_admin: number | null }[]>('SELECT es_admin FROM roles WHERE id = ?', [rolId])
  if (!rol || rol.es_admin === 1) throw new ErrorValidacion('El rol Admin siempre puede todo.')
  // Solo las acciones sensibles (el permiso "ver diferencias del cierre" vive en la misma tabla).
  const sentencias = [`DELETE FROM permisos_accion WHERE rol_id = ${entero(rolId, 'rol')} AND accion IN (${IDS.map(i => textoSql(i)).join(', ')});`]
  for (const id of IDS) {
    const n = niveles[id]
    if (!NIVELES_ACCION.some(x => x.id === n)) throw new Error(`Nivel inválido: ${id} / ${n}`)
    sentencias.push(`INSERT INTO permisos_accion (rol_id, accion, nivel) VALUES (${entero(rolId, 'rol')}, ${textoSql(id)}, ${textoSql(n)});`)
  }
  await ejecutarScript(db, sentencias)
}

// ── Umbral del descuento ─────────────────────────────────────────────────────

const CLAVE_UMBRAL = 'descuento_autorizacion_pct'
export const UMBRAL_POR_DEFECTO = 15

export async function leerUmbralDescuento(): Promise<number> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_UMBRAL])
  const n = Number(f[0]?.valor)
  return f[0] && Number.isFinite(n) && n >= 0 && n <= 100 ? n : UMBRAL_POR_DEFECTO
}

export async function guardarUmbralDescuento(pct: number): Promise<void> {
  await exigirDueno(useAuthGlobalStore.getState().usuario?.dni ?? null, 'Solo el dueño puede cambiar el porcentaje.')
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new ErrorValidacion('Elegí un porcentaje entre 0 y 100.')
  const db = await getDb()
  await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE_UMBRAL, String(pct)])
}

// ── Quién puede qué ──────────────────────────────────────────────────────────

/** Rol (id) del empleado activo con ese DNI, o null. */
async function rolDeDni(dni: string): Promise<number | null> {
  const db = await getDb()
  const f = await db.select<{ rol_id: number }[]>('SELECT rol_id FROM empleados WHERE dni = ? AND activo = 1 ORDER BY id LIMIT 1', [dni])
  return f[0]?.rol_id ?? null
}

async function nivelDe(dni: string, accion: AccionSensible): Promise<NivelAccion> {
  if (await esDueno(dni)) return 'puede'
  const rolId = await rolDeDni(dni)
  if (rolId === null) return 'no_puede'
  return (await nivelesAccionRol(rolId))[accion]
}

/** Nivel de la persona que está usando Velora. */
export async function nivelActual(accion: AccionSensible): Promise<NivelAccion> {
  const u = useAuthGlobalStore.getState().usuario
  if (!u) return 'no_puede'
  if (u.esAdminGeneral) return 'puede'
  return nivelDe(u.dni, accion)
}

export interface Autorizador { dni: string; nombre: string; rol: string }

/** Quiénes pueden autorizar: todos los que tienen esa acción en Puede (menos quien la pide). */
export async function autorizadores(accion: AccionSensible, excepto: string | null): Promise<Autorizador[]> {
  const master = await getMasterDb()
  const filas = await master.select<{ nombre: string; dni: string }[]>('SELECT nombre, dni FROM usuarios_master WHERE dni IS NOT NULL ORDER BY nombre')
  const db = await getDb()
  const res: Autorizador[] = []
  for (const f of filas) {
    if (f.dni === excepto) continue
    if (await esDueno(f.dni)) { res.push({ dni: f.dni, nombre: f.nombre, rol: 'Dueño' }); continue }
    const e = await db.select<{ rol_id: number; rol: string }[]>(
      'SELECT e.rol_id, r.nombre AS rol FROM empleados e JOIN roles r ON r.id = e.rol_id WHERE e.dni = ? AND e.activo = 1 ORDER BY e.id LIMIT 1', [f.dni])
    if (e[0] && (await nivelesAccionRol(e[0].rol_id))[accion] === 'puede') res.push({ dni: f.dni, nombre: f.nombre, rol: e[0].rol })
  }
  return res
}

// ── El diálogo ───────────────────────────────────────────────────────────────

export interface PedidoAutorizacion {
  accion: AccionSensible
  /** "Descuento del 20% en la venta #0143" */
  titulo: string
  /** Total / con descuento, o lo que ayude a decidir. */
  resumen?: [string, string]
}

interface Abierto extends Omit<PedidoAutorizacion, 'accion'> {
  accion: AccionSensible | AccionDueno
  /** Solo el dueño confirma con su PIN (aunque esté él con la sesión abierta). */
  soloDueno?: boolean
  quien: string
  autorizadores: Autorizador[]
  /** `pin`: el que se puso (solo lo usa confirmarConPinDueno, para que lo verifique también el servidor). */
  resolver: (autorizo: Autorizador | null, pin?: string) => void
}

export const useAutorizacionStore = create<{ abierto: Abierto | null }>(() => ({ abierto: null }))

/** Verifica el PIN del superior (cuenta para los 5 intentos de su DNI). */
export async function verificarAutorizador(dni: string, pin: string): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  const r = await verificarPin(dni, pin)
  if (r.ok) return { ok: true }
  if (r.motivo === 'bloqueado' || (r.motivo === 'incorrecto' && r.recienBloqueado)) return { ok: false, mensaje: 'Ese DNI quedó bloqueado 5 minutos por PIN incorrectos.' }
  if (r.motivo === 'sin_pin') return { ok: false, mensaje: 'Esa persona todavía no creó su PIN.' }
  return { ok: false, mensaje: `PIN incorrecto. Le quedan ${r.restantes} intento${r.restantes === 1 ? '' : 's'}.` }
}

/**
 * ¿Se puede hacer la acción? Puede → sí. No puede → avisa y no. Con autorización → abre el
 * diálogo y espera el PIN del superior; si lo autoriza, queda en el Historial.
 */
export async function autorizar(pedido: PedidoAutorizacion): Promise<{ autorizo: string } | null> {
  const a = etiqueta(pedido.accion)
  let nivel: NivelAccion
  try { nivel = await nivelActual(pedido.accion) } catch (e) { console.error('nivel de acción', e); nivel = 'no_puede' }
  const u = useAuthGlobalStore.getState().usuario
  if (nivel === 'puede') return { autorizo: u?.nombre ?? 'Sistema' }
  if (nivel === 'no_puede') { toast.error(`Tu rol no puede ${a.frase}.`); return null }

  const lista = await autorizadores(pedido.accion, u?.dni ?? null)
  if (lista.length === 0) { toast.error(`Nadie puede autorizar ${a.frase}: el dueño lo configura en Usuarios y permisos.`); return null }
  const quien = u?.nombre ?? 'Alguien'
  const autorizo = await new Promise<Autorizador | null>(resolver => {
    useAutorizacionStore.setState({ abierto: { ...pedido, quien, autorizadores: lista, resolver } })
  })
  useAutorizacionStore.setState({ abierto: null })
  return autorizo ? { autorizo: autorizo.nombre } : null
}

/**
 * Confirmación con el PIN del dueño para una acción delicada (desde 3.6.0), aunque quien la pide
 * sea el dueño. Abre el mismo diálogo, con los dueños como únicos que pueden confirmar.
 */
export async function confirmarConPinDueno(pedido: { accion: AccionDueno; titulo: string; resumen?: [string, string] }): Promise<{ dni: string; pin: string } | null> {
  const master = await getMasterDb()
  const filas = await master.select<{ nombre: string; dni: string }[]>('SELECT nombre, dni FROM usuarios_master WHERE dni IS NOT NULL ORDER BY nombre')
  const lista: Autorizador[] = []
  for (const f of filas) if (await esDueno(f.dni)) lista.push({ dni: f.dni, nombre: f.nombre, rol: 'Dueño' })
  if (!lista.length) { toast.error('No hay ningún dueño con PIN en esta PC.'); return null }
  const quien = useAuthGlobalStore.getState().usuario?.nombre ?? 'Alguien'
  const r = await new Promise<{ a: Autorizador; pin: string } | null>(resolver => {
    useAutorizacionStore.setState({ abierto: { ...pedido, soloDueno: true, quien, autorizadores: lista, resolver: (a, pin) => resolver(a && pin ? { a, pin } : null) } })
  })
  useAutorizacionStore.setState({ abierto: null })
  return r ? { dni: r.a.dni, pin: r.pin } : null
}

/** Lo llama el diálogo al autorizar: deja el registro y devuelve el control a quien pidió. */
export async function registrarAutorizacion(abierto: Abierto, autorizo: Autorizador, motivo: string) {
  const a = etiqueta(abierto.accion)
  await registrarActividad({
    modulo: 'Seguridad', accion: `Autorización: ${a.label}`,
    detalle: `${abierto.quien} hizo «${abierto.titulo}», autorizó ${autorizo.nombre}${motivo ? `. Motivo: ${motivo}` : ''}`,
  })
}

export const textoAccion = etiqueta

// ── Ver diferencias del cierre de caja (desde 2.9.0) ─────────────────────────
// Con el cierre ciego, el cajero cuenta sin ver lo esperado; las diferencias las ve quien tiene
// este permiso (por defecto dueño, admin y encargado). Vive en permisos_accion.

const VER_DIFERENCIAS = 'ver_diferencias_cierre'

export async function verDiferenciasRol(rolId: number): Promise<boolean> {
  const db = await getDb()
  const [rol] = await db.select<{ nombre: string; es_admin: number | null }[]>('SELECT nombre, es_admin FROM roles WHERE id = ?', [rolId])
  if (!rol) return false
  if (rol.es_admin === 1) return true
  const f = await db.select<{ nivel: string }[]>('SELECT nivel FROM permisos_accion WHERE rol_id = ? AND accion = ?', [rolId, VER_DIFERENCIAS])
  return f[0] ? f[0].nivel === 'puede' : rolDeFabrica(rol.nombre) === 'encargado'
}

export async function guardarVerDiferenciasRol(rolId: number, puedeVer: boolean): Promise<void> {
  await exigirDueno(useAuthGlobalStore.getState().usuario?.dni ?? null, 'Solo el dueño puede cambiar quién ve las diferencias del cierre.')
  const db = await getDb()
  await db.execute(`INSERT INTO permisos_accion (rol_id, accion, nivel) VALUES (?, ?, ?) ON CONFLICT(rol_id, accion) DO UPDATE SET nivel = excluded.nivel`,
    [rolId, VER_DIFERENCIAS, puedeVer ? 'puede' : 'no_puede'])
}

/** ¿Quien está usando Velora ve las diferencias del cierre? */
export async function puedoVerDiferencias(): Promise<boolean> {
  const u = useAuthGlobalStore.getState().usuario
  if (!u) return false
  if (u.esAdminGeneral || await esDueno(u.dni)) return true
  const rolId = await rolDeDni(u.dni)
  return rolId !== null && verDiferenciasRol(rolId)
}
