// POST { token, id_equipo, accion, ... } (desde 3.6.0, licencias multi-local). Lo usa
// Configuración → Dispositivos (solo el dueño, en la app) y el paso "¿En qué local está esta PC?".
//   listar                              → { ok, licencia, locales, dispositivos }
//   este_equipo  { local_id | local: { nombre, direccion }, alias }  → la PC que pide elige su local
//   renombrar    { id, alias }
//   cambiar_local { id, local_id, dni, pin }
//   desvincular  { id, dni, pin }       (no la PC que pide: para esa está el desvincular de siempre)
//   crear_local  { nombre, direccion }  → { ok, local }
//   renombrar_local { local_id, nombre, direccion }
//   archivar_local  { local_id, dni, pin }  (solo sin PCs)
//   nro_caja     { id, nro_caja }       (3.8.0: el número de caja; si otra PC lo tenía, intercambian)
// Desde 3.9.0: crear_local, renombrar_local y este_equipo (local nuevo) aceptan direccion_mp
// { calle, numero, localidad, provincia } (la de Mercado Pago, opcional). Al renombrar la PC o
// cambiar su número, se actualiza el nombre de su caja en Mercado Pago ("Local Centro · Caja 2").
// Desde 3.7.0, desvincular, cambiar de local y archivar piden DNI y PIN del dueño (los verifica el servidor).
// 38b · copiar la configuración de otra PC:
//   subir_config { datos, version_app }  → la PC que pide guarda la foto de su configuración
//   leer_config  { id }                  → { ok, datos, version_app, actualizado_en } de otra PC de la licencia
//   listar trae además `config_en` (cuándo subió su foto cada PC, o null).
// Cada acción queda en eventos_licencia.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { clienteServicio, ipDe, leerCuerpo, registrarEvento, responder, servir, texto } from '../_shared/licencias.ts'
import { errorEquipo, verificarEquipo, verificarPinDueno, type Equipo } from '../_shared/equipo.ts'
import { asegurarNroCaja, cambiarNroCaja, MAX_NRO_CAJA } from '../_shared/cajas.ts'
import { renombrarCajaMP } from '../_shared/mp-caja.ts'

/** { calle, numero, localidad, provincia } completa y razonable, o null. */
function direccionMP(v: unknown): Record<string, string> | null {
  const d = (v ?? {}) as Record<string, unknown>
  const r = { calle: texto(d.calle, 80), numero: texto(d.numero, 10), localidad: texto(d.localidad, 80), provincia: texto(d.provincia, 60) }
  if (!r.calle || !r.numero || !/^\d+[A-Za-z]?$/.test(r.numero) || !r.localidad || !r.provincia) return null
  return r as Record<string, string>
}
const textoDireccion = (d: Record<string, string>) => `${d.calle} ${d.numero}, ${d.localidad}, ${d.provincia}`.slice(0, 120)

const EN_LINEA_MS = 2 * 60_000
/** Tope de la foto de configuración (con el logo del negocio entra de sobra). */
const MAX_BYTES_CONFIG = 2_000_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function localDeLicencia(db: SupabaseClient, e: Equipo, id: unknown) {
  if (typeof id !== 'string' || !UUID.test(id)) return null
  const { data, error } = await db.from('locales').select('id, nombre').eq('id', id).eq('licencia_id', e.licenciaId).is('archivado_en', null).maybeSingle()
  if (error) throw error
  return data
}

async function dispositivoDeLicencia(db: SupabaseClient, e: Equipo, id: unknown) {
  if (typeof id !== 'number' || !Number.isInteger(id)) return null
  const { data, error } = await db.from('dispositivos').select('id, id_equipo, alias, nombre_equipo').eq('id', id)
    .eq('licencia_id', e.licenciaId).is('desvinculado_en', null).maybeSingle()
  if (error) throw error
  return data
}

async function crearLocal(db: SupabaseClient, e: Equipo, nombre: string, direccion: string | null, mp: Record<string, string> | null = null) {
  const { data, error } = await db.from('locales').insert({ licencia_id: e.licenciaId, nombre, direccion: direccion ?? (mp ? textoDireccion(mp) : null), direccion_mp: mp })
    .select('id, nombre, direccion').single()
  if (error) throw error
  return data
}

