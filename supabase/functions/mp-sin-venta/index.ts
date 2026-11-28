// POST { token, id_equipo, desde (ISO) } → { ok, cobros: [{ payment_id, order_id, monto, fecha, medio, payment_method_id, comision }] }
// Cobros de Mercado Pago que entraron desde `desde` y nadie tomó (desde 3.2.0, para el cierre de
// caja): transferencias al alias que no usó ninguna venta y QR de Velora pagados sin nadie
// esperando (por ejemplo, pagados tarde). Lo que se asignó, se registró suelto o se ignoró no vuelve.
// Sin datos de quien paga: solo monto, hora y medio.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'
import { actualizarOrden } from '../_shared/mp-ordenes.ts'
import { transferenciasLibres } from '../_shared/mp-pagos.ts'

// Un QR que sigue "created" se vuelve a consultar en Mercado Pago (sin webhook puede estar viejo).
const MAX_QR_A_REVISAR = 20

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const desde = texto(cuerpo?.desde, 40)
    if (!desde || Number.isNaN(Date.parse(desde))) return errorMP('datos_invalidos')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')

    const transferencias = await transferenciasLibres(db, cc.cuenta, cc.token, desde, 3)

    // QR de Velora del día que nadie tomó (las órdenes vencen a los 15 minutos).
    const { data: qrs, error } = await db.from('mp_cobros')
      .select('order_id, payment_id, monto, estado, comision, payment_method_id, aprobado, creado')
      .eq('licencia_id', c.licenciaId).eq('tipo', 'qr').is('uso', null)
      .gte('creado', new Date(Date.parse(desde) - 15 * 60_000).toISOString())
      .order('creado')
    if (error) throw error
    const qrPagados: any[] = []
    let revisados = 0
    for (const q of qrs ?? []) {
      let estado = q.estado, pago = q.payment_id, comision = q.comision, medio = q.payment_method_id
      if (estado === 'created' && revisados < MAX_QR_A_REVISAR && Date.now() - Date.parse(q.creado) > 60_000) {
        revisados++
        try {
          const o = await actualizarOrden(db, cc.token, q.order_id)
          estado = o.estado; pago = o.payment_id; comision = o.comision; medio = o.payment_method_id
        } catch (e) { console.error('orden', q.order_id, e instanceof ErrorApiMP ? JSON.stringify(e.cuerpo) : e) }
      }
      if (estado === 'processed') {
        qrPagados.push({ payment_id: pago ?? null, order_id: q.order_id, monto: q.monto, fecha: q.aprobado ?? q.creado, medio: 'qr', payment_method_id: medio ?? null, comision: comision ?? 0 })
      }
    }

    const cobros = [
      ...transferencias.map(t => ({ payment_id: t.payment_id, order_id: null, monto: t.monto, fecha: t.fecha, medio: 'transferencia', payment_method_id: t.payment_method_id, comision: t.comision })),
      ...qrPagados,
    ].sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha))
    return responder({ ok: true, cobros })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
