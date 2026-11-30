// POST (Tiendanube) — webhooks de la app: { store_id, event, id }.
// Verifica la firma (x-linkedstore-hmac-sha256 con TN_CLIENT_SECRET), responde 200 enseguida y,
// en segundo plano, vuelve a consultar la orden o el producto con el token de la tienda (no confía
// en el cuerpo) y lo deja en conectores_eventos para la PC.
// También atiende los webhooks obligatorios de datos personales (store/redact, customers/redact y
// customers/data_request), que se configuran en el portal de Partners.
import { clienteServicio } from '../_shared/licencias.ts'
import { clienteDe, cuentasDeExterna, enSegundoPlano, guardarEvento } from '../_shared/conectores.ts'
import { firmaTNValida, ordenTN, productoTN } from '../_shared/conectores-core.ts'

const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async req => {
  if (req.method !== 'POST') return ok()
  const cuerpoTexto = await req.text()
  if (!await firmaTNValida(cuerpoTexto, req.headers.get('x-linkedstore-hmac-sha256'), Deno.env.get('TN_CLIENT_SECRET') ?? '')) {
    return new Response('firma inválida', { status: 401 })
  }
  let c: any = null
  try { c = JSON.parse(cuerpoTexto) } catch { return ok() }
  const evento = String(c?.event ?? '')
  const tienda = String(c?.store_id ?? '')
  const id = c?.id != null ? String(c.id) : ''
  const db = clienteServicio()

  const procesar = async () => {
    try {
      const cuentas = await cuentasDeExterna(db, 'tiendanube', tienda)
      for (const cuenta of cuentas) {
        if (evento === 'app/uninstalled' || evento === 'store/redact') {
          await db.from('conectores_cuentas').delete().eq('id', cuenta.id)
          if (evento === 'store/redact') await db.from('conectores_eventos').delete().eq('licencia_id', cuenta.licencia_id).eq('tipo', 'tiendanube')
          await guardarEvento(db, { licencia_id: cuenta.licencia_id, tipo: 'tiendanube', recurso: 'cuenta', externo: tienda, datos: { desconectado: true } })
          continue
        }
        if (evento === 'customers/redact') {
          // Se borran los datos del cliente de las órdenes que todavía no leyó la PC.
          const ordenes: string[] = (c?.orders_to_redact ?? []).map(String)
          for (const o of ordenes) {
            const { data } = await db.from('conectores_eventos').select('id, datos').eq('licencia_id', cuenta.licencia_id).eq('tipo', 'tiendanube').eq('recurso', 'orden').eq('externo', o).maybeSingle()
            if (data) await db.from('conectores_eventos').update({ datos: { ...(data.datos as object), cliente: null } }).eq('id', data.id)
          }
          continue
        }
        if (evento === 'customers/data_request') continue
        const { tn } = await clienteDe(db, cuenta)
        if (!tn || !id) continue
        if (evento.startsWith('order/')) {
          await guardarEvento(db, { licencia_id: cuenta.licencia_id, tipo: 'tiendanube', recurso: 'orden', externo: id, datos: await ordenTN(tn, id) })
        } else if (evento === 'product/deleted') {
          await guardarEvento(db, { licencia_id: cuenta.licencia_id, tipo: 'tiendanube', recurso: 'producto', externo: id, datos: { borrado: true, filas: [] } })
        } else if (evento.startsWith('product/')) {
          await guardarEvento(db, { licencia_id: cuenta.licencia_id, tipo: 'tiendanube', recurso: 'producto', externo: id, datos: { filas: await productoTN(tn, id) } })
        }
      }
    } catch (e) { console.error('tn-webhook', evento, e) }
  }
  const p = enSegundoPlano(procesar())
  if (p) await p
  return ok()
})
