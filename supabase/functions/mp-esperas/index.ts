// POST { token, id_equipo, accion: 'abrir', monto } → { ok, id, vence, otras }
// POST { token, id_equipo, accion: 'cancelar', id? }  → { ok }
// Esperas de transferencia con varias cajas (multi-local, desde 3.8.0). Cuando una caja abre
// "Esperando transferencia", registra acá el monto y el inicio (vence a los 10 minutos). `otras`:
// cuántas OTRAS cajas de la licencia esperan el mismo monto: si hay, la app avisa "Otra caja está
// esperando el mismo monto" y pide confirmar con un toque antes de tomar el pago. Al abrir, las
// esperas anteriores de esta PC se cancelan. Con licencia de 1 PC la app no la usa.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { errorMP, pcDelComercio, verificarComercio } from '../_shared/mp.ts'
import { ESPERA_MS, otrasEsperandoMismoMonto, type Espera } from '../_shared/esperas.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  const pc = await pcDelComercio(db, c)
  if (!pc.multilocal) return responder({ ok: true, id: null, otras: 0 })
  const accion = texto(cuerpo?.accion, 20)
  const ahora = new Date()

  // Las de esta PC que siguen abiertas se cierran (una caja espera de a una).
  const cancelarMias = async () => {
    const { error } = await db.from('mp_esperas').update({ estado: 'cancelada', cerrado: ahora.toISOString() })
      .eq('licencia_id', c.licenciaId).eq('dispositivo_id', pc.dispositivoId).eq('estado', 'abierta')
    if (error) throw error
  }

  if (accion === 'cancelar') {
    await cancelarMias()
    return responder({ ok: true })
  }
  if (accion !== 'abrir') return errorMP('datos_invalidos')
  const monto = Number(cuerpo?.monto)
  if (!Number.isInteger(monto) || monto < 100) return errorMP('datos_invalidos')
  await cancelarMias()
  const vence = new Date(ahora.getTime() + ESPERA_MS).toISOString()
  const { data: nueva, error } = await db.from('mp_esperas')
    .insert({ licencia_id: c.licenciaId, dispositivo_id: pc.dispositivoId, monto, inicio: ahora.toISOString(), vence }).select('id').single()
  if (error) throw error
  const { data: abiertas, error: e2 } = await db.from('mp_esperas').select('*').eq('licencia_id', c.licenciaId).eq('estado', 'abierta').eq('monto', monto)
  if (e2) throw e2
  return responder({ ok: true, id: nueva.id, vence, otras: otrasEsperandoMismoMonto((abiertas ?? []) as Espera[], pc.dispositivoId, monto, ahora.getTime()) })
})
