import { getDb } from '../../db'
import { registrarActividad } from '../registrarActividad'
import { sincronizarPronto } from '../../sync/motor'
import { fechaArca, calcularImportes, type ItemFiscal } from './armar'
import { factura, leerConexion, leerFacturacion, leerFiscal, umbralConsumidorFinal, type Conexion, type DatosFiscales } from './config'
import { ErrorArca, condicionesReceptor, consultarComprobante, solicitarCAE, traducirError, ultimoAutorizado, type Credencial } from './servicio'
import { CONSUMIDOR_FINAL, DOC, PROXIMAMENTE, nombreCondicionReceptor, tipoCbte, type Letra } from './tipos'
import { cuitValido, soloDigitos } from './cuit'

// Emitir comprobantes de ARCA (40). La venta se registra primero (como siempre) y el comprobante
// después: se crea 'pendiente' en comprobantes_arca y la cola lo pide a ARCA en orden, de a uno,
// para que la numeración quede correlativa. Sin internet o con ARCA caído queda en cola y se
// reintenta solo cada minuto. Un rechazo no frena a los demás: queda para corregir y reintentar.
// Si se pidió un número y no llegó la respuesta, antes de pedir otro se consulta si ARCA lo
// autorizó (así no se emite dos veces la misma factura).

export interface Receptor { docTipo: number; docNro: string; condicionIva: number; nombre: string | null; domicilio: string | null }
export const RECEPTOR_CF: Receptor = { docTipo: DOC.SIN, docNro: '0', condicionIva: CONSUMIDOR_FINAL, nombre: null, domicilio: null }

export interface Origen { ventaPosId?: number | null; citaId?: number | null; otId?: number | null; cobroCajaId?: number | null; devolucionId?: number | null }

export interface Comprobante {
  id: number; entorno: string; tipoCbte: number; ptoVta: number; numero: number | null; fecha: string; concepto: number
  docTipo: number; docNro: string; condicionIvaReceptor: number; receptorNombre: string | null; receptorDomicilio: string | null
  impTotal: number; impNeto: number; impIva: number; impOpEx: number
  iva: { id: number; alicuota: string; base: number; importe: number }[]
  items: (ItemFiscal & { total: number; neto: number; ivaImporte: number })[]
  asociadoId: number | null; ventaPosId: number | null; citaId: number | null; otId: number | null; cobroCajaId: number | null; devolucionId: number | null
  estado: 'pendiente' | 'autorizado' | 'rechazado' | 'descartado'
  cae: string | null; caeVto: string | null; errores: string | null; observaciones: string | null; intentos: number; creadoEn: string; autorizadoEn: string | null
}

export const mapComprobante = (r: any): Comprobante => ({
  id: r.id, entorno: r.entorno, tipoCbte: r.tipo_cbte, ptoVta: r.pto_vta, numero: r.numero ?? null, fecha: r.fecha, concepto: r.concepto,
  docTipo: r.doc_tipo, docNro: r.doc_nro, condicionIvaReceptor: r.condicion_iva_receptor, receptorNombre: r.receptor_nombre ?? null, receptorDomicilio: r.receptor_domicilio ?? null,
  impTotal: r.imp_total, impNeto: r.imp_neto, impIva: r.imp_iva, impOpEx: r.imp_op_ex ?? 0,
  iva: r.iva_json ? JSON.parse(r.iva_json) : [], items: r.items_json ? JSON.parse(r.items_json) : [],
  asociadoId: r.asociado_id ?? null, ventaPosId: r.venta_pos_id ?? null, citaId: r.cita_id ?? null, otId: r.ot_id ?? null, cobroCajaId: r.cobro_caja_id ?? null, devolucionId: r.devolucion_id ?? null,
  estado: r.estado, cae: r.cae ?? null, caeVto: r.cae_vto ?? null, errores: r.errores ?? null, observaciones: r.observaciones ?? null,
  intentos: r.intentos ?? 0, creadoEn: r.creado_en, autorizadoEn: r.autorizado_en ?? null,
})

