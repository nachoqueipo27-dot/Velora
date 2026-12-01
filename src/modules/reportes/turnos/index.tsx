import { useEffect, useMemo, useState } from 'react'
import { format, startOfMonth, startOfWeek } from 'date-fns'
import { Download, FileDown, MessageCircle } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { formatearPesos } from '../../../lib/dinero'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { listarProfesionales, type Profesional } from '../../../lib/agenda/profesionales'
import { colorAgenda, iniciales, listarServicios, textoDuracion, type Servicio } from '../../../lib/agenda/servicios'
import { comparacion, reporteTurnos, type ReporteTurnos } from '../../../lib/agenda/reporteTurnos'
import { mensajeDeTeExtranamos } from '../../../lib/whatsapp/mensajes'
import { PDFReporteTurnos } from '../../../lib/pdf/documentos/PDFReporteTurnos'
import { Boton, Dialogo, cabeceraTabla, panel } from '../../../components/ui/kit'
import { DialogoAviso } from '../../../components/whatsapp/DialogoAviso'

// Reportes → Turnos (39c, ReportesTurnos.dc.html): filtros, los 8 números con la comparación,
// asistencia, servicios más pedidos, ocupación por día y hora, por profesional, clientes, cómo
// reservan y la plata. PDF y Excel con el período en el encabezado.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
type Rango = 'semana' | 'mes' | '30' | '90' | 'custom'
const hoyStr = () => format(new Date(), 'yyyy-MM-dd')
const restar = (dias: number) => format(new Date(Date.now() - dias * 86400000), 'yyyy-MM-dd')
const DIA_CORTO = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const COMPARA: Record<Rango, string> = { semana: 'la semana anterior', mes: 'el mes anterior', '30': 'los 30 días anteriores', '90': 'los 3 meses anteriores', custom: 'el período anterior' }

