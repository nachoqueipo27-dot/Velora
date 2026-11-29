import { getDb } from '../../db'
import { codigoCuponAlAzar } from '../cupones'
import { conCaja } from '../numeracion'
import { UNIDAD_ABREVIADA, permiteDecimales, type UnidadMedida } from '../../types/inventario'
import { ESTADOS_OT } from '../../types/ordenesTrabajo'
import {
  DEF, completar, fechaConDia, fechaCorta, horaCorta, pesos, textoDe, valoresDelNegocio,
  type ConfigAvisos, type TipoAviso, type Valores,
} from './plantillas'

// Los datos de cada aviso (39), leídos de la base: a quién va y los valores de las variables.
// Lo usan los botones de cada pantalla, la bandeja "Para avisar hoy" y la vista previa de
// Configuración (con un ejemplo real). Nunca llevan datos de más: ni DNI ni el detalle del saldo.

export interface Mensaje {
  tipo: TipoAviso
  /** La OT, el presupuesto, la cita, el cliente (saldo), la garantía o la orden de compra. */
  refId: number
  /** Para no repetir: el día del turno, el día del aviso de saldo, el estado de la OT… */
  periodo: string
  nombre: string
  telefono: string
  clienteId: number | null
  proveedorId: number | null
  valores: Valores
  /** Para la bandeja: "OT #0012 · Notebook Lenovo". */
  detalle: string
}

/** El texto del mensaje con la plantilla de ese tipo. */
export const textoMensaje = (m: Pick<Mensaje, 'tipo' | 'valores'>, cfg: ConfigAvisos) => completar(textoDe(cfg, m.tipo), m.valores)

const etiquetaEstado = (e: string) => ESTADOS_OT.find(x => x.value === e)?.label ?? e
const diaIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** 'YYYY-MM-DD' o ISO → fecha local (un 'YYYY-MM-DD' solo no se corre de día por el huso). */
const fecha = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s))
const cant = (n: number, u: UnidadMedida) => `${n.toLocaleString('es-AR', { maximumFractionDigits: 3 })}${permiteDecimales(u) ? ` ${UNIDAD_ABREVIADA[u]}` : ''}`

// ── Órdenes de trabajo ──────────────────────────────────────────────────────

interface FilaOT { id: number; numero: number; producto_nombre: string; estado: string; total_final: number; cliente_id: number; nombre: string; telefono: string | null }

const SQL_OT = `SELECT o.id, o.numero, o.producto_nombre, o.estado, o.total_final, o.cliente_id, c.nombre, c.telefono
  FROM ordenes_trabajo o JOIN clientes c ON c.id = o.cliente_id`

function mensajeOT(f: FilaOT, tipo: 'ot_lista' | 'ot_estado', negocio: Valores): Mensaje {
  return {
    tipo, refId: f.id, periodo: tipo === 'ot_estado' ? `${f.estado}·${new Date().toISOString()}` : '',
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.cliente_id, proveedorId: null,
    valores: { ...negocio, cliente: f.nombre, equipo: f.producto_nombre, numero: `#${conCaja(f.numero, 4)}`, monto: pesos(f.total_final), estado: etiquetaEstado(f.estado) },
    detalle: `OT #${conCaja(f.numero, 4)} · ${f.producto_nombre}`,
  }
}

export async function mensajeDeOT(otId: number, tipo: 'ot_lista' | 'ot_estado'): Promise<Mensaje | null> {
  const db = await getDb()
  const [f] = await db.select<FilaOT[]>(`${SQL_OT} WHERE o.id = ?`, [otId])
  return f ? mensajeOT(f, tipo, await valoresDelNegocio()) : null
}

// ── Presupuestos ────────────────────────────────────────────────────────────

interface FilaPresupuesto { id: number; numero: number; total_final: number; fecha_vigencia: string | null; vigencia_dias: number | null; estado: string; cliente_id: number; nombre: string; telefono: string | null }

