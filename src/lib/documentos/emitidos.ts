import { getDb } from '../../db'
import { BASE_CAJA } from '../numeracion'
import { formatoCuit } from '../arca/cuit'
import { tipoCbte } from '../arca/tipos'
import type { TipoDoc } from './eventos'

// Documentos → Emitidos (42b): UNA lista con todo lo que Velora emitió, leída de las tablas que ya
// existen (no se copian a otra tabla): facturas y notas de ARCA, presupuestos, OT, remitos (OT
// entregadas), recibos (cobros de cuenta corriente y recibos sueltos), consentimientos, tickets no
// fiscales y los documentos sueltos. El historial de cada uno está en documentos_eventos.

export type ClaseDoc = 'factura' | 'nc' | 'presupuesto' | 'ot' | 'remito' | 'recibo' | 'otros' | 'ticket'
export type Tono = 'ok' | 'info' | 'alerta' | 'error' | 'neutro'

export interface DocEmitido {
  clave: string
  tipo: TipoDoc
  id: number
  clase: ClaseDoc
  nombre: string
  numero: string
  para: string
  cuit: string | null
  telefono: string | null
  clienteId: number | null
  fecha: string
  /** Centavos; negativo en las notas de crédito; null si no tiene importe. */
  importe: number | null
  estado: string
  tono: Tono
  localId: string | null
  enCola: boolean
  anulado: boolean
  enviado: boolean
  /** Extra según el tipo (la venta de una factura, el tipo de un suelto…). */
  ref: number | null
  subtipo: string | null
}

const p4 = (n: number) => String(n).padStart(4, '0')
const p8 = (n: number) => String(n).padStart(8, '0')
/** Número con prefijo de caja: "0002-00000142" (caja × 1.000.000 + secuencia; con 1 PC, caja 1). */
export const numeroDoc = (n: number) => (n >= BASE_CAJA ? `${p4(Math.floor(n / BASE_CAJA))}-${p8(n % BASE_CAJA)}` : `0001-${p8(n)}`)

export const NOMBRE_SUELTO: Record<string, string> = {
  recibo: 'Recibo de pago', remito: 'Remito', garantia: 'Constancia de garantía', pedido: 'Nota de pedido', recepcion: 'Constancia de recepción',
}

const ESTADO_PRESUPUESTO: Record<string, [string, Tono]> = {
  borrador: ['Borrador', 'neutro'], enviado: ['Enviado', 'info'], aprobado: ['Aprobado', 'ok'], rechazado: ['Rechazado', 'error'],
  vencido: ['Vencido', 'alerta'], convertido: ['Pasó a OT', 'ok'],
}
const ESTADO_OT: Record<string, [string, Tono]> = {
  recepcion: ['Recibida', 'info'], en_proceso: ['En reparación', 'alerta'], finalizado: ['Lista', 'ok'], entregado: ['Entregada', 'ok'], cancelado: ['Cancelada', 'error'],
}

