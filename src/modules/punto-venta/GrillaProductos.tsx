import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PackageX } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useInventarioStore } from '../../store/inventarioStore'
import { usePosStore } from '../../store/posStore'
import { useNegocioStore } from '../../store/negocioStore'
import { useEscaneoStore } from '../../store/escaneoStore'
import { masVendidos } from '../../lib/pos'
import { atenderCodigoDeTicket } from '../../lib/ticket/escaneo'
import { normalizar } from '../../lib/ayuda/buscar'
import { BotonCamara } from '../../components/escaneo/BotonCamara'
import { ProductoCard } from './components/ProductoCard'
import type { Producto } from '../../types/inventario'

// Izquierda del punto de venta (42e, PosNuevo.dc.html): el buscador y el escaneo con el estado del
// lector, las categorías (Todos, Servicios con Agenda, las del inventario con productos activos —más
// de 8 van a "Más categorías"— y Más vendidos) y la grilla. La grilla dibuja solo las filas que se
// ven (con 3.000 productos anda fluida) y las fotos son miniaturas chicas que se arman al verse.

const MIN_ANCHO = 165, ALTO = 196, GAP = 10, MAX_CATEGORIAS = 8

type Filtro = { tipo: 'todos' } | { tipo: 'mas' } | { tipo: 'servicios' } | { tipo: 'cat'; id: number }