const SQL_PRESUPUESTO = `SELECT p.id, p.numero, p.total_final, p.fecha_vigencia, p.vigencia_dias, p.estado, p.cliente_id, c.nombre, c.telefono
  FROM presupuestos p JOIN clientes c ON c.id = p.cliente_id`

function mensajePresupuesto(f: FilaPresupuesto, tipo: 'presupuesto' | 'presupuesto_vence', negocio: Valores): Mensaje {
  // Un borrador empieza a contar la vigencia al enviarlo (desde hoy).
  const vence = f.estado === 'borrador' || !f.fecha_vigencia
    ? new Date(Date.now() + (f.vigencia_dias ?? 7) * 86400000) : fecha(f.fecha_vigencia)
  return {
    tipo, refId: f.id, periodo: tipo === 'presupuesto' ? new Date().toISOString() : '',
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.cliente_id, proveedorId: null,
    valores: { ...negocio, cliente: f.nombre, numero: `#${conCaja(f.numero, 4)}`, monto: pesos(f.total_final), vence: fechaCorta(vence) },
    detalle: `Presupuesto #${conCaja(f.numero, 4)} · ${pesos(f.total_final)} · vence el ${fechaCorta(vence)}`,
  }
}

export async function mensajeDePresupuesto(id: number, tipo: 'presupuesto' | 'presupuesto_vence'): Promise<Mensaje | null> {
  const db = await getDb()
  const [f] = await db.select<FilaPresupuesto[]>(`${SQL_PRESUPUESTO} WHERE p.id = ?`, [id])
  return f ? mensajePresupuesto(f, tipo, await valoresDelNegocio()) : null
}

// ── Turnos (Agenda) ─────────────────────────────────────────────────────────

interface FilaCita { id: number; fecha_inicio: string; titulo: string; cliente_id: number; nombre: string; telefono: string | null }

const SQL_CITA = `SELECT ci.id, ci.fecha_inicio, ci.titulo, ci.cliente_id, c.nombre, c.telefono
  FROM citas ci JOIN clientes c ON c.id = ci.cliente_id`

function mensajeCita(f: FilaCita, negocio: Valores): Mensaje {
  const d = new Date(f.fecha_inicio)
  return {
    tipo: 'turno', refId: f.id, periodo: diaIso(d),
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.cliente_id, proveedorId: null,
    valores: { ...negocio, cliente: f.nombre, fecha: fechaConDia(d), hora: horaCorta(d) },
    detalle: `Turno ${fechaConDia(d)} a las ${horaCorta(d)}${f.titulo ? ` · ${f.titulo}` : ''}`,
  }
}

export async function mensajeDeCita(id: number): Promise<Mensaje | null> {
  const db = await getDb()
  const [f] = await db.select<FilaCita[]>(`${SQL_CITA} WHERE ci.id = ?`, [id])
  return f ? mensajeCita(f, await valoresDelNegocio()) : null
}

// ── Saldo en cuenta corriente ───────────────────────────────────────────────

/** Lo que debe cada cliente (pendiente y parcial) y desde cuándo (la deuda abierta más vieja). */
export const SQL_SALDOS = `SELECT p.cliente_id, c.nombre, c.telefono,
    SUM(p.monto - COALESCE((SELECT SUM(d.monto) FROM cobros_deuda d WHERE d.por_cobrar_id = p.id), 0)) AS saldo,
    MIN(p.creado_en) AS desde
  FROM por_cobrar p JOIN clientes c ON c.id = p.cliente_id
  WHERE p.estado IN ('pendiente', 'parcial')`

interface FilaSaldo { cliente_id: number; nombre: string; telefono: string | null; saldo: number; desde: string }