const MI_EQUIPO = `(SELECT dispositivo_uid FROM _sync_estado WHERE id = 1)`
const miEquipo = async () => (await (await getDb()).select<{ e: string }[]>(`SELECT ${MI_EQUIPO} AS e`))[0]?.e ?? 'local'

// ── Validaciones antes de mandar ─────────────────────────────────────────────

/** null si está bien; si no, lo que falta (en castellano). */
export async function validar(tipo: number, r: Receptor, total: number, fiscal: DatosFiscales, cred: Credencial | null): Promise<string | null> {
  const t = tipoCbte(tipo)
  if (!t) return 'Ese tipo de comprobante no existe.'
  if (PROXIMAMENTE.has(tipo)) return 'La Factura de Crédito MiPyME llega en una próxima versión.'
  if (!cuitValido(fiscal.cuit)) return 'Falta el CUIT del comercio (Configuración → Facturación).'
  const permitidas = await condicionesReceptor(cred, t.letra as Letra)
  if (!r.condicionIva || !permitidas.includes(r.condicionIva)) return `La condición de IVA del cliente (${r.condicionIva ? nombreCondicionReceptor(r.condicionIva) : 'sin elegir'}) no va con ${t.nombre}.`
  if ((t.letra === 'A' || t.letra === 'M') && (r.docTipo !== DOC.CUIT || !cuitValido(r.docNro))) return `${t.nombre} necesita el CUIT del cliente.`
  if (r.docTipo === DOC.CUIT && !cuitValido(r.docNro)) return 'El CUIT del cliente no es válido (revisá el dígito verificador).'
  if (r.docTipo === DOC.DNI && !/^\d{7,8}$/.test(r.docNro)) return 'El DNI del cliente no es válido.'
  if (r.docTipo === DOC.SIN && total >= await umbralConsumidorFinal()) return 'Desde $ 10.000.000 hay que identificar al consumidor final (DNI, CUIL o CUIT).'
  if (r.docTipo !== DOC.SIN && !r.nombre?.trim() && (t.letra === 'A' || t.letra === 'M')) return 'Falta la razón social del cliente.'
  return null
}

export interface NuevoComprobante {
  tipo: number
  receptor: Receptor
  items: ItemFiscal[]
  /** Lo que se factura (centavos): el total de la venta, el saldo del turno, lo devuelto… */
  total: number
  origen: Origen
  asociadoId?: number | null
}

/** Deja el comprobante en cola (no llama a ARCA). Devuelve el id. */
export async function encolar(n: NuevoComprobante): Promise<number> {
  const [fiscal, conexion, fact] = await Promise.all([leerFiscal(), leerConexion(), leerFacturacion()])
  if (!conexion.ptoVta) throw new Error('Esta PC no tiene punto de venta de ARCA (Configuración → Facturación).')
  const t = tipoCbte(n.tipo)
  if (!t) throw new Error('Tipo de comprobante desconocido.')
  const err = await validar(n.tipo, n.receptor, n.total, fiscal, null)
  if (err) throw new Error(err)
  const imp = calcularImportes(n.items, n.total, t.letra, fact.concepto)
  const db = await getDb()
  const r = await db.execute(
    `INSERT INTO comprobantes_arca (entorno, tipo_cbte, pto_vta, fecha, concepto, doc_tipo, doc_nro, condicion_iva_receptor, receptor_nombre, receptor_domicilio,
       imp_total, imp_neto, imp_iva, imp_op_ex, imp_no_gravado, iva_json, items_json, asociado_id, venta_pos_id, cita_id, ot_id, cobro_caja_id, devolucion_id, estado, creado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?)`,
    [conexion.entorno, n.tipo, conexion.ptoVta, fechaArca(), imp.concepto, n.receptor.docTipo, soloDigitos(n.receptor.docNro) || '0', n.receptor.condicionIva,
     n.receptor.nombre?.trim() || null, n.receptor.domicilio?.trim() || null, imp.impTotal, imp.impNeto, imp.impIva, imp.impOpEx,
     JSON.stringify(imp.iva), JSON.stringify(imp.items), n.asociadoId ?? null, n.origen.ventaPosId ?? null, n.origen.citaId ?? null, n.origen.otId ?? null,
     n.origen.cobroCajaId ?? null, n.origen.devolucionId ?? null, new Date().toISOString()])
  return Number(r.lastInsertId)
}

