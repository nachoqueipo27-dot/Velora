import { hayProfesionales } from '../../lib/agenda/profesionales'
import { resumenTurnosHoy } from '../../lib/agenda/turnos'
import { procesarVencimientos } from '../../lib/agenda/paquetes'
import { senasPendientes } from '../../lib/agenda/senas'
import { conCaja } from '../../lib/numeracion'
import { contarParaPedir } from '../../lib/quePedir'
import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { getDb } from '../../db'
import { useDashboardStore } from '../../store/dashboardStore'
import { useNavigationStore, type ModuleId } from '../../store/navigationStore'
import { useOTStore } from '../../store/otStore'
import { useCajaStore } from '../../store/cajaStore'
import { usePermiso } from '../../lib/permisos'
import { resumenDeudas } from '../../lib/finanzas/resumen'
import { alertasReposicion, leerRedondeo } from '../../lib/finanzas/avisos'
import type { OrdenTrabajo } from '../../types/ordenesTrabajo'
import { CardMetrica } from './components/CardMetrica'
import { KanbanResumen } from './components/KanbanResumen'
import { BarraProgreso, type TonoBarra } from './components/BarraProgreso'
import { Vencimientos } from './Vencimientos'
import { CheckCircle2, ChevronRight } from 'lucide-react'
import { traspasosEnCamino, type Traspaso } from '../../lib/traspasos'
import { MercaderiaEnCamino } from '../inventario/TodosLosLocales'
import { comparacionesDelDia, pendientesDelDia, ventasPorHora, nombreDelDia, type ComparacionesDelDia, type VentasPorHora } from '../../lib/inicio'
import { useIngresoStore } from '../../store/ingresoStore'
import { useRecepcionStore } from '../../store/recepcionStore'
import { Comparacion } from './components/Comparacion'
import { GraficoVentasHora } from './components/GraficoVentasHora'
import { formatearPesos } from '../../lib/dinero'
import { useBandejaStore } from '../../lib/whatsapp/bandeja'
import { BandejaAvisos } from './BandejaAvisos'
import { localVisto, sqlTurnosDelLocal } from '../../lib/agenda/localTurnos'

// Inicio (Inicio.dc.html): el resumen del día y "Para hacer hoy", con lo que ya calcula el
// dashboard (y, si el rol los ve, la caja, la agenda y Finanzas). Cada cosa lleva a su pantalla.

const money = formatearPesos
const NIVEL_TONO: Record<'libre' | 'moderado' | 'saturado', TonoBarra> = { libre: 'ok', moderado: 'alerta', saturado: 'error' }
const NIVEL_TEXTO = { libre: 'Libre', moderado: 'Moderado', saturado: 'Saturado' }
const panel = 'rounded-panel border border-borde bg-superficie px-5 py-[18px]'
const titulo = 'm-0 text-[15px] font-semibold'

type Punto = 'acento' | 'alerta' | 'error' | 'neutro'
const PUNTO: Record<Punto, string> = { acento: 'bg-acento', alerta: 'bg-alerta', error: 'bg-error', neutro: 'bg-texto-3' }

interface Extras {
  citasHoy: number | null
  proximaCita: string | null
  /** 39b: turnos de hoy (con profesionales) y señas sin pagar. */
  turnosHoy: Awaited<ReturnType<typeof resumenTurnosHoy>> | null
  /** 40: facturas de ARCA en cola o rechazadas, y días para que venza el certificado. */
  arca: { pendientes: number; rechazadas: number; diasCert: number | null } | null
  /** 42: ventas online nuevas, productos para revisar y ventas online para facturar. */
  online: { nuevas: number; revisar: number; facturar: number } | null
  senas: { pendientes: number; vencidas: number } | null
  cobrarVencidas: { cantidad: number; total: number } | null
  pagarVencidas: number | null
  perdieronMargen: number | null
  borradores: number
  ordenesParciales: number
  otsEntregaVencida: number
  ingresoAbierto: boolean
  recepcionAbierta: boolean
  /** Productos que se quedan sin stock antes de que llegue un pedido (Qué pedir, 3.5.0). */
  quePedir: number
  /** Multi-local: productos con stock negativo y mercadería que viene de otro local. */
  stockNegativo: number
  enCamino: Traspaso[]
  comparaciones: ComparacionesDelDia | null
  porHora: VentasPorHora | null
}