export interface FiltroEmitidos {
  desde: string
  hasta: string
  clase?: ClaseDoc | 'todos'
  estado?: 'todos' | 'cola' | 'sin_enviar' | 'anulados'
  local?: string | null
  q?: string
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export async function listarEmitidos(f: FiltroEmitidos): Promise<DocEmitido[]> {
  const db = await getDb()
  const d = f.desde.slice(0, 10), h = f.hasta.slice(0, 10)
  const quiere = (c: ClaseDoc | ClaseDoc[]) => !f.clase || f.clase === 'todos' || (Array.isArray(c) ? c.includes(f.clase) : c === f.clase)
  const docs: DocEmitido[] = []
  const base = { cuit: null, telefono: null, clienteId: null, enCola: false, anulado: false, enviado: false, ref: null, subtipo: null }

  if (quiere(['factura', 'nc'])) {
    for (const r of await db.select<any[]>(`SELECT c.*, cl.telefono AS tel, v.cliente_id AS cli FROM comprobantes_arca c
        LEFT JOIN ventas_pos v ON v.id = c.venta_pos_id LEFT JOIN clientes cl ON cl.id = v.cliente_id
        WHERE (substr(c.fecha, 1, 4) || '-' || substr(c.fecha, 5, 2) || '-' || substr(c.fecha, 7, 2)) BETWEEN ? AND ?`, [d, h])) {
      const t = tipoCbte(r.tipo_cbte)
      const nc = t?.familia === 'nc'
      if (!quiere(nc ? 'nc' : 'factura') && !quiere('factura')) continue
      const est: Record<string, [string, Tono]> = { autorizado: [nc ? 'Autorizada' : 'Autorizada', 'ok'], pendiente: ['En cola de ARCA', 'alerta'], rechazado: ['Rechazada', 'error'], descartado: ['Descartada', 'neutro'] }
      const [estado, tono] = est[r.estado] ?? [r.estado, 'neutro']
      docs.push({
        ...base, clave: `factura:${r.id}`, tipo: 'factura', id: r.id, clase: nc ? 'nc' : 'factura', nombre: t?.nombre ?? 'Comprobante',
        numero: r.numero ? `${p4(r.pto_vta)}-${p8(r.numero)}` : `${p4(r.pto_vta)}-pendiente`,
        para: r.doc_tipo === 99 ? 'Consumidor final' : (r.receptor_nombre ?? 'Cliente'), cuit: r.doc_tipo === 80 || r.doc_tipo === 86 ? formatoCuit(r.doc_nro) : null,
        telefono: r.tel ?? null, clienteId: r.cli ?? null, fecha: r.autorizado_en ?? r.creado_en, importe: nc ? -r.imp_total : r.imp_total,
        estado, tono, localId: r.local_id ?? null, enCola: r.estado === 'pendiente', anulado: r.estado === 'descartado', ref: r.venta_pos_id ?? null,
      })
    }
  }
  if (quiere('presupuesto')) {
    for (const r of await db.select<any[]>(`SELECT p.*, c.nombre AS cliente, c.telefono AS tel, c.documento AS doc FROM presupuestos p LEFT JOIN clientes c ON c.id = p.cliente_id
        WHERE substr(p.creado_en, 1, 10) BETWEEN ? AND ?`, [d, h])) {
      const [estado, tono] = ESTADO_PRESUPUESTO[r.estado] ?? [r.estado, 'neutro']
      docs.push({ ...base, clave: `presupuesto:${r.id}`, tipo: 'presupuesto', id: r.id, clase: 'presupuesto', nombre: 'Presupuesto', numero: numeroDoc(r.numero),
        para: r.cliente ?? 'Sin cliente', cuit: r.doc ?? null, telefono: r.tel ?? null, clienteId: r.cliente_id ?? null, fecha: r.creado_en, importe: r.total_final,
        estado, tono, localId: r.local_origen ?? null, anulado: r.estado === 'rechazado' })
    }
  }
  if (quiere(['ot', 'remito'])) {
    for (const r of await db.select<any[]>(`SELECT o.*, c.nombre AS cliente, c.telefono AS tel, c.documento AS doc FROM ordenes_trabajo o LEFT JOIN clientes c ON c.id = o.cliente_id
        WHERE substr(o.creado_en, 1, 10) BETWEEN ? AND ? OR (o.estado = 'entregado' AND substr(o.actualizado_en, 1, 10) BETWEEN ? AND ?)`, [d, h, d, h])) {
      const comun = { ...base, para: r.cliente ?? 'Sin cliente', cuit: r.doc ?? null, telefono: r.tel ?? null, clienteId: r.cliente_id ?? null, localId: r.local_origen ?? null }
      if (quiere('ot') && r.creado_en.slice(0, 10) >= d && r.creado_en.slice(0, 10) <= h) {
        const [estado, tono] = ESTADO_OT[r.estado] ?? [r.estado, 'neutro']
        docs.push({ ...comun, clave: `ot:${r.id}`, tipo: 'ot', id: r.id, clase: 'ot', nombre: 'Orden de trabajo', numero: numeroDoc(r.numero), fecha: r.creado_en,
          importe: r.total_final, estado, tono, anulado: r.estado === 'cancelado' })
      }
      if (quiere('remito') && r.estado === 'entregado') {
        docs.push({ ...comun, clave: `remito:${r.id}`, tipo: 'remito', id: r.id, clase: 'remito', nombre: 'Remito de entrega', numero: numeroDoc(r.numero), fecha: r.actualizado_en,
          importe: null, estado: 'Entregado', tono: 'ok' })
      }
    }
  }
  if (quiere('recibo')) {
    for (const r of await db.select<any[]>(`SELECT cd.cobro_caja_id AS id, cd.monto, cd.fecha, cl.nombre AS cliente, cl.telefono AS tel, cl.id AS cli, cc.local_id
        FROM cobros_deuda cd JOIN por_cobrar pc ON pc.id = cd.por_cobrar_id LEFT JOIN clientes cl ON cl.id = pc.cliente_id LEFT JOIN cobros_caja cc ON cc.id = cd.cobro_caja_id
        WHERE cd.cobro_caja_id IS NOT NULL AND substr(cd.fecha, 1, 10) BETWEEN ? AND ?`, [d, h])) {
      docs.push({ ...base, clave: `recibo:${r.id}`, tipo: 'recibo', id: r.id, clase: 'recibo', nombre: 'Recibo de pago', numero: `#${String(r.id).padStart(5, '0')}`,
        para: r.cliente ?? 'Cliente', telefono: r.tel ?? null, clienteId: r.cli ?? null, fecha: r.fecha, importe: r.monto, estado: 'Cuenta corriente', tono: 'neutro', localId: r.local_id ?? null })
    }
  }
  if (quiere('otros')) {
    for (const r of await db.select<any[]>(`SELECT k.*, c.nombre AS cliente, c.telefono AS tel FROM consentimientos k LEFT JOIN clientes c ON c.id = k.cliente_id
        WHERE substr(k.fecha, 1, 10) BETWEEN ? AND ?`, [d, h])) {
      docs.push({ ...base, clave: `consentimiento:${r.id}`, tipo: 'consentimiento', id: r.id, clase: 'otros', nombre: 'Consentimiento', numero: r.nota ? String(r.nota).slice(0, 40) : `#${r.id}`,
        para: r.cliente ?? 'Cliente', telefono: r.tel ?? null, clienteId: r.cliente_id ?? null, fecha: r.fecha, importe: null, estado: 'Firmado', tono: 'ok', localId: null })
    }
  }
  // Documentos sueltos: los recibos van con los recibos; el remito sin OT, con los remitos; el resto, en "otros".
  for (const r of await db.select<any[]>(`SELECT * FROM documentos_sueltos WHERE substr(fecha, 1, 10) BETWEEN ? AND ?`, [d, h])) {
    const clase: ClaseDoc = r.tipo === 'recibo' ? 'recibo' : r.tipo === 'remito' ? 'remito' : 'otros'
    if (!quiere(clase)) continue
    docs.push({ ...base, clave: `suelto:${r.id}`, tipo: 'suelto', id: r.id, clase, nombre: NOMBRE_SUELTO[r.tipo] ?? 'Documento', numero: numeroDoc(r.numero),
      para: r.cliente_nombre ?? '—', telefono: r.cliente_telefono ?? null, clienteId: r.cliente_id ?? null, fecha: r.fecha, importe: r.total || null,
      estado: r.anulado ? 'Anulado' : 'Emitido', tono: r.anulado ? 'neutro' : 'ok', localId: r.local_id ?? null, anulado: r.anulado === 1, subtipo: r.tipo })
  }
  if (quiere('ticket')) {
    for (const r of await db.select<any[]>(`SELECT v.id, v.numero, v.fecha, v.total_final, v.forma_pago, v.local_id, v.cliente_id, c.nombre AS cliente, c.telefono AS tel FROM ventas_pos v
        LEFT JOIN clientes c ON c.id = v.cliente_id
        WHERE substr(v.fecha, 1, 10) BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM comprobantes_arca a WHERE a.venta_pos_id = v.id AND a.estado = 'autorizado')`, [d, h])) {
      docs.push({ ...base, clave: `ticket:${r.id}`, tipo: 'ticket', id: r.id, clase: 'ticket', nombre: 'Ticket no fiscal', numero: numeroDoc(r.numero),
        para: r.cliente ?? 'Consumidor final', telefono: r.tel ?? null, clienteId: r.cliente_id ?? null, fecha: r.fecha, importe: r.total_final, estado: 'Emitido', tono: 'neutro', localId: r.local_id ?? null })
    }
  }

  // Enviados por WhatsApp (del historial).
  const enviados = new Set((await db.select<{ k: string }[]>(`SELECT DISTINCT tipo || ':' || documento_id AS k FROM documentos_eventos WHERE evento = 'enviado_whatsapp'`)).map(x => x.k))
  for (const x of docs) x.enviado = enviados.has(x.clave)

  const q = norm(f.q?.trim() ?? '')
  const qDig = q.replace(/\D/g, '')
  return docs
    .filter(x => !f.local || x.localId === f.local)
    .filter(x => !f.estado || f.estado === 'todos' || (f.estado === 'cola' ? x.enCola : f.estado === 'anulados' ? x.anulado : !x.enviado && !x.anulado))
    .filter(x => !q || norm(x.para).includes(q) || norm(x.numero).includes(q) || norm(x.nombre).includes(q) || (!!qDig && qDig.length >= 3 && (x.cuit ?? '').replace(/\D/g, '').includes(qDig)))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
}

/** Los 4 números del inicio de Documentos (el mes elegido). */
export async function resumenMes(desde: string, hasta: string): Promise<{ emitidos: number; facturado: number; facturas: number; enviados: number; presupuestosAbiertos: number; presupuestosMonto: number; cola: number }> {
  const db = await getDb()
  const todos = await listarEmitidos({ desde, hasta })
  const facturas = todos.filter(x => x.clase === 'factura' && x.estado === 'Autorizada')
  const [p] = await db.select<{ n: number; t: number }[]>(`SELECT COUNT(*) AS n, COALESCE(SUM(total_final), 0) AS t FROM presupuestos WHERE estado IN ('borrador', 'enviado')`)
  const [c] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM comprobantes_arca WHERE estado = 'pendiente'`)
  return {
    emitidos: todos.length, facturado: facturas.reduce((t, x) => t + (x.importe ?? 0), 0) + todos.filter(x => x.clase === 'nc' && x.estado === 'Autorizada').reduce((t, x) => t + (x.importe ?? 0), 0),
    facturas: facturas.length, enviados: todos.filter(x => x.enviado).length, presupuestosAbiertos: p?.n ?? 0, presupuestosMonto: p?.t ?? 0, cola: c?.n ?? 0,
  }
}