export async function leerComprobante(id: number): Promise<Comprobante | null> {
  const db = await getDb()
  const [r] = await db.select<any[]>('SELECT * FROM comprobantes_arca WHERE id = ?', [id])
  return r ? mapComprobante(r) : null
}

/**
 * El comprobante vigente de una venta (el último que no se descartó; sin las notas de crédito).
 * 56: sin las facturas de las partes de una mesa (esas son de cada parte, no de la venta entera).
 */
export async function comprobanteDeVenta(ventaId: number): Promise<Comprobante | null> {
  const db = await getDb()
  const [r] = await db.select<any[]>(`SELECT * FROM comprobantes_arca WHERE venta_pos_id = ? AND estado <> 'descartado' AND asociado_id IS NULL
    AND id NOT IN (SELECT comprobante_id FROM venta_partes WHERE venta_id = ? AND comprobante_id IS NOT NULL) ORDER BY id DESC LIMIT 1`, [ventaId, ventaId])
  return r ? mapComprobante(r) : null
}

// ── Puntos de venta: cada caja el suyo ───────────────────────────────────────

/** ¿Quién usa este punto de venta? (null = nadie u otra caja no lo tiene). */
export async function quienUsa(ptoVta: number): Promise<{ equipo: string; nombre: string | null } | null> {
  const db = await getDb()
  const [r] = await db.select<{ equipo: string; nombre_caja: string | null }[]>('SELECT equipo, nombre_caja FROM arca_puntos_venta WHERE pto_vta = ?', [ptoVta])
  if (!r || r.equipo === await miEquipo()) return null
  return { equipo: r.equipo, nombre: r.nombre_caja }
}

/** Esta caja toma el punto de venta (si otra lo usa, no deja). */
export async function tomarPuntoVenta(ptoVta: number, nombreCaja: string | null): Promise<void> {
  const otro = await quienUsa(ptoVta)
  if (otro) throw new Error(`El punto de venta ${String(ptoVta).padStart(4, '0')} ya lo usa ${otro.nombre ?? 'otra caja'}. Cada caja necesita el suyo para que la numeración no choque.`)
  const db = await getDb()
  const yo = await miEquipo()
  await db.execute(`DELETE FROM arca_puntos_venta WHERE equipo = ? AND pto_vta <> ?`, [yo, ptoVta])
  await db.execute(`INSERT INTO arca_puntos_venta (pto_vta, equipo, nombre_caja, actualizado_en) VALUES (?, ?, ?, ?)
    ON CONFLICT(pto_vta) DO UPDATE SET equipo = excluded.equipo, nombre_caja = excluded.nombre_caja, actualizado_en = excluded.actualizado_en`, [ptoVta, yo, nombreCaja, new Date().toISOString()])
  sincronizarPronto()
}

// ── La cola ──────────────────────────────────────────────────────────────────

let procesando: Promise<ResultadoCola> | null = null
export interface ResultadoCola { emitidos: number[]; rechazados: number[]; pendientes: number; error: string | null }

/** Pide a ARCA los pendientes de esta caja, en orden. Si ya está corriendo, espera esa misma pasada. */
export function procesarCola(): Promise<ResultadoCola> {
  procesando ??= pasada().finally(() => { procesando = null })
  return procesando
}

