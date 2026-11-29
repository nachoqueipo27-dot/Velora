import { sqlAlcanceMovimientos, type Alcance } from '../alcance'
import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { useSessionStore } from '../../store/sessionStore'
import { formatearPesos } from '../dinero'
import { EFECTO_SALDO_SQL, ejecutarScript, entero, enteroONull, fechaSql, textoSql } from './sql'

// Cuentas, medios de cobro y movimientos de Finanzas.

export type TipoCuenta = 'efectivo' | 'banco' | 'mercadopago' | 'otra'
export type TipoMovimiento = 'ingreso' | 'egreso' | 'transferencia_salida' | 'transferencia_entrada' | 'ajuste'
export type OrigenMovimiento = 'cobro' | 'gasto' | 'cobro_deuda' | 'pago_proveedor' | 'transferencia' | 'ajuste' | 'manual' | 'devolucion'

export const TIPOS_CUENTA: { value: TipoCuenta; label: string }[] = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'banco', label: 'Banco' },
  { value: 'mercadopago', label: 'Mercado Pago' },
  { value: 'otra', label: 'Otra' },
]

export const ETIQUETA_TIPO_MOV: Record<TipoMovimiento, string> = {
  ingreso: 'Ingreso', egreso: 'Egreso', transferencia_salida: 'Transferencia (sale)',
  transferencia_entrada: 'Transferencia (entra)', ajuste: 'Ajuste',
}
export const ETIQUETA_ORIGEN: Record<OrigenMovimiento, string> = {
  cobro: 'Cobro de caja', gasto: 'Gasto de caja', cobro_deuda: 'Cobro de deuda', pago_proveedor: 'Pago a proveedor',
  transferencia: 'Transferencia', ajuste: 'Ajuste de saldo', manual: 'Manual', devolucion: 'Devolución',
}

export interface Cuenta {
  id: number
  nombre: string
  tipo: TipoCuenta
  saldoInicial: number
  fechaSaldoInicial: string | null
  activa: boolean
  orden: number
  /** Saldo actual (centavos). */
  saldo: number
}

export interface MedioPago {
  formaPago: string
  cuentaId: number | null
  comisionPct: number
  comisionFija: number
  ivaSobreComision: boolean
}

export interface MovimientoFin {
  id: number
  fecha: string
  cuentaId: number
  cuentaNombre: string
  tipo: TipoMovimiento
  monto: number
  comision: number
  origen: OrigenMovimiento
  origenId: number | null
  categoria: string
  descripcion: string
  empleadoId: number | null
}

const empleadoActual = () => useSessionStore.getState().usuario?.id ?? null

// ─── Cuentas ─────────────────────────────────────────────────────────────────

