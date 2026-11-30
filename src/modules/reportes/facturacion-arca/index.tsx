import { useEffect, useMemo, useRef, useState } from 'react'
import { createElement } from 'react'
import { FileDown, FileUp } from 'lucide-react'
import { save } from '@tauri-apps/plugin-dialog'
import { writeFile } from '@tauri-apps/plugin-fs'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { tokens } from '../../../lib/tokens'
import { formatearPesos, aPesos } from '../../../lib/dinero'
import { getDb } from '../../../db'
import { useNavigationStore } from '../../../store/navigationStore'
import { alcanceParaEncabezado } from '../../../lib/alcance'
import { generarYDescargarPDF } from '../../../lib/pdf/generarPDF'
import { PDFReporteArca, type DatosPDFArca } from '../../../lib/pdf/documentos/PDFReporteArca'
import { guardarXlsx } from '../../../lib/excel/modelo'
import { elegirArchivo } from '../../../lib/excel/archivo'
import { leerLibro } from '../../../lib/excel/leer'
import { formatoCuit } from '../../../lib/arca/cuit'
import { NOMBRE_CONDICION, NOMBRE_DOC, TIPOS_CBTE, tipoCbte, type Familia } from '../../../lib/arca/tipos'
import { useArca } from '../../../lib/arca/config'
import { colaArca } from '../../../lib/arca/emitir'
import { diasParaVencer, estadoCertificado, fechaVence } from '../../../lib/arca/certificado'
import { fechaLegible } from '../../../lib/arca/armar'
import { facturarVenta, letraParaReceptor, notaDeCreditoDeDevolucion, receptorDeCliente } from '../../../lib/arca/facturar'
import { RECEPTOR_CF } from '../../../lib/arca/emitir'
import { cobradoVsFacturado, comprobantesDelPeriodo, controlNumeracion, doceMeses, ivaPorAlicuota, mesDeRecategorizacion, numerosDe, paraRevisar, porTipo, proyectar, vendidoSinFactura, type FiltroArca, type MesFacturado, type Revisar } from '../../../lib/arca/reporte'
import { topeVigente, topesMonotributo } from '../../../lib/arca/monotributo'
import { libroIvaVentas } from '../../../lib/arca/libroIva'
import { cruzar, leerMisComprobantes, type Cruce } from '../../../lib/arca/cruce'
import type { Comprobante } from '../../../lib/arca/emitir'
import { Boton, campo, etiqueta, panel } from '../../../components/ui/kit'

// Reportes → Facturación ARCA (40b, ReportesArca.dc.html). Solo aparece con el comercio conectado.

type Periodo = 'mes' | 'ant' | '12' | 'anio' | 'custom'
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })

function rango(p: Periodo, desde: string, hasta: string): { desde: string; hasta: string; texto: string } {
  const h = new Date()
  if (p === 'mes') return { desde: iso(new Date(h.getFullYear(), h.getMonth(), 1)), hasta: iso(h), texto: `${MESES[h.getMonth()]} ${h.getFullYear()}` }
  if (p === 'ant') { const a = new Date(h.getFullYear(), h.getMonth() - 1, 1); return { desde: iso(a), hasta: iso(new Date(h.getFullYear(), h.getMonth(), 0)), texto: `${MESES[a.getMonth()]} ${a.getFullYear()}` } }
  if (p === '12') return { desde: iso(new Date(h.getFullYear(), h.getMonth() - 11, 1)), hasta: iso(h), texto: 'últimos 12 meses' }
  if (p === 'anio') return { desde: `${h.getFullYear()}-01-01`, hasta: iso(h), texto: `año ${h.getFullYear()}` }
  return { desde, hasta, texto: `del ${desde.split('-').reverse().join('/')} al ${hasta.split('-').reverse().join('/')}` }
}

