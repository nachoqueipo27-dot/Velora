import { ALICUOTAS } from '../../lib/arca/tipos'
import { getDb } from '../../db'
import { registrarActividad } from '../../lib/registrarActividad'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { useInventarioStore } from '../../store/inventarioStore'
import { UNIDAD_ABREVIADA, permiteDecimales, type Producto } from '../../types/inventario'
import { StockBadge } from './components/StockBadge'
import { ModalProducto } from './ModalProducto'
import { Pencil, Trash2, AlertTriangle, PackageX, Search } from 'lucide-react'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { asignarCodigosEnLote, codigosPrincipales } from '../../lib/codigosInternos'
import { lotesPorVencer } from '../../lib/lotes'
import { toast } from '../../store/toastStore'
import { buscarPorCodigo } from '../../lib/codigos'
import { ES_CODIGO_DE_BARRAS } from '../../lib/escaneo'
import { procesarEscaneo } from '../../hooks/useLectorCodigos'
import { Boton, BotonIcono, Segmentado, cabeceraTabla, campo } from '../../components/ui/kit'
import { SelectorAlcance, useAlcance } from '../../components/ui/SelectorAlcance'
import { stockEnAlcance, useAlcanceStore } from '../../lib/alcance'
import { haySeparados, localesDelStock, useCompartirStore } from '../../lib/compartir'

// Lista de productos (Inventario.dc.html): bandeja "Productos por completar", filtros, y una tabla
// con nombre y código, categoría, stock, costo y margen (solo con permiso) y precio.
// "Sin código" permite elegir varios y generarles códigos internos en lote.

export type FiltroLista = 'todos' | 'bajo' | 'completar' | 'sincodigo' | 'lote' | 'vencer'
type Estado = 'todos' | 'activos' | 'inactivos'

interface ListadoProductosProps {
  tipo: 'simple' | 'conjunto'
  onVer: (p: Producto) => void
  /** Costo y margen: solo quien edita Inventario. */
  verCostos: boolean
  /** Filtro con el que arranca (ej. "Por completar" desde Inicio). */
  filtroInicial?: FiltroLista
  /** Después de generar códigos en lote: imprimir las etiquetas de esos productos. */
  onImprimirEtiquetas?: (productoIds: number[]) => void
}

