import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { tokens } from '../tokens'
import { useInventarioStore } from '../../store/inventarioStore'
import { UNIDAD_ABREVIADA, type UnidadMedida } from '../../types/inventario'
import { avisarCambioAgenda } from './cambiosAgenda'

// Servicios de la agenda (39b, Servicios.dc.html). Un servicio es un producto de tipo 'servicio':
// no lleva stock ni alertas, se vende en el punto de venta como cualquier producto y se agenda.
//  - Duración (15 min a 3 h), limpieza o preparación después (0 por defecto), color y recurso.
//  - Combinado ("Corte + color"): un servicio con partes (conjunto_componentes): suma las
//    duraciones de sus partes, salvo que tenga una propia.
//  - Insumos: productos con su cantidad que se descuentan del stock al cobrarlo.
//  - Quién lo hace y su comisión: la general del profesional, o un % o un monto fijo propio.
//  - Seña al reservar: sin seña, % del precio, monto fijo o todo por adelantado.

export type TipoSena = 'no' | 'pct' | 'fijo' | 'total'
export type TipoComision = 'general' | 'pct' | 'fijo'

export interface ProfesionalServicio { empleadoId: number; nombre: string; comisionTipo: TipoComision; comisionValor: number }
export interface InsumoServicio { productoId: number; nombre: string; cantidad: number; unidad: UnidadMedida; stock: number }

export interface Servicio {
  id: number
  nombre: string
  categoriaId: number | null
  categoriaNombre: string
  precio: number
  activo: boolean
  /** La propia (null en un combinado que suma sus partes). */
  duracionMin: number | null
  /** La que se usa en la agenda: la propia o la suma de las partes. */
  duracion: number
  preparacionMin: number
  color: string
  recursoId: number | null
  recursoNombre: string | null
  /** Desde qué minuto del turno y cuántos usa el recurso (null = todo el turno). */
  recursoDesdeMin: number | null
  recursoMin: number | null
  senaTipo: TipoSena
  senaValor: number
  /** 39c: pide consentimiento firmado (el turno avisa si el cliente no lo tiene). */
  requiereConsentimiento: boolean
  /** 48: reservas online: descripción para la web, si se reserva online y "Lo más pedido". */
  descripcionOnline: string
  reservaOnline: boolean
  popularOnline: boolean
  /** Partes de un combinado (otros servicios). */
  partes: { id: number; nombre: string; duracion: number }[]
  insumos: InsumoServicio[]
  profesionales: ProfesionalServicio[]
}

export const DURACIONES = [15, 20, 30, 45, 60, 75, 90, 105, 120, 150, 180]
export const PREPARACIONES = [0, 5, 10, 15, 20, 30]

/** "30 min", "1 h", "1 h 30 min". */
export function textoDuracion(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  return `${h} h${m ? ` ${m} min` : ''}`
}

/** El color de la paleta (por id o por el punto hex); si no está, el primero. */
export function colorAgenda(id: string | null | undefined) {
  const p = tokens.agenda.colores
  return p.find(c => c.id === id || c.punto.toLowerCase() === (id ?? '').toLowerCase()) ?? p[0]
}

/** Monto de la seña (centavos, redondeado a $ 100 como en el diseño). */
export function montoSena(tipo: TipoSena, valor: number, precio: number): number {
  if (tipo === 'no' || precio <= 0) return 0
  if (tipo === 'total') return precio
  if (tipo === 'fijo') return Math.min(precio, Math.max(0, Math.round(valor)))
  return Math.min(precio, Math.round((precio * valor) / 100 / 10000) * 10000)
}

export function textoSena(s: Pick<Servicio, 'senaTipo' | 'senaValor' | 'precio'>, pesos: (c: number) => string): string {
  if (s.senaTipo === 'no') return 'No pide seña'
  if (s.senaTipo === 'total') return `Todo por adelantado · ${pesos(s.precio)}`
  if (s.senaTipo === 'fijo') return `Monto fijo · ${pesos(montoSena('fijo', s.senaValor, s.precio))}`
  return `${s.senaValor} % del precio · ${pesos(montoSena('pct', s.senaValor, s.precio))}`
}