async function pasada(): Promise<ResultadoCola> {
  const res: ResultadoCola = { emitidos: [], rechazados: [], pendientes: 0, error: null }
  const [fiscal, conexion] = await Promise.all([leerFiscal(), leerConexion()])
  const db = await getDb()
  const pend = (await db.select<any[]>(`SELECT * FROM comprobantes_arca WHERE estado = 'pendiente' AND COALESCE(dispositivo_uid, 'local') = ${MI_EQUIPO} ORDER BY id`)).map(mapComprobante)
  if (!pend.length || !conexion.conectado) { res.pendientes = pend.length; return res }
  for (let i = 0; i < pend.length; i++) {
    const c = pend[i]
    try {
      const r = await emitirUno(c, fiscal, conexion)
      if (r === 'autorizado') res.emitidos.push(c.id); else res.rechazados.push(c.id)
    } catch (e) {
      // Sin conexión, certificado o un error general de ARCA: se frena para no romper el orden.
      const msg = e instanceof Error ? e.message : String(e)
      res.error = msg
      await db.execute(`UPDATE comprobantes_arca SET intentos = intentos + 1, ultimo_intento = ?, observaciones = ? WHERE id = ?`, [new Date().toISOString(), msg, c.id])
      res.pendientes = pend.length - i
      return res
    }
  }
  if (res.emitidos.length || res.rechazados.length) sincronizarPronto()
  return res
}

async function emitirUno(c: Comprobante, fiscal: DatosFiscales, _conexion: Conexion): Promise<'autorizado' | 'rechazado'> {
  const db = await getDb()
  const cred: Credencial = { entorno: c.entorno as Conexion['entorno'], cuit: soloDigitos(fiscal.cuit) }
  const otro = await quienUsa(c.ptoVta)
  if (otro) throw new ErrorArca('datos', `El punto de venta ${c.ptoVta} lo usa ${otro.nombre ?? 'otra caja'}: elegí otro en Configuración → Facturación.`)
  const ultimo = await ultimoAutorizado(cred, c.ptoVta, c.tipoCbte)
  const [fila] = await db.select<{ numero_pedido: number | null }[]>('SELECT numero_pedido FROM comprobantes_arca WHERE id = ?', [c.id])
  // ¿Se pidió antes y ARCA lo autorizó pero la respuesta no llegó?
  if (fila?.numero_pedido && ultimo >= fila.numero_pedido) {
    const q = await consultarComprobante(cred, c.tipoCbte, c.ptoVta, fila.numero_pedido)
    if (q.existe && q.impTotal === c.impTotal && soloDigitos(q.docNro) === soloDigitos(c.docNro)) {
      await marcarAutorizado(c.id, fila.numero_pedido, q.fecha || c.fecha, q.cae, q.caeVto, q.xml)
      return 'autorizado'
    }
  }
  const numero = ultimo + 1
  const fecha = await fechaParaEmitir(c, cred, ultimo)
  await db.execute(`UPDATE comprobantes_arca SET numero_pedido = ?, fecha = ?, intentos = intentos + 1, ultimo_intento = ? WHERE id = ?`, [numero, fecha, new Date().toISOString(), c.id])
  let asociados: { tipo: number; ptoVta: number; numero: number; cuit: string; fecha: string }[] | undefined
  if (c.asociadoId) {
    const a = await leerComprobante(c.asociadoId)
    if (!a || a.estado !== 'autorizado' || !a.numero) throw new ErrorArca('datos', 'La factura asociada todavía no tiene CAE: sale primero ella.')
    asociados = [{ tipo: a.tipoCbte, ptoVta: a.ptoVta, numero: a.numero, cuit: soloDigitos(fiscal.cuit), fecha: a.fecha }]
  }
  const r = await solicitarCAE(cred, {
    ptoVta: c.ptoVta, tipo: c.tipoCbte, numero, concepto: c.concepto, docTipo: c.docTipo, docNro: c.docNro, fecha,
    impTotal: c.impTotal, impNeto: c.impNeto, impIva: c.impIva, impOpEx: c.impOpEx, impNoGravado: 0,
    iva: c.iva.map(i => ({ id: i.id, base: i.base, importe: i.importe })), condicionIvaReceptor: c.condicionIvaReceptor, asociados,
  })
  if (r.resultado === 'A' && r.cae) {
    await marcarAutorizado(c.id, numero, fecha, r.cae, r.caeVto, r.xml, r.observaciones.map(o => `${o.code}: ${o.msg}`).join('\n') || null)
    return 'autorizado'
  }
  const lista = [...r.errores, ...r.observaciones]
  // Número fuera de orden (otro sistema facturó en el medio): se vuelve a pedir en la próxima pasada.
  if (lista.some(e => /CbteDesde|próximo a autorizar|proximo a autorizar|correlativ/i.test(e.msg))) {
    await db.execute(`UPDATE comprobantes_arca SET numero_pedido = NULL, observaciones = ? WHERE id = ?`, [traducirError(lista[0]), c.id])
    throw new ErrorArca('arca', 'ARCA esperaba otro número; se vuelve a pedir.')
  }
  const texto = lista.map(e => traducirError(e)).filter((v, i, a) => a.indexOf(v) === i).join(' ')
  await db.execute(`UPDATE comprobantes_arca SET estado = 'rechazado', numero_pedido = NULL, errores = ?, respuesta = ? WHERE id = ?`,
    [JSON.stringify({ texto: texto || 'ARCA rechazó el comprobante.', detalle: lista }), r.xml.slice(0, 20000), c.id])
  await registrarActividad({ modulo: 'Facturación', accion: 'ARCA rechazó un comprobante', detalle: `${tipoCbte(c.tipoCbte)?.nombre ?? c.tipoCbte} · ${texto}`, entidadTipo: 'comprobante_arca', entidadId: c.id })
  return 'rechazado'
}

