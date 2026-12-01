import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PackageX } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useInventarioStore } from '../../store/inventarioStore'
import { usePosStore } from '../../store/posStore'
import { useEscaneoStore } from '../../store/escaneoStore'
import { atenderCodigoDeTicket } from '../../lib/ticket/escaneo'
import { normalizar } from '../../lib/ayuda/buscar'
import { BotonCamara } from '../../components/escaneo/BotonCamara'
import { ProductoCard } from './components/ProductoCard'
import type { Producto } from '../../types/inventario'

// Izquierda del punto de venta (42e, PosNuevo.dc.html): el buscador y el escaneo con el estado del
// lector y la grilla, siempre con todos los productos (sin botonera de categorías): para encontrar
// uno se escanea o se escribe. La grilla dibuja solo las filas que se
// ven (con 3.000 productos anda fluida) y las fotos son miniaturas chicas que se arman al verse.

const MIN_ANCHO = 165, ALTO = 196, GAP = 10

export const GrillaProductos = ({ aviso, onAgregar, precioDe }: {
  /** Va entre el buscador y la grilla (la barra de código desconocido, la etiqueta de balanza, el cambio pendiente). */
  aviso?: React.ReactNode
  onAgregar: (p: Producto) => void
  precioDe: (p: Producto) => number
}) => {
  const { productos, loading, cargarProductos } = useInventarioStore()
  const carrito = usePosStore(s => s.carrito)
  const lectorVisto = useEscaneoStore(s => s.lectorVisto)
  const [busqueda, setBusqueda] = useState('')

  useEffect(() => { void cargarProductos() }, [cargarProductos])

  // Los borradores (sin nombre ni precio) no se venden hasta completarlos en Productos y precios.
  const vendibles = useMemo(() => productos.filter(p => p.activo && !p.borrador), [productos])
  const indice = useMemo(() => vendibles.map(p => ({ p, t: normalizar(`${p.nombre} ${p.codigoSku}`) })), [vendibles])

  const q = normalizar(busqueda).trim()
  const lista = useMemo(() => {
    if (!q) return vendibles
    const ps = q.split(/\s+/)
    return indice.filter(x => ps.every(w => x.t.includes(w))).map(x => x.p)
  }, [q, indice, vendibles])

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
  // Al cambiar la búsqueda, arriba de todo.
  useEffect(() => { caja.current?.scrollTo({ top: 0 }); setScroll(0) }, [q])
  const cols = Math.max(2, Math.floor((medida.ancho + GAP) / (MIN_ANCHO + GAP)))
  const filas = Math.ceil(lista.length / cols)
  const paso = ALTO + GAP
  const desde = Math.max(0, Math.floor(scroll / paso) - 2)
  const hasta = Math.min(filas, Math.ceil((scroll + medida.alto) / paso) + 2)
  const tramo = lista.slice(desde * cols, hasta * cols)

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

      {q && <span role="status" className="shrink-0 px-1 font-mono text-etiqueta uppercase text-texto-3">{lista.length} resultado{lista.length === 1 ? '' : 's'}</span>}

      <div ref={caja} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto pr-1">
        {loading && productos.length === 0 ? (
          <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols * 2 }).map((_, i) => <div key={i} className="animate-shimmer rounded-[16px]" style={{ height: ALTO }} />)}
          </div>
        ) : lista.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-16">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-superficie-suave"><PackageX size={20} className="text-texto-3" /></div>
            <p className="text-seccion text-texto-2">{q ? 'No hay productos que coincidan' : 'Todavía no hay productos para vender'}</p>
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