interface FilaServicio {
  id: number; nombre: string; categoria_id: number | null; categoria_nombre: string | null; precio: number; activo: number | null
  duracion_min: number | null; preparacion_min: number | null; color: string | null; recurso_id: number | null; recurso_nombre: string | null
  recurso_desde_min: number | null; recurso_min: number | null; sena_tipo: string | null; sena_valor: number | null; requiere_consentimiento: number | null
  descripcion_online: string | null; reserva_online: number | null; popular_online: number | null
}

/** Todos los servicios (activos e inactivos), con partes, insumos y profesionales. */
export async function listarServicios(): Promise<Servicio[]> {
  const db = await getDb()
  const filas = await db.select<FilaServicio[]>(
    `SELECT p.id, p.nombre, p.categoria_id, c.nombre AS categoria_nombre, p.precio, p.activo, p.duracion_min, p.preparacion_min, p.color,
            p.recurso_id, r.nombre AS recurso_nombre, p.recurso_desde_min, p.recurso_min, p.sena_tipo, p.sena_valor, p.requiere_consentimiento,
            p.descripcion_online, p.reserva_online, p.popular_online
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id LEFT JOIN recursos_agenda r ON r.id = p.recurso_id
      WHERE p.tipo = 'servicio' ORDER BY p.nombre`)
  if (!filas.length) return []
  const partes = await db.select<{ conjunto_id: number; componente_id: number }[]>(
    `SELECT conjunto_id, componente_id FROM conjunto_componentes WHERE conjunto_id IN (SELECT id FROM productos WHERE tipo = 'servicio') ORDER BY id`)
  const insumos = await db.select<{ servicio_id: number; producto_id: number; nombre: string; cantidad: number; unidad_medida: string | null; stock: number | null }[]>(
    `SELECT i.servicio_id, i.producto_id, p.nombre, i.cantidad, p.unidad_medida, p.stock FROM servicio_insumos i JOIN productos p ON p.id = i.producto_id ORDER BY i.id`)
  const pros = await db.select<{ servicio_id: number; empleado_id: number; nombre: string; comision_tipo: string; comision_valor: number }[]>(
    `SELECT sp.servicio_id, sp.empleado_id, e.nombre, sp.comision_tipo, sp.comision_valor
       FROM servicio_profesionales sp JOIN empleados e ON e.id = sp.empleado_id WHERE COALESCE(e.activo, 1) = 1 ORDER BY e.nombre`)
  const propia = new Map(filas.map(f => [f.id, f.duracion_min]))
  const nombre = new Map(filas.map(f => [f.id, f.nombre]))
  const duracionDe = (id: number, vistos = new Set<number>()): number => {
    const d = propia.get(id)
    if (d) return d
    if (vistos.has(id)) return 0
    vistos.add(id)
    const ps = partes.filter(p => p.conjunto_id === id)
    return ps.reduce((t, p) => t + duracionDe(p.componente_id, vistos), 0) || 30
  }
  return filas.map(f => ({
    id: f.id, nombre: f.nombre, categoriaId: f.categoria_id, categoriaNombre: f.categoria_nombre ?? '', precio: f.precio,
    activo: f.activo !== 0, duracionMin: f.duracion_min, duracion: duracionDe(f.id), preparacionMin: f.preparacion_min ?? 0,
    color: colorAgenda(f.color).id, recursoId: f.recurso_id, recursoNombre: f.recurso_nombre,
    recursoDesdeMin: f.recurso_desde_min, recursoMin: f.recurso_min,
    senaTipo: (['no', 'pct', 'fijo', 'total'].includes(f.sena_tipo ?? '') ? f.sena_tipo : 'no') as TipoSena, senaValor: f.sena_valor ?? 0, requiereConsentimiento: f.requiere_consentimiento === 1,
    descripcionOnline: f.descripcion_online ?? '', reservaOnline: f.reserva_online !== 0, popularOnline: f.popular_online === 1,
    partes: partes.filter(p => p.conjunto_id === f.id).map(p => ({ id: p.componente_id, nombre: nombre.get(p.componente_id) ?? '', duracion: duracionDe(p.componente_id) })),
    insumos: insumos.filter(i => i.servicio_id === f.id).map(i => ({ productoId: i.producto_id, nombre: i.nombre, cantidad: i.cantidad, unidad: (i.unidad_medida ?? 'unidad') as UnidadMedida, stock: i.stock ?? 0 })),
    profesionales: pros.filter(p => p.servicio_id === f.id).map(p => ({ empleadoId: p.empleado_id, nombre: p.nombre, comisionTipo: (['general', 'pct', 'fijo'].includes(p.comision_tipo) ? p.comision_tipo : 'general') as TipoComision, comisionValor: p.comision_valor })),
  }))
}