async function listar(db: SupabaseClient, e: Equipo) {
  const [{ data: locales, error: e1 }, { data: equipos, error: e2 }, { data: configs, error: e3 }] = await Promise.all([
    db.from('locales').select('id, nombre, direccion, creado_en').eq('licencia_id', e.licenciaId).is('archivado_en', null).order('creado_en'),
    db.from('dispositivos').select('id, id_equipo, nombre_equipo, alias, sistema, version_app, activado_en, ultimo_contacto, ultima_sync, local_id, usuario_actual, rol_actual, sesion_desde, ultimo_usuario, ultimo_rol, ultima_actividad, ventas_hoy, total_hoy_centavos, nro_caja')
      .eq('licencia_id', e.licenciaId).is('desvinculado_en', null).order('activado_en'),
    db.from('config_dispositivos').select('dispositivo_id, actualizado_en').eq('licencia_id', e.licenciaId),
  ])
  if (e1) throw e1
  if (e2) throw e2
  if (e3) throw e3
  const configEn = new Map((configs ?? []).map(c => [c.dispositivo_id, c.actualizado_en]))
  const ahora = Date.now()
  return responder({
    ok: true,
    licencia: { clave_final: e.claveFinal, max_equipos: e.maxEquipos },
    locales: locales ?? [],
    dispositivos: (equipos ?? []).map(d => ({
      ...d,
      en_linea: !!d.ultimo_contacto && ahora - Date.parse(d.ultimo_contacto) < EN_LINEA_MS,
      es_esta: d.id_equipo === e.idEquipo,
      config_en: configEn.get(d.id) ?? null,
    })),
  })
}