function rangoDe(r: Rango, d: string, h: string): { desde: string; hasta: string } {
  if (r === 'semana') return { desde: format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd'), hasta: hoyStr() }
  if (r === 'mes') return { desde: format(startOfMonth(new Date()), 'yyyy-MM-dd'), hasta: hoyStr() }
  if (r === '30') return { desde: restar(29), hasta: hoyStr() }
  if (r === '90') return { desde: restar(89), hasta: hoyStr() }
  return { desde: d, hasta: h }
}

const sel = 'h-9 rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto'
/** Celda del mapa: más oscuro, más lleno (con los tokens del acento). */
const tono = (p: number | null) => (p === null ? 'bg-fondo' : p < 25 ? 'bg-superficie-suave' : p < 50 ? 'bg-acento-suave' : p < 70 ? 'bg-acento/50' : p < 90 ? 'bg-acento' : 'bg-acento-texto')

const TurnosReporte = () => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const [rango, setRango] = useState<Rango>('mes')
  const [d, setD] = useState(restar(26))
  const [h, setH] = useState(hoyStr())
  const [agrupar, setAgrupar] = useState<'dia' | 'semana'>('dia')
  const [pro, setPro] = useState<number | 'todos'>('todos')
  const [serv, setServ] = useState<number | 'todos'>('todos')
  const [pros, setPros] = useState<Profesional[]>([])
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [r, setR] = useState<ReporteTurnos | null>(null)
  const [cargando, setCargando] = useState(false)
  const [avisar, setAvisar] = useState(false)
  const { desde, hasta } = rangoDe(rango, d, h)

  useEffect(() => {
    listarProfesionales({ todosLosLocales: true }).then(setPros).catch(() => setPros([]))
    listarServicios().then(setServicios).catch(() => setServicios([]))
  }, [])
  useEffect(() => {
    let vivo = true
    setCargando(true)
    reporteTurnos({ desde, hasta, agrupar, empleadoId: pro === 'todos' ? null : pro, servicioId: serv === 'todos' ? null : serv })
      .then(x => { if (vivo) setR(x) }).catch(e => { console.error('reporte de turnos', e); toast.error('No se pudo armar el reporte') })
      .finally(() => { if (vivo) setCargando(false) })
    return () => { vivo = false }
  }, [desde, hasta, agrupar, pro, serv])

  const proNombre = pro === 'todos' ? 'todos los profesionales' : pros.find(p => p.id === pro)?.nombre ?? ''
  const titulo = `${format(new Date(`${desde}T12:00:00`), 'dd/MM/yyyy')} al ${format(new Date(`${hasta}T12:00:00`), 'dd/MM/yyyy')} · ${proNombre}${serv !== 'todos' ? ` · ${servicios.find(s => s.id === serv)?.nombre ?? ''}` : ''}`
  const k = r?.kpis
  const p100 = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
  const kpis = k ? [
    { t: 'Turnos agendados', v: String(k.agendados.valor), d: comparacion(k.agendados), bueno: true },
    { t: 'Vinieron', v: `${k.vinieron.valor} · ${p100(k.vinieron.valor, k.agendados.valor)} %`, d: comparacion(k.vinieron), bueno: true },
    { t: 'No vinieron', v: `${k.noVinieron.valor} · ${p100(k.noVinieron.valor, k.agendados.valor)} %`, d: comparacion(k.noVinieron), bueno: k.noVinieron.valor <= (k.noVinieron.anterior ?? k.noVinieron.valor) },
    { t: 'Cancelaron', v: `${k.cancelaron.valor} · ${p100(k.cancelaron.valor, k.agendados.valor)} %`, d: k.cancelaron.valor ? `${r!.cancelaronConAviso} % con más de 24 h de aviso` : comparacion(k.cancelaron), bueno: true },
    { t: 'Ocupación', v: `${k.ocupacion.valor} %`, d: 'De las horas disponibles de los profesionales', bueno: true },
    { t: 'Facturado por turnos', v: $(k.facturado.valor), d: comparacion(k.facturado), bueno: k.facturado.valor >= (k.facturado.anterior ?? 0) },
    { t: 'Ticket promedio', v: $(k.ticket.valor), d: 'Servicios + productos del turno', bueno: true },
    { t: 'Se perdió por ausencias', v: $(k.perdido.valor), d: `Señas retenidas: ${$(r!.senasRetenidas)}`, bueno: false },
  ] : []
  const maxBarra = Math.max(1, ...(r?.asistencia.map(a => a.total) ?? [1]))
  const maxServ = Math.max(1, ...(r?.servicios.map(s => s.turnos) ?? [1]))
  const totalOrigen = r ? r.origen.mostrador + r.origen.whatsapp : 0
  const dias = useMemo(() => [1, 2, 3, 4, 5, 6, 0].filter(dia => r?.mapa.some(c => c.dia === dia && c.pct !== null)), [r])

  const pdf = async () => {
    if (!r) return false
    return descargar(<PDFReporteTurnos negocio={negocio} r={r} filtro={titulo} fecha={format(new Date(), 'dd/MM/yyyy HH:mm')} />, `Reporte-Turnos-${desde}-a-${hasta}.pdf`)
  }
  const excel = async () => {
    if (!r) return
    try {
      const { guardarXlsx } = await import('../../../lib/excel/modelo')
      const ok = await guardarXlsx(`turnos_${desde}_a_${hasta}.xlsx`, [
        { nombre: 'Resumen', columnas: [{ titulo: `Turnos · ${titulo}`, ancho: 44 }, { titulo: 'Valor', ancho: 18 }], filas: [
          ['Turnos agendados', k!.agendados.valor], ['Vinieron', k!.vinieron.valor], ['No vinieron', k!.noVinieron.valor], ['Cancelaron', k!.cancelaron.valor],
          ['Ocupación (%)', k!.ocupacion.valor], ['Facturado por turnos ($)', k!.facturado.valor / 100], ['Ticket promedio ($)', k!.ticket.valor / 100], ['Se perdió por ausencias ($)', k!.perdido.valor / 100],
          ['Señas cobradas ($)', r.plata.senasCobradas / 100], ['Señas retenidas ($)', r.plata.senasRetenidas / 100], ['Productos en los turnos ($)', r.plata.productos / 100],
          ['Insumos (costo, $)', r.plata.insumos / 100], ['Comisiones ($)', r.plata.comisiones / 100],
        ] },
        { nombre: 'Asistencia', columnas: [{ titulo: agrupar === 'semana' ? 'Semana' : 'Día' }, { titulo: 'Vinieron' }, { titulo: 'No vinieron' }, { titulo: 'Cancelaron' }, { titulo: 'Total' }],
          filas: r.asistencia.map(a => [a.etiqueta, a.vinieron, a.noVinieron, a.cancelaron, a.total]) },
        { nombre: 'Servicios', columnas: [{ titulo: 'Servicio', ancho: 30 }, { titulo: 'Turnos' }, { titulo: 'Facturado', formato: 'pesos' }, { titulo: 'Planificado (min)' }, { titulo: 'Real (min)' }],
          filas: r.servicios.map(s => [s.nombre, s.turnos, s.facturado / 100, s.planificado, s.real ?? '']) },
        { nombre: 'Profesionales', columnas: [{ titulo: 'Profesional', ancho: 26 }, { titulo: 'Turnos' }, { titulo: 'Ocupación %' }, { titulo: 'No vinieron %' }, { titulo: 'Puntualidad %' }, { titulo: 'Facturó', formato: 'pesos' }, { titulo: 'Ticket', formato: 'pesos' }, { titulo: 'Vuelven %' }, { titulo: 'Comisión', formato: 'pesos' }],
          filas: r.profesionales.map(p => [p.nombre, p.turnos, p.ocupacion ?? '', p.noVinieron, p.puntualidad ?? '', p.facturado / 100, p.ticket / 100, p.vuelven ?? '', p.comision / 100]) },
      ])
      if (ok) toast.success('Reporte exportado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo exportar') }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Turnos</h1>
          <p className="mt-1 text-seccion text-texto-2">{titulo}</p>
        </div>
        <div className="flex gap-2">
          <Boton onClick={() => void excel()} disabled={!r}><FileDown size={15} />Exportar Excel</Boton>
          <Boton principal onClick={() => void pdf()} disabled={!r || generando}><Download size={15} />{generando ? 'Generando…' : 'Descargar PDF'}</Boton>
        </div>
      </header>

      <section aria-label="Filtros" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[12px] text-texto-2">Período
          <select value={rango} onChange={e => { const v = e.target.value as Rango; setRango(v); if (v === '90') setAgrupar('semana') }} className={sel}>
            <option value="semana">Esta semana</option><option value="mes">Este mes</option><option value="30">Últimos 30 días</option><option value="90">Últimos 3 meses</option><option value="custom">Elegir fechas…</option>
          </select>
        </label>
        {rango === 'custom' && <>
          <label className="flex flex-col gap-1 text-[12px] text-texto-2">Desde<input type="date" value={d} onChange={e => setD(e.target.value)} className={sel} /></label>
          <label className="flex flex-col gap-1 text-[12px] text-texto-2">Hasta<input type="date" value={h} onChange={e => setH(e.target.value)} className={sel} /></label>
        </>}
        <label className="flex flex-col gap-1 text-[12px] text-texto-2">Ver por
          <select value={agrupar} onChange={e => setAgrupar(e.target.value as 'dia' | 'semana')} className={sel}><option value="dia">Día</option><option value="semana">Semana</option></select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-texto-2">Profesional
          <select value={pro} onChange={e => setPro(e.target.value === 'todos' ? 'todos' : Number(e.target.value))} className={sel}>
            <option value="todos">Todos</option>{pros.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-texto-2">Servicio
          <select value={serv} onChange={e => setServ(e.target.value === 'todos' ? 'todos' : Number(e.target.value))} className={sel}>
            <option value="todos">Todos</option>{servicios.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
        <span className="pb-2 text-[12px] text-texto-3">Comparado con {COMPARA[rango]}{cargando ? ' · calculando…' : ''}</span>
      </section>

      {r && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpis.map(x => (
            <div key={x.t} className={cn(panel, 'flex flex-col gap-1 px-4 py-3')}>
              <span className="text-[12px] text-texto-2">{x.t}</span>
              <span className="font-mono text-[20px] font-semibold tabular-nums">{x.v}</span>
              <span className={cn('text-[12px]', x.bueno ? 'text-ok' : 'text-error')}>{x.d}</span>
            </div>
          ))}
        </div>

        <section aria-label="Asistencia" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h2 className="text-[15px] font-semibold">Asistencia {agrupar === 'semana' ? 'por semana' : 'por día'}</h2><p className="text-[12px] text-texto-2">Cuántos vinieron, cuántos no vinieron y cuántos cancelaron.</p></div>
            <div className="flex gap-3 text-[12px] text-texto-2">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-ok" />Vinieron</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-error" />No vinieron</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-borde-fuerte" />Cancelaron</span>
            </div>
          </div>
          {r.asistencia.length === 0 ? <p className="text-[13px] text-texto-3">No hay turnos en el período.</p> : <>
            <div className={cn('flex h-[200px] items-end', r.asistencia.length > 20 ? 'gap-[3px]' : 'gap-2.5')}>
              {r.asistencia.map((a, i) => (
                <div key={i} title={`${a.etiqueta}: ${a.vinieron} vinieron, ${a.noVinieron} no vinieron, ${a.cancelaron} cancelaron`} className="flex min-w-0 flex-1 flex-col items-center justify-end">
                  <span className="mb-1 font-mono text-[10px] text-texto-3">{a.total}</span>
                  <span className="w-full rounded-t-sm bg-borde-fuerte" style={{ height: `${(a.cancelaron / maxBarra) * 170}px` }} />
                  <span className="w-full bg-error" style={{ height: `${(a.noVinieron / maxBarra) * 170}px` }} />
                  <span className="w-full rounded-b-sm bg-ok" style={{ height: `${((a.total - a.cancelaron - a.noVinieron) / maxBarra) * 170}px` }} />
                </div>
              ))}
            </div>
            <div className={cn('flex', r.asistencia.length > 20 ? 'gap-[3px]' : 'gap-2.5')}>{r.asistencia.map((a, i) => <span key={i} className="min-w-0 flex-1 truncate text-center text-[10px] text-texto-3">{a.etiqueta}</span>)}</div>
            <p className="rounded-control bg-fondo px-3 py-2 text-[13px] text-texto-2">
              {r.peorDia ? `El día con más ausencias fue ${r.peorDia.etiqueta} (${r.peorDia.noVinieron} de ${r.peorDia.total}). ` : 'Nadie faltó en el período. '}
              {r.ausenciaConSena !== null && r.ausenciaSinSena !== null ? `Con seña faltó el ${r.ausenciaConSena} %; sin seña, el ${r.ausenciaSinSena} %.` : ''}
            </p>
          </>}
        </section>

        <div className="flex flex-wrap items-start gap-4">
          <section aria-label="Servicios más pedidos" className={cn(panel, 'flex min-w-0 flex-[1_1_380px] flex-col gap-3 px-5 py-4')}>
            <h2 className="text-[15px] font-semibold">Servicios más pedidos</h2>
            {r.servicios.slice(0, 8).map(s => {
              const color = colorAgenda(servicios.find(x => x.id === s.id)?.color).punto
              const extra = s.real !== null ? `Dura ${s.real} min en promedio (planificado ${s.planificado})` : s.combinaCon ? `${s.combinaCon.pct} % lo combina con ${s.combinaCon.nombre.toLowerCase()}` : `Planificado ${textoDuracion(s.planificado)}`
              return (
                <div key={`${s.id}-${s.nombre}`} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: color }} /><strong className="font-semibold">{s.nombre}</strong><span className="text-texto-3">{s.turnos} turnos</span></span>
                    <span className="font-mono">{$(s.facturado)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-superficie-suave"><div className="h-1.5 rounded-full" style={{ width: `${(s.turnos / maxServ) * 100}%`, background: color }} /></div>
                  <span className="text-[12px] text-texto-3">{extra}</span>
                </div>
              )
            })}
            {r.comboMasFrecuente && <p className="text-[12px] text-texto-2">El combo más frecuente: <strong className="font-semibold">{r.comboMasFrecuente.nombre}</strong> ({r.comboMasFrecuente.veces} veces).</p>}
          </section>

          <section aria-label="Ocupación por día y hora" className={cn(panel, 'flex min-w-0 flex-[1_1_460px] flex-col gap-3 px-5 py-4')}>
            <div><h2 className="text-[15px] font-semibold">Ocupación por día y hora</h2><p className="text-[12px] text-texto-2">Más oscuro, más lleno. Sirve para decidir horarios y promociones.</p></div>
            {dias.length === 0 ? <p className="text-[13px] text-texto-3">Sin horarios de profesionales en el período.</p> : (
              <div className="grid gap-1" style={{ gridTemplateColumns: `40px repeat(${r.horas.length}, minmax(0, 1fr))` }}>
                <span />
                {r.horas.map(hh => <span key={hh} className="text-center font-mono text-[10px] text-texto-3">{hh}</span>)}
                {dias.map(dia => [
                  <span key={`d${dia}`} className="flex items-center text-[11px] text-texto-2">{DIA_CORTO[dia]}</span>,
                  ...r.horas.map(hh => { const c = r.mapa.find(x => x.dia === dia && x.hora === hh); return <span key={`${dia}-${hh}`} title={`${DIA_CORTO[dia]} ${hh}:00 · ${c?.pct ?? '—'} % ocupado`} className={cn('h-[26px] rounded', tono(c?.pct ?? null))} /> }),
                ])}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-texto-2">
              Vacío <span className="flex gap-0.5">{[10, 40, 60, 80, 95].map(p => <span key={p} className={cn('h-2.5 w-4 rounded-sm', tono(p))} />)}</span> Lleno
              {r.pico && <span className="ml-auto">Pico: <strong className="font-semibold text-texto">{r.pico}</strong>{r.vacio ? <> · Más vacío: <strong className="font-semibold text-texto">{r.vacio}</strong></> : ''}</span>}
            </div>
          </section>
        </div>

        <section aria-label="Por profesional" data-ayuda="comisiones-profesionales" className={cn(panel, 'overflow-x-auto')}>
          <h2 className="px-5 pt-4 text-[15px] font-semibold">Por profesional</h2>
          <table className="mt-2 w-full min-w-[760px] border-collapse text-[13px] tabular-nums">
            <thead><tr className={cabeceraTabla}>
              {['Profesional', 'Turnos', 'Ocupación', 'No vinieron', 'Puntualidad', 'Facturó', 'Ticket prom.', 'Vuelven', 'Comisión'].map((t, i) => <th key={t} scope="col" className={cn('py-2.5 font-normal', i === 0 ? 'px-5' : 'px-2 text-right')}>{t}</th>)}
            </tr></thead>
            <tbody>
              {r.profesionales.length === 0 && <tr><td colSpan={9} className="px-5 py-6 text-center text-texto-3">Nadie atiende turnos.</td></tr>}
              {r.profesionales.map(p => {
                const c = colorAgenda(pros.find(x => x.id === p.id)?.color)
                return (
                  <tr key={p.id} className="border-t border-borde">
                    <th scope="row" className="px-5 py-2.5 text-left font-medium"><span className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: c.fondo, color: c.texto }}>{iniciales(p.nombre)}</span>{p.nombre}</span></th>
                    <td className="px-2 py-2.5 text-right">{p.turnos}</td>
                    <td className="px-2 py-2.5 text-right">{p.ocupacion === null ? '—' : `${p.ocupacion} %`}</td>
                    <td className={cn('px-2 py-2.5 text-right', p.noVinieron > 8 && 'text-error')}>{p.noVinieron} %</td>
                    <td className="px-2 py-2.5 text-right">{p.puntualidad === null ? '—' : `${p.puntualidad} %`}</td>
                    <td className="px-2 py-2.5 text-right font-mono">{$(p.facturado)}</td>
                    <td className="px-2 py-2.5 text-right font-mono">{$(p.ticket)}</td>
                    <td className="px-2 py-2.5 text-right">{p.vuelven === null ? '—' : `${p.vuelven} %`}</td>
                    <td className="px-2 py-2.5 text-right font-mono">{$(p.comision)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="px-5 pb-4 pt-2 text-[12px] text-texto-3">Puntualidad: atendidos dentro de los 10 minutos del horario. Vuelven: clientes que vuelven antes de 60 días.</p>
        </section>

        <div className="grid gap-4 lg:grid-cols-3">
          <section aria-label="Clientes" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
            <h2 className="text-[15px] font-semibold">Clientes</h2>
            {r.clientes.nuevos + r.clientes.recurrentes > 0 && (
              <div className="flex h-2.5 overflow-hidden rounded-full bg-superficie-suave">
                <span className="bg-acento" style={{ width: `${(r.clientes.nuevos / (r.clientes.nuevos + r.clientes.recurrentes)) * 100}%` }} />
              </div>
            )}
            <div className="flex justify-between text-[12px] text-texto-2"><span>{r.clientes.nuevos} nuevos</span><span>{r.clientes.recurrentes} recurrentes</span></div>
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px]">
              <dt className="text-texto-2">Vuelven antes de 60 días</dt><dd className="m-0 text-right">{r.clientes.retorno60 === null ? '—' : `${r.clientes.retorno60} %`}</dd>
              <dt className="text-texto-2">Cada cuánto vuelven</dt><dd className="m-0 text-right">{r.clientes.cadaDias === null ? '—' : r.clientes.cadaDias < 14 ? `cada ${r.clientes.cadaDias} días` : `cada ${Math.round(r.clientes.cadaDias / 7)} semanas`}</dd>
              <dt className="text-texto-2">Faltaron 2 veces o más</dt><dd className="m-0 text-right">{r.clientes.faltadores} cliente{r.clientes.faltadores === 1 ? '' : 's'}</dd>
            </dl>
            {r.clientes.enRiesgo.length > 0 && (
              <div className="flex flex-col gap-2 rounded-control bg-acento-suave/60 px-3 py-2.5 text-[13px]">
                <strong className="font-semibold">{r.clientes.enRiesgo.length} cliente{r.clientes.enRiesgo.length === 1 ? ' no vuelve' : 's no vuelven'} hace más de 45 días.</strong>
                <Boton className="h-8 w-fit px-3 text-[12px]" onClick={() => setAvisar(true)}><MessageCircle size={13} />Mandarles un aviso por WhatsApp</Boton>
              </div>
            )}
          </section>
          <section aria-label="Cómo reservan" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
            <h2 className="text-[15px] font-semibold">Cómo reservan</h2>
            {[{ n: 'En el mostrador', v: r.origen.mostrador, c: 'bg-texto' }, { n: 'Por WhatsApp', v: r.origen.whatsapp, c: 'bg-ok' }].map(o => (
              <div key={o.n} className="flex flex-col gap-1">
                <div className="flex justify-between text-[13px]"><span>{o.n}</span><strong className="font-mono">{totalOrigen ? Math.round((o.v / totalOrigen) * 100) : 0} %</strong></div>
                <div className="h-1.5 rounded-full bg-superficie-suave"><div className={cn('h-1.5 rounded-full', o.c)} style={{ width: `${totalOrigen ? (o.v / totalOrigen) * 100 : 0}%` }} /></div>
              </div>
            ))}
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px]">
              <dt className="text-texto-2">Reservan con anticipación</dt><dd className="m-0 text-right">{r.anticipacionDias === null ? '—' : `${r.anticipacionDias.toLocaleString('es-AR')} días`}</dd>
              <dt className="text-texto-2">Lista de espera que consiguió turno</dt><dd className="m-0 text-right">{r.espera.convertidos} de {r.espera.total}</dd>
              <dt className="text-texto-2">Turnos repetidos activos</dt><dd className="m-0 text-right">{r.repetidosActivos}</dd>
            </dl>
          </section>
          <section aria-label="Plata" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
            <h2 className="text-[15px] font-semibold">Plata de los turnos</h2>
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px]">
              <dt className="text-texto-2">Facturado por turnos</dt><dd className="m-0 text-right font-mono">{$(r.plata.facturado)}</dd>
              <dt className="text-texto-2">Productos vendidos en el turno</dt><dd className="m-0 text-right font-mono">{$(r.plata.productos)}</dd>
              <dt className="text-texto-2">Señas cobradas</dt><dd className="m-0 text-right font-mono">{$(r.plata.senasCobradas)}</dd>
              <dt className="text-texto-2">Señas que quedaron por ausencias</dt><dd className="m-0 text-right font-mono">{$(r.plata.senasRetenidas)}</dd>
              <dt className="text-texto-2">Se perdió por ausencias</dt><dd className="m-0 text-right font-mono text-error">{$(r.plata.perdido)}</dd>
              <dt className="text-texto-2">Insumos usados (costo)</dt><dd className="m-0 text-right font-mono">{$(r.plata.insumos)}</dd>
              <dt className="text-texto-2">Comisiones a pagar</dt><dd className="m-0 text-right font-mono">{$(r.plata.comisiones)}</dd>
            </dl>
          </section>
        </div>
      </>}
      {avisar && r && <AvisarEnRiesgo clientes={r.clientes.enRiesgo} onCerrar={() => setAvisar(false)} />}
    </div>
  )
}

/** Los que no vuelven hace más de 45 días, cada uno con su aviso «Hace tiempo que no venís». */
const AvisarEnRiesgo = ({ clientes, onCerrar }: { clientes: { id: number; nombre: string }[]; onCerrar: () => void }) => {
  const [aviso, setAviso] = useState<number | null>(null)
  const [enviados, setEnviados] = useState<number[]>([])
  return (
    <Dialogo abierto titulo="Clientes que no vuelven" onCerrar={onCerrar} ancho="w-[520px]" acciones={<Boton onClick={onCerrar}>Listo</Boton>}>
      <div className="flex flex-col pb-2">
        {clientes.map(c => (
          <div key={c.id} className="flex items-center justify-between gap-3 border-t border-borde py-2 text-[13px] first:border-0">
            <span>{c.nombre}</span>
            {enviados.includes(c.id) ? <span className="text-[12px] text-ok">Enviado</span> : <Boton className="h-8 text-[12.5px]" onClick={() => setAviso(c.id)}>Avisar</Boton>}
          </div>
        ))}
      </div>
      {aviso !== null && <DialogoAviso abierto cargar={() => mensajeDeTeExtranamos(aviso)} onCerrar={() => setAviso(null)} onEnviado={() => { setEnviados(e => [...e, aviso]); setAviso(null) }} />}
    </Dialogo>
  )
}

export default TurnosReporte