export const cantidadInsumo = (i: Pick<InsumoServicio, 'cantidad' | 'unidad'>) =>
  `${i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })} ${UNIDAD_ABREVIADA[i.unidad] ?? ''}`.trim()

export interface DatosServicio {
  nombre: string
  categoriaId: number | null
  precio: number
  activo: boolean
  duracionMin: number | null
  preparacionMin: number
  color: string
  recursoId: number | null
  recursoDesdeMin: number | null
  recursoMin: number | null
  senaTipo: TipoSena
  senaValor: number
  requiereConsentimiento?: boolean
  /** 48: reservas online (sin pasar, quedan como estaban). */
  descripcionOnline?: string
  reservaOnline?: boolean
  popularOnline?: boolean
  partes: number[]
  insumos: { productoId: number; cantidad: number }[]
  profesionales: { empleadoId: number; comisionTipo: TipoComision; comisionValor: number }[]
}

function validar(d: DatosServicio, id: number | null) {
  if (!d.nombre.trim()) throw new Error('Poné el nombre del servicio.')
  if (!Number.isInteger(d.precio) || d.precio < 0) throw new Error('El precio no es válido.')
  if (d.duracionMin !== null && (!Number.isInteger(d.duracionMin) || d.duracionMin < 5 || d.duracionMin > 720)) throw new Error('La duración no es válida.')
  if (d.duracionMin === null && d.partes.length === 0) throw new Error('Elegí la duración del servicio.')
  if (d.partes.includes(id ?? -1)) throw new Error('Un servicio no puede ser parte de sí mismo.')
  if (d.senaTipo === 'pct' && (d.senaValor <= 0 || d.senaValor > 100)) throw new Error('El porcentaje de la seña va de 1 a 100.')
  if (d.senaTipo === 'fijo' && d.senaValor <= 0) throw new Error('Poné el monto de la seña.')
  if (d.insumos.some(i => !(i.cantidad > 0))) throw new Error('Cada insumo necesita una cantidad mayor a cero.')
  if (d.recursoId && d.recursoDesdeMin !== null && (d.recursoMin ?? 0) <= 0) throw new Error('¿Cuántos minutos usa el recurso?')
}