servir(async req => {
  const db = clienteServicio()
  const ip = ipDe(req)
  const cuerpo = await leerCuerpo(req)
  const e = await verificarEquipo(db, cuerpo)
  if (e instanceof Response) return e
  if (!e.multilocal) return errorEquipo('no_multilocal')
  const accion = texto(cuerpo?.accion, 30)
  if (accion === 'desvincular' || accion === 'cambiar_local' || accion === 'archivar_local') {
    const rechazo = await verificarPinDueno(db, e, cuerpo?.dni, cuerpo?.pin, ip)
    if (rechazo) return rechazo
  }
  const evento = (tipo: string, detalle: Record<string, unknown>) =>
    registrarEvento(db, { licencia_id: e.licenciaId, tipo: `dispositivos_${tipo}`, ip, detalle: { desde: e.idEquipo.slice(0, 8), ...detalle } })

  switch (accion) {
    case 'listar':
      return listar(db, e)

    case 'este_equipo': {
      let local = cuerpo?.local_id ? await localDeLicencia(db, e, cuerpo.local_id) : null
      const nuevo = cuerpo?.local as { nombre?: unknown; direccion?: unknown } | undefined
      if (!local && nuevo) {
        const nombre = texto(nuevo.nombre, 60)
        if (!nombre) return errorEquipo('datos_invalidos')
        local = await crearLocal(db, e, nombre, texto(nuevo.direccion, 120), direccionMP((nuevo as Record<string, unknown>).direccion_mp))
        await evento('crear_local', { local_id: local.id, nombre })
      }
      if (!local) return errorEquipo('datos_invalidos')
      const alias = texto(cuerpo?.alias, 40)
      const { error } = await db.from('dispositivos').update({ local_id: local.id, ...(alias ? { alias } : {}) }).eq('id', e.dispositivoId)
      if (error) throw error
      // Número de caja (el primero libre), para numerar las ventas de esta PC.
      const nro_caja = await asegurarNroCaja(db, e.licenciaId, e.dispositivoId)
      await evento('este_equipo', { local_id: local.id, alias, nro_caja })
      return responder({ ok: true, local, nro_caja })
    }

    case 'renombrar': {
      const d = await dispositivoDeLicencia(db, e, cuerpo?.id)
      const alias = texto(cuerpo?.alias, 40)
      if (!d || !alias) return errorEquipo(d ? 'datos_invalidos' : 'no_encontrado')
      const { error } = await db.from('dispositivos').update({ alias }).eq('id', d.id)
      if (error) throw error
      await evento('renombrar', { id: d.id, antes: d.alias, alias })
      await renombrarCajaMP(db, e.licenciaId, d.id).catch(x => console.error('nombre de la caja de MP', x))
      return responder({ ok: true })
    }

    case 'cambiar_local': {
      const d = await dispositivoDeLicencia(db, e, cuerpo?.id)
      const local = await localDeLicencia(db, e, cuerpo?.local_id)
      if (!d || !local) return errorEquipo(d ? 'datos_invalidos' : 'no_encontrado')
      const { error } = await db.from('dispositivos').update({ local_id: local.id }).eq('id', d.id)
      if (error) throw error
      await evento('cambiar_local', { id: d.id, local_id: local.id })
      return responder({ ok: true })
    }

    case 'desvincular': {
      const d = await dispositivoDeLicencia(db, e, cuerpo?.id)
      if (!d) return errorEquipo('no_encontrado')
      if (d.id === e.dispositivoId) return errorEquipo('es_esta_pc')
      const { error } = await db.from('dispositivos').update({ desvinculado_en: new Date().toISOString(), usuario_actual: null, rol_actual: null, nro_caja: null }).eq('id', d.id)
      if (error) throw error
      await evento('desvincular', { id: d.id, id_equipo: d.id_equipo, nombre: d.alias ?? d.nombre_equipo })
      return responder({ ok: true })
    }

    case 'nro_caja': {
      const d = await dispositivoDeLicencia(db, e, cuerpo?.id)
      const nro = cuerpo?.nro_caja
      if (!d) return errorEquipo('no_encontrado')
      if (typeof nro !== 'number' || !Number.isInteger(nro) || nro < 1 || nro > MAX_NRO_CAJA) return errorEquipo('datos_invalidos')
      await cambiarNroCaja(db, e.licenciaId, d.id, nro)
      await evento('nro_caja', { id: d.id, nro_caja: nro })
      await renombrarCajaMP(db, e.licenciaId, d.id).catch(x => console.error('nombre de la caja de MP', x))
      return responder({ ok: true })
    }

    case 'crear_local': {
      const nombre = texto(cuerpo?.nombre, 60)
      if (!nombre) return errorEquipo('datos_invalidos')
      const local = await crearLocal(db, e, nombre, texto(cuerpo?.direccion, 120), direccionMP(cuerpo?.direccion_mp))
      await evento('crear_local', { local_id: local.id, nombre })
      return responder({ ok: true, local })
    }

    case 'renombrar_local': {
      const local = await localDeLicencia(db, e, cuerpo?.local_id)
      const nombre = texto(cuerpo?.nombre, 60)
      if (!local || !nombre) return errorEquipo(local ? 'datos_invalidos' : 'no_encontrado')
      const mp = direccionMP(cuerpo?.direccion_mp)
      const { error } = await db.from('locales').update({
        nombre, direccion: texto(cuerpo?.direccion, 120) ?? (mp ? textoDireccion(mp) : null), ...(mp ? { direccion_mp: mp } : {}),
      }).eq('id', local.id)
      if (error) throw error
      await evento('renombrar_local', { local_id: local.id, antes: local.nombre, nombre })
      // El nombre de las cajas de MP de ese local lleva el nombre del local.
      const { data: pcs } = await db.from('dispositivos').select('id').eq('licencia_id', e.licenciaId).eq('local_id', local.id).is('desvinculado_en', null)
      for (const pc of pcs ?? []) await renombrarCajaMP(db, e.licenciaId, pc.id).catch(x => console.error('nombre de la caja de MP', x))
      return responder({ ok: true })
    }

    case 'archivar_local': {
      const local = await localDeLicencia(db, e, cuerpo?.local_id)
      if (!local) return errorEquipo('no_encontrado')
      const { count, error } = await db.from('dispositivos').select('id', { count: 'exact', head: true })
        .eq('local_id', local.id).is('desvinculado_en', null)
      if (error) throw error
      if ((count ?? 0) > 0) return errorEquipo('local_con_equipos')
      const { error: e2 } = await db.from('locales').update({ archivado_en: new Date().toISOString() }).eq('id', local.id)
      if (e2) throw e2
      await evento('archivar_local', { local_id: local.id, nombre: local.nombre })
      return responder({ ok: true })
    }

    case 'subir_config': {
      const datos = cuerpo?.datos
      if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return errorEquipo('datos_invalidos')
      if (JSON.stringify(datos).length > MAX_BYTES_CONFIG) return errorEquipo('datos_invalidos')
      const { error } = await db.from('config_dispositivos').upsert({
        dispositivo_id: e.dispositivoId, licencia_id: e.licenciaId, datos, version_app: texto(cuerpo?.version_app, 20), actualizado_en: new Date().toISOString(),
      })
      if (error) throw error
      return responder({ ok: true })
    }

    case 'leer_config': {
      const d = await dispositivoDeLicencia(db, e, cuerpo?.id)
      if (!d) return errorEquipo('no_encontrado')
      const { data, error } = await db.from('config_dispositivos').select('datos, version_app, actualizado_en')
        .eq('dispositivo_id', d.id).eq('licencia_id', e.licenciaId).maybeSingle()
      if (error) throw error
      if (!data) return errorEquipo('no_encontrado')
      await evento('leer_config', { id: d.id })
      return responder({ ok: true, ...data })
    }

    default:
      return errorEquipo('datos_invalidos')
  }
})