const porcentaje = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`

export const ListadoProductos = ({ tipo, onVer, verCostos, filtroInicial, onImprimirEtiquetas }: ListadoProductosProps) => {
  const { productos, categorias, loading, cargarComponentes, eliminarProducto } = useInventarioStore()
  const ed = useEdicion('inventario')
  const puedeEditar = !('disabled' in ed)
  const [busqueda, setBusqueda] = useState('')
  const [filtroCat, setFiltroCat] = useState('Todas')
  const [estado, setEstado] = useState<Estado>('todos')
  const [filtro, setFiltro] = useState<FiltroLista>(filtroInicial ?? 'todos')
  const [modal, setModal] = useState<{ open: boolean; producto: Producto | null }>({ open: false, producto: null })
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [warnings, setWarnings] = useState<Record<number, boolean>>({})

  // Código principal de cada producto (para la lista y para "Sin código").
  const [codigos, setCodigos] = useState<Map<number, string> | null>(null)
  useEffect(() => { codigosPrincipales().then(setCodigos).catch(e => console.error('códigos', e)) }, [productos])
  // Productos con lotes por vencer o vencidos.
  const [porVencer, setPorVencer] = useState<Set<number>>(new Set())
  useEffect(() => {
    lotesPorVencer().then(d => setPorVencer(new Set([...d.porVencer, ...d.vencidos].map(l => l.productoId)))).catch(() => {})
  }, [productos])

  // Selección múltiple para los códigos internos en lote.
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set())
  const [generando, setGenerando] = useState(false)
  const [generados, setGenerados] = useState<Map<number, string> | null>(null)
  useEffect(() => { setSeleccion(new Set()) }, [filtro, tipo])

  // 46: con el stock separado entre locales, el dueño elige de qué local lo ve. Los productos
  // (y los ajustes) siguen siendo los de esta PC: solo cambia el número que se muestra.
  const alc = useAlcance('inventario')
  const infoAlc = useAlcanceStore(s => s.info)
  const filasComp = useCompartirStore(s => s.filas)
  useEffect(() => { if (!useCompartirStore.getState().cargado) void useCompartirStore.getState().cargar().catch(() => {}) }, [])
  const conSelector = tipo === 'simple' && alc.multi && alc.puedeElegir && haySeparados('stock', infoAlc, filasComp)
  const [vista, setVista] = useState<Map<number, number> | null>(null)
  useEffect(() => {
    const a = alc.alcance, mio = infoAlc?.localId
    const grupo = (l: string) => [...localesDelStock(l)].sort().join(',')
    if (!conSelector || (a.tipo !== 'todos' && !!mio && grupo(a.localId) === grupo(mio))) { setVista(null); return }
    let cancel = false
    void (async () => {
      const db = await getDb()
      const r = await db.select<{ id: number; s: number }[]>(`SELECT p.id, ${await stockEnAlcance('inventario', 'p')} AS s FROM productos p WHERE p.tipo = 'simple'`)
      if (!cancel) setVista(new Map(r.map(f => [f.id, Number(f.s) || 0])))
    })().catch(e => console.error('stock del local elegido', e))
    return () => { cancel = true }
  }, [conSelector, alc.clave, infoAlc, filasComp, productos]) // eslint-disable-line react-hooks/exhaustive-deps
  const stockDe = (p: Producto) => vista?.get(p.id) ?? p.stock

  const delTipo = useMemo(() => productos.filter(p => p.tipo === tipo), [productos, tipo])
  const cuenta = useMemo(() => ({
    bajo: delTipo.filter(p => tipo === 'simple' && stockDe(p) <= p.stockMinimo).length,
    completar: delTipo.filter(p => p.borrador).length,
    sincodigo: codigos ? delTipo.filter(p => !codigos.has(p.id)).length : 0,
    lote: delTipo.filter(p => p.trazabilidad === 'lote').length,
    vencer: delTipo.filter(p => porVencer.has(p.id)).length,
  }), [delTipo, tipo, codigos, porVencer, vista]) // eslint-disable-line react-hooks/exhaustive-deps
  // Si un filtro queda vacío (ej. se completaron los borradores), vuelve a Todos.
  useEffect(() => { if (filtro !== 'todos' && cuenta[filtro] === 0 && !loading) setFiltro('todos') }, [cuenta, filtro, loading])

  const generarEnLote = async () => {
    if (seleccion.size === 0) return
    setGenerando(true)
    try {
      const asignados = await asignarCodigosEnLote([...seleccion])
      setGenerados(asignados)
      setSeleccion(new Set())
      setCodigos(await codigosPrincipales())
      toast.success(`Se generaron ${asignados.size} código${asignados.size === 1 ? '' : 's'}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron generar los códigos')
    } finally {
      setGenerando(false)
    }
  }

  const prodMap = useMemo(() => new Map(productos.map(p => [p.id, p])), [productos])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return delTipo.filter(p =>
      (filtro !== 'bajo' || stockDe(p) <= p.stockMinimo) &&
      (filtro !== 'completar' || p.borrador) &&
      (filtro !== 'sincodigo' || (codigos !== null && !codigos.has(p.id))) &&
      (filtro !== 'lote' || p.trazabilidad === 'lote') &&
      (filtro !== 'vencer' || porVencer.has(p.id)) &&
      (estado === 'todos' || (estado === 'activos' ? p.activo : !p.activo)) &&
      (filtroCat === 'Todas' || p.categoriaNombre === filtroCat) &&
      (q === '' || p.nombre.toLowerCase().includes(q) || p.codigoSku.toLowerCase().includes(q) || (codigos?.get(p.id) ?? '').includes(q))
    )
  }, [delTipo, busqueda, filtroCat, estado, filtro, codigos, porVencer, vista]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Enter en el buscador con un código de barras: igual que escanearlo (la pantalla abre la ficha o el alta). */
  const confirmarCodigo = async (texto: string) => {
    if (!texto) return
    let porCodigo = null
    try { porCodigo = await buscarPorCodigo(texto) } catch (e) { console.error('buscarPorCodigo', e) }
    if (porCodigo || (ES_CODIGO_DE_BARRAS.test(texto) && filtrados.length === 0)) { setBusqueda(''); void procesarEscaneo(texto) }
  }

  // Advertencia de componentes bajo mínimo para conjuntos
  useEffect(() => {
    if (tipo !== 'conjunto') return
    let cancel = false
    ;(async () => {
      const w: Record<number, boolean> = {}
      for (const c of filtrados) {
        const comps = await cargarComponentes(c.id)
        w[c.id] = comps.some(x => {
          const prod = prodMap.get(x.componenteId)
          return prod ? prod.stock <= prod.stockMinimo : false
        })
      }
      if (!cancel) setWarnings(w)
    })()
    return () => { cancel = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productos, tipo])

  // 40 (ARCA): cambiar la alícuota de IVA de varios productos a la vez.
  const [ivaLote, setIvaLote] = useState<string | null>(null)
  const eligiendo = (filtro === 'sincodigo' || ivaLote !== null) && puedeEditar
  const aplicarIva = async () => {
    if (ivaLote === null || !seleccion.size) return
    try {
      const db = await getDb()
      const ids = [...seleccion].map(Number).filter(Number.isInteger)
      await db.execute(`UPDATE productos SET alicuota_iva = ?, actualizado_en = ? WHERE id IN (${ids.join(', ')})`, [ivaLote || null, new Date().toISOString()])
      await registrarActividad({ modulo: 'Inventario', accion: 'Cambió el IVA de varios productos', detalle: `${ids.length} productos · ${ivaLote ? ALICUOTAS.find(a => a.id === ivaLote)?.t : 'la de siempre'}` })
      toast.success(`IVA cambiado en ${ids.length} producto${ids.length === 1 ? '' : 's'}`)
      setIvaLote(null); setSeleccion(new Set())
      void useInventarioStore.getState().cargarProductos()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cambiar el IVA') }
  }
  const n = (c: number) => (c ? ` · ${c}` : '')
  const opciones: { id: FiltroLista; label: string }[] = [
    { id: 'todos', label: 'Todos' },
    ...(tipo === 'simple' && cuenta.bajo ? [{ id: 'bajo' as const, label: `Stock bajo${n(cuenta.bajo)}` }] : []),
    ...(cuenta.completar ? [{ id: 'completar' as const, label: `Por completar${n(cuenta.completar)}` }] : []),
    ...(cuenta.sincodigo ? [{ id: 'sincodigo' as const, label: `Sin código${n(cuenta.sincodigo)}` }] : []),
    ...(cuenta.lote ? [{ id: 'lote' as const, label: `Con lote${n(cuenta.lote)}` }] : []),
    ...(cuenta.vencer ? [{ id: 'vencer' as const, label: `Por vencer${n(cuenta.vencer)}` }] : []),
  ]
  const columnas = (eligiendo ? 1 : 0) + 5 + (verCostos ? 2 : 0)

  return (
    <div className="flex flex-col gap-4">
      {conSelector && (
        <div className="flex flex-wrap items-center gap-3" data-ayuda="inventario-alcance">
          <SelectorAlcance pantalla="inventario" sinCajas />
          <span className="text-[12.5px] text-texto-2">
            {vista ? `Stock de: ${alc.etiqueta}. Los ajustes y los ingresos se cargan en el local de esta PC.` : 'Stock del local de esta PC (y de los que comparten stock con él).'}
          </span>
        </div>
      )}
      {cuenta.completar > 0 && filtro !== 'completar' && (
        <div className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-acento/30 bg-superficie px-4 py-3">
          <span className="flex-[1_1_260px] text-seccion">
            <strong className="font-semibold">{cuenta.completar} producto{cuenta.completar === 1 ? '' : 's'} por completar.</strong>{' '}
            Se dieron de alta como borrador. Al ponerles nombre y precio dejan de ser borrador.
          </span>
          <Boton className="h-[34px] px-3.5" onClick={() => setFiltro('completar')}>Completar ahora</Boton>
        </div>
      )}

      {generados && generados.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-ok/30 bg-ok-suave px-4 py-3">
          <span className="flex-[1_1_260px]">
            <strong className="font-semibold">Se generaron {generados.size} código{generados.size === 1 ? '' : 's'}.</strong>{' '}
            <span className="font-mono text-[12px] text-texto-2">{[...generados.values()].slice(0, 4).join(' · ')}{generados.size > 4 ? ' …' : ''}</span>
          </span>
          {onImprimirEtiquetas && (
            <Boton principal className="h-[34px] px-3.5" onClick={() => { onImprimirEtiquetas([...generados.keys()]); setGenerados(null) }}>
              Imprimir etiquetas de estos productos
            </Boton>
          )}
          <BotonIcono onClick={() => setGenerados(null)} aria-label="Cerrar aviso">×</BotonIcono>
        </div>
      )}

      <section className="overflow-hidden rounded-panel border border-borde bg-superficie">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-[18px] py-3.5">
          <Segmentado etiqueta="Filtro" opciones={opciones} valor={filtro} onCambiar={setFiltro} />
          <div className="flex flex-wrap items-center gap-2">
            <select value={filtroCat} onChange={e => setFiltroCat(e.target.value)} aria-label="Categoría" className={cn(campo, 'h-9 w-auto')}>
              <option value="Todas">Todas las categorías</option>
              {categorias.map(c => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
            </select>
            {puedeEditar && ivaLote === null && <Boton className="h-9" onClick={() => setIvaLote('21')} title="Cambiar la alícuota de IVA de varios productos">IVA en lote</Boton>}
            <select value={estado} onChange={e => setEstado(e.target.value as Estado)} aria-label="Estado" className={cn(campo, 'h-9 w-auto')}>
              <option value="todos">Activos e inactivos</option>
              <option value="activos">Solo activos</option>
              <option value="inactivos">Solo inactivos</option>
            </select>
            <label className="flex h-9 min-w-[220px] items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
              <Search size={14} className="text-texto-3" aria-hidden="true" />
              <span className="sr-only">Buscar</span>
              <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar o escanear"
                // Enter con un código de barras (el lector no lo tomó, o se tipeó): como al escanearlo,
                // abre la ficha del producto o el alta con el código puesto.
                onKeyDown={e => { if (e.key === 'Enter') void confirmarCodigo(busqueda.trim()) }}
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
            </label>
          </div>
        </div>

        {ivaLote !== null && puedeEditar && (
          <div className="flex flex-wrap items-center gap-3 border-b border-borde bg-fondo px-[18px] py-3">
            <span className="flex-[1_1_260px] text-[13px] text-texto-2">Elegí los productos y la alícuota de IVA con la que se facturan en ARCA.</span>
            <select value={ivaLote} onChange={e => setIvaLote(e.target.value)} aria-label="Alícuota de IVA" className={cn(campo, 'h-[34px] w-auto')}>
              <option value="">La de siempre (Configuración)</option>
              {ALICUOTAS.map(a => <option key={a.id} value={a.id}>{a.t}</option>)}
            </select>
            <Boton className="h-[34px] px-3.5" onClick={() => setSeleccion(seleccion.size === filtrados.length ? new Set() : new Set(filtrados.map(p => p.id)))}>
              {seleccion.size === filtrados.length && filtrados.length > 0 ? 'Quitar selección' : 'Elegir todos'}
            </Boton>
            <Boton principal className="h-[34px] px-3.5" onClick={() => void aplicarIva()} disabled={seleccion.size === 0}>Aplicar a {seleccion.size}</Boton>
            <Boton className="h-[34px] px-3.5" onClick={() => { setIvaLote(null); setSeleccion(new Set()) }}>Cancelar</Boton>
          </div>
        )}
        {eligiendo && ivaLote === null && (
          <div className="flex flex-wrap items-center gap-3 border-b border-borde bg-fondo px-[18px] py-3">
            <span className="flex-[1_1_260px] text-[13px] text-texto-2">
              Elegí los productos y Velora les genera un código interno (29…) para imprimir en etiquetas.
            </span>
            <Boton className="h-[34px] px-3.5" onClick={() => setSeleccion(seleccion.size === filtrados.length ? new Set() : new Set(filtrados.map(p => p.id)))}>
              {seleccion.size === filtrados.length && filtrados.length > 0 ? 'Quitar selección' : 'Elegir todos'}
            </Boton>
            <Boton principal className="h-[34px] px-3.5" onClick={() => void generarEnLote()} disabled={generando || seleccion.size === 0}>
              {generando ? 'Generando…' : `Generar códigos (${seleccion.size})`}
            </Boton>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-seccion tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                {eligiendo && <th className="w-10 py-3 pl-[18px]" aria-label="Elegir" />}
                <th className={cn('py-3 font-normal', eligiendo ? 'px-2' : 'px-[18px]')}>Producto</th>
                <th className="px-2 py-3 font-normal">Categoría</th>
                <th className="px-2 py-3 text-right font-normal">Stock</th>
                {verCostos && <th className="px-2 py-3 text-right font-normal">Costo</th>}
                <th className="px-2 py-3 text-right font-normal">Precio</th>
                {verCostos && <th className="px-2 py-3 text-right font-normal">Margen</th>}
                <th className="w-24 px-[18px] py-3" aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {loading && productos.length === 0 ? (
                <tr><td colSpan={columnas} className="p-4"><div className="flex flex-col gap-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-10 rounded-control animate-shimmer" />)}</div></td></tr>
              ) : filtrados.length === 0 ? (
                <tr><td colSpan={columnas}>
                  <div className="flex flex-col items-center justify-center gap-2 py-16">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-superficie-suave"><PackageX size={20} className="text-texto-3" /></div>
                    <p className="text-texto-2">{tipo === 'conjunto' ? 'No hay conjuntos' : 'No hay productos'} que coincidan</p>
                  </div>
                </td></tr>
              ) : filtrados.map(p => {
                const codigo = codigos?.get(p.id)
                const margen = p.precio > 0 ? ((p.precio - p.precioCosto) / p.precio) * 100 : 0
                const unidad = permiteDecimales(p.unidadMedida) ? ` ${UNIDAD_ABREVIADA[p.unidadMedida]}` : ''
                return (
                  <tr key={p.id} onClick={() => onVer(p)} className={cn('cursor-pointer border-b border-borde last:border-0 hover:bg-fondo', !p.activo && 'opacity-60')}>
                    {eligiendo && (
                      <td className="py-3 pl-[18px]" onClick={e => e.stopPropagation()}>
                        <input type="checkbox" checked={seleccion.has(p.id)} aria-label={`Elegir ${p.nombre}`} className="h-4 w-4 accent-acento"
                          onChange={() => setSeleccion(s => { const x = new Set(s); if (x.has(p.id)) x.delete(p.id); else x.add(p.id); return x })} />
                      </td>
                    )}
                    <td className={cn('py-3', eligiendo ? 'px-2' : 'px-[18px]')}>
                      <div className="flex items-center gap-2.5">
                        {p.imagen && <img src={p.imagen} className="h-9 w-9 shrink-0 rounded-control object-cover" alt="" />}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium">{p.nombre || 'Sin nombre'}</span>
                            {tipo === 'conjunto' && warnings[p.id] && (
                              <span title="Algún componente está bajo mínimo" className="text-alerta"><AlertTriangle size={13} /></span>
                            )}
                            {!p.activo && <span className="rounded-pastilla bg-superficie-suave px-2 text-[11px] text-texto-2">Inactivo</span>}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-texto-3">{codigo ?? p.codigoSku ?? ''}{!codigo && !p.codigoSku ? 'Sin código' : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3 text-texto-2">{p.categoriaNombre || 'Sin categoría'}</td>
                    <td className="px-2 py-3 text-right">
                      {p.borrador
                        ? <span className="rounded-pastilla bg-superficie-suave px-2.5 py-0.5 text-[12px] font-medium text-texto-2">Borrador</span>
                        : p.tipo === 'conjunto' || p.controlaStock === false ? <span className="text-texto-3">—</span>
                        : <StockBadge stock={stockDe(p)} stockMinimo={p.stockMinimo} texto={`${stockDe(p).toLocaleString('es-AR', { maximumFractionDigits: 3 })}${unidad}`} />}
                    </td>
                    {verCostos && <td className="px-2 py-3 text-right font-mono text-texto-2">{p.precioCosto ? formatearPesos(p.precioCosto) : '—'}</td>}
                    <td className="px-2 py-3 text-right font-mono font-medium">{formatearPesos(p.precio)}</td>
                    {verCostos && (
                      <td className={cn('px-2 py-3 text-right font-mono', margen < 0 ? 'text-error' : 'text-texto')}>
                        {p.precio > 0 && p.precioCosto > 0 ? porcentaje(margen) : '—'}
                      </td>
                    )}
                    <td className="px-[18px] py-3" onClick={e => e.stopPropagation()}>
                      {confirmId === p.id ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <span className="text-[12px] text-texto-2">¿Eliminar?</span>
                          <Boton peligro className="h-8 px-3" onClick={() => { eliminarProducto(p.id); setConfirmId(null) }}>Sí</Boton>
                          <Boton className="h-8 px-3" onClick={() => setConfirmId(null)}>No</Boton>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1">
                          <BotonIcono title="Editar" aria-label="Editar" onClick={() => setModal({ open: true, producto: p })} {...ed}><Pencil size={14} /></BotonIcono>
                          <BotonIcono title="Eliminar" aria-label="Eliminar" onClick={() => setConfirmId(p.id)} {...ed} className="hover:bg-error/10 hover:text-error"><Trash2 size={14} /></BotonIcono>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ModalProducto open={modal.open} producto={modal.producto} tipoInicial={tipo} onClose={() => setModal({ open: false, producto: null })} />
    </div>
  )
}
