import { getDb } from '../../db'
import { entero } from '../finanzas/sql'
import { estaActivo, type ConfigAvisos, type TipoAviso, type Valores } from '../whatsapp/plantillas'
import type { Mensaje } from '../whatsapp/mensajes'
import { diasEntreAvisos, leerConfigFidelidad } from './config'
import { calcularMetricas, diasEntre, fechaLocal } from './metricas'
import { listarProgramas, textoPremio, type Programa } from './programas'
import { enPeriodoCumple } from './cobro'
import { filtroModulo } from '../compartir'
import { moduloPrendido } from '../modulos'

// Avisos de fidelidad por WhatsApp (42c): "Volvé cuando te toca", "Te falta 1", "Ganaste un
// premio", "Te extrañamos", "Feliz cumpleaños" (con el regalo) y "Subiste de nivel". Aparecen en
// "Para avisar hoy" y en "Mandar aviso a estas N" de Clientes. Reglas:
//  - solo a las clientas que aceptan avisos (lo marcado en la ficha o, sin marcar, con teléfono);
//  - todos juntos: como mucho uno cada N días por clienta (Configuración → Fidelidad);
//  - uno por clienta a la vez (el más importante primero);
//  - sin link para reservar: el texto invita a responder;
//  - en "Para avisar hoy", solo con algún premio activo (Fidelidad en uso).

export const TIPOS_FIDELIDAD: TipoAviso[] = ['fid_premio', 'fid_falta_uno', 'fid_cumple', 'fid_nivel', 'fid_ritmo', 'fid_extranamos']

const ACEPTA = `COALESCE(c.acepta_avisos, CASE WHEN TRIM(COALESCE(c.telefono, '')) <> '' THEN 1 ELSE 0 END) = 1`
const primerNombre = (n: string) => n.trim().split(/\s+/)[0] ?? n
const DIAS_RECIENTE = 7

/** "un mes", "3 semanas", "45 días". */
export function tiempoDesde(dias: number): string {
  if (dias < 14) return `${dias} días`
  if (dias < 28) return `${Math.round(dias / 7)} semanas`
  if (dias < 45) return 'un mes'
  if (dias < 330) return `${Math.round(dias / 30)} meses`
  return 'un año'
}

interface Clienta { id: number; nombre: string; telefono: string | null; nacimiento: string | null }

/** Lo que dice el premio en el aviso ("el corte gratis", "20 % en el servicio que quieras"). */
const premioEnAviso = (p: Programa) => {
  if (p.tipo === 'sellos' && p.config.premio === 'gratis') return `el ${(p.servicioNombre ?? 'servicio').toLowerCase()} gratis`
  if (p.tipo === 'cumple') return `${p.config.vale === 'mes' ? 'Este mes' : 'Esta semana'} tenés ${p.config.regalo === 'pct' ? `${p.config.pct} % en el servicio que quieras` : p.config.regalo === 'gratis' ? `${p.premioNombre ? p.premioNombre.toLowerCase() : 'un servicio'} de regalo` : `${(p.premioNombre ?? 'un regalo').toLowerCase()} de regalo`}.`
  return textoPremio(p).toLowerCase()
}

/**
 * Los avisos de fidelidad que corresponden hoy. `soloClientas` + `tipo`: los de "Mandar aviso a
 * estas N" (ese aviso para esas clientas, si corresponde por las reglas de arriba).
 */