function mensajeSaldo(f: FilaSaldo, negocio: Valores): Mensaje {
  const dias = Math.max(0, Math.floor((Date.now() - new Date(f.desde).getTime()) / 86400000))
  return {
    tipo: 'saldo', refId: f.cliente_id, periodo: diaIso(new Date()),
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.cliente_id, proveedorId: null,
    valores: { ...negocio, cliente: f.nombre, saldo: pesos(f.saldo) },
    detalle: `Debe ${pesos(f.saldo)} · hace ${dias} día${dias === 1 ? '' : 's'}`,
  }
}

export async function mensajeDeSaldo(clienteId: number): Promise<Mensaje | null> {
  const db = await getDb()
  const [f] = await db.select<FilaSaldo[]>(`${SQL_SALDOS} AND p.cliente_id = ? GROUP BY p.cliente_id HAVING saldo > 0`, [clienteId])
  return f ? mensajeSaldo(f, await valoresDelNegocio()) : null
}

// ── Garantías ───────────────────────────────────────────────────────────────

interface FilaGarantia { id: number; fecha_vence: string; ot_id: number; numero: number | null; producto_nombre: string | null; cliente_id: number; nombre: string; telefono: string | null }

const SQL_GARANTIA = `SELECT g.id, g.fecha_vence, g.ot_id, o.numero, o.producto_nombre, g.cliente_id, c.nombre, c.telefono
  FROM garantias g JOIN clientes c ON c.id = g.cliente_id LEFT JOIN ordenes_trabajo o ON o.id = g.ot_id`

function mensajeGarantia(f: FilaGarantia, negocio: Valores): Mensaje {
  const vence = fecha(f.fecha_vence)
  const equipo = f.producto_nombre ?? 'equipo'
  return {
    tipo: 'garantia', refId: f.id, periodo: '',
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.cliente_id, proveedorId: null,
    valores: { ...negocio, cliente: f.nombre, equipo, numero: f.numero ? `#${conCaja(f.numero, 4)}` : '', vence: fechaCorta(vence) },
    detalle: `Garantía de ${equipo}${f.numero ? ` (OT #${conCaja(f.numero, 4)})` : ''} · vence el ${fechaCorta(vence)}`,
  }
}

// ── Pedido al proveedor ─────────────────────────────────────────────────────

export async function mensajeDePedido(ordenId: number): Promise<Mensaje | null> {
  const db = await getDb()
  const [o] = await db.select<{ id: number; numero: number; proveedor_id: number; nombre: string; contacto: string | null; telefono: string | null }[]>(
    `SELECT oc.id, oc.numero, oc.proveedor_id, p.nombre, p.contacto, p.telefono FROM ordenes_compra oc JOIN proveedores p ON p.id = oc.proveedor_id WHERE oc.id = ?`, [ordenId])
  if (!o) return null
  const items = await db.select<{ nombre: string; cantidad: number; unidad_medida: string | null }[]>(
    `SELECT pr.nombre, i.cantidad, pr.unidad_medida FROM items_orden_compra i JOIN productos pr ON pr.id = i.producto_id WHERE i.orden_id = ? ORDER BY i.id`, [ordenId])
  const nombre = o.contacto?.trim() || o.nombre
  return {
    tipo: 'pedido_proveedor', refId: o.id, periodo: new Date().toISOString(),
    nombre, telefono: o.telefono ?? '', clienteId: null, proveedorId: o.proveedor_id,
    valores: {
      ...await valoresDelNegocio(), cliente: nombre, numero: `#${conCaja(o.numero, 4)}`,
      detalle: items.map(i => `• ${cant(i.cantidad, (i.unidad_medida ?? 'unidad') as UnidadMedida)} ${i.nombre}`).join('\n'),
    },
    detalle: `Orden de compra #${conCaja(o.numero, 4)} · ${items.length} producto${items.length === 1 ? '' : 's'}`,
  }
}

// ── Para la bandeja (los candidatos de cada tipo) ───────────────────────────

export const filas = {
  SQL_OT, SQL_PRESUPUESTO, SQL_CITA, SQL_GARANTIA,
  ot: mensajeOT, presupuesto: mensajePresupuesto, cita: mensajeCita, saldo: mensajeSaldo, garantia: mensajeGarantia,
}
export type { FilaOT, FilaPresupuesto, FilaCita, FilaSaldo, FilaGarantia }

// ── Agenda de turnos (39c) ──────────────────────────────────────────────────

/** Lo que se ve en la vista previa en lugar del código: se genera recién al mandarlo. */
export const CUPON_AL_ENVIAR = '[código del cupón]'

const nombreCorto = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] ?? ''