/** Crea o actualiza el servicio (con sus partes, insumos y profesionales). Devuelve el id. */
export async function guardarServicio(d: DatosServicio, id: number | null = null): Promise<number> {
  exigirEditar('inventario')
  validar(d, id)
  const db = await getDb()
  const ahora = new Date().toISOString()
  const nuevo = id === null
  const v = [d.nombre.trim(), d.categoriaId, d.precio, d.activo ? 1 : 0, d.duracionMin, d.preparacionMin, d.color, d.recursoId,
    d.recursoId ? d.recursoDesdeMin : null, d.recursoId && d.recursoDesdeMin !== null ? d.recursoMin : null, d.senaTipo, d.senaTipo === 'pct' || d.senaTipo === 'fijo' ? Math.round(d.senaValor) : 0]
  if (id === null) {
    const r = await db.execute(
      `INSERT INTO productos (nombre, tipo, descripcion, categoria_id, precio, precio_costo, moneda_costo, codigo_sku, stock, stock_minimo, trazabilidad, unidad_medida,
                              activo, borrador, creado_en, actualizado_en, duracion_min, preparacion_min, color, recurso_id, recurso_desde_min, recurso_min, sena_tipo, sena_valor)
       VALUES (?, 'servicio', '', ?, ?, 0, 'ARS', '', 0, 0, 'ninguna', 'unidad', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [v[0], v[1], v[2], v[3], ahora, ahora, v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11]])
    id = Number(r.lastInsertId)
  } else {
    await db.execute(
      `UPDATE productos SET nombre = ?, categoria_id = ?, precio = ?, activo = ?, duracion_min = ?, preparacion_min = ?, color = ?, recurso_id = ?,
              recurso_desde_min = ?, recurso_min = ?, sena_tipo = ?, sena_valor = ?, actualizado_en = ? WHERE id = ? AND tipo = 'servicio'`,
      [...v, ahora, id])
  }
  await db.execute('UPDATE productos SET requiere_consentimiento = ? WHERE id = ?', [d.requiereConsentimiento ? 1 : 0, id])
  if (d.descripcionOnline !== undefined || d.reservaOnline !== undefined || d.popularOnline !== undefined) {
    await db.execute(`UPDATE productos SET descripcion_online = COALESCE(?, descripcion_online), reserva_online = COALESCE(?, reserva_online),
                        popular_online = COALESCE(?, popular_online) WHERE id = ?`,
      [d.descripcionOnline === undefined ? null : d.descripcionOnline.trim().slice(0, 200), d.reservaOnline === undefined ? null : d.reservaOnline ? 1 : 0,
       d.popularOnline === undefined ? null : d.popularOnline ? 1 : 0, id])
  }
  // Partes, insumos y profesionales: se reescriben (son pocos).
  await db.execute('DELETE FROM conjunto_componentes WHERE conjunto_id = ?', [id])
  for (const p of [...new Set(d.partes)]) await db.execute('INSERT INTO conjunto_componentes (conjunto_id, componente_id, cantidad) VALUES (?, ?, 1)', [id, p])
  await db.execute('DELETE FROM servicio_insumos WHERE servicio_id = ?', [id])
  for (const i of d.insumos) await db.execute('INSERT INTO servicio_insumos (servicio_id, producto_id, cantidad) VALUES (?, ?, ?)', [id, i.productoId, i.cantidad])
  const previos = await db.select<{ id: number; empleado_id: number }[]>('SELECT id, empleado_id FROM servicio_profesionales WHERE servicio_id = ?', [id])
  const nuevos = new Map(d.profesionales.map(p => [p.empleadoId, p]))
  for (const p of previos) if (!nuevos.has(p.empleado_id)) await db.execute('DELETE FROM servicio_profesionales WHERE id = ?', [p.id])
  for (const p of d.profesionales) {
    const ya = previos.find(x => x.empleado_id === p.empleadoId)
    if (ya) await db.execute('UPDATE servicio_profesionales SET comision_tipo = ?, comision_valor = ? WHERE id = ?', [p.comisionTipo, p.comisionValor, ya.id])
    else await db.execute('INSERT INTO servicio_profesionales (servicio_id, empleado_id, comision_tipo, comision_valor) VALUES (?, ?, ?, ?)', [id, p.empleadoId, p.comisionTipo, p.comisionValor])
  }
  await registrarActividad({ modulo: 'Inventario', accion: nuevo ? 'Creó un servicio' : 'Editó un servicio', detalle: d.nombre.trim(), entidadTipo: 'producto', entidadId: id })
  void useInventarioStore.getState().cargarProductos()
  avisarCambioAgenda('servicios', 'profesionales')
  return id
}

export async function duplicarServicio(s: Servicio): Promise<number> {
  return guardarServicio({
    nombre: `${s.nombre} (copia)`, categoriaId: s.categoriaId, precio: s.precio, activo: s.activo, duracionMin: s.duracionMin,
    preparacionMin: s.preparacionMin, color: s.color, recursoId: s.recursoId, recursoDesdeMin: s.recursoDesdeMin, recursoMin: s.recursoMin,
    senaTipo: s.senaTipo, senaValor: s.senaValor, requiereConsentimiento: s.requiereConsentimiento, partes: s.partes.map(p => p.id),
    descripcionOnline: s.descripcionOnline, reservaOnline: s.reservaOnline, popularOnline: s.popularOnline,
    insumos: s.insumos.map(i => ({ productoId: i.productoId, cantidad: i.cantidad })),
    profesionales: s.profesionales.map(p => ({ empleadoId: p.empleadoId, comisionTipo: p.comisionTipo, comisionValor: p.comisionValor })),
  })
}

/** Cuántas veces se vendió cada servicio este mes y por cuánto (para "Este mes"). */
export async function serviciosDelMes(): Promise<Map<number, { cantidad: number; total: number }>> {
  const db = await getDb()
  const d = new Date()
  const desde = new Date(d.getFullYear(), d.getMonth(), 1).toISOString()
  const f = await db.select<{ producto_id: number; n: number; total: number }[]>(
    `SELECT i.producto_id, SUM(i.cantidad) AS n, SUM(i.subtotal) AS total FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
      WHERE i.tipo_item = 'servicio' AND v.fecha >= ? GROUP BY i.producto_id`, [desde])
  return new Map(f.map(x => [x.producto_id, { cantidad: x.n, total: x.total }]))
}

/**
 * Insumos que descuenta la venta de un servicio (o de un combinado: los de sus partes y los
 * propios), por cantidad vendida.
 */
export async function insumosDeServicio(servicioId: number, cantidad: number): Promise<{ productoId: number; cantidad: number }[]> {
  const db = await getDb()
  const ids = [servicioId, ...(await db.select<{ componente_id: number }[]>(
    `SELECT c.componente_id FROM conjunto_componentes c JOIN productos p ON p.id = c.componente_id WHERE c.conjunto_id = ? AND p.tipo = 'servicio'`, [servicioId])).map(x => x.componente_id)]
  const res = new Map<number, number>()
  for (const id of ids) {
    for (const i of await db.select<{ producto_id: number; cantidad: number }[]>('SELECT producto_id, cantidad FROM servicio_insumos WHERE servicio_id = ?', [id])) {
      res.set(i.producto_id, (res.get(i.producto_id) ?? 0) + i.cantidad * cantidad)
    }
  }
  return [...res].map(([productoId, c]) => ({ productoId, cantidad: Math.round(c * 1000) / 1000 }))
}

/** Empleados activos que atienden turnos (para elegir quién hace cada servicio). */
export async function quienesAtienden(): Promise<{ id: number; nombre: string; comisionPct: number | null; color: string }[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; comision_pct: number | null; color_agenda: string | null }[]>(
    `SELECT id, nombre, comision_pct, color_agenda FROM empleados WHERE COALESCE(activo, 1) = 1 AND COALESCE(atiende_turnos, 0) = 1
      ORDER BY COALESCE(orden_agenda, 9999), nombre`)
  return f.map(x => ({ id: x.id, nombre: x.nombre, comisionPct: x.comision_pct, color: colorAgenda(x.color_agenda).id }))
}

/** Recursos de la agenda (activos), con su local. */
export async function listarRecursos(): Promise<{ id: number; nombre: string; tipo: string; local: string | null; orden: number }[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; nombre: string; tipo: string | null; local_recurso: string | null; orden: number }[]>(
    'SELECT id, nombre, tipo, local_recurso, orden FROM recursos_agenda WHERE activo = 1 ORDER BY orden, nombre')
  return f.map(x => ({ id: x.id, nombre: x.nombre, tipo: x.tipo ?? '', local: x.local_recurso, orden: x.orden }))
}

/** "LF" para el avatar. */
export const iniciales = (nombre: string) => nombre.trim().split(/\s+/).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('')
