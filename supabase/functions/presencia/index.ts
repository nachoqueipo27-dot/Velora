// POST { token, id_equipo, usuario, rol, sesion_desde, ventas_hoy, total_hoy_centavos, version_app, saliendo? }
//   → { ok } | { ok, ignorado: true } (licencia de 1 PC: no se guarda nada) | { ok: false, error: 'desvinculado' }
// Latido de una PC de una licencia multi-local (desde 3.6.0), cada 60 s y al entrar o salir alguien.
// usuario vacío = Velora abierta pero bloqueada. saliendo = se está cerrando Velora (queda sin conexión).
// Del usuario solo nombre y rol; nunca DNI ni PIN.
import { clienteServicio, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import { verificarEquipo } from '../_shared/equipo.ts'

const fecha = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)
const entero = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null)

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const e = await verificarEquipo(db, cuerpo)
  if (e instanceof Response) return e
  if (!e.multilocal) return responder({ ok: true, ignorado: true })

  const usuario = texto(cuerpo?.usuario, 80)
  const rol = usuario ? texto(cuerpo?.rol, 40) : null
  const saliendo = cuerpo?.saliendo === true
  const ahora = new Date()

  const { data: previo, error } = await db.from('dispositivos').select('usuario_actual, rol_actual').eq('id', e.dispositivoId).single()
  if (error) throw error

  const cambios: Record<string, unknown> = {
    // Al cerrar Velora queda "sin conexión" enseguida (la marca de en línea es de 2 minutos).
    ultimo_contacto: saliendo ? new Date(ahora.getTime() - 3 * 60_000).toISOString() : ahora.toISOString(),
    usuario_actual: saliendo ? null : usuario,
    rol_actual: saliendo ? null : rol,
    sesion_desde: saliendo || !usuario ? null : fecha(cuerpo?.sesion_desde) ?? ahora.toISOString(),
    ventas_hoy: entero(cuerpo?.ventas_hoy, 100000),
    total_hoy_centavos: entero(cuerpo?.total_hoy_centavos, 1e15),
  }
  const version = texto(cuerpo?.version_app, 20)
  if (version) cambios.version_app = version
  if (usuario && !saliendo) cambios.ultima_actividad = ahora.toISOString()
  // Salió alguien (o entró otro): queda como "Última vez".
  const nuevo = saliendo ? null : usuario
  if (previo?.usuario_actual && previo.usuario_actual !== nuevo) {
    cambios.ultimo_usuario = previo.usuario_actual
    cambios.ultimo_rol = previo.rol_actual
    cambios.ultima_actividad = ahora.toISOString()
  }
  const { error: e2 } = await db.from('dispositivos').update(cambios).eq('id', e.dispositivoId)
  if (e2) throw e2
  return responder({ ok: true })
})
