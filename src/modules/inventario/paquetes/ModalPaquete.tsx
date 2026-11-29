import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { aCentavos, aPesos, formatearPesos } from '../../../lib/dinero'
import { useEdicion } from '../../../lib/permisos'
import { leerInfoCajas, type LocalDeLicencia } from '../../../lib/miCaja'
import { colorAgenda, listarServicios, textoDuracion, type Servicio } from '../../../lib/agenda/servicios'
import {
  AL_VENCER_TEXTO, FORMA_PAGO_TEXTO, REGLA_FALTA_TEXTO, calcularPaquete, dejarDeVender, guardarPaquete,
  type AlVencer, type DatosPaquete, type FormaPagoPaquete, type Paquete, type ReglaFalta,
} from '../../../lib/agenda/paquetes'
import { Boton, campo, etiqueta } from '../../../components/ui/kit'

// Crear o editar un paquete (39c, PaqueteNuevo.dc.html): un servicio con varias sesiones o varios
// combinados, cómo se fija el precio, cómo se paga, vencimiento, frecuencia, faltas, si se
// comparte, qué pasa al vencer y en qué locales; a la derecha el resumen en vivo y el ticket.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const CANTIDADES = [1, 2, 3, 4, 5, 6, 8, 10, 12]
const VENCE = [{ v: 3, t: '3 meses después de la compra' }, { v: 6, t: '6 meses después de la compra' }, { v: 12, t: '1 año después de la compra' }, { v: 0, t: 'No vence' }]
const CADA = [{ v: 2, t: '2 semanas' }, { v: 3, t: '3 semanas' }, { v: 4, t: '4 semanas' }, { v: 6, t: '6 semanas' }, { v: 0, t: 'Libre' }]

export const VACIO: DatosPaquete = {
  nombre: '', lineas: [], modoPrecio: 'pct', descuentoPct: 15, precioFijo: 0, formaPago: 'todo', venceMeses: 6, frecuenciaSemanas: 4,
  reglaFalta: 'descontar', compartible: false, alVencer: 'perder', locales: null, activo: true,
}

export const datosDe = (p: Paquete): DatosPaquete => ({
  nombre: p.nombre, lineas: p.lineas.map(l => ({ servicioId: l.servicioId, cantidad: l.cantidad })), modoPrecio: p.modoPrecio, descuentoPct: p.descuentoPct,
  precioFijo: p.precio, formaPago: p.formaPago, venceMeses: p.venceMeses, frecuenciaSemanas: p.frecuenciaSemanas, reglaFalta: p.reglaFalta,
  compartible: p.compartible, alVencer: p.alVencer, locales: p.locales, activo: p.activo,
})

