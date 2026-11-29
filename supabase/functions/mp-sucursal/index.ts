// POST { token, id_equipo, direccion: { calle, numero, localidad, provincia }, nombre? } → { ok, caja }
// Sucursal de Mercado Pago con la dirección real del local (desde 3.2.0): la crea, o actualiza la
// que ya existe (también la creada antes con la dirección de referencia), y deja lista la caja
// del QR. Si Mercado Pago rechaza la dirección: error direccion_rechazada con `campo`
// ('localidad' | 'provincia') y `opciones` (los valores que acepta, si los informa).
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { ErrorApiMP, cuentaConToken, errorMP, pcDelComercio, verificarComercio } from '../_shared/mp.ts'
import { DireccionRechazada, asegurarCaja } from '../_shared/mp-caja.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  try {
    const d = (cuerpo?.direccion ?? {}) as Record<string, unknown>
    const ubicacion = {
      calle: texto(d.calle, 80), numero: texto(d.numero, 10), localidad: texto(d.localidad, 80), provincia: texto(d.provincia, 60),
    }
    if (!ubicacion.calle || !ubicacion.numero || !/^\d+[A-Za-z]?$/.test(ubicacion.numero) || !ubicacion.localidad || !ubicacion.provincia) return errorMP('datos_invalidos')
    const cc = await cuentaConToken(db, { licenciaId: c.licenciaId })
    if (!cc) return errorMP('mp_no_conectado')
    const caja = await asegurarCaja(db, cc.cuenta, cc.token, {
      ubicacion: ubicacion as { calle: string; numero: string; localidad: string; provincia: string },
      nombre: texto(cuerpo?.nombre, 60) ?? 'Velora',
    }, await pcDelComercio(db, c)) // multi-local: la sucursal del local de esta PC y su caja
    return responder({ ok: true, caja })
  } catch (e) {
    if (e instanceof DireccionRechazada) {
      console.error('dirección rechazada', e.campo, e.message)
      return errorMP('direccion_rechazada', { campo: e.campo, opciones: e.opciones, mensaje: e.message })
    }
    if (e instanceof ErrorApiMP) {
      console.error('mercado pago', e.status, JSON.stringify(e.cuerpo))
      return errorMP('mp_error', { status: e.status, detalle: e.cuerpo })
    }
    throw e
  }
})