interface FilaTurnoNuevo { id: number; fecha_inicio: string; titulo: string; cliente_id: number; nombre: string; telefono: string | null; profesional: string | null; servicios: string | null }

const SQL_TURNO_NUEVO = `SELECT ci.id, ci.fecha_inicio, ci.titulo, ci.cliente_id, c.nombre, c.telefono, e.nombre AS profesional,
    (SELECT GROUP_CONCAT(cs.nombre, ' + ') FROM cita_servicios cs WHERE cs.cita_id = ci.id) AS servicios
  FROM citas ci JOIN clientes c ON c.id = ci.cliente_id LEFT JOIN empleados e ON e.id = ci.empleado_id`

function mensajeTurnoNuevo(f: FilaTurnoNuevo, negocio: Valores, tipo: 'turno_nuevo' | 'lugar_libre' = 'turno_nuevo', refId?: number): Mensaje {
  const d = new Date(f.fecha_inicio)
  const servicio = (f.servicios || f.titulo || 'tu turno').toLowerCase()
  return {
    tipo, refId: refId ?? f.id, periodo: tipo === 'lugar_libre' ? f.fecha_inicio : '',
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.cliente_id, proveedorId: null,
    valores: { ...negocio, cliente: f.nombre, fecha: fechaConDia(d), hora: horaCorta(d), servicio, profesional: nombreCorto(f.profesional) || 'nosotros' },
    detalle: `${tipo === 'lugar_libre' ? 'Lugar libre' : 'Turno nuevo'} · ${fechaConDia(d)} a las ${horaCorta(d)} · ${f.servicios || f.titulo}${f.profesional ? ` con ${nombreCorto(f.profesional)}` : ''}`,
  }
}

/** Confirmación de un turno recién dado (no el recordatorio del día anterior). */
export async function mensajeDeTurnoNuevo(citaId: number): Promise<Mensaje | null> {
  const db = await getDb()
  const [f] = await db.select<FilaTurnoNuevo[]>(`${SQL_TURNO_NUEVO} WHERE ci.id = ?`, [citaId])
  return f ? mensajeTurnoNuevo(f, await valoresDelNegocio()) : null
}

/** "Se liberó un lugar": al de la lista de espera, con el turno que se le dio (o el hueco). */
export async function mensajeDeLugarLibre(esperaId: number, citaId: number): Promise<Mensaje | null> {
  const db = await getDb()
  const [f] = await db.select<FilaTurnoNuevo[]>(`${SQL_TURNO_NUEVO} WHERE ci.id = ?`, [citaId])
  return f ? mensajeTurnoNuevo(f, await valoresDelNegocio(), 'lugar_libre', esperaId) : null
}

/** Lugar libre para la bandeja: el que espera y el hueco que le sirve. */
export function mensajeLugarLibreHueco(e: { id: number; clienteId: number; nombre: string; telefono: string | null }, hueco: { inicio: string; servicio: string; profesional: string | null }, negocio: Valores): Mensaje {
  return mensajeTurnoNuevo({ id: e.id, fecha_inicio: hueco.inicio, titulo: hueco.servicio, cliente_id: e.clienteId, nombre: e.nombre, telefono: e.telefono, profesional: hueco.profesional, servicios: hueco.servicio }, negocio, 'lugar_libre', e.id)
}

interface FilaClienteAviso { id: number; nombre: string; telefono: string | null }

