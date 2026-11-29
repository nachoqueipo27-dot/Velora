import { getDb } from '../../db'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { ejecutarScript, entero, enteroONull, fechaSql, textoSql } from '../finanzas/sql'
import { LOCAL_ORIGEN } from '../miCaja'
import { sincronizarPronto } from '../../sync/motor'
import { uidFijo } from '../../sync/uid'
import { useInventarioStore } from '../../store/inventarioStore'
import { colorAgenda } from './servicios'

// Paquetes de sesiones (39c, Paquetes.dc.html y PaqueteNuevo.dc.html). Un paquete se vende una vez
// en el punto de venta (es un producto de tipo 'paquete') y el cliente usa las sesiones en sus
// turnos. Al venderlo se crea paquetes_cliente con UNA COPIA de las condiciones de ese momento:
// cambiar el paquete después no afecta a quien ya lo compró.
//  - Precio: descuento % sobre el precio suelto o precio fijo. Cada sesión vale precio ÷ sesiones
//    (la comisión del profesional se calcula sobre ese valor, el día que la hace).
//  - 39d: el precio que queda en paquetes_cliente es el que se cobró de verdad (con el descuento del
//    ítem, la promoción y el descuento de toda la venta prorrateado): de ahí salen el valor por
//    sesión, las comisiones, el saldo a favor al vencer y lo pendiente de usar en Finanzas.
//  - Forma de pago: todo al comprarlo, mitad y mitad (la segunda mitad a la cuenta corriente, con
//    vencimiento en la 3.ª sesión) o todo en cuenta corriente.
//  - Falta sin avisar: se descuenta la sesión, no se descuenta o se pregunta cada vez.
//  - Al vencer con sesiones sin usar: se pierden, pasan a saldo a favor o se extiende 1 mes (una vez).
// Facturación (40): el paquete se factura al venderlo (es una venta más); las sesiones usadas van
// a $ 0 y no se vuelven a facturar. Cuando exista el 40, solo hay que no facturar los items a $ 0.

export type FormaPagoPaquete = 'todo' | 'mitad' | 'cuenta'
export type ReglaFalta = 'descontar' | 'no' | 'preguntar'
export type AlVencer = 'perder' | 'saldo' | 'extender'

export const FORMA_PAGO_TEXTO: Record<FormaPagoPaquete, string> = { todo: 'Todo al comprarlo', mitad: 'Mitad ahora y mitad en la 3.ª sesión', cuenta: 'En cuenta corriente' }
export const REGLA_FALTA_TEXTO: Record<ReglaFalta, string> = { descontar: 'Se descuenta la sesión', no: 'No se descuenta', preguntar: 'Preguntar cada vez' }
export const AL_VENCER_TEXTO: Record<AlVencer, string> = { perder: 'Se pierden', saldo: 'Pasan a saldo a favor', extender: 'Se puede extender 1 mes' }

export interface LineaPaquete { servicioId: number; nombre: string; cantidad: number; precioUnit: number; duracion: number; color: string }

export interface Paquete {
  id: number
  productoId: number
  nombre: string
  activo: boolean
  precio: number
  modoPrecio: 'pct' | 'fijo'
  descuentoPct: number
  formaPago: FormaPagoPaquete
  venceMeses: number | null
  frecuenciaSemanas: number | null
  reglaFalta: ReglaFalta
  compartible: boolean
  alVencer: AlVencer
  locales: string[] | null
  lineas: LineaPaquete[]
  sesiones: number
  suelto: number
  valorSesion: number
  vendidos: number
  activos: number
}

const DIA = 86400000
/** Date → 'YYYY-MM-DD' (local). */
export const fechaLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const sumarMeses = (d: Date, m: number) => { const x = new Date(d); x.setMonth(x.getMonth() + m); return x }

/** Sesiones, precio suelto, precio del paquete, valor por sesión y ahorro (redondeado a $ 100). */
export function calcularPaquete(lineas: { cantidad: number; precioUnit: number }[], modo: 'pct' | 'fijo', pct: number, fijo: number) {
  const sesiones = lineas.reduce((a, l) => a + l.cantidad, 0)
  const suelto = lineas.reduce((a, l) => a + l.cantidad * l.precioUnit, 0)
  const precio = modo === 'fijo' ? Math.max(0, Math.round(fijo)) : Math.round((suelto * (1 - pct / 100)) / 10000) * 10000
  const valorSesion = sesiones ? Math.round(precio / sesiones) : 0
  const ahorro = Math.max(0, suelto - precio)
  return { sesiones, suelto, precio, valorSesion, ahorro, ahorroPct: suelto ? Math.round((ahorro / suelto) * 100) : 0 }
}