export async function listarCuentas(incluirInactivas = false): Promise<Cuenta[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT k.*, k.saldo_inicial + COALESCE((
        SELECT SUM(${EFECTO_SALDO_SQL}) FROM movimientos_fin f
        WHERE f.cuenta_id = k.id AND (k.fecha_saldo_inicial IS NULL OR f.fecha >= k.fecha_saldo_inicial)
      ), 0) AS saldo
     FROM cuentas k ${incluirInactivas ? '' : 'WHERE k.activa = 1'} ORDER BY k.activa DESC, k.orden, k.id`)
  return filas.map(r => ({
    id: r.id, nombre: r.nombre, tipo: r.tipo, saldoInicial: r.saldo_inicial ?? 0, fechaSaldoInicial: r.fecha_saldo_inicial ?? null,
    activa: r.activa === 1, orden: r.orden ?? 0, saldo: r.saldo ?? 0,
  }))
}

export async function crearCuenta(datos: { nombre: string; tipo: TipoCuenta; saldoInicial: number }): Promise<void> {
  exigirEditar('finanzas')
  const nombre = datos.nombre.trim()
  if (!nombre) throw new Error('Poné un nombre a la cuenta.')
  const db = await getDb()
  const ahora = new Date().toISOString()
  const orden = await db.select<{ m: number | null }[]>('SELECT MAX(orden) AS m FROM cuentas')
  await db.execute(
    'INSERT INTO cuentas (nombre, tipo, saldo_inicial, fecha_saldo_inicial, activa, orden, creado_en) VALUES (?, ?, ?, ?, 1, ?, ?)',
    [nombre, datos.tipo, entero(datos.saldoInicial, 'saldo'), ahora, (orden[0]?.m ?? 0) + 1, ahora])
  await registrarActividad({ modulo: 'Finanzas', accion: 'Creó una cuenta', detalle: `${nombre} · saldo inicial ${formatearPesos(datos.saldoInicial)}` })
}

export async function editarCuenta(id: number, datos: { nombre: string; tipo: TipoCuenta; activa: boolean }): Promise<void> {
  exigirEditar('finanzas')
  const nombre = datos.nombre.trim()
  if (!nombre) throw new Error('Poné un nombre a la cuenta.')
  const db = await getDb()
  if (!datos.activa) {
    const usada = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM medios_pago WHERE cuenta_id = ?', [id])
    if ((usada[0]?.n ?? 0) > 0) throw new Error('Esta cuenta recibe cobros: antes cambiá ese medio de cobro a otra cuenta.')
  }
  await db.execute('UPDATE cuentas SET nombre = ?, tipo = ?, activa = ? WHERE id = ?', [nombre, datos.tipo, datos.activa ? 1 : 0, id])
}

/** Asistente o corrección: "hoy tengo $ X en esta cuenta". Lo anterior deja de sumar al saldo. */
export async function fijarSaldoInicial(id: number, saldo: number): Promise<void> {
  exigirEditar('finanzas')
  const db = await getDb()
  await db.execute('UPDATE cuentas SET saldo_inicial = ?, fecha_saldo_inicial = ? WHERE id = ?', [entero(saldo, 'saldo'), new Date().toISOString(), id])
}

// ─── Medios de cobro ─────────────────────────────────────────────────────────

export async function listarMedios(): Promise<MedioPago[]> {
  const db = await getDb()
  const filas = await db.select<any[]>('SELECT * FROM medios_pago ORDER BY forma_pago')
  return filas.map(r => ({
    formaPago: r.forma_pago, cuentaId: r.cuenta_id ?? null, comisionPct: r.comision_pct ?? 0,
    comisionFija: r.comision_fija ?? 0, ivaSobreComision: r.iva_sobre_comision !== 0,
  }))
}

export async function guardarMedio(m: MedioPago): Promise<void> {
  exigirEditar('finanzas')
  if (!(m.comisionPct >= 0 && m.comisionPct < 100)) throw new Error('La comisión tiene que estar entre 0 y 100%.')
  const db = await getDb()
  await db.execute(
    'UPDATE medios_pago SET cuenta_id = ?, comision_pct = ?, comision_fija = ?, iva_sobre_comision = ? WHERE forma_pago = ?',
    [m.cuentaId, m.comisionPct, Math.max(0, Math.round(m.comisionFija)), m.ivaSobreComision ? 1 : 0, m.formaPago])
}

// ─── Movimientos ─────────────────────────────────────────────────────────────

const mapMov = (r: any): MovimientoFin => ({
  id: r.id, fecha: r.fecha, cuentaId: r.cuenta_id, cuentaNombre: r.cuenta_nombre ?? '', tipo: r.tipo, monto: r.monto,
  comision: r.comision ?? 0, origen: r.origen, origenId: r.origen_id ?? null, categoria: r.categoria ?? '',
  descripcion: r.descripcion ?? '', empleadoId: r.empleado_id ?? null,
})

/** Movimientos de un mes ('YYYY-MM'), del más nuevo al más viejo. */
export async function movimientosDelMes(mes: string, alcance: Alcance = { tipo: 'todos' }): Promise<MovimientoFin[]> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT f.*, k.nombre AS cuenta_nombre FROM movimientos_fin f JOIN cuentas k ON k.id = f.cuenta_id
     WHERE substr(f.fecha, 1, 7) = ? AND ${sqlAlcanceMovimientos(alcance)} ORDER BY f.fecha DESC, f.id DESC`, [mes])
  return filas.map(mapMov)
}

/** Un movimiento por id (para abrirlo desde un aviso de Finanzas). */
export async function movimientoPorId(id: number): Promise<MovimientoFin | null> {
  const db = await getDb()
  const filas = await db.select<any[]>(
    `SELECT f.*, k.nombre AS cuenta_nombre FROM movimientos_fin f JOIN cuentas k ON k.id = f.cuenta_id WHERE f.id = ?`, [id])
  return filas[0] ? mapMov(filas[0]) : null
}

