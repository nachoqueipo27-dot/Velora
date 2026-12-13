// Reservas online: lo que usa la página reservas.velorasistema.com.ar (sin login, con la clave pública).
// POST { accion, ... } →
//   local       { slug }                                        → ficha, servicios, profesionales, reglas
//   dias        { slug, servicio, profesional?, desde, hasta }  → días con horarios libres
//   horarios    { slug, servicio, profesional?, fecha }         → horas libres del día + apertura y cierre
//   proximos    { slug, servicio? }                             → primer horario libre de cada profesional
//   reservar    { slug, servicio, profesional?, inicio, nombre, whatsapp, nota? } → { token, estado, pago_url? }
//   turno       { token }                                       → el turno (para "Mi turno")
//   cancelar    { token }
//   reprogramar { token, inicio, profesional? }
// Nunca devuelve el WhatsApp del cliente. El token del link se guarda solo como hash.
import { clienteServicio, ipDe, leerCuerpo, responder, servir, texto } from '../_shared/licencias.ts'
import {
  type Config, FECHA, type Local, type Profesional, type Servicio, SITIO_RESERVAS, cargarDatos, config, crearLinkSena,
  devolverSena, fechaAR, hashToken, horaTexto, huecosDelDia, linkPendiente, localPorId, localPorSlug, nuevoToken, resolverPago,
  senaDe, sumarDias, vencerPendientes,
} from '../_shared/reservas.ts'

type Error = 'datos_invalidos' | 'no_encontrado' | 'ocupado' | 'demasiados_intentos' | 'fuera_de_plazo' | 'no_se_puede' | 'mp_error'
const ESTADO: Record<Error, number> = {
  datos_invalidos: 400, no_encontrado: 404, ocupado: 409, demasiados_intentos: 429, fuera_de_plazo: 409, no_se_puede: 409, mp_error: 502,
}
const fallo = (e: Error, extra: Record<string, unknown> = {}) => responder({ ok: false, error: e, ...extra }, ESTADO[e])
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

type DB = ReturnType<typeof clienteServicio>

async function catalogo(db: DB, localId: string) {
  const [s, p] = await Promise.all([
    db.from('reservas_servicios').select('*').eq('local_id', localId).order('orden'),
    db.from('reservas_profesionales').select('uid, nombre, rol, foto_url, orden, servicios').eq('local_id', localId).order('orden'),
  ])
  if (s.error) throw s.error
  if (p.error) throw p.error
  return { servicios: (s.data ?? []) as Servicio[], profesionales: (p.data ?? []) as Profesional[] }
}

async function hayMP(db: DB, licenciaId: number) {
  const { count } = await db.from('mp_cuentas').select('id', { count: 'exact', head: true }).eq('licencia_id', licenciaId)
  return (count ?? 0) > 0
}

/** Servicio y profesionales que lo hacen (uno solo si eligió profesional). */
async function plan(db: DB, local: Local, cuerpo: Record<string, unknown>) {
  const { servicios, profesionales } = await catalogo(db, local.id)
  const s = servicios.find(x => x.uid === texto(cuerpo.servicio, 64))
  if (!s) return null
  const c = config(local.reservas_config)
  const elegido = texto(cuerpo.profesional, 64)
  let pros = profesionales.filter(p => p.servicios.includes(s.uid))
  if (elegido) pros = pros.filter(p => p.uid === elegido)
  else if (!c.cualquiera) return null
  if (!pros.length) return null
  return { s, pros, c, profesionales }
}

function publicoDe(local: Local) {
  const c = config(local.reservas_config)
  return {
    slug: local.slug, nombre: local.nombre_publico || local.nombre, direccion: local.direccion, logo_url: local.logo_url,
    portada_url: local.portada_url, color: local.color, whatsapp: local.whatsapp, horario_texto: local.horario_texto,
    reglas: { anticipacion_dias: c.anticipacion_dias, cancelar_horas: c.cancelar_horas, devolver_auto: c.devolver_auto, minutos_pago: c.minutos_pago, cualquiera: c.cualquiera },
  }
}

async function turnoPorToken(db: DB, token: unknown) {
  const t = texto(token, 64)
  if (!t || !/^[A-Za-z0-9_-]{20,64}$/.test(t)) return null
  const { data, error } = await db.from('reservas').select('*').eq('token_hash', await hashToken(t)).maybeSingle()
  if (error) throw error
  return data
}

