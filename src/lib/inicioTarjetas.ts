import { getDb } from '../db'
import { alcanceEfectivo, esMultilocal, useAlcanceStore, type Alcance } from './alcance'
import { localVisto, sqlTurnosDelLocal } from './agenda/localTurnos'
import { cargarTurnos, local, ocupa } from './agenda/turnos'
import { leerInfoCajas, type InfoCajas } from './miCaja'
import { formatearPesos } from './dinero'
import type { ListaDispositivos } from './dispositivos'

// Las tarjetas del Inicio nuevo (45, Inicio.dc.html): Mis cajas y locales (multi-local), Próximos
// turnos (o Próximas entregas de OT). Tareas de hoy está en lib/tareas y Actualizaciones en
// lib/actualizador.

const hora = (iso: string) => { const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const primerNombre = (s: string | null | undefined) => (s ?? '').trim().split(' ')[0] || null
const pesos = (n: number) => formatearPesos(n, { sinCentavosSiCero: true })

// ── Mis cajas y locales ─────────────────────────────────────────────────────

export type EstadoCaja = 'abierta' | 'cerrada' | 'sin_abrir' | 'sin_conexion'

export interface FilaCaja {
  equipo: string
  nombre: string
  estado: EstadoCaja
  /** "Abierta · Lucía · desde las 9:02", "Cerrada a las 14:10 · Diferencia −$ 2.300"… */
  detalle: string
  /** Cerró con diferencia (la fila va en rojo). */
  conDiferencia: boolean
  ventas: number
  total: number
}

export interface MisCajas { filas: FilaCaja[]; total: { dispositivos: number; ventas: number; total: number } }

/** Las cajas del alcance, en el orden de los locales y por número de caja. */
function cajasDelAlcance(info: InfoCajas, a: Alcance) {
  const cajas = info.cajas.filter(c => a.tipo === 'todos' || (a.tipo === 'local' ? c.localId === a.localId : c.equipo === a.dispositivoUid))
  const orden = (id: string | null) => { const i = info.locales.findIndex(l => l.id === id); return i < 0 ? 99 : i }
  return cajas.sort((x, y) => orden(x.localId) - orden(y.localId) || (x.nroCaja ?? 99) - (y.nroCaja ?? 99))
}

/**
 * Una fila por caja del alcance de Inicio: abierta, cerrada (con la diferencia) o sin conexión, quién
 * la usa y desde cuándo, y lo vendido hoy. La apertura, el cierre y las ventas salen de la base (las
 * trae la sincronización); quién la usa y si está en línea, de la presencia (`leerLista`, solo con
 * multi-local: con 1 PC devuelve null sin pedir nada).
 */
export async function misCajasHoy(leerLista: () => Promise<ListaDispositivos | null>): Promise<MisCajas | null> {
  if (!useAlcanceStore.getState().info) await useAlcanceStore.getState().cargar()
  const s = useAlcanceStore.getState()
  const info = s.info ?? await leerInfoCajas()
  if (!esMultilocal(info)) return null
  const lista = await leerLista().catch(() => null)
  const cajas = cajasDelAlcance(info, alcanceEfectivo('inicio', s))
  const db = await getDb()
  const dia = new Date().toISOString().slice(0, 10) // el día de la caja
  const d0 = new Date(); const desde = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()).toISOString()
  const [ap, ci, ve] = await Promise.all([
    db.select<{ d: string; nombre: string | null; en: string }[]>(`SELECT dispositivo_uid AS d, empleado_nombre AS nombre, abierta_en AS en FROM aperturas_caja WHERE fecha = ? ORDER BY id`, [dia]),
    db.select<{ d: string; en: string; dif: number }[]>(
      `SELECT dispositivo_uid AS d, creado_en AS en, COALESCE(diferencia_efectivo, 0) + COALESCE(diferencia_transferencia, 0) + COALESCE(diferencia_tarjeta, 0) + COALESCE(diferencia_mp, 0) AS dif
         FROM cierres_caja WHERE fecha = ? ORDER BY id`, [dia]),
    db.select<{ d: string; n: number; t: number | null }[]>(`SELECT dispositivo_uid AS d, COUNT(*) AS n, SUM(total_final) AS t FROM ventas_pos WHERE fecha >= ? GROUP BY dispositivo_uid`, [desde]),
  ])
  const porLocal = (id: string | null) => info.cajas.filter(c => c.localId === id).length
  const filas: FilaCaja[] = cajas.map(c => {
    const local = info.locales.find(l => l.id === c.localId)?.nombre ?? 'Local'
    const nombre = porLocal(c.localId) === 1 ? local : `${c.nroCaja ? `Caja ${c.nroCaja}` : c.nombre ?? 'Caja'} · ${local}`
    const apertura = ap.filter(x => x.d === c.equipo).pop()
    const cierre = ci.filter(x => x.d === c.equipo).pop()
    const pres = lista?.dispositivos.find(x => x.id_equipo === c.equipo)
    const v = ve.find(x => x.d === c.equipo)
    const quien = primerNombre(pres?.usuario_actual) ?? primerNombre(apertura?.nombre)
    let estado: EstadoCaja, detalle: string
    if (cierre) {
      estado = 'cerrada'
      detalle = `Cerrada a las ${hora(cierre.en)} · ${cierre.dif ? `Diferencia ${pesos(cierre.dif).replace('-', '−')}` : 'Sin diferencia'}`
    } else if (pres && !pres.en_linea) {
      estado = 'sin_conexion'
      detalle = `Sin conexión${pres.ultimo_contacto ? ` · visto a las ${hora(pres.ultimo_contacto)}` : ''}`
    } else if (apertura) {
      estado = 'abierta'
      detalle = ['Abierta', quien, `desde las ${hora(apertura.en)}`].filter(Boolean).join(' · ')
    } else {
      estado = 'sin_abrir'
      detalle = ['Sin abrir', quien].filter(Boolean).join(' · ')
    }
    return { equipo: c.equipo, nombre, estado, detalle, conDiferencia: !!cierre?.dif, ventas: v?.n ?? 0, total: v?.t ?? 0 }
  })
  return { filas, total: { dispositivos: filas.length, ventas: filas.reduce((a, f) => a + f.ventas, 0), total: filas.reduce((a, f) => a + f.total, 0) } }
}

