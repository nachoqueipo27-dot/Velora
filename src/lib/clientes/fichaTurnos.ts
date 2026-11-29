import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { nivelActual } from '../autorizacion'
import { registrarActividad } from '../registrarActividad'
import { CARPETA_ADJUNTOS, adjuntarA, guardarFoto, listarAdjuntos, quitarAdjunto, type Adjunto } from '../adjuntos'
import { LOCAL_ORIGEN, leerInfoCajas, nombreLocal } from '../miCaja'
import { esMultilocal } from '../alcance'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useSessionStore } from '../../store/sessionStore'

// Ficha del cliente con los turnos (39c, FichaCliente.dc.html): los 6 números, las etiquetas
// automáticas, el profesional y la franja que prefiere, el próximo turno, el historial unificado
// de turnos y compras, la ficha técnica (con historial), las fotos de antes y después (solo en
// esta PC) y los consentimientos firmados.
// 39d: con multi-local el historial trae los turnos y las compras de todos los locales, con el local
// en cada fila; de las fotos de otra PC se ve que existen ("Foto guardada en Local Centro").

const DIA = 86400000
const usuario = () => useSessionStore.getState().usuario?.nombre ?? useAuthGlobalStore.getState().usuario?.nombre ?? 'Administrador'

// ── Permiso ─────────────────────────────────────────────────────────────────

/**
 * ¿Puede ver la ficha técnica, las fotos y los consentimientos? El dueño; quien tiene "Ver fichas
 * y fotos de clientes" en Puede; y quien atiende turnos, salvo que su rol lo tenga en No puede.
 */
export async function puedoVerFichas(): Promise<boolean> {
  const u = useAuthGlobalStore.getState().usuario
  if (!u) return false
  if (u.esAdminGeneral) return true
  try {
    if ((await nivelActual('ver_fichas')) === 'puede') return true
    if (!u.empleadoId) return false
    const db = await getDb()
    const [e] = await db.select<{ atiende: number | null; rol_id: number }[]>('SELECT atiende_turnos AS atiende, rol_id FROM empleados WHERE id = ?', [u.empleadoId])
    if (!e?.atiende) return false
    const [g] = await db.select<{ nivel: string }[]>(`SELECT nivel FROM permisos_accion WHERE rol_id = ? AND accion = 'ver_fichas'`, [e.rol_id])
    return !g || g.nivel !== 'no_puede'
  } catch { return false }
}

// ── Números, etiquetas y preferencias (puro: lo prueban los tests) ───────────

export interface TurnoDelCliente {
  id: number
  inicio: string
  estado: string
  titulo: string
  empleadoId: number | null
  empleadoNombre: string | null
  notaTecnica: string | null
  ventaPosId: number | null
  precio: number
  servicios: string[]
}
export interface CompraDelCliente { id: number; numero: number; fecha: string; total: number; citaId: number | null; productos: string[]; formaPago: string }

export interface NumerosFicha {
  visitas: number
  primeraVisita: string | null
  gastado: number
  ticketPromedio: number
  /** Días promedio entre visitas (con 2 o más). */
  cadaDias: number | null
  ultimaVisita: string | null
  faltas: number
  /** Turnos que ya pasaron, sin los cancelados (para "Faltó 1 de 15"). */
  turnosPasados: number
  cancelados: number
}

export type EtiquetaCliente = 'frecuente' | 'nuevo' | 'cumple' | 'riesgo'

const diaDe = (iso: string) => iso.slice(0, 10)
/** ¿Fue al turno? Ya pasó y no se canceló ni faltó (los de antes, sin estado claro, cuentan). */
export const vinoAlTurno = (t: Pick<TurnoDelCliente, 'inicio' | 'estado'>, ahora: Date) =>
  new Date(t.inicio).getTime() <= ahora.getTime() && t.estado !== 'cancelado' && t.estado !== 'no_vino'

/**
 * Visitas = días distintos con un turno al que fue o con una compra. Gastó = compras + OT
 * entregadas − devoluciones (`extra`). Ticket = gastó ÷ visitas. Faltas = turnos "No vino".
 */