const leerLocales = (v: string | null): string[] | null => { try { const l = v ? JSON.parse(v) : null; return Array.isArray(l) && l.length ? l.map(String) : null } catch { return null } }

export async function listarPaquetes(): Promise<Paquete[]> {
  const db = await getDb()
  const f = await db.select<any[]>(
    `SELECT q.*, p.nombre, p.precio, COALESCE(p.activo, 1) AS activo,
            (SELECT COUNT(*) FROM paquetes_cliente pc WHERE pc.paquete_id = q.id) AS vendidos,
            (SELECT COUNT(*) FROM paquetes_cliente pc WHERE pc.paquete_id = q.id AND pc.estado = 'activo') AS activos
       FROM paquetes q JOIN productos p ON p.id = q.producto_id ORDER BY p.nombre`)
  if (!f.length) return []
  const l = await db.select<{ paquete_id: number; servicio_id: number; cantidad: number; nombre: string; precio: number; duracion_min: number | null; color: string | null }[]>(
    `SELECT l.paquete_id, l.servicio_id, l.cantidad, s.nombre, s.precio, s.duracion_min, s.color FROM paquete_lineas l JOIN productos s ON s.id = l.servicio_id ORDER BY l.id`)
  return f.map(x => {
    const lineas = l.filter(y => y.paquete_id === x.id).map(y => ({ servicioId: y.servicio_id, nombre: y.nombre, cantidad: y.cantidad, precioUnit: y.precio, duracion: y.duracion_min ?? 30, color: colorAgenda(y.color).id }))
    const c = calcularPaquete(lineas, x.modo_precio === 'fijo' ? 'fijo' : 'pct', x.descuento_pct ?? 0, x.precio)
    return {
      id: x.id, productoId: x.producto_id, nombre: x.nombre, activo: x.activo !== 0, precio: x.precio, modoPrecio: x.modo_precio === 'fijo' ? 'fijo' : 'pct', descuentoPct: x.descuento_pct ?? 0,
      formaPago: x.forma_pago, venceMeses: x.vence_meses ?? null, frecuenciaSemanas: x.frecuencia_semanas ?? null, reglaFalta: x.regla_falta, compartible: x.compartible === 1,
      alVencer: x.al_vencer, locales: leerLocales(x.locales), lineas, sesiones: c.sesiones, suelto: c.suelto, valorSesion: c.valorSesion, vendidos: x.vendidos, activos: x.activos,
    }
  })
}

export interface DatosPaquete {
  nombre: string
  lineas: { servicioId: number; cantidad: number }[]
  modoPrecio: 'pct' | 'fijo'
  descuentoPct: number
  /** Precio fijo (centavos). */
  precioFijo: number
  formaPago: FormaPagoPaquete
  venceMeses: number | null
  frecuenciaSemanas: number | null
  reglaFalta: ReglaFalta
  compartible: boolean
  alVencer: AlVencer
  locales: string[] | null
  activo: boolean
}