const SIN_EXTRAS: Extras = {
  citasHoy: null, proximaCita: null, turnosHoy: null, arca: null, online: null, senas: null, cobrarVencidas: null, pagarVencidas: null, perdieronMargen: null,
  borradores: 0, ordenesParciales: 0, otsEntregaVencida: 0, ingresoAbierto: false, recepcionAbierta: false, quePedir: 0, comparaciones: null, porHora: null,
  stockNegativo: 0, enCamino: [],
}

/** Lo que Inicio suma de otros módulos (solo si el rol los ve; los cálculos ya existen). */
function useExtras(verAgenda: boolean, verFinanzas: boolean, verInventario: boolean, verProveedores: boolean, verOT: boolean): Extras {
  const [e, setE] = useState<Extras>(SIN_EXTRAS)
  useEffect(() => {
    let vivo = true
    void (async () => {
      const nuevo: Extras = { ...SIN_EXTRAS }
      try {
        const [pend, comparaciones, porHora] = await Promise.all([pendientesDelDia(), comparacionesDelDia(), ventasPorHora()])
        nuevo.comparaciones = comparaciones
        nuevo.porHora = porHora
        if (verInventario) {
          nuevo.borradores = pend.borradores
          nuevo.ingresoAbierto = !!(await useIngresoStore.getState().buscarAbierto().catch(() => null))
          nuevo.quePedir = (await contarParaPedir().catch(e => { console.error('inicio: qué pedir', e); return null })) ?? 0
          nuevo.stockNegativo = pend.stockNegativo
          nuevo.enCamino = await traspasosEnCamino().catch(e => { console.error('inicio: en camino', e); return [] })
        }
        if (verOT) nuevo.otsEntregaVencida = pend.otsEntregaVencida
        if (verProveedores) {
          nuevo.ordenesParciales = pend.ordenesParciales
          nuevo.recepcionAbierta = !!(await useRecepcionStore.getState().buscarAbierta().catch(() => null))
        }
        if (verAgenda) {
          const d = new Date()
          const desde = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString()
          const hasta = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59).toISOString()
          const db = await getDb()
          const [r] = await db.select<{ n: number; proxima: string | null }[]>(
            `SELECT COUNT(*) AS n, MIN(CASE WHEN fecha_inicio >= ? THEN fecha_inicio END) AS proxima
             FROM citas WHERE fecha_inicio >= ? AND fecha_inicio <= ? AND ${sqlTurnosDelLocal(await localVisto('inicio'), 'citas')}`, [d.toISOString(), desde, hasta])
          nuevo.citasHoy = r?.n ?? 0
          nuevo.proximaCita = r?.proxima ?? null
          if (await hayProfesionales().catch(() => false)) {
            nuevo.turnosHoy = await resumenTurnosHoy().catch(e => { console.error('inicio: turnos', e); return null })
            nuevo.senas = await senasPendientes().catch(() => null)
          }
        }
        // 40 (ARCA): la cola de esta caja y el certificado (solo si factura con ARCA).
        try {
          const { leerConexion, leerFacturacion, factura } = await import('../../lib/arca/config')
          const [con, fac] = await Promise.all([leerConexion(), leerFacturacion()])
          if (factura(con, fac)) {
            const { colaArca } = await import('../../lib/arca/emitir')
            const { estadoCertificado, diasParaVencer } = await import('../../lib/arca/certificado')
            const c = await colaArca()
            const e = await estadoCertificado().catch(() => null)
            nuevo.arca = { pendientes: c.pendientes.length, rechazadas: c.rechazados.length, diasCert: diasParaVencer(e?.vence ?? con.certVence) }
          }
        } catch (e) { console.error('inicio: arca', e) }
        // 42 (conectores): solo si hay alguno conectado.
        try {
          const db = await getDb()
          const [c] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM conectores WHERE estado IN ('activo', 'vinculando')`)
          if (c?.n) {
            const { ventasNuevas, ventasPorFacturar } = await import('../../lib/conectores/ventas')
            const [r] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM vinculos_online WHERE estado = 'revisar'`)
            nuevo.online = { nuevas: await ventasNuevas(), revisar: r?.n ?? 0, facturar: (await ventasPorFacturar()).length }
          }
        } catch (e) { console.error('inicio: conectores', e) }
        if (verFinanzas) {
          const [deudas, alertas] = await Promise.all([resumenDeudas(), leerRedondeo().then(alertasReposicion)])
          nuevo.cobrarVencidas = { cantidad: deudas.cobrar.vencidas, total: deudas.cobrar.total }
          nuevo.pagarVencidas = deudas.pagar.vencidas
          nuevo.perdieronMargen = alertas.length
        }
      } catch (err) {
        console.error('inicio: datos de otros módulos', err)
      }
      if (vivo) setE(nuevo)
    })()
    return () => { vivo = false }
  }, [verAgenda, verFinanzas, verInventario, verProveedores, verOT])
  return e
}

