import { useEffect, useState } from 'react'
import { BookOpen, Clock, FilePlus, FolderArchive, Hash, List, PenLine } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { listarEmitidos, resumenMes, type DocEmitido } from '../../lib/documentos/emitidos'
import { campo, panel } from '../../components/ui/kit'
import { Sigla, fechaHora, rangoMes, ultimosMeses } from './comun'
import type { Vista } from './index'

// Documentos → inicio (Documentos.dc.html, vista "inicio").

export const InicioDocumentos = ({ ir }: { ir: (v: Vista) => void }) => {
  const meses = ultimosMeses()
  const [mes, setMes] = useState(meses[0].id)
  const [r, setR] = useState<Awaited<ReturnType<typeof resumenMes>> | null>(null)
  const [ultimos, setUltimos] = useState<DocEmitido[]>([])
  useEffect(() => {
    const { desde, hasta } = rangoMes(mes)
    void resumenMes(desde, hasta).then(setR).catch(e => console.error('documentos: resumen', e))
    void listarEmitidos({ desde: '2000-01-01', hasta: '2999-12-31' }).then(l => setUltimos(l.slice(0, 4))).catch(() => {})
  }, [mes])
  const kpis = r ? [
    { t: 'Emitidos este mes', v: r.emitidos.toLocaleString('es-AR'), d: 'todos los documentos' },
    { t: 'Facturado', v: formatearPesos(r.facturado), d: `${r.facturas} factura${r.facturas === 1 ? '' : 's'}` },
    { t: 'Mandados por WhatsApp', v: r.enviados.toLocaleString('es-AR'), d: r.emitidos ? `${Math.round((r.enviados / r.emitidos) * 100)} % de los emitidos` : '—' },
    { t: 'Presupuestos abiertos', v: r.presupuestosAbiertos.toLocaleString('es-AR'), d: `${formatearPesos(r.presupuestosMonto)} sin confirmar` },
  ] : []
  const tiles: { v: Vista; t: string; d: string; Icono: typeof List; c: string }[] = [
    { v: { v: 'emitidos' }, t: 'Emitidos', d: 'Buscá cualquier documento para verlo, reimprimirlo o mandarlo.', Icono: List, c: 'bg-info/10 text-info' },
    { v: { v: 'diseno' }, t: 'Diseño de los documentos', d: 'Logo, color y textos de presupuestos, remitos y recibos.', Icono: PenLine, c: 'bg-acento-suave text-acento' },
    { v: { v: 'sueltos' }, t: 'Documentos sueltos', d: 'Recibos, remitos y constancias sin una venta detrás.', Icono: FilePlus, c: 'bg-acento-suave text-acento-texto' },
    { v: { v: 'contador' }, t: 'Para el contador', d: 'Todo el mes en un ZIP: facturas, Libro IVA y resumen.', Icono: FolderArchive, c: 'bg-alerta-suave text-alerta' },
    { v: { v: 'numeracion' }, t: 'Numeración', d: 'Por qué número va cada documento en cada caja.', Icono: Hash, c: 'bg-superficie-suave text-texto-2' },
    ...(r?.cola ? [{ v: { v: 'emitidos', estado: 'cola' } as Vista, t: 'Esperando a ARCA', d: `${r.cola} factura${r.cola === 1 ? ' se manda' : 's se mandan'} cuando vuelva internet.`, Icono: Clock, c: 'bg-acento-suave text-acento' }]
      : [{ v: { v: 'ayuda' } as Vista, t: 'Cómo se usa', d: 'Reenviar por WhatsApp, todo el mes para el contador y más.', Icono: BookOpen, c: 'bg-superficie-suave text-texto-2' }]),
  ]
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4 px-1 pt-2">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight">Documentos</h1>
          <p className="mt-1 text-[14px] text-texto-2">Todo lo que Velora emitió, cómo se ve cada documento y lo que le mandás al contador.</p>
        </div>
        <label className="flex items-center gap-2 text-[13px] text-texto-2">Mes
          <select value={mes} onChange={e => setMes(e.target.value)} className={cn(campo, 'h-[38px] w-48')}>{meses.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
        </label>
      </header>
      {!!r?.cola && (
        <div className="flex flex-wrap items-center gap-3.5 rounded-tarjeta border border-acento/40 bg-acento-suave px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-acento" aria-hidden="true" />
          <span className="min-w-0 flex-[1_1_300px] text-[14px]"><strong className="font-semibold">{r.cola} factura{r.cola === 1 ? '' : 's'} esperando a ARCA.</strong> <span className="text-texto-2">Se mandan solas cuando vuelve internet.</span></span>
          <button type="button" onClick={() => ir({ v: 'emitidos', estado: 'cola' })} className="h-[34px] rounded-full border border-borde-fuerte bg-superficie px-3.5 text-[13px]">Ver cuáles</button>
        </div>
      )}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(k => (
          <div key={k.t} className={cn(panel, 'px-[18px] py-4')}>
            <div className="text-[13px] text-texto-2">{k.t}</div>
            <div className="mt-1.5 font-mono text-[26px] font-semibold tracking-tight tabular-nums">{k.v}</div>
            <div className="mt-0.5 text-[12.5px] text-texto-3">{k.d}</div>
          </div>
        ))}
      </section>
      <section aria-label="Funciones" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {tiles.map(t => (
          <button key={t.t} type="button" onClick={() => ir(t.v)} className={cn(panel, 'flex min-h-[160px] flex-col items-start gap-2.5 p-5 text-left hover:border-borde-fuerte hover:bg-superficie-suave/40')}>
            <span className={cn('flex h-11 w-11 items-center justify-center rounded-[13px]', t.c)}><t.Icono size={22} aria-hidden="true" /></span>
            <span className="text-[17px] font-semibold">{t.t}</span>
            <span className="text-[13.5px] leading-snug text-texto-2">{t.d}</span>
          </button>
        ))}
      </section>
      <section className={cn(panel, 'flex flex-col px-[18px] py-4')}>
        <div className="mb-1.5 flex items-center justify-between"><h2 className="text-[16px] font-semibold">Últimos emitidos</h2>
          <button type="button" onClick={() => ir({ v: 'emitidos' })} className="text-[13px] text-texto-2 hover:text-texto">Ver todos →</button></div>
        {ultimos.length === 0 && <p className="border-t border-borde py-3 text-[13px] text-texto-2">Todavía no hay documentos.</p>}
        {ultimos.map(d => (
          <button key={d.clave} type="button" onClick={() => ir({ v: 'ver', doc: d })} className="flex items-center gap-3 border-t border-borde px-0.5 py-2.5 text-left">
            <Sigla clase={d.clase} />
            <span className="min-w-0 flex-1 truncate text-[14px]"><strong className="font-semibold">{d.nombre}</strong> <span className="font-mono text-[12.5px] text-texto-3">{d.numero}</span> · {d.para}</span>
            <span className="text-[13px] text-texto-3">{fechaHora(d.fecha)}</span>
            <span className="min-w-[90px] text-right font-mono text-[13.5px]">{d.importe === null ? '—' : formatearPesos(d.importe)}</span>
          </button>
        ))}
      </section>
    </>
  )
}
