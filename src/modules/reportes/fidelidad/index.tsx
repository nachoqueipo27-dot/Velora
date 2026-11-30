import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { cn } from '../../../lib/utils'
import { formatearPesos } from '../../../lib/dinero'
import { useNegocio } from '../../../hooks/useNegocio'
import { usePDF } from '../../../hooks/usePDF'
import { PERIODOS, nombreMes, reporteFidelidad, type PeriodoFidelidad, type ReporteFidelidad } from '../../../lib/fidelidad/reporte'
import { PDFReporteFidelidad } from '../../../lib/pdf/documentos/PDFReporteFidelidad'
import { EncabezadoReporte, Seccion } from '../comun'
import { panel } from '../../../components/ui/kit'

// Reportes → Fidelidad (Fidelidad.dc.html, vista "reporte"): las 4 cifras, visitas por mes
// (frecuentes y nuevas), quién retiene mejor, mejores clientas, premios canjeados y los servicios
// que más se repiten. El local sale del selector de arriba (multi-local).

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)

const ReporteFidelidadPantalla = () => {
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const [periodo, setPeriodo] = useState<PeriodoFidelidad>('seis')
  const [r, setR] = useState<ReporteFidelidad | null>(null)
  useEffect(() => { setR(null); void reporteFidelidad(periodo).then(setR).catch(e => console.error('reporte de fidelidad', e)) }, [periodo])

  const pdf = async () => r && descargar(<PDFReporteFidelidad negocio={negocio} r={r} fecha={format(new Date(), 'dd/MM/yyyy HH:mm')} />, `Reporte-Fidelidad-${r.desde}-a-${r.hasta}.pdf`)
  const kpis = r ? [
    { t: 'Clientas activas', v: String(r.activas), d: `${r.activas - r.activasAntes >= 0 ? '+' : '−'}${Math.abs(r.activas - r.activasAntes)} contra el período anterior`, ok: r.activas >= r.activasAntes },
    { t: 'Nuevas que vuelven', v: `${pct(r.nuevasVuelven, r.nuevas)} %`, d: 'vuelven en menos de 60 días' },
    { t: 'Cada cuánto vienen', v: r.cadaCuanto ? `${r.cadaCuanto} días` : '—', d: 'promedio de las frecuentes' },
    { t: 'Premios entregados', v: $(r.premios.ahorro), d: `${r.premios.canjes} canjes · ${pct(r.premios.ahorro, r.premios.vendido + r.premios.ahorro)} % de lo vendido` },
  ] : []
  const maxMes = Math.max(1, ...(r?.meses ?? []).map(m => m.frecuentes + m.nuevas))

  return (
    <div className="flex flex-col gap-5" data-ayuda="reporte-fidelidad">
      <EncabezadoReporte titulo="Fidelidad" descripcion="Quién vuelve, cada cuánto, quién retiene mejor y lo que se entregó en premios." onPdf={pdf} generando={generando} deshabilitado={!r} />
      <label className="flex items-center gap-2 self-start text-[13px] text-texto-2">Período
        <select value={periodo} onChange={e => setPeriodo(e.target.value as PeriodoFidelidad)} className="h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-3 text-[13px] text-texto">
          {PERIODOS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      {!r ? <p className="text-[13px] text-texto-3">Calculando…</p> : <>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {kpis.map(k => (
            <div key={k.t} className={cn(panel, 'px-4 py-3.5')}>
              <div className="text-[12.5px] text-texto-2">{k.t}</div>
              <div className="mt-1 font-mono text-[24px] font-semibold tabular-nums">{k.v}</div>
              <div className={cn('text-[12px]', k.ok ? 'text-ok' : 'text-texto-3')}>{k.d}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.5fr_1fr]">
          <Seccion titulo="Visitas por mes" nota="■ Frecuentes · ■ Nuevas">
            <div className="flex h-[200px] items-end gap-3" role="img" aria-label="Visitas por mes, frecuentes y nuevas">
              {r.meses.map(m => (
                <div key={m.mes} className="flex flex-1 flex-col items-center gap-1" title={`${nombreMes(m.mes)}: ${m.frecuentes} de frecuentes y ${m.nuevas} de nuevas`}>
                  <span className="font-mono text-[11px] text-texto-2">{m.frecuentes + m.nuevas}</span>
                  <div className="flex w-full max-w-[44px] flex-col overflow-hidden rounded-[6px]" style={{ height: `${Math.round(((m.frecuentes + m.nuevas) / maxMes) * 150)}px` }}>
                    <div className="bg-info/40" style={{ flex: m.nuevas }} />
                    <div className="bg-ok" style={{ flex: m.frecuentes }} />
                  </div>
                  <span className="font-mono text-[11px] uppercase text-texto-3">{nombreMes(m.mes)}</span>
                </div>
              ))}
            </div>
          </Seccion>
          <Seccion titulo="Quién retiene mejor" nota="Clientas nuevas de cada profesional que volvieron en 60 días.">
            {r.retencion.length === 0 && <p className="text-[13px] text-texto-3">Todavía no hay clientas nuevas para medir.</p>}
            {r.retencion.map(x => (
              <div key={x.profesional} className="flex flex-col gap-1">
                <div className="flex justify-between text-[13px]"><span>{x.profesional}</span><span className="font-mono">{pct(x.volvieron, x.nuevas)} % <span className="text-texto-3">({x.volvieron} de {x.nuevas})</span></span></div>
                <div className="h-2 rounded-pastilla bg-superficie-suave"><div className={cn('h-2 rounded-pastilla', pct(x.volvieron, x.nuevas) >= 60 ? 'bg-ok' : 'bg-acento')} style={{ width: `${pct(x.volvieron, x.nuevas)}%` }} /></div>
              </div>
            ))}
          </Seccion>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Seccion titulo="Mejores clientas">
            {r.mejores.length === 0 && <p className="text-[13px] text-texto-3">Sin visitas en el período.</p>}
            {r.mejores.map(t => <div key={t.nombre} className="flex justify-between border-t border-borde pt-2 text-[13px] first:border-0 first:pt-0"><span>{t.nombre}</span><span className="text-texto-2">{t.visitas} visita{t.visitas === 1 ? '' : 's'}</span></div>)}
          </Seccion>
          <Seccion titulo="Premios canjeados">
            {r.canjes.length === 0 && <p className="text-[13px] text-texto-3">Sin canjes en el período.</p>}
            {r.canjes.map(t => <div key={t.nombre} className="flex justify-between border-t border-borde pt-2 text-[13px] first:border-0 first:pt-0"><span>{t.nombre}</span><span className="font-mono text-texto-2">{t.canjes} · {$(t.ahorro)}</span></div>)}
          </Seccion>
          <Seccion titulo="Servicios que más se repiten">
            {r.repiten.length === 0 && <p className="text-[13px] text-texto-3">Sin servicios en el período.</p>}
            {r.repiten.map(t => <div key={t.servicio} className="flex justify-between border-t border-borde pt-2 text-[13px] first:border-0 first:pt-0"><span>{t.servicio}</span><span className="text-texto-2">{t.cada ? `cada ${t.cada} días` : `${t.veces} veces`}</span></div>)}
          </Seccion>
        </div>
      </>}
    </div>
  )
}

export default ReporteFidelidadPantalla
