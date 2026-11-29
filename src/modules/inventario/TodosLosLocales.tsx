import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRightLeft, Search, Truck } from 'lucide-react'
import { format } from 'date-fns'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { useInventarioStore } from '../../store/inventarioStore'
import { toast } from '../../store/toastStore'
import { autorizar } from '../../lib/autorizacion'
import { leerInfoCajas, type InfoCajas } from '../../lib/miCaja'
import { enviarTraspaso, listarTraspasos, recibirTraspaso, stockDeTodosLosLocales, type StockLocal, type Traspaso } from '../../lib/traspasos'
import { UNIDAD_ABREVIADA, permiteDecimales, type Producto, type UnidadMedida } from '../../types/inventario'
import { Boton, Dialogo, Segmentado, cabeceraTabla, campo, etiqueta, panel } from '../../components/ui/kit'
import { StockBadge } from './components/StockBadge'

// Inventario → Todos los locales (multi-local, InventarioLocales.dc.html): el stock de cada
// producto en cada local (sumado de los movimientos sincronizados, no de las cachés), el total y
// el aviso de cada local; "Pasar a otro local" y los traspasos en camino.

const cant = (n: number, u: UnidadMedida) =>
  `${n.toLocaleString('es-AR', { maximumFractionDigits: 3 })}${permiteDecimales(u) ? ` ${UNIDAD_ABREVIADA[u]}` : ''}`

function aviso(p: Producto, s: StockLocal | undefined, info: InfoCajas): string {
  const partes: string[] = []
  for (const l of info.locales) {
    const q = s?.porLocal[l.id] ?? 0
    if (q < 0) partes.unshift(`${l.nombre}: stock negativo, revisar`)
    else if (q === 0) partes.push(`${l.nombre}: sin stock`)
    else if (q <= p.stockMinimo) partes.push(`${l.nombre}: stock bajo`)
  }
  return partes[0] ?? '—'
}

