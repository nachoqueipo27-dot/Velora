// POST { token, id_equipo, alias? } → { ok, conectada, nickname, email, alias, conectado_en, caja }
// Si viene alias, lo guarda (cuando Mercado Pago no lo informa, lo escribe el dueño).
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, verificarComercio } from '../_shared/mp.ts'


servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const alias = texto(cuerpo?.alias, 60)
    if (alias !== null) {
      const { error } = await db.from('mp_cuentas').update({ alias, actualizado_en: new Date().toISOString() }).eq('licencia_id', c.licenciaId)
      if (error) throw error
    }
    const { data, error } = await db.from('mp_cuentas').select('nickname, email, alias, conectado_en, external_pos_id, pos_id')
      .eq('licencia_id', c.licenciaId).maybeSingle()
    if (error) throw error
    if (!data) return responder({ ok: true, conectada: false })
    return responder({ ok: true, conectada: true, nickname: data.nickname, email: data.email, alias: data.alias,
      conectado_en: data.conectado_en, caja: data.external_pos_id ?? data.pos_id })
  } catch (e) {
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