/**
 * 40b: la fecha del comprobante es la de la venta si ARCA la acepta: hasta 5 días para atrás con
 * productos (10 con servicios) y no antes del último comprobante de ese punto de venta y tipo.
 * Si no se puede, la de hoy.
 */
export async function fechaParaEmitir(c: Comprobante, cred: Credencial, ultimo: number, hoy = new Date()): Promise<string> {
  const db = await getDb()
  const hoyF = fechaArca(hoy)
  let base = c.creadoEn
  if (c.ventaPosId) {
    const [v] = await db.select<{ fecha: string }[]>('SELECT fecha FROM ventas_pos WHERE id = ?', [c.ventaPosId])
    if (v?.fecha) base = v.fecha
  }
  const deseada = fechaArca(new Date(base))
  if (deseada >= hoyF) return hoyF
  const dias = c.concepto === 1 ? 5 : 10
  const limite = fechaArca(new Date(hoy.getTime() - dias * 86400000))
  if (deseada < limite) return hoyF
  // La del último autorizado (la de esta PC; si no la tiene, se le pregunta a ARCA).
  let fechaUltimo: string | null = null
  if (ultimo > 0) {
    const [l] = await db.select<{ fecha: string }[]>(`SELECT fecha FROM comprobantes_arca WHERE estado = 'autorizado' AND pto_vta = ? AND tipo_cbte = ? AND numero = ?`, [c.ptoVta, c.tipoCbte, ultimo])
    fechaUltimo = l?.fecha ?? null
    if (!fechaUltimo) { try { fechaUltimo = (await consultarComprobante(cred, c.tipoCbte, c.ptoVta, ultimo)).fecha || null } catch { return hoyF } }
  }
  return fechaUltimo && deseada < fechaUltimo ? hoyF : deseada
}

/** 40b: lo que hace la app cuando ARCA autoriza un comprobante (guardar su PDF en la venta). */
let alAutorizar: ((c: Comprobante) => Promise<void> | void) | null = null
export function cuandoSeAutorice(fn: typeof alAutorizar) { alAutorizar = fn }

async function marcarAutorizado(id: number, numero: number, fecha: string, cae: string | null, vto: string | null, xml: string, obs: string | null = null) {
  await guardarAutorizado(id, numero, fecha, cae, vto, xml, obs)
  if (alAutorizar) { const c = await leerComprobante(id); if (c) void Promise.resolve(alAutorizar(c)).catch(e => console.error('arca: al autorizar', e)) }
}