/** Cumpleaños: el cupón se genera al mandarlo (en la vista previa va CUPON_AL_ENVIAR). */
export function mensajeCumple(f: FilaClienteAviso, negocio: Valores, hoy: Date, conCupon: boolean): Mensaje {
  return {
    tipo: 'cumpleanos', refId: f.id, periodo: String(hoy.getFullYear()),
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.id, proveedorId: null,
    valores: { ...negocio, cliente: nombreCorto(f.nombre) || f.nombre, cupon: conCupon ? CUPON_AL_ENVIAR : '' },
    detalle: `Cumple años hoy${conCupon ? ' · con cupón de regalo' : ''}`,
  }
}

export function mensajeTeExtranamos(f: FilaClienteAviso & { ultima: string; cada: number; servicio: string | null; profesional: string | null }, negocio: Valores, hoy: Date): Mensaje {
  const dias = Math.round((hoy.getTime() - new Date(f.ultima).getTime()) / 86400000)
  return {
    tipo: 'te_extranamos', refId: f.id, periodo: diaIso(hoy),
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.id, proveedorId: null,
    valores: { ...negocio, cliente: nombreCorto(f.nombre) || f.nombre, servicio: (f.servicio ?? '').toLowerCase(), profesional: nombreCorto(f.profesional) },
    detalle: `No viene hace ${dias} días (suele venir cada ${f.cada})`,
  }
}

export async function mensajeDeTeExtranamos(clienteId: number): Promise<Mensaje | null> {
  const db = await getDb()
  const [c] = await db.select<FilaClienteAviso[]>('SELECT id, nombre, telefono FROM clientes WHERE id = ?', [clienteId])
  if (!c) return null
  const [u] = await db.select<{ fecha_inicio: string; titulo: string; profesional: string | null }[]>(
    `SELECT ci.fecha_inicio, ci.titulo, e.nombre AS profesional FROM citas ci LEFT JOIN empleados e ON e.id = ci.empleado_id
      WHERE ci.cliente_id = ? AND COALESCE(ci.estado, 'reservado') NOT IN ('cancelado', 'no_vino') AND ci.fecha_inicio <= ? ORDER BY ci.fecha_inicio DESC LIMIT 1`, [clienteId, new Date().toISOString().slice(0, 19)])
  return mensajeTeExtranamos({ ...c, ultima: u?.fecha_inicio ?? new Date().toISOString(), cada: 0, servicio: u?.titulo ?? null, profesional: u?.profesional ?? null }, await valoresDelNegocio(), new Date())
}

export function mensajePaqueteVence(f: { id: number; cliente_id: number; nombre: string; telefono: string | null; paquete: string; quedan: number; vence_en: string }, negocio: Valores): Mensaje {
  return {
    tipo: 'paquete_vence', refId: f.id, periodo: f.vence_en,
    nombre: f.nombre, telefono: f.telefono ?? '', clienteId: f.cliente_id, proveedorId: null,
    valores: { ...negocio, cliente: nombreCorto(f.nombre) || f.nombre, sesiones: `${f.quedan} ${f.quedan === 1 ? 'sesión' : 'sesiones'}`, paquete: f.paquete, vence: fechaCorta(fecha(f.vence_en)) },
    detalle: `${f.paquete} · le quedan ${f.quedan} · vence el ${fechaCorta(fecha(f.vence_en))}`,
  }
}

/**
 * Lo que hay que hacer justo antes de mandar (39c): el cupón de cumpleaños se crea recién ahí y su
 * código reemplaza CUPON_AL_ENVIAR en el texto. Devuelve el texto listo.
 */