/** "Depositar el efectivo en el banco": sale de una cuenta y entra en otra. */
export async function transferir(desde: number, hacia: number, monto: number, nota: string): Promise<void> {
  exigirEditar('finanzas')
  if (desde === hacia) throw new Error('Elegí dos cuentas distintas.')
  if (!(monto > 0)) throw new Error('El monto tiene que ser mayor a cero.')
  const db = await getDb()
  const ahora = new Date().toISOString()
  const emp = enteroONull(empleadoActual(), 'empleado')
  const desc = textoSql(nota.trim() || null)
  await ejecutarScript(db, [
    `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, categoria, descripcion, empleado_id, creado_en)
       VALUES (${fechaSql(ahora)}, ${entero(desde, 'cuenta')}, 'transferencia_salida', ${entero(monto, 'monto')}, 0, 'transferencia', 'Transferencia', ${desc}, ${emp}, ${fechaSql(ahora)});`,
    // Las dos patas apuntan a la salida (origen_id), para encontrarlas juntas.
    `UPDATE movimientos_fin SET origen_id = id WHERE id = last_insert_rowid();`,
    `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, origen_id, categoria, descripcion, empleado_id, creado_en)
       VALUES (${fechaSql(ahora)}, ${entero(hacia, 'cuenta')}, 'transferencia_entrada', ${monto}, 0, 'transferencia',
               (SELECT MAX(id) FROM movimientos_fin WHERE tipo = 'transferencia_salida'), 'Transferencia', ${desc}, ${emp}, ${fechaSql(ahora)});`,
  ])
  await registrarActividad({ modulo: 'Finanzas', accion: 'Transfirió entre cuentas', detalle: `${formatearPesos(monto)}${nota.trim() ? ` · ${nota.trim()}` : ''}` })
}

/** "El saldo real de esta cuenta es $ X": ajuste por la diferencia, con nota obligatoria. */
export async function ajustarSaldo(cuentaId: number, saldoReal: number, nota: string): Promise<number> {
  exigirEditar('finanzas')
  if (!nota.trim()) throw new Error('Escribí por qué se ajusta (por ejemplo: "diferencia de arqueo").')
  const cuenta = (await listarCuentas(true)).find(c => c.id === cuentaId)
  if (!cuenta) throw new Error('No se encontró la cuenta.')
  const diferencia = entero(saldoReal, 'saldo') - cuenta.saldo
  if (diferencia === 0) return 0
  const db = await getDb()
  const ahora = new Date().toISOString()
  await db.execute(
    `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, categoria, descripcion, empleado_id, creado_en)
     VALUES (?, ?, 'ajuste', ?, 0, 'ajuste', 'Ajuste de saldo', ?, ?, ?)`,
    [ahora, cuentaId, diferencia, nota.trim(), empleadoActual(), ahora])
  await registrarActividad({
    modulo: 'Finanzas', accion: 'Ajustó el saldo de una cuenta',
    detalle: `${cuenta.nombre}: ${formatearPesos(cuenta.saldo)} → ${formatearPesos(saldoReal)} · ${nota.trim()}`,
  })
  return diferencia
}

/** Ingreso o egreso cargado a mano (con categoría). */
export async function movimientoManual(d: { tipo: 'ingreso' | 'egreso'; cuentaId: number; monto: number; categoria: string; descripcion: string; fecha?: string }): Promise<void> {
  exigirEditar('finanzas')
  if (!(d.monto > 0)) throw new Error('El monto tiene que ser mayor a cero.')
  if (!d.categoria.trim()) throw new Error('Elegí o escribí una categoría.')
  const db = await getDb()
  const ahora = new Date().toISOString()
  const fecha = d.fecha ? `${d.fecha}T12:00:00.000Z` : ahora
  await db.execute(
    `INSERT INTO movimientos_fin (fecha, cuenta_id, tipo, monto, comision, origen, categoria, descripcion, empleado_id, creado_en)
     VALUES (?, ?, ?, ?, 0, 'manual', ?, ?, ?, ?)`,
    [fecha, d.cuentaId, d.tipo, entero(d.monto, 'monto'), d.categoria.trim(), d.descripcion.trim() || null, empleadoActual(), ahora])
  await registrarActividad({ modulo: 'Finanzas', accion: d.tipo === 'ingreso' ? 'Cargó un ingreso' : 'Cargó un egreso', detalle: `${d.categoria.trim()} · ${formatearPesos(d.monto)}` })
}

/** Borra un movimiento manual (los automáticos se corrigen desde su origen). */
export async function eliminarMovimientoManual(id: number): Promise<void> {
  exigirEditar('finanzas')
  const db = await getDb()
  await db.execute(`DELETE FROM movimientos_fin WHERE id = ? AND origen = 'manual'`, [id])
}
