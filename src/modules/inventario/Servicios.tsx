import { ALICUOTAS } from '../../lib/arca/tipos'
import { getDb } from '../../db'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Plus, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { formatearPesos, aCentavos, aPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { useInventarioStore } from '../../store/inventarioStore'
import { Boton, cabeceraTabla, campo, etiqueta, panel } from '../../components/ui/kit'
import { tokens } from '../../lib/tokens'
import {
  DURACIONES, PREPARACIONES, cantidadInsumo, colorAgenda, duplicarServicio, guardarServicio, iniciales, listarRecursos, listarServicios,
  quienesAtienden, serviciosDelMes, textoDuracion, textoSena, type DatosServicio, type Servicio, type TipoComision, type TipoSena,
} from '../../lib/agenda/servicios'

// Inventario → Servicios (Servicios.dc.html): la tabla y el editor al costado. Los servicios se
// venden en el punto de venta y se agendan en la Agenda; no llevan stock.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })

type Atiende = Awaited<ReturnType<typeof quienesAtienden>>[number]
type Recurso = Awaited<ReturnType<typeof listarRecursos>>[number]

const VACIO: DatosServicio = {
  nombre: '', categoriaId: null, precio: 0, activo: true, duracionMin: 30, preparacionMin: 0, color: 'azul',
  recursoId: null, recursoDesdeMin: null, recursoMin: null, senaTipo: 'no', senaValor: 30, partes: [], insumos: [], profesionales: [],
  descripcionOnline: '', reservaOnline: true, popularOnline: false,
}

const deServicio = (s: Servicio): DatosServicio => ({
  nombre: s.nombre, categoriaId: s.categoriaId, precio: s.precio, activo: s.activo, duracionMin: s.duracionMin, preparacionMin: s.preparacionMin,
  color: s.color, recursoId: s.recursoId, recursoDesdeMin: s.recursoDesdeMin, recursoMin: s.recursoMin, senaTipo: s.senaTipo,
  senaValor: s.senaTipo === 'no' || s.senaTipo === 'total' ? 30 : s.senaValor, requiereConsentimiento: s.requiereConsentimiento, partes: s.partes.map(p => p.id),
  descripcionOnline: s.descripcionOnline, reservaOnline: s.reservaOnline, popularOnline: s.popularOnline,
  insumos: s.insumos.map(i => ({ productoId: i.productoId, cantidad: i.cantidad })),
  profesionales: s.profesionales.map(p => ({ empleadoId: p.empleadoId, comisionTipo: p.comisionTipo, comisionValor: p.comisionValor })),
})

const Avatar = ({ nombre, color, chico }: { nombre: string; color: string; chico?: boolean }) => {
  const c = colorAgenda(color)
  return (
    <span title={nombre} style={{ background: c.fondo, color: c.texto }}
      className={cn('flex shrink-0 items-center justify-center rounded-full font-semibold', chico ? 'h-7 w-7 text-[11px]' : 'h-8 w-8 text-[12px]')}>
      {iniciales(nombre)}
    </span>
  )
}

export const Servicios = ({ nuevo, onNuevoAbierto }: { nuevo: boolean; onNuevoAbierto: () => void }) => {
  const ed = useEdicion('inventario')
  const { productos, categorias } = useInventarioStore()
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [pros, setPros] = useState<Atiende[]>([])
  const [recursos, setRecursos] = useState<Recurso[]>([])
  const [mes, setMes] = useState<Map<number, { cantidad: number; total: number }>>(new Map())
  const [sel, setSel] = useState<number | 'nuevo' | null>(null)
  const [d, setD] = useState<DatosServicio>(VACIO)
  const [precio, setPrecio] = useState('')
  const [guardando, setGuardando] = useState(false)
  // 40 (ARCA): alícuota de IVA del servicio ('' = la de Configuración → Facturación).
  const [iva, setIva] = useState('')

  const cargar = useCallback(async () => {
    const [s, p, r, m] = await Promise.all([listarServicios(), quienesAtienden(), listarRecursos(), serviciosDelMes()])
    setServicios(s); setPros(p); setRecursos(r); setMes(m)
    return s
  }, [])
  useEffect(() => {
    cargar().then(s => { if (s.length && sel === null) elegir(s[0]) }).catch(e => { console.error('servicios', e); toast.error('No se pudieron leer los servicios') })
  }, [cargar]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (nuevo) { setSel('nuevo'); setD(VACIO); setPrecio(''); onNuevoAbierto() } }, [nuevo, onNuevoAbierto])

  const elegir = (s: Servicio) => { setSel(s.id); setD(deServicio(s)); setPrecio(String(aPesos(s.precio))); setIva(productos.find(p => p.id === s.id)?.alicuotaIva ?? '') }
  const actual = typeof sel === 'number' ? servicios.find(s => s.id === sel) ?? null : null
  const insumosPosibles = useMemo(() => productos.filter(p => p.tipo === 'simple' && p.activo && !p.borrador), [productos])
  const otros = servicios.filter(s => s.id !== sel && s.partes.length === 0)
  const duracionPartes = d.partes.reduce((t, id) => t + (servicios.find(s => s.id === id)?.duracion ?? 0), 0)

  const guardar = async () => {
    setGuardando(true)
    try {
      const id = await guardarServicio({ ...d, precio: aCentavos(Number(precio.replace(',', '.')) || 0) }, typeof sel === 'number' ? sel : null)
      await (await getDb()).execute('UPDATE productos SET alicuota_iva = ? WHERE id = ?', [iva || null, id])
      void useInventarioStore.getState().cargarProductos()
      const lista = await cargar()
      const s = lista.find(x => x.id === id)
      if (s) elegir(s)
      toast.success('Servicio guardado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') } finally { setGuardando(false) }
  }
  const duplicar = async () => {
    if (!actual) return
    try { const id = await duplicarServicio(actual); const lista = await cargar(); const s = lista.find(x => x.id === id); if (s) elegir(s); toast.success('Servicio duplicado') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo duplicar') }
  }

  const proDe = (empleadoId: number) => d.profesionales.find(p => p.empleadoId === empleadoId)
  const setPro = (empleadoId: number, tipo: TipoComision | 'no', valor?: number) => setD(x => {
    const resto = x.profesionales.filter(p => p.empleadoId !== empleadoId)
    if (tipo === 'no') return { ...x, profesionales: resto }
    const prev = x.profesionales.find(p => p.empleadoId === empleadoId)
    return { ...x, profesionales: [...resto, { empleadoId, comisionTipo: tipo, comisionValor: valor ?? (tipo === prev?.comisionTipo ? prev.comisionValor : 0) }] }
  })
  const color = colorAgenda(d.color)

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section aria-label="Servicios" className={cn(panel, 'min-w-0 flex-[999_1_620px] overflow-x-auto')}>
        <table className="w-full min-w-[620px] border-collapse text-[13px] tabular-nums">
          <thead>
            <tr className={cabeceraTabla}>
              <th className="px-[18px] py-3 font-normal">Servicio</th>
              <th className="px-2 py-3 font-normal">Duración</th>
              <th className="px-2 py-3 text-right font-normal">Precio</th>
              <th className="px-2 py-3 font-normal">Seña</th>
              <th className="px-2 py-3 font-normal">Quién lo hace</th>
              <th className="px-[18px] py-3 text-right font-normal">Este mes</th>
            </tr>
          </thead>
          <tbody>
            {servicios.length === 0 && (
              <tr><td colSpan={6} className="px-[18px] py-10 text-center text-texto-3">Todavía no hay servicios. Tocá «Nuevo servicio» para cargar el primero.</td></tr>
            )}
            {servicios.map(s => {
              const c = colorAgenda(s.color)
              const m = mes.get(s.id)
              return (
                <tr key={s.id} onClick={() => elegir(s)} className={cn('cursor-pointer border-t border-borde', s.id === sel ? 'bg-acento-suave/50' : 'hover:bg-superficie-suave/60', !s.activo && 'opacity-60')}>
                  <td className="px-[18px] py-3">
                    <span className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.punto }} />
                      <span className="min-w-0">
                        <span className="block font-medium">{s.nombre}{!s.activo && <span className="ml-1.5 text-[12px] font-normal text-texto-3">inactivo</span>}</span>
                        <span className="block text-[12px] text-texto-3">
                          {s.partes.length ? `Combinado · suma ${s.partes.map(p => p.nombre).join(' y ')}` : s.categoriaNombre || 'Sin categoría'}
                          {s.recursoNombre ? ` · usa ${s.recursoNombre}` : ''}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="px-2 py-3">{textoDuracion(s.duracion)}{s.preparacionMin > 0 && <span className="block text-[12px] text-texto-3">+ {s.preparacionMin} min de limpieza</span>}</td>
                  <td className="px-2 py-3 text-right font-mono">{$(s.precio)}</td>
                  <td className="px-2 py-3 text-texto-2">{s.senaTipo === 'no' ? '—' : s.senaTipo === 'pct' ? `${s.senaValor} %` : s.senaTipo === 'fijo' ? $(s.senaValor) : 'Todo'}</td>
                  <td className="px-2 py-3"><span className="flex -space-x-1.5">{s.profesionales.map(p => <Avatar key={p.empleadoId} chico nombre={p.nombre} color={pros.find(x => x.id === p.empleadoId)?.color ?? 'azul'} />)}{!s.profesionales.length && <span className="text-texto-3">—</span>}</span></td>
                  <td className="px-[18px] py-3 text-right font-mono text-texto-2">{m ? `${m.cantidad.toLocaleString('es-AR')} · ${$(m.total)}` : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      {sel !== null && (
        <aside aria-label="Editar servicio" className={cn(panel, 'flex max-w-[400px] flex-[1_1_340px] flex-col gap-4 p-5')}>
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: color.fondo }}><span className="h-3 w-3 rounded-full" style={{ background: color.punto }} /></span>
            <div className="min-w-0">
              <div className="font-mono text-etiqueta uppercase text-texto-3">{sel === 'nuevo' ? 'Nuevo servicio' : 'Editar servicio'}</div>
              <div className="truncate text-[18px] font-semibold">{d.nombre || 'Sin nombre'}</div>
            </div>
          </div>

          <label className={etiqueta}>Nombre
            <input value={d.nombre} onChange={e => setD({ ...d, nombre: e.target.value })} placeholder="Corte, Color, Limpieza facial…" className={campo} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={etiqueta}>Precio
              <input value={precio} onChange={e => setPrecio(e.target.value.replace(/[^\d,.]/g, ''))} inputMode="decimal" placeholder="0" className={cn(campo, 'font-mono')} />
            </label>
            <label className={etiqueta}>Limpieza después
              <select value={d.preparacionMin} onChange={e => setD({ ...d, preparacionMin: Number(e.target.value) })} className={campo}>
                {PREPARACIONES.map(m => <option key={m} value={m}>{m ? `${m} min` : 'Sin limpieza'}</option>)}
              </select>
            </label>
          </div>
          <label className={etiqueta}>Duración
            <select value={d.duracionMin ?? ''} onChange={e => setD({ ...d, duracionMin: e.target.value ? Number(e.target.value) : null })} className={campo}>
              {d.partes.length > 0 && <option value="">La suma de sus partes ({textoDuracion(duracionPartes || 30)})</option>}
              {DURACIONES.map(m => <option key={m} value={m}>{textoDuracion(m)}</option>)}
            </select>
            <span className="text-[12px] text-texto-3">Lo que ocupa en la agenda. La limpieza se suma después y no se le cobra al cliente.</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={etiqueta}>Categoría
              <select value={d.categoriaId ?? ''} onChange={e => setD({ ...d, categoriaId: e.target.value ? Number(e.target.value) : null })} className={campo}>
                <option value="">Sin categoría</option>
                {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label className={etiqueta}>Color en la agenda
              <select value={d.color} onChange={e => setD({ ...d, color: e.target.value })} className={campo}>
                {tokens.agenda.colores.map(c => <option key={c.id} value={c.id}>{c.id[0].toUpperCase() + c.id.slice(1)}</option>)}
              </select>
            </label>
          </div>

          <label className={etiqueta}>Combinado
            <select value="" onChange={e => { const id = Number(e.target.value); if (id) setD({ ...d, partes: [...d.partes, id], duracionMin: d.partes.length ? d.duracionMin : null }) }} className={campo}>
              <option value="">{d.partes.length ? '+ Sumar otro servicio…' : 'No es un combinado · sumar un servicio…'}</option>
              {otros.filter(s => !d.partes.includes(s.id)).map(s => <option key={s.id} value={s.id}>{s.nombre} · {textoDuracion(s.duracion)}</option>)}
            </select>
            {d.partes.length > 0 && (
              <span className="flex flex-wrap gap-1.5">
                {d.partes.map(id => (
                  <span key={id} className="flex items-center gap-1 rounded-pastilla border border-borde px-2 py-0.5 text-[12px] text-texto">
                    {servicios.find(s => s.id === id)?.nombre}
                    <button type="button" aria-label="Quitar" onClick={() => setD({ ...d, partes: d.partes.filter(x => x !== id), duracionMin: d.partes.length === 1 && d.duracionMin === null ? 30 : d.duracionMin })}><X size={11} /></button>
                  </span>
                ))}
              </span>
            )}
            <span className="text-[12px] text-texto-3">Un combinado ("Corte + color") suma las duraciones de sus partes, salvo que le pongas una propia.</span>
          </label>

          <div className="flex flex-col gap-2">
            <span className="text-[12px] text-texto-2">Quién lo hace y su comisión</span>
            {pros.length === 0 && <p className="rounded-control bg-superficie-suave px-3 py-2 text-[12px] text-texto-3">Nadie atiende turnos todavía: marcalo en Empleados, en la ficha de cada uno («Atiende turnos»).</p>}
            {pros.map(p => {
              const actualPro = proDe(p.id)
              const tipo = actualPro?.comisionTipo ?? 'no'
              return (
                <div key={p.id} className={cn('flex flex-wrap items-center gap-2 rounded-control border px-2.5 py-2', actualPro ? 'border-borde bg-superficie' : 'border-borde bg-superficie-suave/50')}>
                  <Avatar chico nombre={p.nombre} color={p.color} />
                  <span className={cn('min-w-0 flex-1 text-[13px]', !actualPro && 'text-texto-3')}>{p.nombre}</span>
                  <select aria-label={`Comisión de ${p.nombre}`} value={tipo} onChange={e => setPro(p.id, e.target.value as TipoComision | 'no')} className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 text-[12px]">
                    <option value="no">No lo hace</option>
                    <option value="general">Su comisión general{p.comisionPct != null ? ` (${p.comisionPct} %)` : ''}</option>
                    <option value="pct">Un % propio</option>
                    <option value="fijo">Monto fijo</option>
                  </select>
                  {(tipo === 'pct' || tipo === 'fijo') && (
                    <input aria-label="Valor de la comisión" inputMode="decimal" className="h-8 w-20 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[12px]"
                      value={tipo === 'fijo' ? String(aPesos(actualPro?.comisionValor ?? 0)) : String(actualPro?.comisionValor ?? 0)}
                      onChange={e => { const n = Number(e.target.value.replace(',', '.')) || 0; setPro(p.id, tipo, tipo === 'fijo' ? aCentavos(n) : Math.min(100, n)) }} />
                  )}
                </div>
              )
            })}
            <span className="text-[12px] text-texto-3">La comisión propia del servicio pisa la general del profesional. Se calcula al cobrar.</span>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between"><span className="text-[12px] text-texto-2">Insumos que descuenta</span></div>
            {d.insumos.map((i, k) => {
              const p = productos.find(x => x.id === i.productoId)
              return (
                <div key={i.productoId} className="flex items-center gap-2 rounded-control border border-borde px-2.5 py-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{p?.nombre ?? 'Producto'}</span>
                  <input aria-label="Cantidad" inputMode="decimal" value={String(i.cantidad)} className="h-8 w-20 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[12px]"
                    onChange={e => { const n = Number(e.target.value.replace(',', '.')); setD({ ...d, insumos: d.insumos.map((x, j) => (j === k ? { ...x, cantidad: Number.isFinite(n) ? n : 0 } : x)) }) }} />
                  <span className="w-28 text-[12px] text-texto-3">{p ? `${cantidadInsumo({ cantidad: i.cantidad, unidad: p.unidadMedida }).replace(/^[\d.,]+ ?/, '')} · quedan ${cantidadInsumo({ cantidad: p.stock, unidad: p.unidadMedida })}` : ''}</span>
                  <button type="button" aria-label="Quitar insumo" onClick={() => setD({ ...d, insumos: d.insumos.filter((_, j) => j !== k) })} className="text-texto-3 hover:text-error"><X size={14} /></button>
                </div>
              )
            })}
            <select value="" onChange={e => { const id = Number(e.target.value); if (id) setD({ ...d, insumos: [...d.insumos, { productoId: id, cantidad: 1 }] }) }} className={campo}>
              <option value="">{d.insumos.length ? '+ Agregar otro insumo…' : 'No descuenta nada del stock · agregar un insumo…'}</option>
              {insumosPosibles.filter(p => !d.insumos.some(i => i.productoId === p.id)).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
            <span className="text-[12px] text-texto-3">Al cobrar el servicio se descuentan del stock de este local («Consumo de servicio»). Si falta, avisa pero no frena el cobro.</span>
          </div>

          <div className="flex flex-col gap-2">
            <label className={etiqueta}>Recurso que usa
              <select value={d.recursoId ?? ''} onChange={e => setD({ ...d, recursoId: e.target.value ? Number(e.target.value) : null })} className={campo}>
                <option value="">Ninguno</option>
                {recursos.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
            </label>
            {d.recursoId && (
              <div className="grid grid-cols-2 gap-3">
                <label className={etiqueta}>Lo usa
                  <select value={d.recursoDesdeMin === null ? 'todo' : String(d.recursoDesdeMin)} onChange={e => setD({ ...d, recursoDesdeMin: e.target.value === 'todo' ? null : Number(e.target.value), recursoMin: e.target.value === 'todo' ? null : d.recursoMin ?? 15 })} className={campo}>
                    <option value="todo">Todo el turno</option>
                    {[0, 5, 10, 15, 20, 30, 45, 60, 75, 90].map(m => <option key={m} value={m}>Desde el minuto {m}</option>)}
                  </select>
                </label>
                {d.recursoDesdeMin !== null && (
                  <label className={etiqueta}>Durante
                    <select value={d.recursoMin ?? 15} onChange={e => setD({ ...d, recursoMin: Number(e.target.value) })} className={campo}>
                      {[5, 10, 15, 20, 30, 45, 60, 90].map(m => <option key={m} value={m}>{m} min</option>)}
                    </select>
                  </label>
                )}
              </div>
            )}
            <span className="text-[12px] text-texto-3">Un recurso (sillón de lavado, camilla, equipo láser) no se reserva dos veces a la vez. Se cargan en Configuración → Agenda.</span>
          </div>

          <label className={etiqueta}>IVA del servicio
            <select value={iva} onChange={e => setIva(e.target.value)} className={campo}>
              <option value="">La de siempre</option>
              {ALICUOTAS.map(a => <option key={a.id} value={a.id}>{a.t}</option>)}
            </select>
            <span className="text-[12px] text-texto-3">La alícuota con la que se factura en ARCA. «La de siempre» usa la de Configuración → Facturación.</span>
          </label>

          <div className="flex flex-col gap-2 rounded-tarjeta bg-superficie-suave/60 p-3">
            <label className={etiqueta}>Seña al reservar
              <select value={d.senaTipo} onChange={e => setD({ ...d, senaTipo: e.target.value as TipoSena })} className={campo}>
                <option value="no">Sin seña</option>
                <option value="pct">Un % del precio</option>
                <option value="fijo">Monto fijo</option>
                <option value="total">Todo por adelantado</option>
              </select>
            </label>
            {d.senaTipo === 'pct' && (
              <select aria-label="Porcentaje de la seña" value={d.senaValor} onChange={e => setD({ ...d, senaValor: Number(e.target.value) })} className={campo}>
                {[10, 20, 25, 30, 40, 50].map(n => <option key={n} value={n}>{n} %</option>)}
              </select>
            )}
            {d.senaTipo === 'fijo' && (
              <input aria-label="Monto de la seña" inputMode="decimal" className={cn(campo, 'font-mono')} value={String(aPesos(d.senaValor))}
                onChange={e => setD({ ...d, senaValor: aCentavos(Number(e.target.value.replace(',', '.')) || 0) })} />
            )}
            <span className="text-[12px] text-texto-2">{textoSena({ ...d, precio: aCentavos(Number(precio.replace(',', '.')) || 0) }, $)}</span>
            <span className="text-[12px] text-texto-3">Es lo que se propone al dar el turno; se puede cambiar en cada turno.</span>
          </div>

          <div className="flex flex-col gap-2 rounded-tarjeta bg-superficie-suave/60 p-3">
            <span className="text-[12px] font-medium text-texto-2">Reservas online</span>
            <label className={etiqueta}>Descripción para la web
              <textarea rows={2} maxLength={200} value={d.descripcionOnline ?? ''} onChange={e => setD({ ...d, descripcionOnline: e.target.value })}
                placeholder="Ej.: Corte a tijera o máquina, con lavado." className={cn(campo, 'h-auto py-2')} />
              <span className="text-[12px] text-texto-3">La línea que ve el cliente debajo del nombre en tu página de reservas.</span>
            </label>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-0.5 accent-acento" checked={d.reservaOnline !== false} onChange={e => setD({ ...d, reservaOnline: e.target.checked })} />
              <span>Reservable online<span className="block text-[12px] text-texto-3">Si lo desmarcás, se sigue dando en el local pero no aparece en tu página.</span></span>
            </label>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-0.5 accent-acento" checked={!!d.popularOnline} onChange={e => setD({ ...d, popularOnline: e.target.checked })} />
              <span>Lo más pedido<span className="block text-[12px] text-texto-3">Aparece primero en tu página, con la marca «Lo más pedido».</span></span>
            </label>
          </div>

          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5 accent-acento" checked={!!d.requiereConsentimiento} onChange={e => setD({ ...d, requiereConsentimiento: e.target.checked })} />
            <span>Requiere consentimiento<span className="block text-[12px] text-texto-3">El turno avisa si el cliente no tiene un consentimiento firmado cargado en su ficha.</span></span>
          </label>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="accent-acento" checked={d.activo} onChange={e => setD({ ...d, activo: e.target.checked })} />
            Activo <span className="text-[12px] text-texto-3">· si lo desmarcás, no se ofrece en la agenda ni en el punto de venta</span>
          </label>

          <div className="flex flex-wrap gap-2">
            <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : sel === 'nuevo' ? 'Crear servicio' : 'Guardar cambios'}</Boton>
            {actual && <Boton onClick={() => void duplicar()} {...ed}><Copy size={14} />Duplicar</Boton>}
            {sel === 'nuevo' && <Boton onClick={() => { setSel(null); if (servicios[0]) elegir(servicios[0]) }}>Cancelar</Boton>}
          </div>
        </aside>
      )}
      {sel === null && servicios.length === 0 && (
        <Boton principal onClick={() => { setSel('nuevo'); setD(VACIO) }} {...ed}><Plus size={14} />Nuevo servicio</Boton>
      )}
    </div>
  )
}
