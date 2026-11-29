import { create } from 'zustand'
import { getDb } from '../../db'
import { leerInfoCajas } from '../miCaja'
import { esMultilocal } from '../alcance'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { ESTA_PC } from '../../sync/esquema'
import { estaActivo, leerConfigAvisos, valoresDelNegocio, type TipoAviso } from './plantillas'
import { SQL_SALDOS, filas, type FilaCita, type FilaGarantia, type FilaOT, type FilaPresupuesto, type FilaSaldo, type Mensaje } from './mensajes'
import { alRegistrar } from './registro'

// Bandeja "Para avisar hoy" (39): lo que conviene avisar hoy, calculado de los datos (no se guarda
// como pendiente). Un aviso sale de la lista cuando queda en avisos_whatsapp (enviado, "Ya lo
// avisé" o "No avisar"), en esta PC o en otra (llega con la sincronización).
//  - OT lista: finalizada en los últimos 30 días y sin avisar.
//  - Presupuesto por vencer: enviado, sin respuesta y vence dentro de 2 días.
//  - Turno: cita de mañana con un cliente (si la cambian de día, se vuelve a recordar).
//  - Saldo: debe desde hace más de N días; después de avisar, no vuelve hasta que pasen otros N.
//  - Garantía (apagado de fábrica): vence dentro de 15 días.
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

const ORDEN: TipoAviso[] = ['turno', 'ot_lista', 'presupuesto_vence', 'saldo', 'garantia']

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
    `SELECT tipo, ref_id, periodo, fecha FROM avisos_whatsapp WHERE tipo IN ('ot_lista', 'presupuesto_vence', 'turno', 'saldo', 'garantia')`)
  const ya = new Set(hechos.map(h => `${h.tipo}|${h.ref_id}|${h.periodo}`))
  const ultimoSaldo = new Map<number, number>()
  for (const h of hechos) if (h.tipo === 'saldo' && h.ref_id != null) ultimoSaldo.set(h.ref_id, Math.max(ultimoSaldo.get(h.ref_id) ?? 0, Date.parse(h.fecha)))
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
