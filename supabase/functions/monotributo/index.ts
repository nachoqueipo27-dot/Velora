// POST {} → { ok, categorias: [{ categoria, tope_anual, vigente_desde }] }
// Topes de las categorías del Monotributo (40b), cargados por Ignacio en monotributo_categorias.
// Son datos públicos: no pide licencia. Devuelve la vigencia actual y las próximas de cada categoría.
import { clienteServicio, demasiadosIntentos, ipDe, responder, responderError, servir } from '../_shared/licencias.ts'

servir(async req => {
  const db = clienteServicio()
  if (await demasiadosIntentos(db, ipDe(req))) return responderError('demasiados_intentos')
  const { data, error } = await db.from('monotributo_categorias').select('categoria, tope_anual, vigente_desde').order('categoria').order('vigente_desde')
  if (error) throw error
  return responder({ ok: true, categorias: (data ?? []).map(f => ({ categoria: f.categoria, tope_anual: Number(f.tope_anual), vigente_desde: f.vigente_desde })) })
})