export async function avisosFidelidad(o: { ahora?: Date; cfg: ConfigAvisos; negocio: Valores; soloClientas?: number[]; tipo?: TipoAviso }): Promise<{ mensajes: Mensaje[]; sinPermiso: number; recientes: number }> {
  if (!moduloPrendido('fide')) return { mensajes: [], sinPermiso: 0, recientes: 0 }
  const ahora = o.ahora ?? new Date()
  const hoy = fechaLocal(ahora)
  const db = await getDb()
  const conf = await leerConfigFidelidad()
  const entre = diasEntreAvisos(conf.maxAvisos)
  const activos = (o.tipo ? [o.tipo] : TIPOS_FIDELIDAD).filter(t => o.tipo || estaActivo(o.cfg, t))
  if (!activos.length) return { mensajes: [], sinPermiso: 0, recientes: 0 }
  const filtro = o.soloClientas ? `AND c.id IN (${o.soloClientas.map(i => entero(i, 'clienta')).join(',') || '0'})` : ''
  const clientas = new Map((await db.select<(Clienta & { fecha_nacimiento: string | null })[]>(
    `SELECT c.id, c.nombre, c.telefono, c.fecha_nacimiento FROM clientes c WHERE ${ACEPTA} ${filtro} AND ${await filtroModulo('clientes', 'c')}`)).map(c => [c.id, { ...c, nacimiento: c.fecha_nacimiento }]))
  let sinPermiso = 0
  if (o.soloClientas) sinPermiso = o.soloClientas.filter(id => !clientas.has(id)).length
  // El máximo por clienta: cualquier aviso de fidelidad (enviado o "ya lo avisé") en los últimos N días.
  const desde = new Date(ahora.getTime() - entre * 86_400_000).toISOString()
  const hechos = await db.select<{ tipo: string; ref_id: number; periodo: string; fecha: string; estado: string }[]>(
    `SELECT tipo, ref_id, periodo, fecha, estado FROM avisos_whatsapp WHERE tipo LIKE 'fid_%'`)
  const ya = new Set(hechos.map(h => `${h.tipo}|${h.ref_id}|${h.periodo}`))
  const recienteA = new Set(hechos.filter(h => h.estado === 'enviado' && h.fecha >= desde).map(h => h.ref_id))
  let recientes = 0
  if (o.soloClientas) { recientes = [...clientas.keys()].filter(id => recienteA.has(id)).length }
  const programas = (await listarProgramas(true))
  // Sin ningún premio activo, Fidelidad no está en uso: "Para avisar hoy" queda como antes (39).
  if (!programas.length && !o.soloClientas) return { mensajes: [], sinPermiso, recientes }
  const metricas = new Map((await calcularMetricas(o.soloClientas ?? null, hoy)).map(m => [m.clienteId, m]))
  const conTurno = new Set((await db.select<{ cliente_id: number }[]>(
    `SELECT DISTINCT cliente_id FROM citas WHERE cliente_id IS NOT NULL AND substr(fecha_inicio, 1, 10) >= ? AND COALESCE(estado, 'reservado') NOT IN ('cancelado', 'no_vino', 'cobrado')`, [hoy])).map(x => x.cliente_id))
  // Último servicio de cada clienta (para {servicio}).
  const ultimoServ = new Map((await db.select<{ c: number; s: string }[]>(
    `SELECT c, s FROM (SELECT v.cliente_id AS c, i.nombre AS s, v.fecha AS f FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id WHERE i.tipo_item = 'servicio' AND v.cliente_id IS NOT NULL
       UNION ALL SELECT cliente_id, servicio, fecha FROM visitas_importadas WHERE servicio IS NOT NULL) ORDER BY f`)).map(x => [x.c, x.s]))
  // Saldos y última suma de cada tarjeta.
  const tarjetas = await db.select<{ cliente_id: number; programa_id: number; saldo: number; ultimo: string | null }[]>(
    `SELECT cliente_id, programa_id, SUM(cantidad) AS saldo, MAX(CASE WHEN tipo = 'sello' THEN fecha END) AS ultimo FROM fidelidad_movimientos GROUP BY cliente_id, programa_id`)
  const subidas = await db.select<{ cliente_id: number; programa_id: number; motivo: string | null; fecha: string; venta_linea_uid: string | null }[]>(
    `SELECT cliente_id, programa_id, motivo, fecha, venta_linea_uid FROM fidelidad_movimientos WHERE tipo = 'nivel' AND cantidad > 0 AND fecha >= ?`, [new Date(ahora.getTime() - DIAS_RECIENTE * 86_400_000).toISOString()])

  const porClienta = new Map<number, Mensaje>()
  const base = (c: Clienta, tipo: TipoAviso, periodo: string, valores: Valores, detalle: string): Mensaje => ({
    tipo, refId: c.id, periodo, nombre: c.nombre, telefono: c.telefono ?? '', clienteId: c.id, proveedorId: null,
    valores: { ...o.negocio, cliente: c.nombre, nombre: primerNombre(c.nombre), ...valores }, detalle,
  })
  const proponer = (m: Mensaje) => {
    if (ya.has(`${m.tipo}|${m.refId}|${m.periodo}`) || recienteA.has(m.refId)) return
    const antes = porClienta.get(m.refId)
    if (!antes || TIPOS_FIDELIDAD.indexOf(m.tipo) < TIPOS_FIDELIDAD.indexOf(antes.tipo)) porClienta.set(m.refId, m)
  }

  // "Mandar aviso a estas N": ese aviso a cada una (sin esperar a que le toque), con su consentimiento
  // y el máximo por clienta.
  if (o.tipo && o.soloClientas) {
    const t = o.tipo
    for (const [id, c] of clientas) {
      if (recienteA.has(id)) continue
      const m = metricas.get(id)
      const servicio = (ultimoServ.get(id) ?? 'turno').toLowerCase()
      const dias = m?.ultima ? diasEntre(m.ultima, hoy) : 0
      const tarjeta = programas.filter(p => p.tipo === 'sellos').map(p => ({ p, tj: tarjetas.find(x => x.cliente_id === id && x.programa_id === p.id) })).sort((a, b) => (b.tj?.saldo ?? 0) - (a.tj?.saldo ?? 0))[0]
      const cumple = programas.find(p => p.tipo === 'cumple')
      const niveles = programas.find(p => p.tipo === 'niveles')
      const valores: Valores = { servicio, tiempo: tiempoDesde(dias) }
      if (tarjeta) { const corto = (tarjeta.p.servicioNombre ?? 'servicio').toLowerCase(); const faltan = tarjeta.p.tipo === 'sellos' ? Math.max(1, tarjeta.p.config.sellos - (tarjeta.tj?.saldo ?? 0)) : 1; Object.assign(valores, { faltan: `${faltan} ${corto}${faltan === 1 ? '' : 's'}`, premio: premioEnAviso(tarjeta.p) }) }
      if (t === 'fid_cumple' && cumple) valores.premio = premioEnAviso(cumple)
      if (t === 'fid_nivel' && niveles?.tipo === 'niveles' && m) { const n = [...niveles.config.niveles].sort((a, b) => a.visitas - b.visitas).filter(x => m.visitas12m >= x.visitas).pop(); if (n) Object.assign(valores, { nivel: n.nombre, premio: `${n.pct} % en ${niveles.config.aplica === 'servicios' ? 'los servicios' : 'todo'}` }) }
      porClienta.set(id, base(c, t, `manual:${hoy}`, valores, m ? `${m.visitas} visitas · última hace ${dias} días` : 'Sin visitas'))
    }
    return { mensajes: [...porClienta.values()], sinPermiso, recientes }
  }

  for (const [id, c] of clientas) {
    const m = metricas.get(id)
    const servicio = (ultimoServ.get(id) ?? 'turno').toLowerCase()
    for (const t of activos) {
      if (t === 'fid_ritmo' && m?.proxima && m.proxima <= hoy && m.estado !== 'perdida' && m.estado !== 'riesgo' && !conTurno.has(id)) {
        const dias = diasEntre(m.ultima!, hoy)
        proponer(base(c, t, m.proxima, { servicio, tiempo: tiempoDesde(dias) }, `Le toca volver: viene cada ${Math.round(m.ritmo ?? 0)} días y pasaron ${dias}`))
      }
      if (t === 'fid_extranamos' && m?.estado === 'riesgo' && !conTurno.has(id)) {
        const dias = diasEntre(m.ultima!, hoy)
        proponer(base(c, t, `riesgo:${m.ultima}`, { servicio, tiempo: tiempoDesde(dias) }, `En riesgo: no viene hace ${dias} días (suele venir cada ${Math.round(m.ritmo ?? 0)})`))
      }
      if (t === 'fid_falta_uno' || t === 'fid_premio') {
        for (const p of programas) {
          if (p.tipo !== 'sellos' || !p.avisar) continue
          const tj = tarjetas.find(x => x.cliente_id === id && x.programa_id === p.id)
          if (!tj?.ultimo) continue
          const dia = fechaLocal(new Date(tj.ultimo))
          const hace = diasEntre(dia, hoy)
          if (hace > DIAS_RECIENTE) continue
          const corto = (p.servicioNombre ?? 'servicio').toLowerCase()
          if (t === 'fid_falta_uno' && tj.saldo === p.config.sellos - 1 && hace >= 1) proponer(base(c, t, `${p.id}:${dia}`, { servicio: corto, faltan: `1 ${corto}`, premio: premioEnAviso(p) }, `Le falta 1 para «${p.nombre}»`))
          if (t === 'fid_premio' && tj.saldo >= p.config.sellos) proponer(base(c, t, `${p.id}:${dia}`, { servicio: corto, premio: premioEnAviso(p) }, `Completó «${p.nombre}»`))
        }
      }
      if (t === 'fid_cumple' && c.nacimiento && c.nacimiento.slice(5, 10) === hoy.slice(5, 10)) {
        const p = programas.find(x => x.tipo === 'cumple' && enPeriodoCumple(c.nacimiento, x.config.vale, hoy))
        if (p) proponer(base(c, t, hoy.slice(0, 4), { premio: premioEnAviso(p) }, `Cumple años hoy · ${p.nombre}`))
      }
      if (t === 'fid_nivel') {
        const s = subidas.filter(x => x.cliente_id === id).sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0]
        const p = s && programas.find(x => x.id === s.programa_id)
        if (s && p && p.tipo === 'niveles') {
          const nombre = (s.motivo ?? '').replace(/^Subió a /, '')
          const n = p.config.niveles.find(x => x.nombre === nombre)
          proponer(base(c, t, s.venta_linea_uid ?? s.fecha, { nivel: nombre, premio: n ? `${n.pct} % en ${p.config.aplica === 'servicios' ? 'los servicios' : 'todo'}` : '' }, `Subió a ${nombre}`))
        }
      }
    }
  }
  return { mensajes: [...porClienta.values()], sinPermiso, recientes }
}