/** Crea o actualiza el paquete (su producto, condiciones y líneas). Lo vendido no cambia. */
export async function guardarPaquete(d: DatosPaquete, id: number | null = null): Promise<number> {
  exigirEditar('inventario')
  if (!d.nombre.trim()) throw new Error('Poné el nombre del paquete.')
  if (!d.lineas.length || d.lineas.some(l => !Number.isInteger(l.cantidad) || l.cantidad < 1)) throw new Error('Elegí al menos un servicio con su cantidad de sesiones.')
  const db = await getDb()
  const ids = d.lineas.map(l => entero(l.servicioId, 'servicio'))
  const precios = new Map((await db.select<{ id: number; precio: number }[]>(`SELECT id, precio FROM productos WHERE id IN (${ids.join(',')}) AND tipo = 'servicio'`)).map(x => [x.id, x.precio]))
  if (precios.size !== new Set(ids).size) throw new Error('Algún servicio del paquete ya no existe.')
  const c = calcularPaquete(d.lineas.map(l => ({ cantidad: l.cantidad, precioUnit: precios.get(l.servicioId) ?? 0 })), d.modoPrecio, d.descuentoPct, d.precioFijo)
  if (c.precio <= 0) throw new Error('El precio del paquete tiene que ser mayor a cero.')
  const ahora = new Date().toISOString()
  const locales = d.locales?.length ? JSON.stringify(d.locales) : null
  let productoId: number
  if (id === null) {
    const r = await db.execute(
      `INSERT INTO productos (nombre, tipo, descripcion, precio, precio_costo, moneda_costo, codigo_sku, stock, stock_minimo, trazabilidad, unidad_medida, activo, borrador, creado_en, actualizado_en)
       VALUES (?, 'paquete', '', ?, 0, 'ARS', '', 0, 0, 'ninguna', 'unidad', ?, 0, ?, ?)`, [d.nombre.trim(), c.precio, d.activo ? 1 : 0, ahora, ahora])
    productoId = Number(r.lastInsertId)
    const q = await db.execute(
      `INSERT INTO paquetes (producto_id, modo_precio, descuento_pct, forma_pago, vence_meses, frecuencia_semanas, regla_falta, compartible, al_vencer, locales, creado_en, actualizado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [productoId, d.modoPrecio, d.descuentoPct, d.formaPago, d.venceMeses, d.frecuenciaSemanas, d.reglaFalta, d.compartible ? 1 : 0, d.alVencer, locales, ahora, ahora])
    id = Number(q.lastInsertId)
  } else {
    const [q] = await db.select<{ producto_id: number }[]>('SELECT producto_id FROM paquetes WHERE id = ?', [id])
    if (!q) throw new Error('Ese paquete ya no existe.')
    productoId = q.producto_id
    await db.execute('UPDATE productos SET nombre = ?, precio = ?, activo = ?, actualizado_en = ? WHERE id = ?', [d.nombre.trim(), c.precio, d.activo ? 1 : 0, ahora, productoId])
    await db.execute(
      `UPDATE paquetes SET modo_precio = ?, descuento_pct = ?, forma_pago = ?, vence_meses = ?, frecuencia_semanas = ?, regla_falta = ?, compartible = ?, al_vencer = ?, locales = ?, actualizado_en = ? WHERE id = ?`,
      [d.modoPrecio, d.descuentoPct, d.formaPago, d.venceMeses, d.frecuenciaSemanas, d.reglaFalta, d.compartible ? 1 : 0, d.alVencer, locales, ahora, id])
    await db.execute('DELETE FROM paquete_lineas WHERE paquete_id = ?', [id])
  }
  for (const l of d.lineas) await db.execute('INSERT INTO paquete_lineas (paquete_id, servicio_id, cantidad) VALUES (?, ?, ?)', [id, l.servicioId, l.cantidad])
  await registrarActividad({ modulo: 'Inventario', accion: 'Guardó un paquete', detalle: `${d.nombre.trim()} · ${c.sesiones} sesiones`, entidadTipo: 'producto', entidadId: productoId })
  void useInventarioStore.getState().cargarProductos()
  return id
}

/** "Dejar de vender": no aparece más en el punto de venta; quien lo tiene lo sigue usando. */
export async function dejarDeVender(paqueteId: number): Promise<void> {
  exigirEditar('inventario')
  const db = await getDb()
  await db.execute('UPDATE productos SET activo = 0, actualizado_en = ? WHERE id = (SELECT producto_id FROM paquetes WHERE id = ?)', [new Date().toISOString(), paqueteId])
  void useInventarioStore.getState().cargarProductos()
}

// ── Venta (POS) ─────────────────────────────────────────────────────────────

/** Las condiciones que se copian al vender (por producto). */
export async function condicionesDeVenta(productoIds: number[]): Promise<Map<number, Paquete>> {
  if (!productoIds.length) return new Map()
  const todos = await listarPaquetes()
  return new Map(todos.filter(p => productoIds.includes(p.productoId)).map(p => [p.productoId, p]))
}

/** Lo que queda en la cuenta corriente al vender (mitad y mitad o todo a cuenta), por unidad. */
export const diferidoPorUnidad = (forma: FormaPagoPaquete, precioUnidad: number) => (forma === 'mitad' ? Math.round(precioUnidad / 2) : forma === 'cuenta' ? precioUnidad : 0)

/**
 * SQL para la venta de paquetes (dentro del script de la venta): una compra por unidad, con la
 * copia de las condiciones y sus líneas; y lo que queda a cobrar, en la cuenta corriente.
 */
export function sqlVentaPaquetes(o: {
  ventaId: number; clienteId: number; ahora: string
  items: { paquete: Paquete; cantidad: number; precioUnidad: number }[]
}): string[] {
  const s: string[] = []
  const hoy = new Date(o.ahora)
  for (const it of o.items) {
    const p = it.paquete
    const valorSesion = p.sesiones ? Math.round(it.precioUnidad / p.sesiones) : 0
    const vence = p.venceMeses ? fechaLocal(sumarMeses(hoy, p.venceMeses)) : null
    for (let k = 0; k < it.cantidad; k++) {
      s.push(`INSERT INTO paquetes_cliente (cliente_id, paquete_id, producto_id, nombre, precio, sesiones, valor_sesion, forma_pago, regla_falta, compartible, al_vencer,
                frecuencia_semanas, comprado_en, vence_en, extendido, estado, venta_pos_id, local_origen)
        VALUES (${entero(o.clienteId, 'cliente')}, ${entero(p.id, 'paquete')}, ${entero(p.productoId, 'producto')}, ${textoSql(p.nombre)}, ${entero(it.precioUnidad, 'precio')},
                ${entero(p.sesiones, 'sesiones')}, ${entero(valorSesion, 'valor')}, ${textoSql(p.formaPago)}, ${textoSql(p.reglaFalta)}, ${p.compartible ? 1 : 0}, ${textoSql(p.alVencer)},
                ${enteroONull(p.frecuenciaSemanas, 'frecuencia')}, ${fechaSql(o.ahora)}, ${textoSql(vence)}, 0, 'activo', ${entero(o.ventaId, 'venta')}, ${LOCAL_ORIGEN});`)
      for (const l of p.lineas) {
        s.push(`INSERT INTO paquetes_cliente_lineas (paquete_cliente_id, servicio_id, nombre, cantidad)
          VALUES ((SELECT MAX(id) FROM paquetes_cliente), ${entero(l.servicioId, 'servicio')}, ${textoSql(l.nombre)}, ${entero(l.cantidad, 'cantidad')});`)
      }
      const diferido = diferidoPorUnidad(p.formaPago, it.precioUnidad)
      if (diferido > 0) {
        // Mitad y mitad: vence en la 3.ª sesión (se estima por la frecuencia; al usarla se fija ese día).
        const dias = p.formaPago === 'mitad' ? (p.frecuenciaSemanas ? p.frecuenciaSemanas * 14 : 30) : 30
        s.push(`INSERT INTO por_cobrar (cliente_id, origen, origen_id, descripcion, monto, vencimiento, estado, creado_en)
          VALUES (${entero(o.clienteId, 'cliente')}, 'venta', ${entero(o.ventaId, 'venta')}, ${textoSql(`${p.formaPago === 'mitad' ? 'Segunda mitad del paquete' : 'Paquete'} ${p.nombre}`)},
                  ${entero(diferido, 'monto')}, ${textoSql(fechaLocal(new Date(hoy.getTime() + dias * DIA)))}, 'pendiente', ${fechaSql(o.ahora)});`,
          `UPDATE paquetes_cliente SET por_cobrar_id = (SELECT MAX(id) FROM por_cobrar) WHERE id = (SELECT MAX(id) FROM paquetes_cliente);`)
      }
    }
  }
  return s
}

// ── Sesiones ────────────────────────────────────────────────────────────────

export interface PaqueteDelCliente {
  id: number
  nombre: string
  sesiones: number
  usadas: number
  valorSesion: number
  venceEn: string | null
  estado: 'activo' | 'terminado' | 'vencido'
  reglaFalta: ReglaFalta
  alVencer: AlVencer
  extendido: boolean
  frecuenciaSemanas: number | null
  compradoEn: string
  ultimaSesion: string | null
  lineas: { servicioId: number | null; nombre: string; cantidad: number; usadas: number }[]
}

export async function paquetesDeCliente(clienteId: number): Promise<PaqueteDelCliente[]> {
  const db = await getDb()
  const f = await db.select<any[]>(`SELECT * FROM paquetes_cliente WHERE cliente_id = ? ORDER BY estado = 'activo' DESC, comprado_en DESC`, [clienteId])
  if (!f.length) return []
  const ids = f.map(x => entero(x.id, 'paquete')).join(',')
  const lineas = await db.select<any[]>(`SELECT * FROM paquetes_cliente_lineas WHERE paquete_cliente_id IN (${ids}) ORDER BY id`)
  const ses = await db.select<{ paquete_cliente_id: number; servicio_id: number | null; fecha: string; motivo: string }[]>(`SELECT paquete_cliente_id, servicio_id, fecha, motivo FROM paquetes_sesiones WHERE paquete_cliente_id IN (${ids}) ORDER BY fecha`)
  return f.map(x => {
    const s = ses.filter(y => y.paquete_cliente_id === x.id)
    return {
      id: x.id, nombre: x.nombre, sesiones: x.sesiones, usadas: s.length, valorSesion: x.valor_sesion, venceEn: x.vence_en ?? null, estado: x.estado,
      reglaFalta: x.regla_falta, alVencer: x.al_vencer, extendido: x.extendido === 1, frecuenciaSemanas: x.frecuencia_semanas ?? null, compradoEn: x.comprado_en,
      ultimaSesion: s.filter(y => y.motivo === 'usada').slice(-1)[0]?.fecha ?? null,
      lineas: lineas.filter(l => l.paquete_cliente_id === x.id).map(l => ({ servicioId: l.servicio_id ?? null, nombre: l.nombre, cantidad: l.cantidad, usadas: s.filter(y => y.servicio_id === l.servicio_id).length })),
    }
  })
}

/** Le quedan sesiones de ese servicio y no venció. */
export const vigente = (p: PaqueteDelCliente, hoy = fechaLocal(new Date())) => p.estado === 'activo' && (!p.venceEn || p.venceEn >= hoy)

/** El paquete del que sale una sesión de ese servicio (el que vence antes), o null. */
export async function sesionDisponible(clienteId: number | null, servicioId: number, hoy = fechaLocal(new Date())): Promise<{ paquete: PaqueteDelCliente; restan: number } | null> {
  if (!clienteId) return null
  const lista = (await paquetesDeCliente(clienteId)).filter(p => vigente(p, hoy))
    .map(p => ({ paquete: p, restan: (p.lineas.find(l => l.servicioId === servicioId)?.cantidad ?? 0) - (p.lineas.find(l => l.servicioId === servicioId)?.usadas ?? 0) }))
    .filter(x => x.restan > 0)
    .sort((a, b) => (a.paquete.venceEn ?? '9999') < (b.paquete.venceEn ?? '9999') ? -1 : 1)
  return lista[0] ?? null
}

/**
 * SQL de una sesión (usada, no vino o vencida). Si con ella se usaron todas, el paquete queda
 * terminado; si es la 3.ª de un "mitad y mitad", la segunda mitad vence ese día.
 */
export function sqlSesion(s: { paqueteClienteId: number; servicioId: number | null; citaId: number | null; ventaIdSql?: string | null; empleadoId: number | null; motivo: 'usada' | 'no_vino' | 'vencida'; fecha: string; valor: number; ahora: string }): string[] {
  const pc = entero(s.paqueteClienteId, 'paquete')
  return [
    `INSERT INTO paquetes_sesiones (paquete_cliente_id, servicio_id, cita_id, venta_pos_id, empleado_id, fecha, valor, motivo, creado_en)
     VALUES (${pc}, ${enteroONull(s.servicioId, 'servicio')}, ${enteroONull(s.citaId, 'turno')}, ${s.ventaIdSql ?? 'NULL'}, ${enteroONull(s.empleadoId, 'profesional')},
             ${textoSql(s.fecha)}, ${entero(s.valor, 'valor')}, ${textoSql(s.motivo)}, ${fechaSql(s.ahora)});`,
    `UPDATE paquetes_cliente SET estado = 'terminado' WHERE id = ${pc} AND estado = 'activo' AND (SELECT COUNT(*) FROM paquetes_sesiones WHERE paquete_cliente_id = ${pc}) >= sesiones;`,
    `UPDATE por_cobrar SET vencimiento = ${textoSql(s.fecha.slice(0, 10))} WHERE id = (SELECT por_cobrar_id FROM paquetes_cliente WHERE id = ${pc} AND forma_pago = 'mitad')
       AND estado IN ('pendiente', 'parcial') AND (SELECT COUNT(*) FROM paquetes_sesiones WHERE paquete_cliente_id = ${pc} AND motivo = 'usada') = 3;`,
  ]
}

/**
 * Falta sin avisar a un turno de un servicio que tiene en un paquete: se aplica la regla del
 * paquete. Con "Preguntar cada vez" devuelve la pregunta; la respuesta se pasa en una segunda
 * llamada (`descontar`), que solo toca los de "Preguntar".
 */
export async function aplicarFaltaPaquete(t: { id: number; clienteId: number | null; empleadoId: number | null; inicio: string; servicios: { servicioId: number | null }[] }, descontar?: boolean): Promise<{ pregunta: boolean; descontadas: number }> {
  const db = await getDb()
  const ahora = new Date().toISOString()
  const s: string[] = []
  let pregunta = false
  for (const x of t.servicios) {
    if (!x.servicioId) continue
    const d = await sesionDisponible(t.clienteId, x.servicioId, t.inicio.slice(0, 10))
    if (!d) continue
    const regla = d.paquete.reglaFalta
    if (regla === 'no') continue
    if (descontar === undefined) { if (regla === 'preguntar') { pregunta = true; continue } }
    else if (regla !== 'preguntar' || !descontar) continue
    s.push(...sqlSesion({ paqueteClienteId: d.paquete.id, servicioId: x.servicioId, citaId: t.id, empleadoId: t.empleadoId, motivo: 'no_vino', fecha: t.inicio, valor: d.paquete.valorSesion, ahora }))
  }
  if (s.length) { await ejecutarScript(db, s); sincronizarPronto() }
  return { pregunta, descontadas: s.length / 3 }
}

// ── Vencimiento (proceso diario) ────────────────────────────────────────────

let ultimoDia = ''

/**
 * Paquetes vencidos con sesiones sin usar: se aplica la regla (perder, saldo a favor o extender
 * 1 mes una vez) y cada sesión que queda se registra como "vencida". Corre una vez por día.
 * 39d: sin duplicados aunque lo procesen dos PCs sin estar sincronizadas. Cada sesión vencida lleva
 * un uid fijo (línea del paquete + número de sesión + 'vencida') y el saldo a favor otro (paquete +
 * 'saldo'): las dos PCs generan las mismas filas y la sincronización las une. La extensión parte de
 * la misma fecha y solo si no estaba extendido, así queda igual en las dos.
 */
export async function procesarVencimientos(hoy = new Date(), forzar = false): Promise<number> {
  const dia = fechaLocal(hoy)
  if (!forzar && ultimoDia === dia) return 0
  ultimoDia = dia
  const db = await getDb()
  const vencidos = await db.select<{ id: number; uid: string | null; cliente_id: number; nombre: string; sesiones: number; valor_sesion: number; vence_en: string; al_vencer: string; extendido: number }[]>(
    `SELECT id, uid, cliente_id, nombre, sesiones, valor_sesion, vence_en, al_vencer, extendido FROM paquetes_cliente WHERE estado = 'activo' AND vence_en IS NOT NULL AND vence_en < ?`, [dia])
  const ahora = hoy.toISOString()
  let n = 0
  for (const p of vencidos) {
    const usadas = (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM paquetes_sesiones WHERE paquete_cliente_id = ?', [p.id]))[0]?.n ?? 0
    const quedan = Math.max(0, p.sesiones - usadas)
    const s: string[] = []
    if (quedan === 0) s.push(`UPDATE paquetes_cliente SET estado = 'terminado' WHERE id = ${entero(p.id, 'paquete')};`)
    else if (p.al_vencer === 'extender' && !p.extendido) {
      s.push(`UPDATE paquetes_cliente SET vence_en = ${textoSql(fechaLocal(sumarMeses(new Date(`${p.vence_en}T12:00:00`), 1)))}, extendido = 1 WHERE id = ${entero(p.id, 'paquete')} AND extendido = 0;`)
    } else {
      // Las sesiones que quedan, de cada línea.
      const lineas = await db.select<{ id: number; uid: string | null; servicio_id: number | null; cantidad: number; usadas: number }[]>(
        `SELECT l.id, l.uid, l.servicio_id, l.cantidad, (SELECT COUNT(*) FROM paquetes_sesiones s WHERE s.paquete_cliente_id = l.paquete_cliente_id AND s.servicio_id IS l.servicio_id) AS usadas
           FROM paquetes_cliente_lineas l WHERE l.paquete_cliente_id = ? ORDER BY l.id`, [p.id])
      for (const l of lineas) {
        for (let k = 0; k < Math.max(0, l.cantidad - l.usadas); k++) {
          // La sesión número usadas + k + 1 de esa línea (con 1 PC no hay uid: no hace falta).
          const uid = l.uid ? await uidFijo(`velora-sesion-vencida:${l.uid}:${l.usadas + k + 1}`) : null
          s.push(`INSERT INTO paquetes_sesiones (paquete_cliente_id, servicio_id, fecha, valor, motivo, creado_en, uid)
            SELECT ${entero(p.id, 'paquete')}, ${enteroONull(l.servicio_id, 'servicio')}, ${textoSql(`${p.vence_en}T23:59:00`)}, ${entero(p.valor_sesion, 'valor')}, 'vencida', ${fechaSql(ahora)}, ${textoSql(uid)}
             WHERE ${uid ? `NOT EXISTS (SELECT 1 FROM paquetes_sesiones WHERE uid = ${textoSql(uid)})` : '1'};`)
        }
      }
      if (p.al_vencer === 'saldo') {
        const uid = p.uid ? await uidFijo(`velora-saldo-vencimiento:${p.uid}`) : null
        s.push(`INSERT INTO saldo_clientes (cliente_id, fecha, monto, origen, origen_id, nota, uid)
          SELECT ${entero(p.cliente_id, 'cliente')}, ${fechaSql(ahora)}, ${entero(quedan * p.valor_sesion, 'saldo')}, 'paquete', ${entero(p.id, 'paquete')},
                  ${textoSql(`${quedan} ${quedan === 1 ? 'sesión' : 'sesiones'} sin usar del paquete ${p.nombre}`)}, ${textoSql(uid)}
           WHERE ${uid ? `NOT EXISTS (SELECT 1 FROM saldo_clientes WHERE uid = ${textoSql(uid)})` : '1'};`)
      }
      s.push(`UPDATE paquetes_cliente SET estado = 'vencido' WHERE id = ${entero(p.id, 'paquete')};`)
    }
    await ejecutarScript(db, s)
    n++
  }
  if (n) sincronizarPronto()
  return n
}

// ── Para las pantallas ──────────────────────────────────────────────────────

/** "Sesiones vendidas pendientes de usar" (dato informativo de Finanzas): sesiones que quedan × su valor. */
export async function sesionesPendientes(): Promise<{ sesiones: number; monto: number }> {
  const db = await getDb()
  const [r] = await db.select<{ sesiones: number | null; monto: number | null }[]>(
    `SELECT SUM(q) AS sesiones, SUM(q * valor_sesion) AS monto FROM (
       SELECT pc.valor_sesion, MAX(0, pc.sesiones - (SELECT COUNT(*) FROM paquetes_sesiones s WHERE s.paquete_cliente_id = pc.id)) AS q
         FROM paquetes_cliente pc WHERE pc.estado = 'activo')`)
  return { sesiones: r?.sesiones ?? 0, monto: r?.monto ?? 0 }
}

export interface ClienteConPaquete { id: number; clienteId: number; cliente: string; usadas: number; sesiones: number; venceEn: string | null; estado: string; proximoTurno: string | null }

/** Clientes que compraron ese paquete, con lo usado, el vencimiento y el próximo turno. */
export async function clientesDelPaquete(paqueteId: number): Promise<ClienteConPaquete[]> {
  const db = await getDb()
  const ahora = fechaLocal(new Date())
  const f = await db.select<any[]>(
    `SELECT pc.id, pc.cliente_id, c.nombre, pc.sesiones, pc.vence_en, pc.estado,
            (SELECT COUNT(*) FROM paquetes_sesiones s WHERE s.paquete_cliente_id = pc.id) AS usadas,
            (SELECT MIN(ci.fecha_inicio) FROM citas ci WHERE ci.cliente_id = pc.cliente_id AND ci.fecha_inicio >= ? AND COALESCE(ci.estado, 'reservado') NOT IN ('cancelado', 'no_vino', 'cobrado')) AS proximo
       FROM paquetes_cliente pc JOIN clientes c ON c.id = pc.cliente_id WHERE pc.paquete_id = ? ORDER BY pc.estado = 'activo' DESC, pc.vence_en`, [ahora, paqueteId])
  return f.map(x => ({ id: x.id, clienteId: x.cliente_id, cliente: x.nombre, usadas: x.usadas, sesiones: x.sesiones, venceEn: x.vence_en ?? null, estado: x.estado, proximoTurno: x.proximo ?? null }))
}