export const GrillaProductos = ({ aviso, onAgregar, precioDe }: {
  /** Va entre el buscador y las categorías (la barra de código desconocido, la etiqueta de balanza, el cambio pendiente). */
  aviso?: React.ReactNode
  onAgregar: (p: Producto) => void
  precioDe: (p: Producto) => number
}) => {
  const { productos, categorias, loading, cargarProductos, cargarCategorias } = useInventarioStore()
  const carrito = usePosStore(s => s.carrito)
  const procesando = usePosStore(s => s.procesando)
  const lectorVisto = useEscaneoStore(s => s.lectorVisto)
  const funciones = useNegocioStore(s => s.datos.funcionesHabilitadas)
  const conAgenda = !funciones || funciones.includes('agenda')
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<Filtro>({ tipo: 'todos' })
  const [idsMasVendidos, setIdsMasVendidos] = useState<number[]>([])

  useEffect(() => { void cargarProductos(); void cargarCategorias() }, [cargarProductos, cargarCategorias])
  // Más vendidos de los últimos 7 días (se vuelve a leer después de cada cobro).
  useEffect(() => { if (!procesando) masVendidos(7).then(setIdsMasVendidos).catch(() => setIdsMasVendidos([])) }, [procesando])

  // Los borradores (sin nombre ni precio) no se venden hasta completarlos en Productos y precios.
  const vendibles = useMemo(() => productos.filter(p => p.activo && !p.borrador), [productos])
  const indice = useMemo(() => vendibles.map(p => ({ p, t: normalizar(`${p.nombre} ${p.codigoSku}`) })), [vendibles])
  const cats = useMemo(() => {
    const usadas = new Set(vendibles.map(p => p.categoriaId))
    return categorias.filter(c => usadas.has(c.id))
  }, [categorias, vendibles])
  const visiblesCats = cats.slice(0, MAX_CATEGORIAS), masCats = cats.slice(MAX_CATEGORIAS)
  const hayServicios = conAgenda && vendibles.some(p => p.tipo === 'servicio')

  const q = normalizar(busqueda).trim()
  const lista = useMemo(() => {
    if (q) { const ps = q.split(/\s+/); return indice.filter(x => ps.every(w => x.t.includes(w))).map(x => x.p) }
    switch (filtro.tipo) {
      case 'todos': return vendibles
      case 'servicios': return vendibles.filter(p => p.tipo === 'servicio')
      case 'cat': return vendibles.filter(p => p.categoriaId === filtro.id)
      case 'mas': {
        if (!idsMasVendidos.length) return [...vendibles].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
        const porId = new Map(vendibles.map(p => [p.id, p]))
        return idsMasVendidos.map(id => porId.get(id)).filter((p): p is Producto => !!p)
      }
    }
  }, [q, indice, filtro, vendibles, idsMasVendidos])

  // Lo que ya está en la venta: la cantidad sobre la foto.
  const enVenta = useMemo(() => {
    const m = new Map<number, number>()
    for (const i of carrito) m.set(i.productoId, (m.get(i.productoId) ?? 0) + i.cantidad)
    return m
  }, [carrito])

  // ── Grilla virtual ────────────────────────────────────────────────────────
  const caja = useRef<HTMLDivElement>(null)
  const [medida, setMedida] = useState({ ancho: 800, alto: 600 })
  const [scroll, setScroll] = useState(0)
  useLayoutEffect(() => {
    const el = caja.current
    if (!el) return
    const ro = new ResizeObserver(() => setMedida({ ancho: el.clientWidth, alto: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cuadro = useRef(0)
  const onScroll = useCallback(() => {
    if (cuadro.current) return
    cuadro.current = requestAnimationFrame(() => { cuadro.current = 0; setScroll(caja.current?.scrollTop ?? 0) })
  }, [])
  // Al cambiar el filtro o la búsqueda, arriba de todo.
  useEffect(() => { caja.current?.scrollTo({ top: 0 }); setScroll(0) }, [q, filtro])
  const cols = Math.max(2, Math.floor((medida.ancho + GAP) / (MIN_ANCHO + GAP)))
  const filas = Math.ceil(lista.length / cols)
  const paso = ALTO + GAP
  const desde = Math.max(0, Math.floor(scroll / paso) - 2)
  const hasta = Math.min(filas, Math.ceil((scroll + medida.alto) / paso) + 2)
  const tramo = lista.slice(desde * cols, hasta * cols)

  const chip = (activo: boolean) => cn('h-9 shrink-0 rounded-pastilla px-3.5 text-[13.5px] transition-colors',
    activo ? 'bg-texto font-medium text-superficie' : 'border border-borde bg-superficie text-texto hover:border-borde-fuerte')
  const es = (f: Filtro) => !q && filtro.tipo === f.tipo && (f.tipo !== 'cat' || (filtro.tipo === 'cat' && filtro.id === f.id))

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <label className="flex h-[52px] shrink-0 items-center gap-2.5 rounded-[14px] border-[1.5px] border-borde-fuerte bg-superficie px-3.5 focus-within:border-texto">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
          aria-hidden="true" className="shrink-0 text-texto-2"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M17 6v12M20 6v12" /></svg>
        <input aria-label="Buscar o escanear" data-buscador-pos className="min-w-0 flex-1 bg-transparent text-[15.5px] text-texto outline-none placeholder:text-texto-3"
          placeholder="Escaneá, o escribí el nombre o el código" value={busqueda} onChange={e => setBusqueda(e.target.value)} autoFocus
          // Un cupón o el código de un ticket tipeado a mano (si el lector no lo toma): Enter lo aplica.
          // Con un solo resultado, Enter lo agrega.
          onKeyDown={e => {
            if (e.key === 'Escape' && busqueda) { e.stopPropagation(); setBusqueda(''); return }
            if (e.key !== 'Enter' || !busqueda.trim()) return
            if (/^(VLR|VTA|OTR)[A-Z0-9]+$/i.test(busqueda.trim()) && atenderCodigoDeTicket(busqueda)) { setBusqueda(''); return }
            if (lista.length === 1) { onAgregar(lista[0]); setBusqueda('') }
          }} />
        <span className={cn('flex shrink-0 items-center gap-1.5 text-[12px]', lectorVisto ? 'text-ok' : 'text-texto-3')}>
          <span className={cn('h-[7px] w-[7px] rounded-full', lectorVisto ? 'bg-ok' : 'bg-texto-3')} aria-hidden="true" />{lectorVisto ? 'Lector listo' : 'Esperando lector'}
        </span>
        <BotonCamara soloIcono className="h-8 px-2.5" />
      </label>

      {aviso}

      <div className="flex shrink-0 flex-wrap items-center gap-2" role="toolbar" aria-label="Categorías">
        {q ? <span className="px-1 font-mono text-etiqueta uppercase text-texto-3">{lista.length} resultado{lista.length === 1 ? '' : 's'}</span> : <>
          <button type="button" className={chip(es({ tipo: 'todos' }))} onClick={() => setFiltro({ tipo: 'todos' })}>Todos</button>
          {hayServicios && <button type="button" className={chip(es({ tipo: 'servicios' }))} onClick={() => setFiltro({ tipo: 'servicios' })}>Servicios</button>}
          {visiblesCats.map(c => <button key={c.id} type="button" className={chip(es({ tipo: 'cat', id: c.id }))} onClick={() => setFiltro({ tipo: 'cat', id: c.id })}>{c.nombre}</button>)}
          {masCats.length > 0 && (
            <select aria-label="Más categorías" value={filtro.tipo === 'cat' && masCats.some(c => c.id === filtro.id) ? filtro.id : ''}
              onChange={e => e.target.value && setFiltro({ tipo: 'cat', id: Number(e.target.value) })}
              className={cn(chip(filtro.tipo === 'cat' && masCats.some(c => c.id === filtro.id)), 'pr-2')}>
              <option value="">Más categorías</option>
              {masCats.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          )}
          <button type="button" className={chip(es({ tipo: 'mas' }))} onClick={() => setFiltro({ tipo: 'mas' })}>Más vendidos</button>
        </>}
      </div>

      <div ref={caja} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto pr-1">
        {loading && productos.length === 0 ? (
          <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols * 2 }).map((_, i) => <div key={i} className="animate-shimmer rounded-[16px]" style={{ height: ALTO }} />)}
          </div>
        ) : lista.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-16">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-superficie-suave"><PackageX size={20} className="text-texto-3" /></div>
            <p className="text-seccion text-texto-2">{q ? 'No hay productos que coincidan' : 'No hay productos en esta categoría'}</p>
          </div>
        ) : (
          <div style={{ height: filas * paso - GAP, position: 'relative' }}>
            <div className="absolute inset-x-0 grid" style={{ top: desde * paso, gap: GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: ALTO }}>
              {tramo.map(p => <ProductoCard key={p.id} producto={p} enVenta={enVenta.get(p.id) ?? 0} precio={precioDe(p)} onAgregar={onAgregar} />)}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