const Kpi = ({ t, v, d, tono }: { t: string; v: string; d: string; tono?: 'error' | 'acento' | 'ok' }) => (
  <div className="rounded-tarjeta border bg-superficie p-4" style={{ borderColor: tono === 'acento' ? tokens.agenda.libre.borde : tokens.colores.borde }}>
    <div className="font-mono text-etiqueta uppercase text-texto-3">{t}</div>
    <div className="mt-2 font-mono text-[20px] font-semibold tabular-nums" style={{ color: tono === 'error' ? tokens.colores.error : tono === 'acento' ? tokens.agenda.libre.texto : tono === 'ok' ? tokens.colores.ok : undefined }}>{v}</div>
    <div className="mt-1 text-[12px] text-texto-2">{d}</div>
  </div>
)

const ReporteArca = () => {
  const { listo, cargar, fiscal, conexion, facturacion } = useArca()
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [desdeC, setDesdeC] = useState(iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [hastaC, setHastaC] = useState(iso(new Date()))
  const [pv, setPv] = useState<number | null>(null)
  const [familia, setFamilia] = useState<Familia | null>(null)
  const [pvs, setPvs] = useState<{ pto_vta: number; nombre: string | null }[]>([])
  const [cs, setCs] = useState<Comprobante[]>([])
  const [sinFac, setSinFac] = useState<{ monto: number; pct: number; ventas: number }>({ monto: 0, pct: 0, ventas: 0 })
  const [cola, setCola] = useState<{ pendientes: number; rechazadas: number }>({ pendientes: 0, rechazadas: 0 })
  const [cert, setCert] = useState<number | null>(null)
  const [medios, setMedios] = useState<Awaited<ReturnType<typeof cobradoVsFacturado>>>([])
  const [rev, setRev] = useState<Revisar | null>(null)
  const [meses, setMeses] = useState<MesFacturado[]>([])
  const [tope, setTope] = useState<number>(0)
  const [cruce, setCruce] = useState<Cruce | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const monoRef = useRef<HTMLElement>(null)
  const r = rango(periodo, desdeC, hastaC)
  const f: FiltroArca = useMemo(() => ({ desde: r.desde, hasta: r.hasta, ptoVta: pv, familia }), [r.desde, r.hasta, pv, familia])
  const ri = fiscal.condicion === 'ri'

  const recargar = async () => {
    const db = await getDb()
    setPvs(await db.select<{ pto_vta: number; nombre: string | null }[]>(`SELECT DISTINCT c.pto_vta, (SELECT nombre_caja FROM arca_puntos_venta p WHERE p.pto_vta = c.pto_vta) AS nombre FROM comprobantes_arca c ORDER BY c.pto_vta`))
    setCs(await comprobantesDelPeriodo(f))
    setSinFac(await vendidoSinFactura(f))
    const c = await colaArca(); setCola({ pendientes: c.pendientes.length, rechazadas: c.rechazados.length })
    setCert((await estadoCertificado().catch(() => null))?.vence ?? conexion.certVence)
    setMedios(await cobradoVsFacturado(f))
    setRev(await paraRevisar(f))
    if (!ri) {
      setMeses(await doceMeses())
      const t = topeVigente((await topesMonotributo()).categorias, facturacion.categoriaMono)
      setTope(t?.tope ?? 0)
    }
  }
  useEffect(() => { if (!listo) void cargar() }, [listo, cargar])
  useEffect(() => { if (listo) void recargar().catch(e => console.error('reporte arca', e)) }, [listo, f, ri, facturacion.categoriaMono]) // eslint-disable-line react-hooks/exhaustive-deps

  const n = numerosDe(cs)
  const iva = ivaPorAlicuota(cs)
  const tipos = porTipo(cs)
  const problemas = controlNumeracion(cs)
  const proy = proyectar(meses, tope)
  const dias = diasParaVencer(cert)
  const kpis = [
    { t: 'Total facturado', v: $(n.facturado), d: ri ? 'Neto + IVA, menos notas de crédito' : 'Menos notas de crédito' },
    { t: 'Comprobantes emitidos', v: String(n.cantidad), d: `${n.porFamilia.factura} facturas · ${n.porFamilia.nc} NC · ${n.porFamilia.recibo} recibos${n.porFamilia.nd ? ` · ${n.porFamilia.nd} ND` : ''}` },
    { t: 'Notas de crédito', v: $(n.notasCredito.total), d: `${n.notasCredito.cantidad} nota${n.notasCredito.cantidad === 1 ? '' : 's'}`, tono: 'error' as const },
    ri ? { t: 'IVA débito fiscal', v: $(n.ivaDebito), d: 'A pagar menos tu crédito fiscal' } : { t: 'Ticket promedio', v: $(n.ticketPromedio), d: 'Por factura' },
    { t: 'Vendido sin factura', v: `${$(sinFac.monto)} · ${sinFac.pct} %`, d: 'Con ticket de Velora', tono: 'acento' as const },
    { t: 'Facturas en cola', v: String(cola.pendientes), d: cola.pendientes ? 'Salen solas al volver la conexión' : 'Todo autorizado por ARCA', tono: cola.pendientes ? undefined : 'ok' as const },
    { t: 'Rechazadas por ARCA', v: String(cola.rechazadas), d: cola.rechazadas ? 'Para corregir en Configuración → Facturación' : 'Ninguna' },
    { t: 'Certificado de ARCA', v: dias === null ? '—' : dias < 0 ? 'Vencido' : dias > 365 ? `Vence en ${Math.floor(dias / 365)} año${dias >= 730 ? 's' : ''}` : `Vence en ${dias} días`, d: fechaVence(cert), tono: dias !== null && dias <= 30 ? 'error' as const : undefined },
  ]

  // ── Acciones de "Para revisar" ──
  const facturarlas = async () => {
    if (!rev?.electronicasSinFactura.ids.length) return
    setOcupado(true)
    let ok = 0, mal = 0
    try {
      const db = await getDb()
      for (const id of rev.electronicasSinFactura.ids) {
        try {
          const [v] = await db.select<{ cliente_id: number | null }[]>('SELECT cliente_id FROM ventas_pos WHERE id = ?', [id])
          const receptor = (await receptorDeCliente(v?.cliente_id ?? null)) ?? RECEPTOR_CF
          const letra = letraParaReceptor(fiscal.condicion, receptor.condicionIva)
          const tipo = TIPOS_CBTE.find(t => t.familia === 'factura' && t.letra === letra)!.codigo
          const c = await facturarVenta(id, tipo, receptor)
          if (c.estado === 'rechazado') mal++; else ok++
        } catch { mal++ }
      }
      toast[mal ? 'error' : 'success'](`${ok} factura${ok === 1 ? '' : 's'} emitida${ok === 1 ? '' : 's'}${mal ? ` · ${mal} con problemas (mirá Configuración → Facturación)` : ''}`)
    } finally { setOcupado(false); void recargar() }
  }
  const hacerNotas = async () => {
    if (!rev?.devolucionesSinNC.length) return
    setOcupado(true)
    try { for (const d of rev.devolucionesSinNC) await notaDeCreditoDeDevolucion(d.ventaId, d.devolucionId, d.monto).catch(() => null); toast.success('Notas de crédito hechas') } finally { setOcupado(false); void recargar() }
  }
  const irFacturacion = () => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'facturacion' })

  // ── Exportaciones ──
  const libro = async () => {
    const l = libroIvaVentas(cs)
    if (!l.cantidad) { toast.info('No hay comprobantes A, B o M en el período.'); return }
    const base = `LIBRO_IVA_DIGITAL_VENTAS_${r.desde.slice(0, 7).replace('-', '')}`
    const ruta = await save({ defaultPath: `${base}_CBTE.txt`, filters: [{ name: 'Texto', extensions: ['txt'] }] })
    if (!ruta) return
    const ascii = (t: string) => new TextEncoder().encode(t)
    await writeFile(ruta, ascii(l.comprobantes))
    const rutaAli = ruta.replace(/_CBTE(\.txt)?$/i, '') + '_ALICUOTAS.txt'
    await writeFile(rutaAli.endsWith('.txt') ? rutaAli : `${rutaAli}.txt`, ascii(l.alicuotas))
    // El mismo contenido en Excel, por si el contador lo prefiere.
    await guardarXlsx(`${base}.xlsx`, [
      { nombre: 'Comprobantes', columnas: [{ titulo: 'Renglón (266)', ancho: 100 }], filas: l.comprobantes.split('\r\n').filter(Boolean).map(x => [x]) },
      { nombre: 'Alícuotas', columnas: [{ titulo: 'Renglón (62)', ancho: 70 }], filas: l.alicuotas.split('\r\n').filter(Boolean).map(x => [x]) },
    ]).catch(() => false)
    toast.success(`Libro IVA Digital: ${l.cantidad} comprobantes (archivos de comprobantes y alícuotas)`)
  }
  const excel = async () => {
    const ok = await guardarXlsx(`comprobantes_arca_${r.desde}_a_${r.hasta}.xlsx`, [{
      nombre: 'Comprobantes',
      columnas: [{ titulo: 'Fecha', ancho: 12 }, { titulo: 'Tipo', ancho: 26 }, { titulo: 'Punto de venta', ancho: 8 }, { titulo: 'Número', ancho: 10 }, { titulo: 'Doc.', ancho: 8 }, { titulo: 'Número doc.', ancho: 14, formato: 'texto' },
        { titulo: 'Receptor', ancho: 28 }, { titulo: 'Neto', ancho: 14, formato: 'pesos' }, { titulo: 'IVA', ancho: 14, formato: 'pesos' }, { titulo: 'Exento', ancho: 12, formato: 'pesos' }, { titulo: 'Total', ancho: 14, formato: 'pesos' }, { titulo: 'CAE', ancho: 16, formato: 'texto' }],
      filas: cs.map(c => [fechaLegible(c.fecha), tipoCbte(c.tipoCbte)?.nombre ?? String(c.tipoCbte), c.ptoVta, c.numero ?? 0, NOMBRE_DOC[c.docTipo] ?? String(c.docTipo), c.docNro, c.receptorNombre ?? 'Consumidor final',
        aPesos(c.impNeto), aPesos(c.impIva), aPesos(c.impOpEx), aPesos(c.impTotal), c.cae ?? '']),
    }])
    if (ok) toast.success('Excel guardado')
  }
  const pdf = async () => {
    const d: DatosPDFArca = {
      razonSocial: fiscal.razonSocial, cuit: fiscal.cuit, condicion: NOMBRE_CONDICION[fiscal.condicion], periodo: r.texto, alcance: alcanceParaEncabezado('reportes'),
      kpis: kpis.map(k => ({ t: k.t, v: k.v, d: k.d })), iva: ri ? iva : null, tipos, problemas, medios,
      mono: ri ? null : { meses, proy, categoria: facturacion.categoriaMono }, fecha: new Date().toLocaleString('es-AR'),
    }
    await generarYDescargarPDF(createElement(PDFReporteArca, { d }) as never, `Facturacion-ARCA-${r.desde}-a-${r.hasta}.pdf`)
  }
  const cargarArca = async () => {
    try {
      const a = await elegirArchivo()
      if (!a) return
      const lib = leerLibro(a.nombre, a.bytes)
      const enArca = leerMisComprobantes(lib.tabla(lib.hojas[0]))
      setCruce(cruzar(enArca, cs))
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
  }

  if (!listo) return <div />
  const maxMes = Math.max(1, ...meses.map(m => m.total))
  const alertas: { t: string; b: string; accion: () => void; tono: 'acento' | 'neutro' | 'ok' }[] = []
  if (rev) {
    if (rev.electronicasSinFactura.ids.length) alertas.push({ t: `${rev.electronicasSinFactura.ids.length} cobro${rev.electronicasSinFactura.ids.length === 1 ? '' : 's'} con transferencia, QR o tarjeta sin factura (${$(rev.electronicasSinFactura.monto)}). Lo cobrado por bancos y billeteras le llega informado a ARCA.`, b: 'Facturarlas', accion: () => void facturarlas(), tono: 'acento' })
    if (rev.rechazadas) alertas.push({ t: `${rev.rechazadas} factura${rev.rechazadas === 1 ? '' : 's'} rechazada${rev.rechazadas === 1 ? '' : 's'} por ARCA, para corregir y reintentar.`, b: 'Ver detalle', accion: irFacturacion, tono: 'acento' })
    if (rev.devolucionesSinNC.length) alertas.push({ t: `${rev.devolucionesSinNC.length} devolución${rev.devolucionesSinNC.length === 1 ? '' : 'es'} de ventas facturadas todavía sin nota de crédito.`, b: 'Hacer las notas', accion: () => void hacerNotas(), tono: 'acento' })
    if (ri && rev.facturaAMal.length) alertas.push({ t: `Factura A a ${rev.facturaAMal.map(x => `«${x.cliente}»`).slice(0, 2).join(', ')}${rev.facturaAMal.length > 2 ? '…' : ''}: en su ficha no figura como inscripto ni monotributista. Revisá la condición del cliente.`, b: 'Revisar', accion: () => useNavigationStore.getState().setModule('clientes'), tono: 'acento' })
    if (!ri && proy.tope) alertas.push({ t: `Vas por el ${proy.pct} % del tope de tu categoría.${mesDeRecategorizacion() ? ' Se acerca la recategorización: hablalo con tu contador.' : ''}`, b: 'Ver proyección', accion: () => monoRef.current?.scrollIntoView({ behavior: 'smooth' }), tono: proy.pct >= 80 ? 'acento' : 'neutro' })
    alertas.push(rev.grandesSinIdentificar
      ? { t: `${rev.grandesSinIdentificar} venta${rev.grandesSinIdentificar === 1 ? '' : 's'} de $ 10.000.000 o más sin identificar al cliente.`, b: 'Ver ventas', accion: () => useNavigationStore.getState().setModule('reportes'), tono: 'acento' }
      : { t: 'Ninguna venta de $ 10.000.000 o más sin identificar al cliente.', b: 'Ver ventas', accion: () => {}, tono: 'ok' })
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Facturación ARCA</h1>
          <p className="mt-1 text-seccion text-texto-2">Facturación ARCA · {r.texto} · CUIT {formatoCuit(fiscal.cuit)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton onClick={() => void (ri ? libro() : excel())}><FileDown size={14} />{ri ? 'Libro IVA Digital (ventas)' : 'Exportar para el contador'}</Boton>
          <Boton onClick={() => void excel()}><FileDown size={14} />Exportar Excel</Boton>
          <Boton principal onClick={() => void pdf()}><FileDown size={14} />PDF para el contador</Boton>
        </div>
      </header>

      <section aria-label="Filtros" className="flex flex-wrap items-end gap-3">
        <label className={etiqueta}>Período
          <select value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)} className={cn(campo, 'w-48')}>
            <option value="mes">{rango('mes', '', '').texto.replace(/^./, x => x.toUpperCase())}</option>
            <option value="ant">{rango('ant', '', '').texto.replace(/^./, x => x.toUpperCase())}</option>
            <option value="12">Últimos 12 meses</option>
            <option value="anio">Año {new Date().getFullYear()}</option>
            <option value="custom">Elegir fechas…</option>
          </select>
        </label>
        {periodo === 'custom' && <>
          <label className={etiqueta}>Desde<input type="date" value={desdeC} onChange={e => setDesdeC(e.target.value)} className={cn(campo, 'w-40')} /></label>
          <label className={etiqueta}>Hasta<input type="date" value={hastaC} onChange={e => setHastaC(e.target.value)} className={cn(campo, 'w-40')} /></label>
        </>}
        <label className={etiqueta}>Punto de venta
          <select value={pv ?? ''} onChange={e => setPv(e.target.value ? Number(e.target.value) : null)} className={cn(campo, 'w-56')}>
            <option value="">Todos</option>
            {pvs.map(p => <option key={p.pto_vta} value={p.pto_vta}>{String(p.pto_vta).padStart(4, '0')}{p.nombre ? ` · ${p.nombre}` : ''}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Tipo de comprobante
          <select value={familia ?? ''} onChange={e => setFamilia((e.target.value || null) as Familia | null)} className={cn(campo, 'w-48')}>
            <option value="">Todos</option><option value="factura">Facturas</option><option value="nc">Notas de crédito</option><option value="nd">Notas de débito</option><option value="recibo">Recibos</option>
          </select>
        </label>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{kpis.map(k => <Kpi key={k.t} {...k} />)}</div>

      {!ri && (
        <section ref={monoRef} aria-label="Monotributo" className={cn(panel, 'flex flex-col gap-3 p-5')}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div><h2 className="text-[15px] font-semibold">Monotributo · facturado en los últimos 12 meses</h2>
              <p className="text-[12.5px] text-texto-2">Lo que mira ARCA para tu categoría. La recategorización es en enero y en julio.</p></div>
            <span className="text-[13px]">Categoría actual <strong>{facturacion.categoriaMono || '—'}</strong> · tope <strong className="font-mono">{tope ? $(tope) : 'sin cargar'}</strong></span>
          </div>
          {!facturacion.categoriaMono && <p className="text-[12.5px] text-texto-3">Elegí tu categoría en Configuración → Facturación para ver cuánto te queda.</p>}
          {facturacion.categoriaMono && !tope && <p className="text-[12.5px] text-texto-3">Todavía no están cargados los topes de las categorías (se bajan de internet).</p>}
          <div className="flex h-44 items-end gap-2">
            {meses.map((m, i) => (
              <div key={m.mes} title={`${m.etiqueta}: ${$(m.total)}`} className="flex flex-1 flex-col items-center gap-1">
                <span className="font-mono text-[10.5px] text-texto-2">{(m.total / 100000000).toLocaleString('es-AR', { maximumFractionDigits: 1 })}</span>
                <span className="w-full rounded-t-[6px]" style={{ height: `${Math.max(2, (m.total / maxMes) * 140)}px`, background: i === meses.length - 1 ? tokens.colores.acento : tokens.colores.texto }} />
                <span className="font-mono text-[11px] text-texto-3">{m.etiqueta}</span>
              </div>
            ))}
          </div>
          <span className="text-[11px] text-texto-3">En millones de pesos.</span>
          <div className="grid grid-cols-3 gap-3 text-[13px]">
            <div className="rounded-tarjeta bg-fondo p-3"><div className="text-texto-3">Acumulado 12 meses</div><div className="font-mono text-[18px] font-semibold">{$(proy.acumulado)}</div><div className="text-texto-2">{tope ? `${proy.pct} % del tope` : '—'}</div></div>
            <div className="rounded-tarjeta bg-fondo p-3"><div className="text-texto-3">Te queda para facturar</div><div className="font-mono text-[18px] font-semibold">{tope ? $(proy.queda) : '—'}</div><div className="text-texto-2">antes de pasarte de categoría</div></div>
            <div className="rounded-tarjeta bg-fondo p-3"><div className="text-texto-3">Proyección</div><div className="text-[18px] font-semibold">{!tope ? '—' : proy.llegaEn === 'ya' ? 'Ya pasaste el tope' : proy.llegaEn ?? 'No llegás en 2 años'}</div><div className="text-texto-2">al ritmo de los últimos 3 meses ({$(proy.ritmo)} por mes)</div></div>
          </div>
          {mesDeRecategorizacion() && <p className="rounded-control px-3 py-2 text-[13px]" style={{ background: tokens.agenda.libre.fondo }}>Se acerca la recategorización (enero y julio): revisá con tu contador si seguís en la categoría {facturacion.categoriaMono || 'actual'}.</p>}
        </section>
      )}

      {ri && (
        <section aria-label="IVA ventas" className={cn(panel, 'overflow-hidden')}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4"><h2 className="text-[15px] font-semibold">IVA ventas por alícuota (débito fiscal)</h2><span className="text-[12px] text-texto-2">Lo mismo que va al Libro IVA Digital · las notas de crédito restan</span></div>
          <table className="mt-3 w-full text-[13px]">
            <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
              {['Alícuota', 'Neto gravado', 'IVA', 'Facturas A', 'Facturas B'].map((h, i) => <th key={h} scope="col" className={cn('px-4 py-2.5 font-medium', i && 'text-right')}>{h}</th>)}
            </tr></thead>
            <tbody>
              {[...iva.filas, iva.total].map(x => (
                <tr key={x.alicuota} className={cn('border-b border-borde last:border-0', x.alicuota === 'total' && 'font-semibold')}>
                  <th scope="row" className="px-4 py-2.5 text-left font-normal">{x.alicuota === 'total' ? <strong>Total</strong> : x.alicuota === 'exento' ? 'Exento / no gravado' : `${x.alicuota.replace('.', ',')} %`}</th>
                  <td className="px-4 py-2.5 text-right font-mono">{$(x.neto)}</td><td className="px-4 py-2.5 text-right font-mono">{x.alicuota === 'exento' ? '—' : $(x.iva)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{$(x.enA)}</td><td className="px-4 py-2.5 text-right font-mono">{$(x.enB)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section aria-label="Por tipo de comprobante" className={cn(panel, 'overflow-hidden')}>
        <h2 className="px-5 pt-4 text-[15px] font-semibold">Comprobantes emitidos</h2>
        <table className="mt-3 w-full text-[13px]">
          <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
            {['Tipo', 'Cant.', 'Numeración', 'Total'].map((h, i) => <th key={h} scope="col" className={cn('px-4 py-2.5 font-medium', i && 'text-right')}>{h}</th>)}
          </tr></thead>
          <tbody>
            {tipos.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-texto-3">Sin comprobantes en el período.</td></tr>}
            {tipos.map(t => {
              const nc = tipoCbte(t.tipo)?.familia === 'nc'
              return (
                <tr key={`${t.ptoVta}-${t.tipo}`} className="border-b border-borde last:border-0">
                  <th scope="row" className="px-4 py-2.5 text-left font-normal">{tipoCbte(t.tipo)?.nombre}</th>
                  <td className="px-4 py-2.5 text-right font-mono">{t.cantidad}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{String(t.ptoVta).padStart(4, '0')}-{String(t.desde).padStart(8, '0')} a {t.hasta}</td>
                  <td className="px-4 py-2.5 text-right font-mono" style={nc ? { color: tokens.colores.error } : undefined}>{nc ? '− ' : ''}{$(t.total)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="px-5 py-3 text-[13px]" style={{ color: problemas.length ? tokens.colores.error : tokens.colores.ok }}>
          {problemas.length ? problemas.map(p => p.texto).join(' ') : 'Numeración completa: sin saltos ni números repetidos.'}
        </p>
      </section>

      <section aria-label="Facturado según medio de pago" className={cn(panel, 'flex flex-col gap-3 p-5')}>
        <div><h2 className="text-[15px] font-semibold">Cobrado vs. facturado, por medio de pago</h2>
          <p className="text-[12.5px] text-texto-2">ARCA recibe información de bancos, tarjetas y billeteras. Conviene que lo cobrado por esos medios esté facturado.</p></div>
        {medios.map(m => (
          <div key={m.medio} className="flex flex-col gap-1">
            <span className="text-[13px]"><strong className="font-semibold">{m.nombre}</strong> · {$(m.cobrado)} cobrado · {m.pct} % facturado</span>
            <span className="h-2 w-full rounded-full bg-superficie-suave"><span className="block h-2 rounded-full" style={{ width: `${m.pct}%`, background: m.pct >= 100 ? tokens.colores.ok : m.medio === 'efectivo' ? tokens.colores.texto3 : tokens.colores.acento }} /></span>
          </div>
        ))}
      </section>

      <section aria-label="Para revisar" className={cn(panel, 'flex flex-col gap-2 p-5')}>
        <h2 className="text-[15px] font-semibold">Para revisar</h2>
        {alertas.map((a, i) => (
          <div key={i} className="flex items-center justify-between gap-3 rounded-tarjeta border px-4 py-3 text-[13px]"
            style={{ background: a.tono === 'acento' ? tokens.agenda.libre.fondo : tokens.colores.superficie, borderColor: a.tono === 'acento' ? tokens.agenda.libre.borde : tokens.colores.borde }}>
            <span className="flex items-start gap-2"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: a.tono === 'acento' ? tokens.colores.acento : a.tono === 'ok' ? tokens.colores.ok : tokens.colores.texto3 }} />{a.t}</span>
            {a.tono !== 'ok' && <Boton className="h-8 shrink-0" disabled={ocupado} onClick={a.accion}>{a.b}</Boton>}
          </div>
        ))}
      </section>

      <section aria-label="Cruce con ARCA" className={cn(panel, 'flex flex-col gap-3 p-5')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="text-[15px] font-semibold">Comparar con «Mis Comprobantes» de ARCA</h2>
            <p className="max-w-2xl text-[12.5px] text-texto-2">Descargá el archivo de emitidos desde Mis Comprobantes y cargalo acá: Velora marca lo que está en ARCA y no en Velora (por ejemplo, facturas hechas a mano en la página) y al revés. Solo informa: no cambia nada.</p></div>
          <Boton onClick={() => void cargarArca()}><FileUp size={14} />Cargar archivo de ARCA</Boton>
        </div>
        {cruce && (
          <div className="flex flex-col gap-2 text-[13px]">
            <span><strong>{cruce.coinciden}</strong> coinciden · <strong>{cruce.soloEnArca.length}</strong> están en ARCA y no en Velora · <strong>{cruce.soloEnVelora.length}</strong> están en Velora y no en ARCA{cruce.distintoImporte.length ? ` · ${cruce.distintoImporte.length} con otro importe` : ''}</span>
            {cruce.soloEnArca.slice(0, 20).map(a => <span key={`a${a.tipo}-${a.ptoVta}-${a.numero}`} className="text-texto-2">Solo en ARCA: {tipoCbte(a.tipo)?.nombre ?? a.tipo} {String(a.ptoVta).padStart(4, '0')}-{String(a.numero).padStart(8, '0')}{a.total !== null ? ` · ${$(a.total)}` : ''}{a.receptor ? ` · ${a.receptor}` : ''}</span>)}
            {cruce.soloEnVelora.slice(0, 20).map(c => <span key={`v${c.id}`} className="text-texto-2">Solo en Velora: {tipoCbte(c.tipoCbte)?.nombre} {String(c.ptoVta).padStart(4, '0')}-{String(c.numero).padStart(8, '0')} · {$(c.impTotal)}</span>)}
            {cruce.distintoImporte.slice(0, 20).map(d => <span key={`d${d.velora.id}`} className="text-error">Otro importe: {tipoCbte(d.velora.tipoCbte)?.nombre} {d.velora.numero}: ARCA {$(d.arca.total ?? 0)} · Velora {$(d.velora.impTotal)}</span>)}
          </div>
        )}
      </section>
    </div>
  )
}

export default ReporteArca