export function calcularNumeros(turnos: TurnoDelCliente[], compras: CompraDelCliente[], ahora: Date, extra = 0): NumerosFicha {
  const dias = new Set<string>()
  for (const t of turnos) if (vinoAlTurno(t, ahora)) dias.add(diaDe(t.inicio))
  for (const c of compras) dias.add(diaDe(c.fecha))
  const orden = [...dias].sort()
  const gastado = Math.max(0, compras.reduce((a, c) => a + c.total, 0) + extra)
  const pasados = turnos.filter(t => new Date(t.inicio).getTime() <= ahora.getTime() && t.estado !== 'cancelado')
  const cadaDias = orden.length >= 2
    ? Math.max(1, Math.round((Date.parse(`${orden[orden.length - 1]}T12:00:00`) - Date.parse(`${orden[0]}T12:00:00`)) / DIA / (orden.length - 1)))
    : null
  return {
    visitas: orden.length, primeraVisita: orden[0] ?? null, gastado, ticketPromedio: orden.length ? Math.round(gastado / orden.length) : 0, cadaDias,
    ultimaVisita: orden[orden.length - 1] ?? null, faltas: pasados.filter(t => t.estado === 'no_vino').length, turnosPasados: pasados.length,
    cancelados: turnos.filter(t => t.estado === 'cancelado').length,
  }
}

/** Días que faltan para el cumpleaños (0 = hoy), o null si no se sabe. */
export function diasAlCumple(fechaNacimiento: string | null | undefined, hoy: Date): number | null {
  if (!fechaNacimiento || !/^\d{4}-\d{2}-\d{2}$/.test(fechaNacimiento)) return null
  const [, m, d] = fechaNacimiento.split('-').map(Number)
  const h = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  let c = new Date(hoy.getFullYear(), m - 1, d)
  if (c < h) c = new Date(hoy.getFullYear() + 1, m - 1, d)
  return Math.round((c.getTime() - h.getTime()) / DIA)
}

/**
 * Etiquetas automáticas: frecuente (4 visitas o más en 6 meses), nuevo (1 visita), cumpleaños
 * cerca (próximos 7 días) y en riesgo (sin volver hace más del doble de lo que suele tardar).
 */
export function etiquetasDe(n: NumerosFicha, dias: string[], fechaNacimiento: string | null, hoy: Date): EtiquetaCliente[] {
  const res: EtiquetaCliente[] = []
  const desde = diaDe(new Date(hoy.getTime() - 182 * DIA).toISOString())
  if (dias.filter(d => d >= desde).length >= 4) res.push('frecuente')
  if (n.visitas === 1) res.push('nuevo')
  const c = diasAlCumple(fechaNacimiento, hoy)
  if (c !== null && c <= 7) res.push('cumple')
  if (n.cadaDias && n.ultimaVisita && (hoy.getTime() - Date.parse(`${n.ultimaVisita}T12:00:00`)) / DIA > 2 * n.cadaDias) res.push('riesgo')
  return res
}

export const ETIQUETA_TEXTO: Record<EtiquetaCliente, string> = { frecuente: 'Cliente frecuente', nuevo: 'Cliente nuevo', cumple: 'Cumpleaños cerca', riesgo: 'En riesgo' }

const DIAS_PLURAL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados']

/** El profesional con quien más fue y la franja ("sábados a la tarde"), de los turnos a los que fue. */
export function preferencias(turnos: TurnoDelCliente[], ahora: Date): { profesional: string | null; franja: string | null } {
  const fue = turnos.filter(t => vinoAlTurno(t, ahora))
  if (!fue.length) return { profesional: null, franja: null }
  const cuenta = <K,>(xs: K[]) => { const m = new Map<K, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0] ?? null }
  const pro = cuenta(fue.filter(t => t.empleadoNombre).map(t => t.empleadoNombre!))
  const fr = cuenta(fue.map(t => { const d = new Date(t.inicio); return `${d.getDay()}|${d.getHours() < 13 ? 'mañana' : 'tarde'}` }))
  // Solo si se repite (2 veces o más) o es la única visita.
  const vale = (x: [unknown, number] | null) => !!x && (x[1] >= 2 || fue.length === 1)
  return {
    profesional: vale(pro) ? (pro![0] as string).split(' ')[0] : null,
    franja: vale(fr) ? (() => { const [d, p] = (fr![0] as string).split('|'); return `${DIAS_PLURAL[Number(d)]} a la ${p}` })() : null,
  }
}

// ── Lo que lee la ficha ─────────────────────────────────────────────────────