export const ModalPaquete = ({ paquete, onCerrar, onGuardado }: { paquete: Paquete | null; onCerrar: () => void; onGuardado: (id: number) => void }) => {
  const ed = useEdicion('inventario')
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [locales, setLocales] = useState<LocalDeLicencia[]>([])
  const [d, setD] = useState<DatosPaquete>(paquete ? datosDe(paquete) : VACIO)
  const [tipo, setTipo] = useState<'uno' | 'combo'>(paquete && paquete.lineas.length > 1 ? 'combo' : 'uno')
  const [fijo, setFijo] = useState(paquete?.modoPrecio === 'fijo' ? String(aPesos(paquete.precio)) : '')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => {
    listarServicios().then(s => { const act = s.filter(x => x.activo); setServicios(act); if (!paquete && act[0]) setD(x => ({ ...x, lineas: [{ servicioId: act[0].id, cantidad: 6 }] })) }).catch(() => setServicios([]))
    leerInfoCajas().then(i => setLocales(i.yo !== 'local' ? i.locales : [])).catch(() => setLocales([]))
  }, [paquete])

  const lineas = tipo === 'uno' ? d.lineas.slice(0, 1) : d.lineas
  const conPrecio = lineas.map(l => ({ ...l, s: servicios.find(s => s.id === l.servicioId) }))
  const c = calcularPaquete(conPrecio.map(l => ({ cantidad: l.cantidad, precioUnit: l.s?.precio ?? 0 })), d.modoPrecio, d.descuentoPct, aCentavos(Number(fijo.replace(',', '.')) || 0))
  const nombreSugerido = useMemo(() => conPrecio.length === 1 ? `${conPrecio[0].s?.nombre ?? 'Servicio'} · ${conPrecio[0].cantidad} sesiones`
    : conPrecio.map(l => `${l.cantidad} ${(l.s?.nombre ?? '').toLowerCase()}`).join(' + '), [conPrecio])
  const nombre = d.nombre || nombreSugerido
  const setLinea = (i: number, cambio: Partial<{ servicioId: number; cantidad: number }>) => setD({ ...d, lineas: d.lineas.map((l, j) => (j === i ? { ...l, ...cambio } : l)) })
  const venceTxt = d.venceMeses ? VENCE.find(v => v.v === d.venceMeses)?.t ?? `${d.venceMeses} meses` : 'No vence'

  const guardar = async () => {
    setGuardando(true)
    try {
      const id = await guardarPaquete({ ...d, nombre, lineas, precioFijo: aCentavos(Number(fijo.replace(',', '.')) || 0) }, paquete?.id ?? null)
      toast.success(paquete ? 'Paquete guardado' : 'Paquete creado: ya aparece en el punto de venta')
      onGuardado(id)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') } finally { setGuardando(false) }
  }
  const dejar = async () => {
    if (!paquete) return
    try { await dejarDeVender(paquete.id); toast.success('Dejó de venderse: quienes lo tienen lo siguen usando'); onGuardado(paquete.id) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo') }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/30 p-6" onMouseDown={onCerrar}>
      <div role="dialog" aria-modal="true" aria-labelledby="pq-tit" onMouseDown={e => e.stopPropagation()}
        className="flex max-h-[92vh] w-[920px] max-w-full flex-col rounded-panel border border-borde bg-superficie text-cuerpo text-texto shadow-lg">
        <div className="flex items-start justify-between gap-3 px-6 pb-3 pt-5">
          <div>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Inventario · Paquetes</div>
            <h2 id="pq-tit" className="mt-1 text-[20px] font-semibold">{paquete ? 'Editar paquete' : 'Nuevo paquete'}</h2>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onCerrar} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave"><X size={18} /></button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[1fr_300px] gap-6 overflow-y-auto px-6 pb-2">
          <div className="flex flex-col gap-4">
            {paquete && paquete.vendidos > 0 && (
              <div className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
                Este paquete ya lo compraron <strong className="font-semibold">{paquete.vendidos} cliente{paquete.vendidos === 1 ? '' : 's'}</strong>. Los cambios valen para las ventas nuevas: a quienes ya lo compraron se les respetan las sesiones, el precio y el vencimiento que tenían.
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className={etiqueta}>Nombre del paquete
                <input value={d.nombre} onChange={e => setD({ ...d, nombre: e.target.value })} placeholder={nombreSugerido} className={campo} />
              </label>
              <label className={etiqueta}>Tipo
                <select value={tipo} onChange={e => setTipo(e.target.value as 'uno' | 'combo')} className={campo}>
                  <option value="uno">Un servicio, varias sesiones</option>
                  <option value="combo">Varios servicios combinados</option>
                </select>
              </label>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[12px] text-texto-2">Qué incluye</span>
              {conPrecio.map((l, i) => (
                <div key={i} className="flex items-center gap-2 rounded-control border border-borde px-3 py-2 text-[13px]">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorAgenda(l.s?.color).punto }} />
                  <select aria-label="Servicio" value={l.servicioId} onChange={e => setLinea(i, { servicioId: Number(e.target.value) })} className="h-8 min-w-0 flex-1 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px]">
                    {servicios.map(s => <option key={s.id} value={s.id}>{s.nombre} · {textoDuracion(s.duracion)} · {$(s.precio)} c/u</option>)}
                  </select>
                  <select aria-label={`Sesiones de ${l.s?.nombre ?? ''}`} value={l.cantidad} onChange={e => setLinea(i, { cantidad: Number(e.target.value) })} className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px]">
                    {CANTIDADES.map(n => <option key={n} value={n}>{n} {n === 1 ? 'sesión' : 'sesiones'}</option>)}
                  </select>
                  <span className="w-24 text-right font-mono">{$((l.s?.precio ?? 0) * l.cantidad)}</span>
                  {tipo === 'combo' && lineas.length > 1 && <button type="button" aria-label={`Quitar ${l.s?.nombre ?? ''}`} onClick={() => setD({ ...d, lineas: d.lineas.filter((_, j) => j !== i) })} className="text-texto-3 hover:text-error"><X size={14} /></button>}
                </div>
              ))}
              {tipo === 'combo' && (
                <select value="" onChange={e => { const id = Number(e.target.value); if (id) setD({ ...d, lineas: [...lineas, { servicioId: id, cantidad: 2 }] }) }} className={campo}>
                  <option value="">+ Agregar otro servicio…</option>
                  {servicios.filter(s => !lineas.some(l => l.servicioId === s.id)).map(s => <option key={s.id} value={s.id}>{s.nombre} · {$(s.precio)}</option>)}
                </select>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className={etiqueta}>Cómo se fija el precio
                <select value={d.modoPrecio} onChange={e => setD({ ...d, modoPrecio: e.target.value as 'pct' | 'fijo' })} className={campo}>
                  <option value="pct">Descuento sobre el precio suelto</option>
                  <option value="fijo">Precio fijo</option>
                </select>
              </label>
              {d.modoPrecio === 'pct' ? (
                <label className={etiqueta}>Descuento
                  <select value={d.descuentoPct} onChange={e => setD({ ...d, descuentoPct: Number(e.target.value) })} className={campo}>
                    {[0, 10, 15, 20, 25, 30].map(n => <option key={n} value={n}>{n ? `${n} %` : 'Sin descuento'}</option>)}
                  </select>
                </label>
              ) : (
                <label className={etiqueta}>Precio del paquete
                  <input value={fijo} onChange={e => setFijo(e.target.value.replace(/[^\d,.]/g, ''))} inputMode="decimal" placeholder="0" className={cn(campo, 'font-mono')} />
                </label>
              )}
              <label className={etiqueta}>Cómo lo paga
                <select value={d.formaPago} onChange={e => setD({ ...d, formaPago: e.target.value as FormaPagoPaquete })} className={campo}>
                  {(Object.keys(FORMA_PAGO_TEXTO) as FormaPagoPaquete[]).map(k => <option key={k} value={k}>{FORMA_PAGO_TEXTO[k]}</option>)}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className={etiqueta}>Vence
                <select value={d.venceMeses ?? 0} onChange={e => setD({ ...d, venceMeses: Number(e.target.value) || null })} className={campo}>
                  {VENCE.map(v => <option key={v.v} value={v.v}>{v.t}</option>)}
                </select>
              </label>
              <label className={etiqueta}>Sesiones cada
                <select value={d.frecuenciaSemanas ?? 0} onChange={e => setD({ ...d, frecuenciaSemanas: Number(e.target.value) || null })} className={campo}>
                  {CADA.map(v => <option key={v.v} value={v.v}>{v.t}{v.v === 4 ? ' (sugerido)' : ''}</option>)}
                </select>
              </label>
              <label className={etiqueta}>Si falta sin avisar
                <select value={d.reglaFalta} onChange={e => setD({ ...d, reglaFalta: e.target.value as ReglaFalta })} className={campo}>
                  {(Object.keys(REGLA_FALTA_TEXTO) as ReglaFalta[]).map(k => <option key={k} value={k}>{REGLA_FALTA_TEXTO[k]}</option>)}
                </select>
              </label>
              <label className={etiqueta}>¿Lo puede usar otra persona?
                <select value={d.compartible ? 'si' : 'no'} onChange={e => setD({ ...d, compartible: e.target.value === 'si' })} className={campo}>
                  <option value="no">No, solo quien lo compró</option><option value="si">Sí, se puede compartir</option>
                </select>
              </label>
              <label className={etiqueta}>Al vencer con sesiones sin usar
                <select value={d.alVencer} onChange={e => setD({ ...d, alVencer: e.target.value as AlVencer })} className={campo}>
                  {(Object.keys(AL_VENCER_TEXTO) as AlVencer[]).map(k => <option key={k} value={k}>{AL_VENCER_TEXTO[k]}</option>)}
                </select>
              </label>
              <label className={etiqueta}>Disponible en
                <select value={d.locales?.[0] ?? ''} onChange={e => setD({ ...d, locales: e.target.value ? [e.target.value] : null })} className={campo} disabled={!locales.length}>
                  <option value="">Todos los locales</option>
                  {locales.map(l => <option key={l.id} value={l.id}>Solo {l.nombre}</option>)}
                </select>
              </label>
            </div>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-0.5 accent-acento" checked={d.activo} onChange={e => setD({ ...d, activo: e.target.checked })} />
              <span>Se puede vender <span className="block text-[12px] text-texto-3">Si lo apagás, deja de aparecer en el punto de venta pero los clientes que lo tienen lo siguen usando.</span></span>
            </label>
          </div>
          <aside className="flex flex-col gap-3 self-start rounded-tarjeta bg-superficie-suave/60 p-4">
            <div className="font-mono text-etiqueta uppercase text-texto-3">Resumen</div>
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px]">
              <dt className="text-texto-2">Sesiones en total</dt><dd className="m-0 text-right font-mono">{c.sesiones}</dd>
              <dt className="text-texto-2">Precio suelto</dt><dd className="m-0 text-right font-mono">{$(c.suelto)}</dd>
              <dt className="text-texto-2">Precio del paquete</dt><dd className="m-0 text-right font-mono font-semibold">{$(c.precio)}</dd>
              <dt className="text-texto-2">Cada sesión sale</dt><dd className="m-0 text-right font-mono">{$(c.valorSesion)}</dd>
              <dt className="text-texto-2">El cliente ahorra</dt><dd className="m-0 text-right font-mono text-ok">{$(c.ahorro)}{c.suelto ? ` (${c.ahorroPct} %)` : ''}</dd>
            </dl>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Así aparece en el ticket</div>
            <div className="rounded-control border border-borde bg-superficie px-3 py-2 font-mono text-[12px] leading-relaxed">
              <div className="flex justify-between gap-2"><span className="truncate">{nombre.length > 30 ? `${nombre.slice(0, 28)}…` : nombre}</span><span>{$(c.precio)}</span></div>
              {conPrecio.map((l, i) => <div key={i} className="text-texto-2">&nbsp;&nbsp;{l.cantidad} × {l.s?.nombre}</div>)}
              <div className="text-texto-2">&nbsp;&nbsp;Vence {venceTxt.replace(' después de la compra', ' desde la compra').toLowerCase()}</div>
            </div>
            <p className="text-[12px] text-texto-3">La comisión de cada profesional se calcula sobre {$(c.valorSesion)} por sesión, el día que la hace.</p>
          </aside>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-borde px-6 py-4">
          {paquete && paquete.vendidos > 0 && paquete.activo ? <Boton peligro onClick={() => void dejar()} {...ed}>Dejar de vender</Boton>
            : <span className="text-[12px] text-texto-3">{paquete ? '' : 'Se guarda en Inventario → Paquetes y aparece en el punto de venta.'}</span>}
          <div className="flex gap-2">
            <Boton onClick={onCerrar}>Cancelar</Boton>
            <Boton principal onClick={() => void guardar()} disabled={guardando || !lineas.length} {...ed}>{guardando ? 'Guardando…' : paquete ? 'Guardar cambios' : 'Crear paquete'}</Boton>
          </div>
        </div>
      </div>
    </div>
  )
}