// ── Próximos turnos / Próximas entregas ─────────────────────────────────────

export interface FilaProxima { id: number; hora: string; titulo: string; detalle: string; chip: string; confirmado: boolean }

/** Los próximos turnos de hoy (los que siguen por atender), del local que se mira en el Inicio. */
export async function proximosTurnos(max = 4, ahora = new Date()): Promise<FilaProxima[]> {
  const hoy = local(ahora).slice(0, 10)
  const ya = local(ahora)
  const ts = (await cargarTurnos(hoy, hoy, await localVisto('inicio')))
    .filter(t => ocupa(t) && ['reservado', 'confirmado'].includes(t.estado) && t.inicio >= ya)
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
    .slice(0, max)
  return ts.map(t => {
    const pro = primerNombre(t.empleadoNombre)
    return {
      id: t.id, hora: t.inicio.slice(11, 16), titulo: t.servicios.map(s => s.nombre).join(' + ') || t.titulo,
      detalle: [t.clienteNombre ?? 'Sin cliente', pro ? `con ${pro}` : null].filter(Boolean).join(' · '),
      confirmado: t.estado === 'confirmado', chip: t.estado === 'confirmado' ? 'Confirmado' : 'Sin confirmar',
    }
  })
}

const ESTADO_OT: Record<string, string> = { recepcion: 'Recibida', en_proceso: 'En curso', finalizado: 'Lista' }

/** Sin Agenda: las próximas entregas de OT (de hoy en adelante, sin entregar). */
export async function proximasEntregas(max = 4, ahora = new Date()): Promise<FilaProxima[]> {
  const db = await getDb()
  const hoy = local(ahora).slice(0, 10)
  const filas = await db.select<{ id: number; numero: number; fecha_entrega: string; producto_nombre: string | null; cliente: string | null; estado: string }[]>(
    `SELECT o.id, o.numero, o.fecha_entrega, o.producto_nombre, c.nombre AS cliente, o.estado FROM ordenes_trabajo o LEFT JOIN clientes c ON c.id = o.cliente_id
      WHERE o.fecha_entrega IS NOT NULL AND substr(o.fecha_entrega, 1, 10) >= ? AND o.estado IN ('recepcion', 'en_proceso', 'finalizado')
        AND ${sqlTurnosDelLocal(await localVisto('inicio'), 'o')}
      ORDER BY substr(o.fecha_entrega, 1, 10), o.numero LIMIT ?`, [hoy, max])
  return filas.map(f => {
    const dia = f.fecha_entrega.slice(0, 10)
    const [, m, d] = dia.split('-')
    return {
      id: f.id, hora: dia === hoy ? 'Hoy' : `${Number(d)}/${Number(m)}`, titulo: f.producto_nombre || `OT #${f.numero}`,
      detalle: [`#${f.numero}`, f.cliente].filter(Boolean).join(' · '),
      confirmado: f.estado === 'finalizado', chip: ESTADO_OT[f.estado] ?? f.estado,
    }
  })
}
