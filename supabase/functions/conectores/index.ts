// POST { token, id_equipo, accion, … } — lo que pide la PC de los conectores (42): Tiendanube y
// Mercado Libre. Verifica la licencia, la PC y el soporte al día, y atiende la acción
// (_shared/conectores-acciones.ts). Los tokens nunca salen de Supabase.
import { clienteServicio, leerCuerpo, responder, servir } from '../_shared/licencias.ts'
import { verificarComercio } from '../_shared/mp.ts'
import { clienteDe, guardarEvento, leerCuenta } from '../_shared/conectores.ts'
import { atenderAccion } from '../_shared/conectores-acciones.ts'

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const c = await verificarComercio(db, cuerpo)
  if (c instanceof Response) return c
  const lic = c.licenciaId
  const r = await atenderAccion(cuerpo, {
    cuentas: async () => {
      const { data, error } = await db.from('conectores_cuentas').select('tipo, nombre, url, conectado_en').eq('licencia_id', lic)
      if (error) throw error
      return data ?? []
    },
    cliente: async tipo => {
      const cuenta = await leerCuenta(db, lic, tipo)
      return cuenta ? clienteDe(db, cuenta) : null
    },
    eventosPendientes: async (tipo, limite) => {
      const { data, error } = await db.from('conectores_eventos').select('id, version, recurso, externo, datos')
        .eq('licencia_id', lic).eq('tipo', tipo).is('procesado_en', null).order('version').limit(limite)
      if (error) throw error
      return data ?? []
    },
    confirmar: async lista => {
      let n = 0
      for (const x of lista) {
        // Solo si no cambió desde que la PC la leyó (si llegó otra actualización, queda pendiente).
        const { data, error } = await db.from('conectores_eventos').update({ procesado_en: new Date().toISOString() })
          .eq('id', x.id).eq('licencia_id', lic).eq('version', x.version).select('id')
        if (error) throw error
        n += data?.length ?? 0
      }
      return n
    },
    guardarEvento: (tipo, recurso, externo, datos) => guardarEvento(db, { licencia_id: lic, tipo, recurso, externo, datos }),
    borrarCuenta: async tipo => {
      const { error } = await db.from('conectores_cuentas').delete().eq('licencia_id', lic).eq('tipo', tipo)
      if (error) throw error
    },
  })
  return responder(r.cuerpo, r.estado)
})
