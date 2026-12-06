import { create } from 'zustand'
import { getDb } from '../../db'
import { leerInfoCajas } from '../miCaja'
import { esMultilocal } from '../alcance'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { ESTA_PC } from '../../sync/esquema'
import { estaActivo, leerConfigAvisos, valoresDelNegocio, type TipoAviso } from './plantillas'
import { SQL_SALDOS, filas, type FilaCita, type FilaGarantia, type FilaOT, type FilaPresupuesto, type FilaSaldo, type Mensaje } from './mensajes'
import { alRegistrar } from './registro'
import { filasTurnos, mensajeLugarLibreHueco, type FilaTurnoNuevo } from './mensajes'
import { listarProfesionales } from '../agenda/profesionales'
import { listarServicios } from '../agenda/servicios'
import { planDe, entraEnFranja, local } from '../agenda/turnos'
import { primerosHuecos, puedenHacer } from '../agenda/huecos'
import { avisosFidelidad } from '../fidelidad/avisos'
import { filtroModulo } from '../compartir'

// Bandeja "Para avisar hoy" (39): lo que conviene avisar hoy, calculado de los datos (no se guarda
// como pendiente). Un aviso sale de la lista cuando queda en avisos_whatsapp (enviado, "Ya lo
// avisé" o "No avisar"), en esta PC o en otra (llega con la sincronización).
//  - OT lista: finalizada en los últimos 30 días y sin avisar.
//  - Presupuesto por vencer: enviado, sin respuesta y vence dentro de 2 días.
//  - Turno: cita de mañana con un cliente (si la cambian de día, se vuelve a recordar).
//  - Saldo: debe desde hace más de N días; después de avisar, no vuelve hasta que pasen otros N.
//  - Garantía (apagado de fábrica): vence dentro de 15 días.
//  39c, agenda de turnos:
//  - Turno nuevo: dado en los últimos 3 días, para pasado mañana o después, sin la confirmación.
//  - Cumpleaños (apagado de fábrica): el día, una vez por año.
//  - Hace tiempo que no venís: pasó 1,5 veces lo que suele tardar, sin turno; 1 aviso cada 60 días.
//  - Lugar libre: a la lista de espera, si hoy o mañana hay un hueco que le sirve (uno por hueco).
//  - Paquete por vencer: vence dentro de 15 días y le quedan sesiones.
// Nunca aparece un cliente con "Acepta avisos por WhatsApp" desmarcado.
// Multi-local: cada local ve los de sus OT, presupuestos y citas (las de antes, sin local, todos);
// los saldos, el local donde se generó la deuda, y el dueño todos.

const DIA = 86400000
const DIAS_OT_LISTA = 30
const DIAS_PRESUPUESTO = 2
const DIAS_GARANTIA = 15

/** El cliente acepta avisos: lo marcado en su ficha o, sin marcar, si tiene teléfono. */
const ACEPTA = `COALESCE(c.acepta_avisos, CASE WHEN TRIM(COALESCE(c.telefono, '')) <> '' THEN 1 ELSE 0 END) = 1`

