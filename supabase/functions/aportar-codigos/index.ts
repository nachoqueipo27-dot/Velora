// POST { token, id_equipo, lista: [{ codigo, nombre }] } → { ok, guardados }
// Aportes a la base compartida de códigos (desde 3.4.0): la app los manda en segundo plano al crear
// o editar un producto con código. Solo código y nombre, y solo códigos de fabricante (lo demás se
// descarta acá aunque llegue). Un voto por comercio y código; queda el nombre más usado.
// Pide el token de licencia y el soporte al día; hay un límite por pedido y por día.
import { clienteServicio, leerCuerpo, responder, servir } from '../_shared/licencias.ts'
import { errorMP, verificarComercio } from '../_shared/mp.ts'
import { MAX_APORTES_DIA, MAX_POR_PEDIDO, esCodigoFabricante, nombreLimpio } from '../_shared/codigos.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  if (!Array.isArray(cuerpo?.lista) || cuerpo.lista.length > MAX_POR_PEDIDO) return errorMP('datos_invalidos')

  // Solo { codigo, nombre } válidos; el último nombre de cada código.
  const items = new Map<string, string>()
  for (const x of cuerpo.lista as unknown[]) {
    const o = x as { codigo?: unknown; nombre?: unknown } | null
    const codigo = typeof o?.codigo === 'string' ? o.codigo.trim() : ''
    const nombre = nombreLimpio(o?.nombre)
    if (nombre && esCodigoFabricante(codigo)) items.set(codigo, nombre)
  }
  if (!items.size) return responder({ ok: true, guardados: 0 })

  const { data: uso, error: eu } = await db.rpc('sumar_uso_codigos', { p_licencia: c.licenciaId, p_buscadas: 0, p_aportadas: items.size }).single()
  if (eu) throw eu
  if ((uso as { aportadas: number }).aportadas > MAX_APORTES_DIA) return errorMP('demasiados_intentos')

  const { data, error } = await db.rpc('aportar_codigos', {
    p_licencia: c.licenciaId,
    p_items: [...items].map(([codigo, nombre]) => ({ codigo, nombre })),
  })
  if (error) throw error
  return responder({ ok: true, guardados: data ?? 0 })
})
