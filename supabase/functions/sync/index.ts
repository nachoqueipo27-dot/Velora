// POST { token, id_equipo, subir: [{ tabla, uid, datos, borrado, con_local }], cursor, incluir_propios?, solo_estado? }
//   → { ok, filas, cursor_nuevo, hay_mas, plan, max_equipos, desvinculado, locales, local_id, hay_datos, total_filas, yo, cajas }
// Desde 3.8.0 también: yo { equipo, nro_caja } (esta PC) y cajas [{ equipo, nro_caja, local_id, nombre }]
// (las PCs vinculadas, para que cada caja sepa de cuál es cada fila y muestre "Caja 2 · Local Norte").
// Motor de sincronización multi-local (desde 3.7.0). Primero guarda lo que sube la PC (upsert por
// licencia, tabla y uid, con una versión nueva) y después devuelve lo que cambió desde `cursor`.
// Lotes de hasta 500 filas por subida y 500 por bajada. Solo licencias multi-local y PCs con local.
// La respuesta trae el plan y `desvinculado`: la PC se entera en segundos, no en la validación semanal.
import { clienteServicio, leerCuerpo, responder, servir } from '../_shared/licencias.ts'
import { errorEquipo, verificarEquipo } from '../_shared/equipo.ts'
import { asegurarNroCaja } from '../_shared/cajas.ts'

const MAX_SUBIR = 500
const MAX_BAJAR = 500
const TABLA = /^[a-z_]{2,40}$/

interface Fila { tabla: string; uid: string; datos: Record<string, unknown>; borrado: boolean; con_local: boolean }

function validarSubida(v: unknown): Fila[] | null {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > MAX_SUBIR) return null
  const filas: Fila[] = []
  for (const x of v) {
    const f = x as Partial<Fila> | null
    if (!f || typeof f.tabla !== 'string' || !TABLA.test(f.tabla) || typeof f.uid !== 'string' || f.uid.length < 8 || f.uid.length > 64) return null
    if (f.datos !== undefined && (typeof f.datos !== 'object' || f.datos === null || Array.isArray(f.datos))) return null
    filas.push({ tabla: f.tabla, uid: f.uid, datos: (f.datos ?? {}) as Record<string, unknown>, borrado: f.borrado === true, con_local: f.con_local === true })
  }
  return filas
}

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  const e = await verificarEquipo(db, cuerpo)
  if (e instanceof Response) {
    // La PC desvinculada lo dice con claridad (vuelve a Activación sin borrar nada).
    return e
  }
  const plan = e.multilocal ? 'multilocal' : 'una_pc'
  if (!e.multilocal) return errorEquipo('no_multilocal', { plan, max_equipos: e.maxEquipos })

const [{ data: equiposLic, error: e1 }, { data: locales, error: e2 }] = await Promise.all([
    db.from('dispositivos').select('*').eq('licencia_id', e.licenciaId).is('desvinculado_en', null).order('activado_en'),
    db.from('locales').select('id, nombre, direccion, archivado_en').eq('licencia_id', e.licenciaId).order('creado_en'),
  ])
  if (e1) throw e1
  if (e2) throw e2
  const yo = (equiposLic ?? []).find(d => d.id === e.dispositivoId)
  // 3.8.0: la PC que ya tenía local y todavía no tiene número de caja recibe el primero libre.
  if (yo?.local_id && !yo.nro_caja) {
    yo.nro_caja = await asegurarNroCaja(db, e.licenciaId, e.dispositivoId)
  }
  const cajas = (equiposLic ?? []).map(d => ({ equipo: d.id_equipo, nro_caja: d.nro_caja ?? null, local_id: d.local_id ?? null, nombre: d.alias ?? d.nombre_equipo ?? null }))
  const estado = {
    plan, max_equipos: e.maxEquipos, desvinculado: false, local_id: yo?.local_id ?? null,
    locales: (locales ?? []).filter(l => !l.archivado_en).map(({ archivado_en: _, ...l }) => l),
    // Con los archivados: las ventas viejas de ese local siguen mostrando su nombre.
    todos_los_locales: (locales ?? []).map(({ archivado_en: _, ...l }) => l), yo: { equipo: e.idEquipo, nro_caja: yo?.nro_caja ?? null }, cajas,
  }
  if (!yo?.local_id) return responder({ ok: false, error: 'sin_local', ...estado }, 409)

  const ahora = new Date().toISOString()
  const { error: e3 } = await db.from('dispositivos').update({ ultima_sync: ahora, ultimo_contacto: ahora }).eq('id', e.dispositivoId)
  if (e3) throw e3

  // ¿Hay algo en el servidor? (primera PC: sube todo; las que se suman: bajan lo compartido)
  const { count: total, error: e4 } = await db.from('sync_filas').select('uid', { count: 'exact', head: true }).eq('licencia_id', e.licenciaId)
  if (e4) throw e4
  if (cuerpo?.solo_estado === true) return responder({ ok: true, ...estado, hay_datos: (total ?? 0) > 0, filas: [], cursor_nuevo: Number(cuerpo?.cursor) || 0, hay_mas: false })

  const subir = validarSubida(cuerpo?.subir)
  if (!subir) return errorEquipo('datos_invalidos')
  if (subir.length) {
    const { error } = await db.rpc('sync_subir', { p_licencia: e.licenciaId, p_dispositivo: e.dispositivoId, p_local: yo.local_id, p_filas: subir })
    if (error) throw error
  }

  const cursor = Math.max(0, Math.floor(Number(cuerpo?.cursor) || 0))
  const { data: filas, error: e5 } = await db.from('sync_filas')
    .select('tabla, uid, datos, borrado, version, local_id, dispositivo_id')
    .eq('licencia_id', e.licenciaId).gt('version', cursor).order('version').limit(MAX_BAJAR + 1)
  if (e5) throw e5
  const hayMas = (filas ?? []).length > MAX_BAJAR
  const lote = (filas ?? []).slice(0, MAX_BAJAR)
  const cursorNuevo = lote.length ? Number(lote[lote.length - 1].version) : cursor

  // Qué PC escribió cada fila (para las de alcance 'dispositivo': cierres y aperturas de cada caja).
  const ids = [...new Set(lote.map(f => f.dispositivo_id).filter((x): x is number => typeof x === 'number'))]
  const equipos = new Map<number, string>()
  if (ids.length) {
    const { data, error } = await db.from('dispositivos').select('id, id_equipo').in('id', ids)
    if (error) throw error
    for (const d of data ?? []) equipos.set(d.id, d.id_equipo)
  }
  const incluirPropios = cuerpo?.incluir_propios === true
  const salida = lote
    .filter(f => incluirPropios || f.dispositivo_id !== e.dispositivoId)
    .map(f => ({
      tabla: f.tabla, uid: f.uid, datos: f.datos, borrado: f.borrado, version: Number(f.version), local_id: f.local_id,
      equipo: f.dispositivo_id ? equipos.get(f.dispositivo_id) ?? null : null, propio: f.dispositivo_id === e.dispositivoId,
    }))

  // 46: total_filas, para que la PC que se suma muestre el avance real ("1.240 de 1.580").
  return responder({ ok: true, ...estado, hay_datos: (total ?? 0) > 0, total_filas: total ?? 0, filas: salida, cursor_nuevo: cursorNuevo, hay_mas: hayMas })
})