export interface EntradaFicha {
  clave: string
  tipo: 'turno' | 'compra' | 'falta' | 'cancelado'
  fecha: string
  que: string
  con: string
  monto: number | null
  /** "Vino", "Compra", "No vino", "Canceló con aviso", "Reservado"… */
  estado: string
  color: string | null
  nota: string | null
  extra: string
  citaId: number | null
  /** La venta (para reimprimir, WhatsApp o devolución). */
  ventaId?: number | null
  ventaNumero?: number | null
  /** 39d: "Local Norte" (solo con multi-local). */
  local?: string | null
}

export interface FichaClienteTurnos {
  numeros: NumerosFicha
  etiquetas: EtiquetaCliente[]
  preferido: { profesional: string | null; franja: string | null }
  proximo: { id: number; inicio: string; titulo: string; profesional: string | null; estado: string; sena: { monto: number; estado: string; forma: string } | null } | null
  historial: EntradaFicha[]
  /** Hay turnos (para mostrar la parte de turnos de la ficha). */
  conTurnos: boolean
}

export async function leerFichaCliente(clienteId: number, ahora = new Date()): Promise<FichaClienteTurnos> {
  const db = await getDb()
  const [cli] = await db.select<{ fecha_nacimiento: string | null }[]>('SELECT fecha_nacimiento FROM clientes WHERE id = ?', [clienteId])
  const ct = await db.select<any[]>(
    `SELECT c.id, c.fecha_inicio, COALESCE(c.estado, 'reservado') AS estado, c.titulo, c.empleado_id, e.nombre AS empleado_nombre, c.nota_tecnica,
            c.venta_pos_id, COALESCE(c.precio, 0) AS precio, c.motivo_cancelacion, c.cancelado_en, c.color, c.local_origen
       FROM citas c LEFT JOIN empleados e ON e.id = c.empleado_id WHERE c.cliente_id = ? ORDER BY c.fecha_inicio DESC`, [clienteId])
  const ids = ct.map(t => Number(t.id)).filter(Number.isInteger)
  const serv = ids.length ? await db.select<{ cita_id: number; nombre: string }[]>(`SELECT cita_id, nombre FROM cita_servicios WHERE cita_id IN (${ids.join(',')}) ORDER BY orden, id`) : []
  const senas = ids.length ? await db.select<{ cita_id: number; monto: number; estado: string; forma: string }[]>(`SELECT cita_id, monto, estado, forma FROM senas_turno WHERE cita_id IN (${ids.join(',')}) ORDER BY id`) : []
  const turnos: TurnoDelCliente[] = ct.map(t => ({
    id: t.id, inicio: t.fecha_inicio, estado: t.estado, titulo: t.titulo, empleadoId: t.empleado_id ?? null, empleadoNombre: t.empleado_nombre ?? null,
    notaTecnica: t.nota_tecnica ?? null, ventaPosId: t.venta_pos_id ?? null, precio: t.precio, servicios: serv.filter(s => s.cita_id === t.id).map(s => s.nombre),
  }))
  const vs = await db.select<any[]>(
    `SELECT v.id, v.numero, v.fecha, v.total_final, v.cita_id, v.forma_pago, v.local_id FROM ventas_pos v WHERE v.cliente_id = ? ORDER BY v.fecha DESC`, [clienteId])
  const vIds = vs.map(v => Number(v.id)).filter(Number.isInteger)
  const items = vIds.length ? await db.select<{ venta_id: number; nombre: string; tipo_item: string }[]>(`SELECT venta_id, nombre, tipo_item FROM items_venta_pos WHERE venta_id IN (${vIds.join(',')}) ORDER BY id`) : []
  const compras: CompraDelCliente[] = vs.map(v => ({ id: v.id, numero: v.numero, fecha: v.fecha, total: v.total_final, citaId: v.cita_id ?? null, formaPago: v.forma_pago, productos: items.filter(i => i.venta_id === v.id).map(i => i.nombre) }))
  const [ex] = await db.select<{ ots: number; devuelto: number }[]>(
    `SELECT COALESCE((SELECT SUM(total_final) FROM ordenes_trabajo WHERE cliente_id = ? AND estado = 'entregado'), 0) AS ots,
            COALESCE((SELECT SUM(total_devuelto) FROM devoluciones WHERE cliente_id = ?), 0) AS devuelto`, [clienteId, clienteId])
  const numeros = calcularNumeros(turnos, compras, ahora, (ex?.ots ?? 0) - (ex?.devuelto ?? 0))
  const dias = [...new Set([...turnos.filter(t => vinoAlTurno(t, ahora)).map(t => diaDe(t.inicio)), ...compras.map(c => diaDe(c.fecha))])]

  const ventaDe = new Map(compras.map(c => [c.id, c]))
  const info = await leerInfoCajas().catch(() => null)
  const nombreDe = (id: string | null | undefined) => (info && esMultilocal(info) && id ? nombreLocal(info, id) : null)
  const historial: EntradaFicha[] = []
  for (const t of turnos) {
    const r = ct.find(x => x.id === t.id)
    const v = t.ventaPosId ? ventaDe.get(t.ventaPosId) : undefined
    const otros = v ? v.productos.filter(p => !t.servicios.includes(p)) : []
    const futuro = new Date(t.inicio).getTime() > ahora.getTime()
    const tipo: EntradaFicha['tipo'] = t.estado === 'no_vino' ? 'falta' : t.estado === 'cancelado' ? 'cancelado' : 'turno'
    historial.push({
      clave: `t${t.id}`, tipo, fecha: t.inicio, que: t.servicios.join(' + ') || t.titulo, con: t.empleadoNombre?.split(' ')[0] ?? '—',
      monto: v ? v.total : null,
      estado: tipo === 'falta' ? 'No vino' : tipo === 'cancelado' ? 'Canceló' : futuro ? 'Reservado' : t.estado === 'cobrado' ? 'Vino' : 'Vino',
      color: r?.color ?? null, nota: t.notaTecnica, citaId: t.id, ventaId: v?.id ?? null, ventaNumero: v?.numero ?? null, local: nombreDe(r?.local_origen),
      extra: [
        otros.length ? `Compró además ${otros.join(', ')}.` : '',
        v ? `Venta #${v.numero}.` : '',
        tipo === 'cancelado' && r?.motivo_cancelacion ? `Motivo: ${r.motivo_cancelacion}.` : '',
      ].filter(Boolean).join(' '),
    })
  }
  for (const c of compras) {
    if (c.citaId && turnos.some(t => t.id === c.citaId)) continue // ya está en su turno
    historial.push({ clave: `v${c.id}`, tipo: 'compra', fecha: c.fecha, que: c.productos.slice(0, 3).join(', ') + (c.productos.length > 3 ? ` y ${c.productos.length - 3} más` : ''), con: 'Caja', monto: c.total, estado: 'Compra', color: null, nota: null, extra: `Venta #${c.numero}.`, citaId: null, ventaId: c.id, ventaNumero: c.numero, local: nombreDe(vs.find(v => v.id === c.id)?.local_id) })
  }
  historial.sort((a, b) => (a.fecha < b.fecha ? 1 : -1))

  const prox = [...turnos].reverse().find(t => new Date(t.inicio).getTime() >= ahora.getTime() && !['cancelado', 'no_vino', 'cobrado'].includes(t.estado))
  const s = prox ? senas.filter(x => x.cita_id === prox.id).slice(-1)[0] ?? null : null
  return {
    numeros, etiquetas: etiquetasDe(numeros, dias, cli?.fecha_nacimiento ?? null, ahora), preferido: preferencias(turnos, ahora),
    proximo: prox ? { id: prox.id, inicio: prox.inicio, titulo: prox.servicios.join(' + ') || prox.titulo, profesional: prox.empleadoNombre, estado: prox.estado, sena: s ? { monto: s.monto, estado: s.estado, forma: s.forma } : null } : null,
    historial, conTurnos: turnos.length > 0,
  }
}