const diaLocal = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`

const ORDEN: TipoAviso[] = ['lugar_libre', 'turno', 'turno_nuevo', 'ot_lista', 'presupuesto_vence', 'paquete_vence', 'saldo', 'fid_premio', 'fid_falta_uno', 'fid_cumple', 'fid_nivel', 'fid_ritmo', 'fid_extranamos', 'cumpleanos', 'te_extranamos', 'garantia']
const DIAS_TURNO_NUEVO = 3
const DIAS_PAQUETE = 15
const DIAS_ENTRE_EXTRANAMOS = 60

export async function calcularPendientes(ahora = new Date()): Promise<Mensaje[]> {
  const db = await getDb()
  const cfg = await leerConfigAvisos()
  const negocio = await valoresDelNegocio()
  const info = await leerInfoCajas()
  const multi = esMultilocal(info)
  const miLocal = info.localId && info.localId !== ESTA_PC ? info.localId : null
  const dueno = useAuthGlobalStore.getState().usuario?.esAdminGeneral ?? false
  /** Filas de la licencia con el local donde se cargaron (alias.local_origen). */
  const deMiLocal = (alias: string) => (multi && miLocal ? `(${alias}.local_origen IS NULL OR ${alias}.local_origen = ${lit(miLocal)})` : '1')

  // Lo que ya se mandó o se descartó: tipo|ref|periodo, y el último aviso de saldo de cada cliente.
  const hechos = await db.select<{ tipo: string; ref_id: number | null; periodo: string; fecha: string }[]>(
    `SELECT tipo, ref_id, periodo, fecha FROM avisos_whatsapp WHERE tipo IN ('ot_lista', 'presupuesto_vence', 'turno', 'saldo', 'garantia', 'turno_nuevo', 'cumpleanos', 'te_extranamos', 'lugar_libre', 'paquete_vence')`)
  const ya = new Set(hechos.map(h => `${h.tipo}|${h.ref_id}|${h.periodo}`))
  const ultimoSaldo = new Map<number, number>()
  for (const h of hechos) if (h.tipo === 'saldo' && h.ref_id != null) ultimoSaldo.set(h.ref_id, Math.max(ultimoSaldo.get(h.ref_id) ?? 0, Date.parse(h.fecha)))
  const ultimoExtranamos = new Map<number, number>()
  for (const h of hechos) if (h.tipo === 'te_extranamos' && h.ref_id != null) ultimoExtranamos.set(h.ref_id, Math.max(ultimoExtranamos.get(h.ref_id) ?? 0, Date.parse(h.fecha)))
  const libre = (m: Mensaje) => !ya.has(`${m.tipo}|${m.refId}|${m.periodo}`)

  const res: Mensaje[] = []
  const activo = (t: TipoAviso) => estaActivo(cfg, t)

  if (activo('ot_lista')) {
    const desde = new Date(ahora.getTime() - DIAS_OT_LISTA * DIA).toISOString()
    const f = await db.select<FilaOT[]>(
      `${filas.SQL_OT} WHERE o.estado = 'finalizado' AND o.actualizado_en >= ? AND ${ACEPTA} AND ${deMiLocal('o')} ORDER BY o.actualizado_en`, [desde])
    res.push(...f.map(x => filas.ot(x, 'ot_lista', negocio)).filter(libre))
  }

  if (activo('presupuesto_vence')) {
    const hasta = new Date(ahora.getTime() + DIAS_PRESUPUESTO * DIA).toISOString()
    const f = await db.select<FilaPresupuesto[]>(
      `${filas.SQL_PRESUPUESTO} WHERE p.estado = 'enviado' AND p.fecha_vigencia IS NOT NULL AND p.fecha_vigencia > ? AND p.fecha_vigencia <= ?
         AND ${ACEPTA} AND ${deMiLocal('p')} ORDER BY p.fecha_vigencia`, [ahora.toISOString(), hasta])
    res.push(...f.map(x => filas.presupuesto(x, 'presupuesto_vence', negocio)).filter(libre))
  }

  if (activo('turno')) {
    const manana = new Date(diaLocal(ahora).getTime() + DIA)
    const pasado = new Date(diaLocal(ahora).getTime() + 2 * DIA)
    const f = await db.select<FilaCita[]>(
      `${filas.SQL_CITA} WHERE ci.fecha_inicio >= ? AND ci.fecha_inicio < ? AND ${ACEPTA} AND ${deMiLocal('ci')} ORDER BY ci.fecha_inicio`,
      [manana.toISOString(), pasado.toISOString()])
    res.push(...f.map(x => filas.cita(x, negocio)).filter(libre))
  }

  if (activo('saldo')) {
    const n = cfg.diasSaldo
    const limite = new Date(ahora.getTime() - n * DIA)
    // De qué local es cada deuda: la venta, la OT o el presupuesto que la generó (manual: de todos).
    const localDeuda = `CASE p.origen
        WHEN 'venta' THEN (SELECT NULLIF(v.local_id, ${lit(ESTA_PC)}) FROM ventas_pos v WHERE v.id = p.origen_id)
        WHEN 'ot' THEN (SELECT o.local_origen FROM ordenes_trabajo o WHERE o.id = p.origen_id)
        WHEN 'presupuesto' THEN (SELECT pr.local_origen FROM presupuestos pr WHERE pr.id = p.origen_id) END`
    const verLocal = multi && miLocal && !dueno
      ? `AND SUM(CASE WHEN (${localDeuda}) IS NULL OR (${localDeuda}) = ${lit(miLocal)} THEN 1 ELSE 0 END) > 0` : ''
    const f = await db.select<FilaSaldo[]>(
      `${SQL_SALDOS} AND ${ACEPTA} GROUP BY p.cliente_id HAVING saldo > 0 AND MIN(p.creado_en) < ? ${verLocal} ORDER BY desde`, [limite.toISOString()])
    for (const x of f) {
      const ultimo = ultimoSaldo.get(x.cliente_id)
      if (ultimo && ultimo > limite.getTime()) continue // ya se le avisó en los últimos N días
      res.push(filas.saldo(x, negocio))
    }
  }

  if (activo('garantia')) {
    const hoy = diaLocal(ahora)
    const desde = hoy.toISOString().slice(0, 10)
    const hasta = new Date(hoy.getTime() + DIAS_GARANTIA * DIA).toISOString().slice(0, 10)
    const f = await db.select<FilaGarantia[]>(
      `${filas.SQL_GARANTIA} WHERE COALESCE(g.activa, 1) = 1 AND substr(g.fecha_vence, 1, 10) >= ? AND substr(g.fecha_vence, 1, 10) <= ?
         AND ${ACEPTA} AND ${multi && miLocal ? `(o.local_origen IS NULL OR o.local_origen = ${lit(miLocal)})` : '1'} ORDER BY g.fecha_vence`, [desde, hasta])
    res.push(...f.map(x => filas.garantia(x, negocio)).filter(libre))
  }

  // ── 39c: agenda de turnos ──
  const ahoraLocal = local(ahora)
  if (activo('turno_nuevo')) {
    const desde = new Date(ahora.getTime() - DIAS_TURNO_NUEVO * DIA).toISOString()
    const pasado = local(new Date(diaLocal(ahora).getTime() + 2 * DIA)).slice(0, 10)
    const f = await db.select<FilaTurnoNuevo[]>(
      `${filasTurnos.SQL_TURNO_NUEVO} WHERE ci.creado_en >= ? AND substr(ci.fecha_inicio, 1, 10) >= ? AND COALESCE(ci.estado, 'reservado') IN ('reservado', 'confirmado')
         AND EXISTS (SELECT 1 FROM cita_servicios cs WHERE cs.cita_id = ci.id) AND ${ACEPTA} AND ${deMiLocal('ci')} ORDER BY ci.fecha_inicio`, [desde, pasado])
    res.push(...f.map(x => filasTurnos.turnoNuevo(x, negocio)).filter(libre))
  }
  if (activo('cumpleanos')) {
    const md = ahoraLocal.slice(5, 10)
    const f = await db.select<{ id: number; nombre: string; telefono: string | null }[]>(
      `SELECT c.id, c.nombre, c.telefono FROM clientes c WHERE substr(c.fecha_nacimiento, 6, 5) = ? AND ${ACEPTA} AND ${await filtroModulo('clientes', 'c')}`, [md])
    res.push(...f.map(x => filasTurnos.cumple(x, negocio, ahora, cfg.cuponCumplePct > 0)).filter(libre))
  }
  if (activo('te_extranamos')) {
    const vino = await db.select<{ cliente_id: number; nombre: string; telefono: string | null; fecha_inicio: string; titulo: string; profesional: string | null }[]>(
      `SELECT ci.cliente_id, c.nombre, c.telefono, ci.fecha_inicio, ci.titulo, e.nombre AS profesional FROM citas ci JOIN clientes c ON c.id = ci.cliente_id
         LEFT JOIN empleados e ON e.id = ci.empleado_id
        WHERE ci.fecha_inicio <= ? AND COALESCE(ci.estado, 'reservado') NOT IN ('cancelado', 'no_vino') AND ${ACEPTA} ORDER BY ci.fecha_inicio`, [ahoraLocal])
    const futuros = new Set((await db.select<{ cliente_id: number }[]>(
      `SELECT DISTINCT cliente_id FROM citas WHERE cliente_id IS NOT NULL AND fecha_inicio > ? AND COALESCE(estado, 'reservado') NOT IN ('cancelado', 'no_vino')`, [ahoraLocal])).map(x => x.cliente_id))
    const porCliente = new Map<number, typeof vino>()
    for (const v of vino) porCliente.set(v.cliente_id, [...(porCliente.get(v.cliente_id) ?? []), v])
    for (const [cid, ts] of porCliente) {
      const dias = [...new Set(ts.map(t => t.fecha_inicio.slice(0, 10)))].sort()
      if (dias.length < 2 || futuros.has(cid)) continue
      const cada = (Date.parse(`${dias[dias.length - 1]}T12:00:00`) - Date.parse(`${dias[0]}T12:00:00`)) / DIA / (dias.length - 1)
      const ultima = ts[ts.length - 1]
      const sin = (ahora.getTime() - new Date(ultima.fecha_inicio).getTime()) / DIA
      if (cada < 1 || sin <= 1.5 * cada) continue
      const u = ultimoExtranamos.get(cid)
      if (u && ahora.getTime() - u < DIAS_ENTRE_EXTRANAMOS * DIA) continue
      res.push(filasTurnos.teExtranamos({ id: cid, nombre: ultima.nombre, telefono: ultima.telefono, ultima: ultima.fecha_inicio, cada: Math.round(cada), servicio: ultima.titulo, profesional: ultima.profesional }, negocio, ahora))
    }
  }
  if (activo('lugar_libre')) {
    const espera = await db.select<{ id: number; cliente_id: number | null; nombre: string; telefono: string | null; servicio_id: number | null; empleado_id: number | null;
      desde_fecha: string | null; hasta_fecha: string | null; franja_desde: string | null; franja_hasta: string | null; acepta: number }[]>(
      `SELECT l.*, CASE WHEN l.cliente_id IS NULL THEN CASE WHEN TRIM(COALESCE(l.telefono, '')) <> '' THEN 1 ELSE 0 END
              ELSE (SELECT COALESCE(c.acepta_avisos, CASE WHEN TRIM(COALESCE(c.telefono, '')) <> '' THEN 1 ELSE 0 END) FROM clientes c WHERE c.id = l.cliente_id) END AS acepta
         FROM lista_espera l WHERE l.estado = 'esperando' AND l.servicio_id IS NOT NULL AND ${deMiLocal('l')}`)
    if (espera.some(e => e.acepta === 1)) {
      const [pros, servicios] = await Promise.all([listarProfesionales(), listarServicios()])
      for (const e of espera.filter(x => x.acepta === 1)) {
        const s = servicios.find(x => x.id === e.servicio_id && x.activo)
        if (!s) continue
        const quienes = puedenHacer(pros, [s.id]).filter(p => !e.empleado_id || p.id === e.empleado_id)
        const huecos = await primerosHuecos({ plan: planDe([s]), pros: quienes, desde: ahora, cantidad: 6, dias: 2 })
        const h = huecos.find(x => entraEnFranja({ desdeFecha: e.desde_fecha, hastaFecha: e.hasta_fecha, franjaDesde: e.franja_desde, franjaHasta: e.franja_hasta } as never, x.inicio.slice(0, 10), new Date(x.inicio).getHours() * 60 + new Date(x.inicio).getMinutes()))
        if (!h) continue
        const tel = e.cliente_id ? (await db.select<{ telefono: string | null }[]>('SELECT telefono FROM clientes WHERE id = ?', [e.cliente_id]))[0]?.telefono ?? e.telefono : e.telefono
        const m = mensajeLugarLibreHueco({ id: e.id, clienteId: e.cliente_id ?? 0, nombre: e.nombre, telefono: tel }, { inicio: h.inicio, servicio: s.nombre, profesional: pros.find(p => p.id === h.empleadoId)?.nombre ?? null }, negocio)
        if (!e.cliente_id) m.clienteId = null
        if (libre(m)) res.push(m)
      }
    }
  }
  if (activo('paquete_vence')) {
    const hoy = local(ahora).slice(0, 10)
    const hasta = local(new Date(diaLocal(ahora).getTime() + DIAS_PAQUETE * DIA)).slice(0, 10)
    const f = await db.select<{ id: number; cliente_id: number; nombre: string; telefono: string | null; paquete: string; quedan: number; vence_en: string }[]>(
      `SELECT pc.id, pc.cliente_id, c.nombre, c.telefono, pc.nombre AS paquete, pc.vence_en,
              pc.sesiones - (SELECT COUNT(*) FROM paquetes_sesiones s WHERE s.paquete_cliente_id = pc.id) AS quedan
         FROM paquetes_cliente pc JOIN clientes c ON c.id = pc.cliente_id
        WHERE pc.estado = 'activo' AND pc.vence_en IS NOT NULL AND pc.vence_en >= ? AND pc.vence_en <= ? AND ${ACEPTA} AND ${deMiLocal('pc')} ORDER BY pc.vence_en`, [hoy, hasta])
    res.push(...f.filter(x => x.quedan > 0).map(x => filasTurnos.paqueteVence(x, negocio)).filter(libre))
  }

  // 42c: avisos de fidelidad (con su propio máximo por clienta). Con uno de fidelidad, la misma
  // clienta no recibe además el saludo de cumpleaños ni "Hace tiempo que no venís".
  try {
    const fid = (await avisosFidelidad({ ahora, cfg, negocio })).mensajes
    const conFid = new Set(fid.map(m => m.clienteId))
    const conCumple = new Set(fid.filter(m => m.tipo === 'fid_cumple').map(m => m.clienteId))
    for (let i = res.length - 1; i >= 0; i--) {
      const m = res[i]
      if ((m.tipo === 'te_extranamos' && conFid.has(m.clienteId)) || (m.tipo === 'cumpleanos' && conCumple.has(m.clienteId))) res.splice(i, 1)
    }
    res.push(...fid)
  } catch (e) { console.error('avisos de fidelidad', e) }

  return res.sort((a, b) => ORDEN.indexOf(a.tipo) - ORDEN.indexOf(b.tipo))
}

// ── Estado de la bandeja (Inicio) ───────────────────────────────────────────

const HORA = 60 * 60 * 1000

interface EstadoBandeja {
  pendientes: Mensaje[]
  calculando: boolean
  calculadoEn: number | null
  /** Al abrir Inicio, al abrir la bandeja y una vez por hora. */
  calcular: () => Promise<void>
}

let reloj: ReturnType<typeof setInterval> | null = null

export const useBandejaStore = create<EstadoBandeja>((set, get) => ({
  pendientes: [],
  calculando: false,
  calculadoEn: null,
  calcular: async () => {
    if (get().calculando) return
    set({ calculando: true })
    try {
      set({ pendientes: await calcularPendientes(), calculadoEn: Date.now() })
    } catch (e) {
      console.error('avisos: bandeja', e)
    } finally {
      set({ calculando: false })
    }
    if (!reloj) reloj = setInterval(() => { void get().calcular() }, HORA)
  },
}))

// Lo que se registra (en cualquier pantalla) sale de la bandeja enseguida.
alRegistrar(() => { if (useBandejaStore.getState().calculadoEn !== null) void useBandejaStore.getState().calcular() })

/** Clave estable de un aviso (para la lista). */
export const claveAviso = (m: Pick<Mensaje, 'tipo' | 'refId' | 'periodo'>) => `${m.tipo}|${m.refId}|${m.periodo}`
