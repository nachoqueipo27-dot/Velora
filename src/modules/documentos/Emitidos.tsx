import { useEffect, useMemo, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { esMultilocal, useAlcanceStore } from '../../lib/alcance'
import { listarEmitidos, type ClaseDoc, type DocEmitido, type FiltroEmitidos } from '../../lib/documentos/emitidos'
import { guardarVarios, imprimirDoc, imprimirVarios } from '../../lib/documentos/acciones'
import { Boton, campo, panel } from '../../components/ui/kit'
import { Chip, Sigla, fechaHora } from './comun'
import type { Vista } from './index'

// Documentos → Emitidos (Documentos.dc.html, vista "emitidos"): búsqueda, tipo, estado, período y
// local; selección múltiple para imprimir o guardar varios juntos.

type Periodo = 'mes' | 'anterior' | 'tres' | 'fechas'
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
function rango(p: Periodo, desde: string, hasta: string) {
  const h = new Date()
  if (p === 'mes') return { desde: iso(new Date(h.getFullYear(), h.getMonth(), 1)), hasta: iso(h) }
  if (p === 'anterior') return { desde: iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)), hasta: iso(new Date(h.getFullYear(), h.getMonth(), 0)) }
  if (p === 'tres') return { desde: iso(new Date(h.getFullYear(), h.getMonth() - 2, 1)), hasta: iso(h) }
  return { desde: desde || iso(h), hasta: hasta || iso(h) }
}
const POR_PAGINA = 100