export const TodosLosLocales = ({ verCostos, puedeEditar }: { verCostos: boolean; puedeEditar: boolean }) => {
  const productos = useInventarioStore(s => s.productos)
  const [info, setInfo] = useState<InfoCajas | null>(null)
  const [stock, setStock] = useState<Map<number, StockLocal>>(new Map())
  const [traspasos, setTraspasos] = useState<Traspaso[]>([])
  const [alcance, setAlcance] = useState('todos')
  const [busqueda, setBusqueda] = useState('')
  const [pasar, setPasar] = useState<Producto | 'elegir' | null>(null)

  const cargar = useCallback(() => {
    Promise.all([leerInfoCajas(), stockDeTodosLosLocales(), listarTraspasos()])
      .then(([i, s, t]) => { setInfo(i); setStock(s); setTraspasos(t) })
      .catch(e => { console.error('stock de los locales', e); toast.error('No se pudo leer el stock de los locales') })
  }, [])
  useEffect(cargar, [cargar])

  const lista = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return productos.filter(p => p.tipo === 'simple' && !p.borrador && p.activo && (!q || p.nombre.toLowerCase().includes(q) || (p.codigoSku ?? '').toLowerCase().includes(q)))
  }, [productos, busqueda])

  if (!info) return <div className="p-8 text-center text-texto-3">Cargando…</div>
  const locales = info.locales
  const enAlcance = alcance === 'todos' ? locales : locales.filter(l => l.id === alcance)

  // Resumen del alcance elegido.
  let bajo = 0, sin = 0, valor = 0
  const porLocalBajo: Record<string, number> = {}
  for (const p of productos.filter(x => x.tipo === 'simple' && !x.borrador && x.activo)) {
    for (const l of enAlcance) {
      const q = stock.get(p.id)?.porLocal[l.id] ?? 0
      if (q <= 0) sin++
      else if (q <= p.stockMinimo) { bajo++; porLocalBajo[l.nombre] = (porLocalBajo[l.nombre] ?? 0) + 1 }
      if (q > 0) valor += Math.round(q * p.precioCosto)
    }
  }
  const notaBajo = alcance === 'todos'
    ? Object.entries(porLocalBajo).map(([n, c]) => `${n.replace(/^Local\s+/i, '')} ${c}`).join(' · ') || 'Ninguno'
    : `En ${enAlcance[0]?.nombre ?? ''}`
  const enCamino = traspasos.filter(t => t.estado === 'en_camino')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmentado etiqueta="Ver stock de" valor={alcance} onCambiar={setAlcance}
          opciones={[{ id: 'todos', label: 'Todos los locales' }, ...locales.map(l => ({ id: l.id, label: l.nombre }))]} />
        {puedeEditar && <Boton onClick={() => setPasar('elegir')}><ArrowRightLeft size={14} />Pasar a otro local</Boton>}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Dato titulo="Stock bajo" valor={String(bajo)} nota={notaBajo} />
        <Dato titulo="Sin stock" valor={String(sin)} nota="Se puede pasar mercadería de un local a otro" />
        {verCostos && <Dato titulo="Valor del stock a costo" valor={formatearPesos(valor)} nota="Solo lo ve quien puede editar Inventario" />}
      </div>

      {enCamino.length > 0 && (
        <section className={cn(panel, 'flex flex-col gap-1 px-[18px] py-3')}>
          <h3 className="m-0 flex items-center gap-2 text-[15px] font-semibold"><Truck size={15} />En camino</h3>
          {enCamino.map(t => <FilaTraspaso key={t.id} t={t} info={info} puedeEditar={puedeEditar} onCambio={cargar} />)}
        </section>
      )}

      <section className={cn(panel, 'overflow-hidden')}>
        <div className="border-b border-borde px-[18px] py-3">
          <label className="flex h-[38px] max-w-sm items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
            <Search size={14} className="text-texto-3" aria-hidden="true" /><span className="sr-only">Buscar producto</span>
            <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar producto" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-seccion tabular-nums">
            <thead><tr className={cabeceraTabla}>
              <th className="px-[18px] py-3 font-normal">Producto</th>
              {locales.map(l => <th key={l.id} className="px-2 py-3 text-right font-normal">{l.nombre}</th>)}
              <th className="px-2 py-3 text-right font-normal">Total</th>
              <th className="px-[18px] py-3 font-normal">Aviso</th>
            </tr></thead>
            <tbody>
              {lista.length === 0 && <tr><td colSpan={locales.length + 3} className="px-[18px] py-6 text-center text-texto-3">Sin productos.</td></tr>}
              {lista.slice(0, 300).map(p => {
                const s = stock.get(p.id)
                const a = aviso(p, s, info)
                return (
                  <tr key={p.id} className="border-t border-borde">
                    <td className="px-[18px] py-2.5">
                      <div className="font-medium">{p.nombre}</div>
                      {p.codigoSku && <div className="font-mono text-[12px] text-texto-3">{p.codigoSku}</div>}
                    </td>
                    {locales.map(l => {
                      const q = s?.porLocal[l.id] ?? 0
                      return <td key={l.id} className="px-2 py-2.5 text-right"><StockBadge stock={q} stockMinimo={p.stockMinimo} texto={cant(q, p.unidadMedida)} /></td>
                    })}
                    <td className="px-2 py-2.5 text-right font-mono font-semibold">{cant(s?.total ?? 0, p.unidadMedida)}</td>
                    <td className={cn('px-[18px] py-2.5 text-[13px]', a === '—' ? 'text-texto-3' : a.includes('negativo') || a.includes('sin stock') ? 'text-error' : 'text-alerta')}>
                      {a}
                      {puedeEditar && a !== '—' && <button type="button" onClick={() => setPasar(p)} className="ml-2 text-[12px] text-texto-2 underline-offset-2 hover:underline">Pasar</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {lista.length > 300 && <p className="border-t border-borde px-[18px] py-2 text-[12px] text-texto-3">Se muestran 300 de {lista.length}: buscá para ver otros.</p>}
      </section>

      {traspasos.some(t => t.estado === 'recibido') && (
        <section className={cn(panel, 'flex flex-col gap-1 px-[18px] py-3')}>
          <h3 className="m-0 text-[15px] font-semibold">Últimos traspasos</h3>
          {traspasos.filter(t => t.estado === 'recibido').slice(0, 15).map(t => <FilaTraspaso key={t.id} t={t} info={info} puedeEditar={false} onCambio={cargar} />)}
        </section>
      )}

      {pasar && (
        <DialogoPasar info={info} productos={productos.filter(p => p.tipo === 'simple' && !p.borrador && p.activo)} stock={stock}
          inicial={pasar === 'elegir' ? null : pasar} onCerrar={() => setPasar(null)} onListo={() => { setPasar(null); cargar() }} />
      )}
    </div>
  )
}

const Dato = ({ titulo, valor, nota }: { titulo: string; valor: string; nota: string }) => (
  <div className="min-w-0 rounded-tarjeta border border-borde bg-superficie p-4">
    <div className="truncate font-mono text-etiqueta uppercase text-texto-3">{titulo}</div>
    <div className="mt-2 truncate font-mono text-[24px] font-semibold tabular-nums">{valor}</div>
    <div className="mt-1 truncate text-[12px] text-texto-2">{nota}</div>
  </div>
)

/** Un traspaso: si viene a este local y está en camino, "Recibí" con la cantidad real. */
export const FilaTraspaso = ({ t, info, puedeEditar, onCambio }: { t: Traspaso; info: InfoCajas; puedeEditar: boolean; onCambio: () => void }) => {
  const [llego, setLlego] = useState(String(t.cantidad))
  const [guardando, setGuardando] = useState(false)
  const unidad = t.unidad as UnidadMedida
  const meLlega = t.estado === 'en_camino' && t.localDestino === info.localId
  const recibir = async () => {
    const n = Number(llego.replace(',', '.'))
    if (!Number.isFinite(n) || n < 0) { toast.error('Poné cuánto llegó.'); return }
    setGuardando(true)
    try {
      const r = await recibirTraspaso(t.id, n)
      toast.success(r.faltante > 0 ? `Recibido: quedó un faltante de ${cant(r.faltante, unidad)}` : 'Recibido: ya suma al stock de este local')
      onCambio()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo recibir') }
    finally { setGuardando(false) }
  }
  const faltante = t.cantidadRecibida != null ? Math.round((t.cantidad - t.cantidadRecibida) * 1000) / 1000 : 0
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-borde py-2.5 text-[13px] first-of-type:border-0">
      <span className="min-w-0 flex-[1_1_260px]">
        <span className="block font-medium">{cant(t.cantidad, unidad)} de {t.producto}</span>
        <span className="block text-texto-2">
          {t.origen} → {t.destino} · {format(new Date(t.creadoEn), 'dd/MM HH:mm')} · {t.enviadoPor}{t.nota ? ` · ${t.nota}` : ''}
        </span>
      </span>
      {t.estado === 'recibido' ? (
        <span className={cn('shrink-0', faltante > 0 ? 'text-alerta' : 'text-texto-2')}>
          Recibido {cant(t.cantidadRecibida ?? 0, unidad)}{faltante > 0 ? ` · faltante ${cant(faltante, unidad)}` : ''}{t.recibidoPor ? ` · ${t.recibidoPor}` : ''}
        </span>
      ) : meLlega && puedeEditar ? (
        <span className="flex shrink-0 items-center gap-2">
          <label className="flex items-center gap-1.5 text-texto-2">Llegó
            <input value={llego} onChange={e => setLlego(e.target.value)} inputMode="decimal" aria-label="Cantidad que llegó"
              className="h-8 w-20 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono outline-none focus:border-texto" />
          </label>
          <Boton principal className="h-8" onClick={() => void recibir()} disabled={guardando}>{guardando ? 'Guardando…' : 'Recibí'}</Boton>
        </span>
      ) : (
        <span className="shrink-0 rounded-pastilla border border-alerta/30 bg-alerta-suave px-2.5 py-0.5 text-[12px] text-alerta">En camino</span>
      )}
    </div>
  )
}

const DialogoPasar = ({ info, productos, stock, inicial, onCerrar, onListo }: {
  info: InfoCajas; productos: Producto[]; stock: Map<number, StockLocal>; inicial: Producto | null; onCerrar: () => void; onListo: () => void
}) => {
  const otros = info.locales.filter(l => l.id !== info.localId)
  const [producto, setProducto] = useState<Producto | null>(inicial)
  const [buscar, setBuscar] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [destino, setDestino] = useState(otros[0]?.id ?? '')
  const [nota, setNota] = useState('')
  const [enviando, setEnviando] = useState(false)
  const aca = producto ? stock.get(producto.id)?.porLocal[info.localId] ?? producto.stock : 0
  const q = buscar.trim().toLowerCase()
  const encontrados = q ? productos.filter(p => p.nombre.toLowerCase().includes(q)).slice(0, 8) : []
  const n = Number(cantidad.replace(',', '.'))
  const valido = !!producto && Number.isFinite(n) && n > 0 && !!destino

  const enviar = async () => {
    if (!producto || !valido) return
    const nombreDestino = otros.find(l => l.id === destino)?.nombre ?? 'otro local'
    if (!(await autorizar({ accion: 'ajustar_stock', titulo: `Pasar ${producto.nombre} a ${nombreDestino}`, resumen: [`Acá hay ${cant(aca, producto.unidadMedida)}`, `Mandás ${cant(n, producto.unidadMedida)}`] }))) return
    setEnviando(true)
    try {
      await enviarTraspaso({ productoId: producto.id, cantidad: n, localDestino: destino, nota })
      toast.success(`Enviado: en ${nombreDestino} aparece «En camino» hasta que lo reciban`)
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo pasar la mercadería') }
    finally { setEnviando(false) }
  }

  return (
    <Dialogo abierto titulo="Pasar a otro local" onCerrar={onCerrar} ancho="w-[480px]"
      acciones={<>
        <Boton onClick={onCerrar} disabled={enviando}>Cancelar</Boton>
        <Boton principal onClick={() => void enviar()} disabled={!valido || enviando}>{enviando ? 'Enviando…' : 'Enviar'}</Boton>
      </>}>
      <div className="flex flex-col gap-3.5 pb-1">
        {otros.length === 0 && <p className="text-[13px] text-alerta">La licencia tiene un solo local: no hay a dónde pasar mercadería.</p>}
        <div className={etiqueta}>Producto
          {producto ? (
            <div className="flex h-10 items-center justify-between gap-2 rounded-control border border-borde-fuerte px-3 text-cuerpo">
              <span className="truncate font-medium">{producto.nombre}</span>
              <button type="button" onClick={() => { setProducto(null); setBuscar('') }} className="text-[12px] text-texto-2 hover:underline">Cambiar</button>
            </div>
          ) : (
            <div className="relative">
              <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar producto" autoFocus className={campo} />
              {encontrados.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-tarjeta border border-borde bg-superficie py-1 shadow-lg">
                  {encontrados.map(p => (
                    <button key={p.id} type="button" onClick={() => setProducto(p)} className="block w-full truncate px-3 py-2 text-left text-cuerpo hover:bg-superficie-suave">{p.nombre}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          <span className="text-[12px] text-texto-3">{producto ? `En este local hay ${cant(aca, producto.unidadMedida)}.` : 'Lo que mandás sale del stock de este local.'}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={etiqueta}>Cantidad
            <input value={cantidad} onChange={e => setCantidad(e.target.value)} inputMode="decimal" placeholder="0" className={cn(campo, 'font-mono')} />
          </label>
          <label className={etiqueta}>A qué local
            <select value={destino} onChange={e => setDestino(e.target.value)} className={campo}>
              {otros.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
            </select>
          </label>
        </div>
        <label className={etiqueta}>Nota (opcional)
          <input value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej.: lo lleva Juan en la camioneta" className={campo} />
          <span className="text-[12px] text-texto-3">En el otro local aparece «En camino» y lo confirman con «Recibí» y la cantidad que llegó.</span>
        </label>
      </div>
    </Dialogo>
  )
}

/** Inicio: "Mercadería en camino desde Local Centro", con «Recibí» (solo si hay). */
export const MercaderiaEnCamino = ({ traspasos, puedeEditar }: { traspasos: Traspaso[]; puedeEditar: boolean }) => {
  const [lista, setLista] = useState(traspasos)
  const [info, setInfo] = useState<InfoCajas | null>(null)
  useEffect(() => { setLista(traspasos) }, [traspasos])
  useEffect(() => { leerInfoCajas().then(setInfo).catch(e => console.error('info de cajas', e)) }, [])
  if (!info || lista.length === 0) return null
  const origenes = [...new Set(lista.map(t => t.origen))]
  return (
    <section className={cn(panel, 'flex flex-col gap-1 border-alerta/30 px-5 py-[18px]')}>
      <h2 className="m-0 flex items-center gap-2 text-[15px] font-semibold"><Truck size={15} />Mercadería en camino desde {origenes.join(' y ')}</h2>
      <p className="text-[12px] text-texto-2">Cuando llegue, contá lo que vino y tocá «Recibí»: suma al stock de este local. Si llegó menos, la diferencia queda como faltante.</p>
      {lista.map(t => (
        <FilaTraspaso key={t.id} t={t} info={info} puedeEditar={puedeEditar}
          onCambio={() => setLista(l => l.filter(x => x.id !== t.id))} />
      ))}
    </section>
  )
}