async function guardarAutorizado(id: number, numero: number, fecha: string, cae: string | null, vto: string | null, xml: string, obs: string | null) {
  const db = await getDb()
  await db.execute(`UPDATE comprobantes_arca SET estado = 'autorizado', numero = ?, fecha = ?, cae = ?, cae_vto = ?, respuesta = ?, observaciones = ?, errores = NULL, autorizado_en = ? WHERE id = ?`,
    [numero, fecha, cae, vto, xml.slice(0, 20000), obs, new Date().toISOString(), id])
}

/** Corregir el cliente de un rechazado y volver a la cola. */
export async function corregirYReintentar(id: number, receptor: Receptor | null): Promise<void> {
  const c = await leerComprobante(id)
  if (!c || c.estado !== 'rechazado') return
  const fiscal = await leerFiscal()
  const r = receptor ?? { docTipo: c.docTipo, docNro: c.docNro, condicionIva: c.condicionIvaReceptor, nombre: c.receptorNombre, domicilio: c.receptorDomicilio }
  const err = await validar(c.tipoCbte, r, c.impTotal, fiscal, null)
  if (err) throw new Error(err)
  const db = await getDb()
  await db.execute(`UPDATE comprobantes_arca SET estado = 'pendiente', doc_tipo = ?, doc_nro = ?, condicion_iva_receptor = ?, receptor_nombre = ?, receptor_domicilio = ?, errores = NULL WHERE id = ?`,
    [r.docTipo, soloDigitos(r.docNro) || '0', r.condicionIva, r.nombre, r.domicilio, id])
}

export async function descartar(id: number): Promise<void> {
  const db = await getDb()
  await db.execute(`UPDATE comprobantes_arca SET estado = 'descartado' WHERE id = ? AND estado IN ('pendiente', 'rechazado')`, [id])
  await registrarActividad({ modulo: 'Facturación', accion: 'Descartó un comprobante sin CAE', detalle: `#${id}`, entidadTipo: 'comprobante_arca', entidadId: id })
}

/** En cola y rechazados de esta caja (para Configuración e Inicio). */
export async function colaArca(): Promise<{ pendientes: Comprobante[]; rechazados: Comprobante[] }> {
  const db = await getDb()
  const f = (await db.select<any[]>(`SELECT * FROM comprobantes_arca WHERE estado IN ('pendiente', 'rechazado') AND COALESCE(dispositivo_uid, 'local') = ${MI_EQUIPO} ORDER BY id`)).map(mapComprobante)
  return { pendientes: f.filter(c => c.estado === 'pendiente'), rechazados: f.filter(c => c.estado === 'rechazado') }
}

/** Reintento solo cada minuto (lo arranca la app al abrir). */
let reloj: ReturnType<typeof setInterval> | null = null
export function iniciarColaArca(onCambio?: (r: ResultadoCola) => void) {
  if (reloj) return
  const correr = async () => {
    try {
      const [c, f] = await Promise.all([leerConexion(), leerFacturacion()])
      if (!factura(c, f)) return
      const r = await procesarCola()
      if (r.emitidos.length || r.rechazados.length) onCambio?.(r)
    } catch (e) { console.error('arca: cola', e) }
  }
  void correr()
  reloj = setInterval(correr, 60000)
}

/** Los últimos comprobantes autorizados de esta caja (para reimprimir o mandar el PDF). */
export async function ultimosComprobantes(cantidad = 15): Promise<Comprobante[]> {
  const db = await getDb()
  return (await db.select<any[]>(`SELECT * FROM comprobantes_arca WHERE estado = 'autorizado' AND COALESCE(dispositivo_uid, 'local') = ${MI_EQUIPO} ORDER BY id DESC LIMIT ?`, [cantidad])).map(mapComprobante)
}