export const VistaGeneral = () => {
  const { data } = useDashboardStore()
  const { setModule, modulosVisibles, pedir } = useNavigationStore()
  const verCaja = modulosVisibles.includes('caja-diaria')
  const verAgenda = modulosVisibles.includes('agenda')
  const verFinanzas = usePermiso('finanzas') !== 'sin_acceso'
  const puedeInventario = usePermiso('inventario') === 'editar'
  const { resumenHoy, cargarCajaHoy } = useCajaStore()
  const extras = useExtras(verAgenda, verFinanzas, modulosVisibles.includes('inventario'), modulosVisibles.includes('proveedores'), modulosVisibles.includes('ordenes-trabajo'))

  useEffect(() => { if (verCaja) cargarCajaHoy().catch(e => console.error('inicio: caja', e)) }, [verCaja, cargarCajaHoy])

  // Avisos por WhatsApp (39): se calculan al abrir Inicio (y una vez por hora). Los manda cualquiera que vea Inicio.
  const avisos = useBandejaStore(s => s.pendientes.length)
  const calcularAvisos = useBandejaStore(s => s.calcular)
  const [bandeja, setBandeja] = useState(false)
  // 39c: el vencimiento de los paquetes (una vez por día) antes de calcular los avisos.
  useEffect(() => { void procesarVencimientos().catch(e => console.error('paquetes: vencimientos', e)).finally(() => void calcularAvisos()) }, [calcularAvisos])

  if (!data) return <div className="p-2 text-[13px] text-texto-3">Cargando…</div>

  const verOT = (ot: OrdenTrabajo) => { useOTStore.getState().seleccionar(ot); setModule('ordenes-trabajo') }
  const irOTs = () => { useOTStore.getState().seleccionar(null); setModule('ordenes-trabajo') }
  const ticket = data.cobrosHoy > 0 ? Math.round(data.ingresosHoy / data.cobrosHoy) : 0
  const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`

  // "Para hacer hoy": lo pendiente, cada uno con su pantalla.
  const tareas: { clave: string; texto: string; punto: Punto; ir: ModuleId; seccion?: string; accion?: () => void }[] = []
  if (avisos) tareas.push({ clave: 'whatsapp', texto: `${plural(avisos, 'aviso', 'avisos')} para mandar por WhatsApp`, punto: 'acento', ir: 'dashboard', accion: () => setBandeja(true) })
  if (extras.turnosHoy?.cantidad) {
    const p = extras.turnosHoy.proximo
    tareas.push({ clave: 'turnos', texto: `${plural(extras.turnosHoy.cantidad, 'turno')} hoy${p ? ` · Próximo: ${p.hora} · ${p.cliente} · ${p.servicio}${p.profesional ? ` con ${p.profesional}` : ''}` : ''}`, punto: 'acento', ir: 'agenda' })
  }
  if (extras.senas?.pendientes) tareas.push({ clave: 'senas', texto: `${plural(extras.senas.pendientes, 'seña pendiente', 'señas pendientes')}${extras.senas.vencidas ? ` (${extras.senas.vencidas} con el link vencido: se puede liberar el horario)` : ''}`, punto: extras.senas.vencidas ? 'error' : 'alerta', ir: 'agenda' })
  if (extras.arca?.rechazadas) tareas.push({ clave: 'arca-rech', texto: `${plural(extras.arca.rechazadas, 'factura rechazada', 'facturas rechazadas')} por ARCA: corregir y reintentar`, punto: 'error', ir: 'configuracion', seccion: 'facturacion' })
  if (extras.arca?.pendientes) tareas.push({ clave: 'arca-cola', texto: `${plural(extras.arca.pendientes, 'factura', 'facturas')} en cola de ARCA (salen solas al volver la conexión)`, punto: 'alerta', ir: 'configuracion', seccion: 'facturacion' })
  if (extras.arca?.diasCert !== null && extras.arca?.diasCert !== undefined && extras.arca.diasCert <= 30) tareas.push({ clave: 'arca-cert', texto: extras.arca.diasCert < 0 ? 'El certificado de ARCA venció: renovalo para seguir facturando' : `El certificado de ARCA vence en ${plural(extras.arca.diasCert, 'día')}: renovalo`, punto: extras.arca.diasCert < 7 ? 'error' : 'alerta', ir: 'configuracion', seccion: 'facturacion' })
  if (extras.online?.nuevas) tareas.push({ clave: 'online-nuevas', texto: `${plural(extras.online.nuevas, 'venta online nueva', 'ventas online nuevas')} (ya registradas en Velora)`, punto: 'acento', ir: 'configuracion', seccion: 'conectores' })
  if (extras.online?.facturar) tareas.push({ clave: 'online-facturar', texto: `${plural(extras.online.facturar, 'venta online', 'ventas online')} para facturar o no`, punto: 'alerta', ir: 'configuracion', seccion: 'conectores' })
  if (extras.online?.revisar) tareas.push({ clave: 'online-revisar', texto: `${plural(extras.online.revisar, 'producto', 'productos')} para revisar en Tiendanube o Mercado Libre`, punto: 'alerta', ir: 'configuracion', seccion: 'conectores' })
  if (extras.borradores) tareas.push({ clave: 'borradores', texto: `Completar ${plural(extras.borradores, 'producto cargado', 'productos cargados')} como borrador`, punto: 'acento', ir: 'inventario', seccion: 'por-completar' })
  if (extras.ingresoAbierto) tareas.push({ clave: 'ingreso', texto: 'Hay un ingreso de stock sin confirmar', punto: 'alerta', ir: 'inventario' })
  if (extras.recepcionAbierta) tareas.push({ clave: 'recepcion', texto: 'Hay una recepción sin confirmar', punto: 'alerta', ir: 'proveedores' })
  if (extras.ordenesParciales) tareas.push({ clave: 'oc', texto: `${plural(extras.ordenesParciales, 'orden de compra parcial', 'órdenes de compra parciales')}: falta recibir una parte`, punto: 'alerta', ir: 'proveedores', seccion: 'ordenes' })
  if (extras.quePedir) tareas.push({ clave: 'que-pedir', texto: `${plural(extras.quePedir, 'producto se queda', 'productos se quedan')} sin stock en los próximos días`, punto: 'alerta', ir: 'inventario', seccion: 'que-pedir' })
  if (extras.stockNegativo) tareas.push({ clave: 'stock-negativo', texto: `${plural(extras.stockNegativo, 'producto')} con stock negativo: revisar`, punto: 'error', ir: 'inventario' })
  if (data.itemsStockCritico.length) tareas.push({ clave: 'stock', texto: `Reponer ${plural(data.itemsStockCritico.length, 'producto')} con stock bajo`, punto: 'alerta', ir: 'inventario' })
  if (data.presupuestosVencidos) tareas.push({ clave: 'presup', texto: `${plural(data.presupuestosVencidos, 'presupuesto vencido', 'presupuestos vencidos')} sin respuesta`, punto: 'neutro', ir: 'presupuestos' })
  if (data.garantiasProximasVencer) tareas.push({ clave: 'gar', texto: `${plural(data.garantiasProximasVencer, 'garantía', 'garantías')} vence${data.garantiasProximasVencer === 1 ? '' : 'n'} en 7 días o menos`, punto: 'alerta', ir: 'ordenes-trabajo' })
  if (extras.otsEntregaVencida) tareas.push({ clave: 'ot-entrega', texto: `${plural(extras.otsEntregaVencida, 'orden', 'órdenes')} de trabajo con la entrega vencida`, punto: 'error', ir: 'ordenes-trabajo' })
  if (data.otsSinMovimiento.length) tareas.push({ clave: 'ots', texto: `${plural(data.otsSinMovimiento.length, 'orden', 'órdenes')} de trabajo sin movimiento`, punto: 'acento', ir: 'ordenes-trabajo' })
  if (extras.cobrarVencidas?.cantidad) tareas.push({ clave: 'cobrar', texto: `${plural(extras.cobrarVencidas.cantidad, 'cuenta por cobrar vencida', 'cuentas por cobrar vencidas')}`, punto: 'error', ir: 'finanzas' })
  if (extras.pagarVencidas) tareas.push({ clave: 'pagar', texto: `${plural(extras.pagarVencidas, 'cuenta por pagar vencida', 'cuentas por pagar vencidas')}`, punto: 'error', ir: 'finanzas' })
  if (extras.perdieronMargen) tareas.push({ clave: 'margen', texto: `${plural(extras.perdieronMargen, 'producto perdió', 'productos perdieron')} margen: revisar precio`, punto: 'error', ir: 'finanzas' })

  const maxCarga = Math.max(6, ...data.cargaPorEmpleado.map(c => c.otsActivas))
  const proxima = extras.proximaCita ? new Date(extras.proximaCita).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : null

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pb-4 pr-1">
      {/* Resumen del día */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <CardMetrica titulo="Ventas de hoy" valor={data.ingresosHoy} formato={money}
          subtitulo={`${plural(data.cobrosHoy, 'cobro')} · ticket promedio ${money(ticket)}`} onClick={verCaja ? () => setModule('caja-diaria') : undefined}
          extra={<Comparacion c={extras.comparaciones?.ingresos} />} />
        {verCaja && resumenHoy ? (
          <CardMetrica titulo="En caja" valor={resumenHoy.saldoNeto} formato={money}
            subtitulo={`Efectivo ${money(resumenHoy.totalEfectivo)} · Transf. ${money(resumenHoy.totalTransferencia)} · Tarjeta ${money(resumenHoy.totalTarjeta)}`}
            color={resumenHoy.saldoNeto < 0 ? 'error' : 'default'} onClick={() => setModule('caja-diaria')}
            extra={<Comparacion c={extras.comparaciones?.saldo} />} />
        ) : (
          <CardMetrica titulo="Saldo del día" valor={data.saldoNetoHoy} formato={money} subtitulo="Cobros menos gastos" color={data.saldoNetoHoy < 0 ? 'error' : 'default'} />
        )}
        <CardMetrica titulo="Órdenes abiertas" valor={data.totalOTsActivas}
          subtitulo={data.otsSinMovimiento.length ? `${plural(data.otsSinMovimiento.length, 'sin movimiento')}` : 'Todas con movimiento'} onClick={irOTs} />
        {verAgenda && extras.citasHoy !== null ? (
          <CardMetrica titulo="Citas hoy" valor={extras.citasHoy} subtitulo={proxima ? `Próxima a las ${proxima}` : 'No quedan más por hoy'} onClick={() => setModule('agenda')} />
        ) : (
          <CardMetrica titulo="Presupuestos vencidos" valor={data.presupuestosVencidos} subtitulo="sin respuesta"
            color={data.presupuestosVencidos > 0 ? 'warning' : 'default'} onClick={() => setModule('presupuestos')} />
        )}
      </div>

      {/* Multi-local: lo que mandaron de otro local (solo si hay) */}
      <MercaderiaEnCamino traspasos={extras.enCamino} puedeEditar={puedeInventario} />

      {/* Lotes por vencer y vencidos (solo si hay) */}
      <Vencimientos />

      <div className="flex flex-wrap items-start gap-4">
        <section className={cn(panel, 'min-w-0 flex-[1_1_420px]')}>
          <h2 className={cn(titulo, 'mb-2')}>Para hacer hoy</h2>
          {tareas.length === 0 ? (
            <p className="flex items-center gap-2 border-t border-borde py-3 text-seccion text-ok"><CheckCircle2 size={16} /> Todo al día</p>
          ) : tareas.map(t => (
            <button key={t.clave} type="button" onClick={() => (t.accion ? t.accion() : t.seccion ? pedir({ modulo: t.ir, seccion: t.seccion }) : setModule(t.ir))}
              className="flex w-full items-center gap-3 border-t border-borde py-3 text-left text-seccion text-texto hover:text-texto-2">
              <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', PUNTO[t.punto])} />
              <span className="flex-1">{t.texto}</span>
              <ChevronRight size={16} className="text-texto-3" aria-hidden="true" />
            </button>
          ))}
        </section>

        <section className={cn(panel, 'min-w-0 flex-[1_1_420px]')}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={titulo}>Ventas por hora</h2>
            <span className="text-[12px] text-texto-2">Hoy{extras.porHora?.promedio ? ` contra el promedio de los ${nombreDelDia().replace(/o$/, 'os')}` : ''}</span>
          </div>
          <div className="mt-3">{extras.porHora ? <GraficoVentasHora d={extras.porHora} /> : <p className="text-[13px] text-texto-3">Cargando…</p>}</div>
        </section>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <section className={cn(panel, 'min-w-0 flex-[1_1_420px]')}>
          <h2 className={cn(titulo, 'mb-2')}>Órdenes sin movimiento</h2>
          {data.otsSinMovimiento.length === 0 ? (
            <p className="flex items-center gap-2 border-t border-borde py-3 text-seccion text-ok"><CheckCircle2 size={16} /> Todo al día</p>
          ) : data.otsSinMovimiento.slice(0, 6).map(o => (
            <button key={o.id} type="button" onClick={() => verOT(o)}
              className="flex w-full items-center justify-between gap-3 border-t border-borde py-2.5 text-left">
              <span className="min-w-0">
                <span className="block truncate text-seccion font-medium"><span className="font-mono">#{conCaja(o.numero, 3)}</span> · {o.clienteNombre}</span>
                <span className="block truncate text-[12px] text-texto-2">{o.productoNombre}</span>
              </span>
              <span className={cn('shrink-0 rounded-pastilla px-2.5 py-0.5 font-mono text-[12px]', o.diasSinMovimiento >= 7 ? 'bg-acento-suave text-error' : 'bg-alerta-suave text-alerta')}>
                {o.diasSinMovimiento} d
              </span>
            </button>
          ))}
        </section>

        {/* Órdenes de trabajo por estado */}
        <section className={cn(panel, 'min-w-0 flex-[1_1_420px]')}>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className={titulo}>Órdenes de trabajo</h2>
          <button type="button" onClick={irOTs} className="text-[13px] text-texto-2 underline-offset-2 hover:text-texto hover:underline">Ver todas</button>
        </div>
        <KanbanResumen porEstado={data.otsActivasPorEstado} onVerOT={verOT} onVerTodas={irOTs} />
      </section>
      </div>

      <BandejaAvisos abierta={bandeja} onCerrar={() => setBandeja(false)} />

      {/* Carga del equipo */}
      <section className={panel}>
        <h2 className={cn(titulo, 'mb-3')}>Carga del equipo</h2>
        {data.cargaPorEmpleado.length === 0 ? (
          <p className="text-[13px] text-texto-3">Sin empleados activos</p>
        ) : (
          <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
            {data.cargaPorEmpleado.map(c => (
              <BarraProgreso key={c.empleadoId} label={c.nombre} valor={c.otsActivas} maximo={maxCarga} tono={NIVEL_TONO[c.nivel]}
                sufijo={<span className="text-[12px] text-texto-2">{NIVEL_TEXTO[c.nivel]}</span>} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
