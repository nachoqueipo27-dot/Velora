// POST (Mercado Libre) — notificaciones de la app: { resource, user_id, topic, application_id, … }.
// Mercado Libre no firma las notificaciones: se controla que sean de nuestra app y de una cuenta
// conectada, y se vuelve a consultar el recurso con el token del vendedor (no se confía en el
// cuerpo). Responde 200 enseguida; el resto sigue en segundo plano.
//   orders_v2 → la orden (con las demás de su pack: una sola venta) → conectores_eventos
//   items     → la publicación con sus variaciones → conectores_eventos
import { clienteServicio } from '../_shared/licencias.ts'
import { clienteDe, cuentasDeExterna, enSegundoPlano, guardarEvento } from '../_shared/conectores.ts'
import { itemML, ordenML } from '../_shared/conectores-core.ts'

const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async req => {
  if (req.method !== 'POST') return ok()
  let c: any = null
  try { c = await req.json() } catch { return ok() }
  const topic = String(c?.topic ?? '')
  const recurso = String(c?.resource ?? '')
  const usuario = c?.user_id != null ? String(c.user_id) : ''
  if (String(c?.application_id ?? '') !== (Deno.env.get('ML_CLIENT_ID') ?? '-') || !usuario) return ok()
  const db = clienteServicio()

  const procesar = async () => {
    try {
      const id = recurso.split('/').filter(Boolean)[1] ?? ''
      if (!id) return
      for (const cuenta of await cuentasDeExterna(db, 'mercadolibre', usuario)) {
        const { ml } = await clienteDe(db, cuenta)
        if (!ml) continue
        if (topic === 'orders_v2' || topic === 'orders') {
          const orden = await ordenML(ml, id)
          await guardarEvento(db, { licencia_id: cuenta.licencia_id, tipo: 'mercadolibre', recurso: 'orden', externo: orden.externo, datos: orden })
        } else if (topic === 'items') {
          await guardarEvento(db, { licencia_id: cuenta.licencia_id, tipo: 'mercadolibre', recurso: 'producto', externo: id, datos: { filas: await itemML(ml, id) } })
        }
      }
    } catch (e) { console.error('ml-notificaciones', topic, recurso, e) }
  }
  const p = enSegundoPlano(procesar())
  if (p) await p
  return ok()
})