const aTiempo = (inicio: string, c: Config) => Date.parse(inicio) - Date.now() >= c.cancelar_horas * 3_600_000

servir(async req => {
  const db = clienteServicio()
  const cuerpo = await leerCuerpo(req)
  if (!cuerpo) return fallo('datos_invalidos')
  const accion = texto(cuerpo.accion, 20)

  // ── Con la dirección del local ──
  if (accion === 'local' || accion === 'dias' || accion === 'horarios' || accion === 'reservar' || accion === 'proximos') {
    const slug = texto(cuerpo.slug, 40)?.toLowerCase()
    if (!slug || !SLUG.test(slug)) return fallo('no_encontrado')
    const local = await localPorSlug(db, slug)
    if (!local) return fallo('no_encontrado')

    if (accion === 'local') {
      const [{ servicios, profesionales }, mp] = await Promise.all([catalogo(db, local.id), hayMP(db, local.licencia_id)])
      return responder({
        ok: true, local: publicoDe(local),
        servicios: servicios.map(s => ({
          uid: s.uid, nombre: s.nombre, categoria: s.categoria, descripcion: s.descripcion, duracion_min: s.duracion_min,
          precio: Number(s.precio), sena: mp ? senaDe(s) : 0, popular: s.popular,
        })),
        profesionales: profesionales.map(p => ({ uid: p.uid, nombre: p.nombre, rol: p.rol, foto_url: p.foto_url, servicios: p.servicios })),
      })
    }

    if (accion === 'proximos') {
      const { servicios, profesionales } = await catalogo(db, local.id)
      const c = config(local.reservas_config)
      const sv = texto(cuerpo.servicio, 64)
      const hoy = fechaAR(new Date()), hasta = sumarDias(hoy, Math.min(14, c.anticipacion_dias))
      const datos = await cargarDatos(db, local.id, profesionales.map(p => p.uid), hoy, hasta)
      const proximos: { profesional: string; inicio: string | null }[] = []
      for (const p of profesionales) {
        const opciones = servicios.filter(s => p.servicios.includes(s.uid) && (!sv || s.uid === sv))
        if (!opciones.length) continue
        // El más corto que hace: el primer hueco donde entra algo.
        const s = opciones.reduce((a, b) => (a.duracion_min + a.preparacion_min) <= (b.duracion_min + b.preparacion_min) ? a : b)
        let h: string | null = null
        for (let f = hoy; f <= hasta && !h; f = sumarDias(f, 1)) h = huecosDelDia(datos, [p], s, f, c)[0]?.inicio ?? null
        proximos.push({ profesional: p.uid, inicio: h })
      }
      return responder({ ok: true, proximos })
    }

    const pl = await plan(db, local, cuerpo)
    if (!pl) return fallo('datos_invalidos')
    const hoy = fechaAR(new Date())

    if (accion === 'dias') {
      const desde = texto(cuerpo.desde, 10) ?? hoy, hasta = texto(cuerpo.hasta, 10) ?? sumarDias(hoy, pl.c.anticipacion_dias)
      if (!FECHA.test(desde) || !FECHA.test(hasta) || hasta < desde) return fallo('datos_invalidos')
      const d0 = desde < hoy ? hoy : desde
      const d1 = [hasta, sumarDias(hoy, pl.c.anticipacion_dias), sumarDias(d0, 42)].sort()[0]
      if (d1 < d0) return responder({ ok: true, dias: [] })
      const datos = await cargarDatos(db, local.id, pl.pros.map(p => p.uid), d0, d1)
      const dias: { fecha: string; libres: number }[] = []
      for (let f = d0; f <= d1; f = sumarDias(f, 1)) {
        const n = huecosDelDia(datos, pl.pros, pl.s, f, pl.c).length
        if (n) dias.push({ fecha: f, libres: n })
      }
      return responder({ ok: true, dias })
    }

    if (accion === 'horarios') {
      const fecha = texto(cuerpo.fecha, 10)
      if (!fecha || !FECHA.test(fecha)) return fallo('datos_invalidos')
      const datos = await cargarDatos(db, local.id, pl.pros.map(p => p.uid), fecha, fecha)
      const horas = huecosDelDia(datos, pl.pros, pl.s, fecha, pl.c)
      const js = datos.jornadas.filter(j => j.fecha === fecha)
      return responder({
        ok: true, horarios: horas.map(h => ({ hora: h.hora, inicio: h.inicio, profesional: h.profesional_uid })),
        apertura: js.length ? horaTexto(Math.min(...js.map(j => j.desde_min))) : null,
        cierre: js.length ? horaTexto(Math.max(...js.map(j => j.hasta_min))) : null,
      })
    }

    // reservar
    const nombre = texto(cuerpo.nombre, 60)
    const whatsapp = String(cuerpo.whatsapp ?? '').replace(/\D/g, '')
    const nota = texto(cuerpo.nota, 200)
    const inicio = texto(cuerpo.inicio, 40)
    if (!nombre || nombre.length < 2 || whatsapp.length < 8 || whatsapp.length > 15 || !inicio || Number.isNaN(Date.parse(inicio))) {
      return fallo('datos_invalidos')
    }
    const ip = ipDe(req)
    const { count } = await db.from('reservas').select('id', { count: 'exact', head: true })
      .eq('ip', ip).gte('creado_en', new Date(Date.now() - 3_600_000).toISOString())
    if ((count ?? 0) >= 8) return fallo('demasiados_intentos')

    await vencerPendientes(db, local)
    const fecha = fechaAR(new Date(inicio))
    const datos = await cargarDatos(db, local.id, pl.pros.map(p => p.uid), fecha, fecha)
    const hueco = huecosDelDia(datos, pl.pros, pl.s, fecha, pl.c).find(h => Date.parse(h.inicio) === Date.parse(inicio))
    if (!hueco) return fallo('ocupado')
    const pro = pl.profesionales.find(p => p.uid === hueco.profesional_uid)!
    const sena = (await hayMP(db, local.licencia_id)) ? senaDe(pl.s) : 0
    const token = nuevoToken()
    const ini = new Date(hueco.inicio)
    const fin = new Date(ini.getTime() + (pl.s.duracion_min + pl.s.preparacion_min) * 60_000)
    const retiene = sena ? new Date(Date.now() + pl.c.minutos_pago * 60_000).toISOString() : null

    const { data: r, error } = await db.from('reservas').insert({
      local_id: local.id, servicio_uid: pl.s.uid, servicio_nombre: pl.s.nombre, duracion_min: pl.s.duracion_min,
      preparacion_min: pl.s.preparacion_min, precio: pl.s.precio, profesional_uid: pro.uid, profesional_nombre: pro.nombre,
      inicio: ini.toISOString(), fin: fin.toISOString(), cliente_nombre: nombre, cliente_whatsapp: whatsapp, nota,
      estado: sena ? 'esperando_pago' : 'confirmada', token_hash: await hashToken(token),
      sena_monto: sena, sena_estado: sena ? 'pendiente' : 'no', retiene_hasta: retiene, ip,
    }).select('id').single()
    if (error) {
      if (error.code === '23P01') return fallo('ocupado')
      throw error
    }
    if (!sena) return responder({ ok: true, token, estado: 'confirmada', pago_url: null })

    const ref = 'r' + String(r.id).replace(/-/g, '')
    try {
      const pago_url = await crearLinkSena(db, {
        licenciaId: local.licencia_id, ref, monto: sena, titulo: `Seña · ${pl.s.nombre} · ${publicoDe(local).nombre}`,
        vence: retiene!, volverA: `${SITIO_RESERVAS}/${local.slug}/t/${token}?pago=1`,
      })
      await db.from('reservas').update({ mp_ref: ref }).eq('id', r.id)
      return responder({ ok: true, token, estado: 'esperando_pago', pago_url })
    } catch (e) {
      console.error('seña', e)
      await db.from('reservas').update({ estado: 'cancelada', cancelada_por: 'sistema', cancelada_en: new Date().toISOString(), sena_estado: 'no' }).eq('id', r.id)
      return fallo('mp_error')
    }
  }

  // ── Con el link "Mi turno" ──
  if (accion === 'turno' || accion === 'cancelar' || accion === 'reprogramar') {
    const r = await turnoPorToken(db, cuerpo.token)
    if (!r) return fallo('no_encontrado')
    const local = await localPorId(db, r.local_id)
    if (!local) return fallo('no_encontrado')
    const c = config(local.reservas_config)
    if (r.estado === 'esperando_pago') r.estado = await resolverPago(db, local.licencia_id, r)
    if (r.estado === 'confirmada' && r.sena_estado === 'pendiente') r.sena_estado = 'pagada'

    if (accion === 'turno') {
      const pago_url = r.estado === 'esperando_pago' && r.mp_ref ? await linkPendiente(db, local.licencia_id, r.mp_ref).catch(() => null) : null
      return responder({
        ok: true, local: publicoDe(local),
        turno: {
          estado: r.estado, servicio: r.servicio_nombre, profesional: r.profesional_nombre, inicio: r.inicio, fin: r.fin,
          duracion_min: r.duracion_min, precio: Number(r.precio), sena: Number(r.sena_monto), sena_estado: r.sena_estado,
          nombre: String(r.cliente_nombre ?? '').split(' ')[0] || null,
          servicio_uid: r.servicio_uid, profesional_uid: r.profesional_uid,
          cambiar_hasta: new Date(Date.parse(r.inicio) - c.cancelar_horas * 3_600_000).toISOString(),
          puede_cambiar: r.estado === 'confirmada' && aTiempo(r.inicio, c),
          puede_cancelar: (r.estado === 'confirmada' || r.estado === 'esperando_pago') && Date.parse(r.inicio) > Date.now(),
          pago_url,
        },
      })
    }

    if (accion === 'cancelar') {
      if (!['confirmada', 'esperando_pago'].includes(r.estado) || Date.parse(r.inicio) <= Date.now()) return fallo('no_se_puede')
      let sena_estado = r.sena_estado
      if (r.sena_estado === 'pagada' && r.mp_ref) {
        if (aTiempo(r.inicio, c) && c.devolver_auto) {
          try { if (await devolverSena(db, local.licencia_id, r.mp_ref)) sena_estado = 'devuelta' } catch (e) { console.error('devolver', e) }
          if (sena_estado !== 'devuelta') sena_estado = 'pagada' // la devuelve el local desde la PC
        } else sena_estado = 'retenida'
      }
      if (r.estado === 'esperando_pago') sena_estado = 'no'
      const { error } = await db.from('reservas').update({
        estado: 'cancelada', cancelada_por: 'cliente', cancelada_en: new Date().toISOString(), sena_estado, retiene_hasta: null,
      }).eq('id', r.id)
      if (error) throw error
      return responder({ ok: true, estado: 'cancelada', sena_estado })
    }

    // reprogramar
    if (r.estado !== 'confirmada') return fallo('no_se_puede')
    if (!aTiempo(r.inicio, c)) return fallo('fuera_de_plazo')
    const inicio = texto(cuerpo.inicio, 40)
    if (!inicio || Number.isNaN(Date.parse(inicio))) return fallo('datos_invalidos')
    const pl = await plan(db, local, { servicio: r.servicio_uid, profesional: cuerpo.profesional ?? r.profesional_uid })
    if (!pl) return fallo('datos_invalidos')
    const fecha = fechaAR(new Date(inicio))
    const datos = await cargarDatos(db, local.id, pl.pros.map(p => p.uid), fecha, fecha, r.id)
    const hueco = huecosDelDia(datos, pl.pros, pl.s, fecha, pl.c).find(h => Date.parse(h.inicio) === Date.parse(inicio))
    if (!hueco) return fallo('ocupado')
    const pro = pl.profesionales.find(p => p.uid === hueco.profesional_uid)!
    const ini = new Date(hueco.inicio)
    const { error } = await db.from('reservas').update({
      inicio: ini.toISOString(), fin: new Date(ini.getTime() + (r.duracion_min + r.preparacion_min) * 60_000).toISOString(),
      profesional_uid: pro.uid, profesional_nombre: pro.nombre, reprogramaciones: Number(r.reprogramaciones) + 1,
    }).eq('id', r.id)
    if (error) {
      if (error.code === '23P01') return fallo('ocupado')
      throw error
    }
    return responder({ ok: true, estado: 'confirmada', inicio: ini.toISOString(), profesional: pro.nombre })
  }

  return fallo('datos_invalidos')
})