export async function textoParaEnviar(m: Mensaje, texto: string, cuponPct: number): Promise<string> {
  if (m.tipo !== 'cumpleanos' || !texto.includes(CUPON_AL_ENVIAR)) return texto
  if (!(cuponPct > 0)) return texto.replace(CUPON_AL_ENVIAR, '').replace(/\s{2,}/g, ' ')
  const db = await getDb()
  const vence = new Date(); vence.setDate(vence.getDate() + 30); vence.setHours(23, 59, 59, 0)
  for (let i = 0; i < 5; i++) {
    const codigo = codigoCuponAlAzar()
    try {
      await db.execute('INSERT INTO cupones (codigo, porcentaje, venta_origen_id, vence, creado_en) VALUES (?, ?, NULL, ?, ?)', [codigo, cuponPct, vence.toISOString(), new Date().toISOString()])
      return texto.split(CUPON_AL_ENVIAR).join(`${codigo} (${cuponPct} % de descuento, vale 30 días)`)
    } catch (e) { if (i === 4) throw e }
  }
  return texto
}

export const filasTurnos = { SQL_TURNO_NUEVO, turnoNuevo: mensajeTurnoNuevo, cumple: mensajeCumple, teExtranamos: mensajeTeExtranamos, paqueteVence: mensajePaqueteVence }
export type { FilaTurnoNuevo }

// ── Ejemplo real para la vista previa de Configuración ──────────────────────

const EJEMPLO: Valores = {
  cliente: 'Juan Pérez', equipo: 'Notebook Lenovo', numero: '#0012', estado: 'Finalizado', monto: '$ 45.000', saldo: '$ 18.500',
  fecha: 'jueves 3/12', hora: '10:30', vence: '05/12', detalle: '• 12 Yerba Playadito 1 kg\n• 6 Azúcar Ledesma 1 kg',
  servicio: 'color + corte', profesional: 'Lucía', cupon: 'VLR7K2QM (15 % de descuento, vale 30 días)', sesiones: '2 sesiones', paquete: 'Depilación láser · 6 sesiones',
}

/** Valores para la vista previa: el último caso real de ese tipo (o uno inventado si no hay). */
export async function ejemplo(tipo: TipoAviso): Promise<{ valores: Valores; real: boolean }> {
  const negocio = await valoresDelNegocio()
  const base = { valores: { ...EJEMPLO, ...negocio }, real: false }
  try {
    const db = await getDb()
    const ultimo = async <T,>(sql: string) => (await db.select<T[]>(`${sql} ORDER BY 1 DESC LIMIT 1`))[0]
    let m: Mensaje | null = null
    if (tipo === 'ot_lista' || tipo === 'ot_estado') {
      const f = await ultimo<FilaOT>(SQL_OT)
      if (f) m = mensajeOT(f, tipo, negocio)
    } else if (tipo === 'presupuesto' || tipo === 'presupuesto_vence') {
      const f = await ultimo<FilaPresupuesto>(SQL_PRESUPUESTO)
      if (f) m = mensajePresupuesto(f, tipo, negocio)
    } else if (tipo === 'turno') {
      const f = await ultimo<FilaCita>(SQL_CITA)
      if (f) m = mensajeCita(f, negocio)
    } else if (tipo === 'saldo') {
      const f = (await db.select<FilaSaldo[]>(`${SQL_SALDOS} GROUP BY p.cliente_id HAVING saldo > 0 ORDER BY desde LIMIT 1`))[0]
      if (f) m = mensajeSaldo(f, negocio)
    } else if (tipo === 'garantia') {
      const f = await ultimo<FilaGarantia>(SQL_GARANTIA)
      if (f) m = mensajeGarantia(f, negocio)
    } else if (tipo === 'pedido_proveedor') {
      const f = (await db.select<{ id: number }[]>('SELECT id FROM ordenes_compra ORDER BY id DESC LIMIT 1'))[0]
      if (f) m = await mensajeDePedido(f.id)
    }
    return m ? { valores: { ...base.valores, ...m.valores }, real: true } : base
  } catch (e) {
    console.error('whatsapp: ejemplo', e)
    return base
  }
}

/** Para Configuración: el nombre del aviso. */
export const nombreAviso = (t: TipoAviso) => DEF[t].nombre