export const Emitidos = ({ ir, estadoInicial }: { ir: (v: Vista) => void; estadoInicial?: FiltroEmitidos['estado'] }) => {
  const info = useAlcanceStore(s => s.info)
  const [q, setQ] = useState('')
  const [clase, setClase] = useState<ClaseDoc | 'todos'>('todos')
  const [estado, setEstado] = useState<FiltroEmitidos['estado']>(estadoInicial ?? 'todos')
  const [periodo, setPeriodo] = useState<Periodo>(estadoInicial === 'cola' ? 'tres' : 'mes')
  const [desde, setDesde] = useState(''), [hasta, setHasta] = useState('')
  const [local, setLocal] = useState('')
  const [docs, setDocs] = useState<DocEmitido[] | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [ocupado, setOcupado] = useState<string | null>(null)
  useEffect(() => { void useAlcanceStore.getState().cargar() }, [])
  useEffect(() => {
    let vivo = true
    const r = rango(periodo, desde, hasta)
    const t = setTimeout(() => {
      void listarEmitidos({ ...r, clase, estado, local: local || null, q }).then(l => { if (vivo) { setDocs(l); setSel(new Set()) } }).catch(e => { console.error('emitidos', e); if (vivo) setDocs([]) })
    }, 200)
    return () => { vivo = false; clearTimeout(t) }
  }, [q, clase, estado, periodo, desde, hasta, local])
  const visibles = useMemo(() => (docs ?? []).slice(0, POR_PAGINA), [docs])
  const elegidos = visibles.filter(d => sel.has(d.clave))
  const marcar = (k: string) => setSel(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const imprimir = async (d: DocEmitido) => {
    const r = await imprimirDoc(d, d.tipo === 'ticket' || d.tipo === 'factura' ? 'ticketera' : 'a4')
    if (!r.ok) toast.error(r.mensaje ?? 'No se pudo imprimir'); else toast.success('Listo')
  }
  const sel_ = 'flex flex-col gap-1.5 text-[12.5px] text-texto-2'
  return (
    <>
      <section aria-label="Filtros" className={cn(panel, 'flex flex-wrap items-end gap-2.5 px-4 py-3.5')}>
        <label className={cn(sel_, 'min-w-[220px] flex-[1_1_240px]')}>Buscar
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Número, cliente o CUIT" className={campo} />
        </label>
        <label className={sel_}>Tipo
          <select value={clase} onChange={e => setClase(e.target.value as ClaseDoc | 'todos')} className={cn(campo, 'min-w-[180px]')}>
            <option value="todos">Todos</option><option value="factura">Facturas y notas</option><option value="presupuesto">Presupuestos</option><option value="ot">Órdenes de trabajo</option>
            <option value="remito">Remitos</option><option value="recibo">Recibos</option><option value="otros">Consentimientos y otros</option><option value="ticket">Tickets no fiscales</option>
          </select>
        </label>
        <label className={sel_}>Estado
          <select value={estado} onChange={e => setEstado(e.target.value as FiltroEmitidos['estado'])} className={cn(campo, 'min-w-[150px]')}>
            <option value="todos">Todos</option><option value="cola">En cola de ARCA</option><option value="sin_enviar">Sin enviar</option><option value="anulados">Anulados</option>
          </select>
        </label>
        <label className={sel_}>Período
          <select value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)} className={cn(campo, 'min-w-[140px]')}>
            <option value="mes">Este mes</option><option value="anterior">Mes anterior</option><option value="tres">Últimos 3 meses</option><option value="fechas">Elegir fechas…</option>
          </select>
        </label>
        {periodo === 'fechas' && <>
          <label className={sel_}>Desde<input type="date" value={desde} onChange={e => setDesde(e.target.value)} className={cn(campo, 'w-40')} /></label>
          <label className={sel_}>Hasta<input type="date" value={hasta} onChange={e => setHasta(e.target.value)} className={cn(campo, 'w-40')} /></label>
        </>}
        {esMultilocal(info) && (
          <label className={sel_}>Local
            <select value={local} onChange={e => setLocal(e.target.value)} className={cn(campo, 'min-w-[140px]')}>
              <option value="">Todos</option>{info!.locales.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
            </select>
          </label>
        )}
      </section>
      <section aria-label="Documentos emitidos" data-ayuda="lista-emitidos" className={cn(panel, 'overflow-x-auto')}>
        <table className="w-full min-w-[860px] border-collapse text-[14px]">
          <thead><tr className="text-left font-mono text-[11px] tracking-[0.05em] text-texto-3">
            <th scope="col" className="w-10 py-3 pl-4"><span className="sr-only">Elegir</span>
              <input type="checkbox" aria-label="Elegir todos" checked={visibles.length > 0 && elegidos.length === visibles.length} onChange={e => setSel(e.target.checked ? new Set(visibles.map(d => d.clave)) : new Set())} className="h-4 w-4 accent-texto" /></th>
            <th scope="col" className="py-3 pr-2 font-medium">DOCUMENTO</th><th scope="col" className="px-2 py-3 font-medium">PARA</th><th scope="col" className="px-2 py-3 font-medium">FECHA</th>
            <th scope="col" className="px-2 py-3 text-right font-medium">IMPORTE</th><th scope="col" className="px-2 py-3 font-medium">ESTADO</th><th scope="col" className="py-3 pl-2 pr-[18px]" />
          </tr></thead>
          <tbody>
            {docs === null && <tr><td colSpan={7} className="px-4 py-8 text-center text-texto-3">Cargando…</td></tr>}
            {docs?.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-texto-3">No hay documentos con esos filtros.</td></tr>}
            {visibles.map(d => (
              <tr key={d.clave} className="border-t border-borde hover:bg-superficie-suave/50">
                <td className="py-3 pl-4"><input type="checkbox" aria-label={`Elegir ${d.nombre} ${d.numero}`} checked={sel.has(d.clave)} onChange={() => marcar(d.clave)} className="h-4 w-4 accent-texto" /></td>
                <th scope="row" className="py-3 pr-2 text-left font-normal">
                  <span className="flex items-center gap-2.5"><Sigla clase={d.clase} />
                    <span><span className="block font-semibold">{d.nombre}</span><span className="block font-mono text-[12px] text-texto-3">{d.numero}</span></span></span>
                </th>
                <td className="px-2 py-3 text-texto">{d.para}</td>
                <td className="px-2 py-3 text-[13px] text-texto-2">{fechaHora(d.fecha)}</td>
                <td className={cn('px-2 py-3 text-right font-mono', (d.importe ?? 0) < 0 ? 'text-error' : 'text-texto')}>{d.importe === null ? '—' : (d.importe < 0 ? `− ${formatearPesos(-d.importe)}` : formatearPesos(d.importe))}</td>
                <td className="px-2 py-3"><Chip tono={d.tono}>{d.estado}</Chip></td>
                <td className="py-3 pl-2 pr-[18px]">
                  <span className="flex justify-end gap-1.5">
                    <button type="button" onClick={() => ir({ v: 'ver', doc: d })} className="h-8 rounded-full border border-borde-fuerte bg-superficie px-3 text-[12.5px]">Ver</button>
                    <button type="button" onClick={() => void imprimir(d)} className="h-8 rounded-full border border-borde-fuerte bg-superficie px-3 text-[12.5px]">Imprimir</button>
                    <button type="button" aria-label="Enviar por WhatsApp" title="Enviar por WhatsApp" onClick={() => ir({ v: 'ver', doc: d, enviar: true })}
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-borde-fuerte bg-superficie text-ok"><MessageCircle size={15} aria-hidden="true" /></button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-texto-3">
        <span>Mostrando {visibles.length} de {docs?.length ?? 0}</span>
        {elegidos.length > 0 ? (
          <span className="flex items-center gap-2">
            <span className="text-texto-2">{elegidos.length} elegido{elegidos.length === 1 ? '' : 's'}</span>
            <Boton className="h-8" disabled={!!ocupado} onClick={() => { setOcupado('Imprimiendo…'); void imprimirVarios(elegidos).then(n => toast.success(`${n} abierto${n === 1 ? '' : 's'} para imprimir`)).finally(() => setOcupado(null)) }}>Imprimir juntos</Boton>
            <Boton className="h-8" disabled={!!ocupado} onClick={() => { void guardarVarios(elegidos, setOcupado).then(n => { if (n) toast.success(`${n} PDF guardados en un ZIP`) }).catch(e => toast.error(String(e))).finally(() => setOcupado(null)) }}>Guardar juntos</Boton>
            {ocupado && <span>{ocupado}</span>}
          </span>
        ) : <span>Elegí varios para imprimirlos o guardarlos juntos</span>}
      </div>
    </>
  )
}