// ── Ficha técnica ───────────────────────────────────────────────────────────

export interface FichaTecnica { id: number; formula: string; tipo: string; tenerEnCuenta: string; leGusta: string; por: string; en: string }

export async function historialFichaTecnica(clienteId: number): Promise<FichaTecnica[]> {
  const db = await getDb()
  const f = await db.select<any[]>('SELECT * FROM fichas_tecnicas WHERE cliente_id = ? ORDER BY creado_en DESC, id DESC', [clienteId])
  return f.map(x => ({ id: x.id, formula: x.formula ?? '', tipo: x.tipo ?? '', tenerEnCuenta: x.tener_en_cuenta ?? '', leGusta: x.le_gusta ?? '', por: x.creado_por, en: x.creado_en }))
}

/** Guarda la ficha si cambió algo (queda como una versión nueva, con quién y cuándo). */
export async function guardarFichaTecnica(clienteId: number, d: Pick<FichaTecnica, 'formula' | 'tipo' | 'tenerEnCuenta' | 'leGusta'>): Promise<boolean> {
  exigirEditar('clientes')
  const actual = (await historialFichaTecnica(clienteId))[0]
  const limpio = { formula: d.formula.trim(), tipo: d.tipo.trim(), tenerEnCuenta: d.tenerEnCuenta.trim(), leGusta: d.leGusta.trim() }
  if (actual && actual.formula === limpio.formula && actual.tipo === limpio.tipo && actual.tenerEnCuenta === limpio.tenerEnCuenta && actual.leGusta === limpio.leGusta) return false
  const db = await getDb()
  await db.execute('INSERT INTO fichas_tecnicas (cliente_id, formula, tipo, tener_en_cuenta, le_gusta, creado_por, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [clienteId, limpio.formula || null, limpio.tipo || null, limpio.tenerEnCuenta || null, limpio.leGusta || null, usuario(), new Date().toISOString()])
  await registrarActividad({ modulo: 'Clientes', accion: 'Cambió la ficha técnica', entidadTipo: 'cliente', entidadId: clienteId })
  return true
}

// ── Nota técnica del turno ──────────────────────────────────────────────────

/** Lo que se precarga en la nota técnica: la última nota del cliente o, si no hay, su fórmula. */
export async function notaParaPrecargar(clienteId: number | null, citaId: number): Promise<string> {
  if (!clienteId) return ''
  const db = await getDb()
  const [propia] = await db.select<{ nota_tecnica: string | null }[]>('SELECT nota_tecnica FROM citas WHERE id = ?', [citaId])
  if (propia?.nota_tecnica) return propia.nota_tecnica
  const [ult] = await db.select<{ nota_tecnica: string }[]>(
    `SELECT nota_tecnica FROM citas WHERE cliente_id = ? AND id <> ? AND COALESCE(nota_tecnica, '') <> '' ORDER BY fecha_inicio DESC LIMIT 1`, [clienteId, citaId])
  if (ult) return ult.nota_tecnica
  return (await historialFichaTecnica(clienteId))[0]?.formula ?? ''
}

export async function guardarNotaTecnica(citaId: number, nota: string): Promise<void> {
  exigirEditar('agenda')
  const db = await getDb()
  await db.execute('UPDATE citas SET nota_tecnica = ?, actualizado_en = ? WHERE id = ?', [nota.trim() || null, new Date().toISOString(), citaId])
}

// ── Fotos y consentimientos (solo en esta PC) ───────────────────────────────

const carpetaCliente = (clienteId: number, sub: string) => `${CARPETA_ADJUNTOS}/clientes/${clienteId}/${sub}`

/** Una foto de la ficha. `guardadaEn`: la foto está en otra PC ("Local Centro"): acá solo se sabe que existe. */
export interface FotoCliente extends Adjunto { guardadaEn: string | null }

export async function fotosDeCliente(clienteId: number): Promise<FotoCliente[]> {
  const propias: FotoCliente[] = (await listarAdjuntos('cliente', clienteId)).map(a => ({ ...a, guardadaEn: null }))
  const db = await getDb()
  const otras = await db.select<{ id: number; cita_id: number | null; etiqueta: string | null; creado_en: string; local_origen: string | null }[]>(
    'SELECT id, cita_id, etiqueta, creado_en, local_origen FROM fotos_cliente WHERE cliente_id = ? AND adjunto_id IS NULL ORDER BY creado_en', [clienteId])
  const info = otras.length ? await leerInfoCajas().catch(() => null) : null
  const deOtra: FotoCliente[] = otras.map(r => ({
    id: -r.id, entidad: 'cliente', entidadId: clienteId, ruta: '', nombre: 'Foto', tipo: 'imagen', creadoEn: r.creado_en, citaId: r.cita_id, etiqueta: r.etiqueta,
    guardadaEn: (info && r.local_origen ? nombreLocal(info, r.local_origen) : null) ?? 'otra PC',
  }))
  return [...propias, ...deOtra].sort((a, b) => (a.creadoEn < b.creadoEn ? -1 : 1))
}

/** El registro que viaja a las otras PCs (sin el archivo). */
const sqlRegistroFoto = (clienteId: number, a: Adjunto) =>
  `INSERT INTO fotos_cliente (cliente_id, cita_id, adjunto_id, etiqueta, creado_en, local_origen)
   VALUES (${Number(clienteId)}, ${a.citaId ? Number(a.citaId) : 'NULL'}, ${Number(a.id)}, ${a.etiqueta ? `'${a.etiqueta.replace(/'/g, "''")}'` : 'NULL'}, '${a.creadoEn.replace(/'/g, "''")}', ${LOCAL_ORIGEN})`

export async function agregarFotos(clienteId: number, rutas: string[], extra: { citaId?: number | null; etiqueta?: string | null } = {}) {
  exigirEditar('clientes')
  const r = await adjuntarA('cliente', clienteId, carpetaCliente(clienteId, 'fotos'), rutas, extra)
  const db = await getDb()
  for (const a of r.agregados) await db.execute(sqlRegistroFoto(clienteId, a))
  return r
}

export async function agregarFotoCamara(clienteId: number, bytes: Uint8Array, extra: { citaId?: number | null; etiqueta?: string | null } = {}): Promise<Adjunto> {
  exigirEditar('clientes')
  const a = await guardarFoto('cliente', clienteId, carpetaCliente(clienteId, 'fotos'), bytes, extra)
  await (await getDb()).execute(sqlRegistroFoto(clienteId, a))
  return a
}

/** Borra la foto (archivo y registro). La de otra PC se borra desde esa PC. */
export async function quitarFoto(f: FotoCliente): Promise<void> {
  exigirEditar('clientes')
  if (f.guardadaEn) throw new Error(`La foto está guardada en ${f.guardadaEn}: se borra desde ahí.`)
  await (await getDb()).execute('DELETE FROM fotos_cliente WHERE adjunto_id = ?', [f.id])
  await quitarAdjunto(f)
}

export interface Consentimiento { id: number; fecha: string; nota: string | null; archivos: Adjunto[] }

export async function consentimientosDe(clienteId: number): Promise<Consentimiento[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; fecha: string; nota: string | null }[]>('SELECT id, fecha, nota FROM consentimientos WHERE cliente_id = ? ORDER BY fecha DESC, id DESC', [clienteId])
  return Promise.all(f.map(async c => ({ id: c.id, fecha: c.fecha, nota: c.nota, archivos: await listarAdjuntos('consentimiento', c.id) })))
}

/** Registra el consentimiento firmado (con fecha) y guarda el PDF o la foto en esta PC. */
export async function cargarConsentimiento(clienteId: number, fecha: string, rutas: string[], nota = ''): Promise<{ errores: string[] }> {
  exigirEditar('clientes')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Poné la fecha en que lo firmó.')
  if (!rutas.length) throw new Error('Elegí el PDF o la foto del consentimiento.')
  const db = await getDb()
  const r = await db.execute('INSERT INTO consentimientos (cliente_id, fecha, nota, creado_por, creado_en) VALUES (?, ?, ?, ?, ?)',
    [clienteId, fecha, nota.trim() || null, usuario(), new Date().toISOString()])
  const { errores } = await adjuntarA('consentimiento', Number(r.lastInsertId), carpetaCliente(clienteId, 'consentimientos'), rutas)
  await registrarActividad({ modulo: 'Clientes', accion: 'Cargó un consentimiento', detalle: fecha, entidadTipo: 'cliente', entidadId: clienteId })
  return { errores }
}

/** ¿Alguno de esos servicios pide consentimiento y el cliente todavía no tiene uno? */
export async function faltaConsentimiento(clienteId: number | null, servicioIds: number[]): Promise<string[]> {
  if (!clienteId || !servicioIds.length) return []
  const db = await getDb()
  const piden = await db.select<{ nombre: string }[]>(
    `SELECT nombre FROM productos WHERE id IN (${servicioIds.filter(Number.isInteger).join(',') || 0}) AND COALESCE(requiere_consentimiento, 0) = 1`)
  if (!piden.length) return []
  const [c] = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM consentimientos WHERE cliente_id = ?', [clienteId])
  return c?.n ? [] : piden.map(p => p.nombre)
}
