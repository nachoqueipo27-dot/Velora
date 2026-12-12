import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PackageX } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useInventarioStore } from '../../store/inventarioStore'
import { usePosStore } from '../../store/posStore'
import { useEscaneoStore } from '../../store/escaneoStore'
import { atenderCodigoDeTicket } from '../../lib/ticket/escaneo'
import { buscarPorCodigo } from '../../lib/codigos'
import { procesarEscaneo } from '../../hooks/useLectorCodigos'
import { ES_CODIGO_DE_BARRAS } from '../../lib/escaneo'
import { normalizar } from '../../lib/ayuda/buscar'
import { BotonCamara } from '../../components/escaneo/BotonCamara'
import { ProductoCard } from './components/ProductoCard'
import { alTerminarFoto, fotoLista, precargarFotos } from './components/Foto'
import type { Producto } from '../../types/inventario'

// Izquierda del punto de venta (42e, PosNuevo.dc.html): el buscador y el escaneo con el estado del
// lector y la grilla, siempre con todos los productos (sin botonera de categorías): para encontrar
// uno se escanea o se escribe. La grilla dibuja solo las filas que se ven; las fotos de las filas que
// vienen se piden antes, y mientras las que se ven no están listas, la grilla no scrollea (hasta 2 s). La grilla dibuja solo las filas que se
// ven (con 3.000 productos anda fluida) y las fotos son miniaturas chicas que se arman al verse.

const MIN_ANCHO = 165, ALTO = 196, GAP = 10
/** Lugar libre debajo de la última fila: el precio de las últimas tarjetas no queda pegado al borde. */
const AIRE_FINAL = 16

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

  // La grilla se filtra con el texto "diferido": escribir (o un escaneo que el lector no tomó) no espera
  // a que se dibujen las tarjetas, que en una PC lenta tarda. El buscador responde siempre al instante.
  const filtrar = useCallback((texto: string) => {
    const t = normalizar(texto).trim()
    if (!t) return vendibles
    const ps = t.split(/\s+/)
    return indice.filter(x => ps.every(w => x.t.includes(w))).map(x => x.p)
  }, [indice, vendibles])
  const busquedaDiferida = useDeferredValue(busqueda)
  const q = normalizar(busquedaDiferida).trim()
  const lista = useMemo(() => filtrar(busquedaDiferida), [filtrar, busquedaDiferida])

  /** Enter en el buscador. */
  const confirmarBusqueda = async (texto: string) => {
    // El código de barras exacto (el lector no lo tomó como escaneo, o se tipeó): igual que un escaneo.
    let porCodigo = null
    try { porCodigo = await buscarPorCodigo(texto) } catch (e) { console.error('buscarPorCodigo', e) }
    if (porCodigo) { setBusqueda(''); void procesarEscaneo(texto); return }
    // Con un solo resultado, se agrega.
    const ahora = filtrar(texto)
    if (ahora.length === 1) { onAgregar(ahora[0]); setBusqueda(''); return }
    // Un número largo que no es de ningún producto: la barra de código desconocido, como al escanearlo.
    if (ahora.length === 0 && ES_CODIGO_DE_BARRAS.test(texto)) { setBusqueda(''); void procesarEscaneo(texto) }
  }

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
  // Al buscar, arriba de todo; al borrar la búsqueda (o después de un escaneo que pasó por el
  // buscador) vuelve a donde estaba, en vez de saltar al principio.
  const qAntes = useRef(q), sinBusqueda = useRef(0)
  useEffect(() => {
    const el = caja.current
    if (qAntes.current === q) return
    if (!qAntes.current) sinBusqueda.current = el?.scrollTop ?? 0
    const top = q ? 0 : sinBusqueda.current
    qAntes.current = q
    requestAnimationFrame(() => { el?.scrollTo({ top }); setScroll(top) })
  }, [q])
  const cols = Math.max(2, Math.floor((medida.ancho + GAP) / (MIN_ANCHO + GAP)))
  const filas = Math.ceil(lista.length / cols)
  const paso = ALTO + GAP
  const desde = Math.max(0, Math.floor(scroll / paso) - 2)
  const hasta = Math.min(filas, Math.ceil((scroll + medida.alto) / paso) + 2)
  const tramo = lista.slice(desde * cols, hasta * cols)

  // Fotos: las de las próximas filas (y unas pocas de arriba) se piden antes de que se vean.
  useEffect(() => {
    precargarFotos(lista.slice(Math.max(0, desde - 2) * cols, Math.min(filas, hasta + 8) * cols))
  }, [lista, desde, hasta, cols, filas])
  // Mientras las fotos de las filas que se ven no están listas, no se scrollea (hasta 2 s como mucho,
  // por si una tarda: nunca queda trabada).
  const [, setFotos] = useState(0)
  useEffect(() => alTerminarFoto(() => setFotos(n => n + 1)), [])
  const vDesde = Math.floor(scroll / paso), vHasta = Math.min(filas, Math.ceil((scroll + medida.alto) / paso))
  const cargandoFotos = lista.slice(vDesde * cols, vHasta * cols).some(p => !fotoLista(p.id, p.imagen))
  const [destrabada, setDestrabada] = useState(false)
  useEffect(() => {
    if (!cargandoFotos) { setDestrabada(false); return }
    const t = setTimeout(() => setDestrabada(true), 2000)
    return () => clearTimeout(t)
  }, [cargandoFotos])
  const trabada = cargandoFotos && !destrabada

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <label className="flex h-[52px] shrink-0 items-center gap-2.5 rounded-[14px] border-[1.5px] border-borde-fuerte bg-superficie px-3.5 focus-within:border-texto">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
          aria-hidden="true" className="shrink-0 text-texto-2"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M17 6v12M20 6v12" /></svg>
        <input aria-label="Buscar o escanear" data-buscador-pos className="min-w-0 flex-1 bg-transparent text-[15.5px] text-texto outline-none placeholder:text-texto-3"
          placeholder="Escaneá, o escribí el nombre o el código" value={busqueda} onChange={e => setBusqueda(e.target.value)} autoFocus
          // Un cupón o el código de un ticket tipeado a mano (si el lector no lo toma): Enter lo aplica.
          // Un código de barras: lo suma como un escaneo. Con un solo resultado, Enter lo agrega.
          onKeyDown={e => {
            if (e.key === 'Escape' && busqueda) { e.stopPropagation(); setBusqueda(''); return }
            if (e.key !== 'Enter' || !busqueda.trim()) return
            if (/^(VLR|VTA|OTR)[A-Z0-9]+$/i.test(busqueda.trim()) && atenderCodigoDeTicket(busqueda)) { setBusqueda(''); return }
            void confirmarBusqueda(busqueda.trim())
          }} />
        <span className={cn('flex shrink-0 items-center gap-1.5 text-[12px]', lectorVisto ? 'text-ok' : 'text-texto-3')}>
          <span className={cn('h-[7px] w-[7px] rounded-full', lectorVisto ? 'bg-ok' : 'bg-texto-3')} aria-hidden="true" />{lectorVisto ? 'Lector listo' : 'Esperando lector'}
        </span>
        <BotonCamara soloIcono className="h-8 px-2.5" />
      </label>

      {aviso}

      {q && <span role="status" className="shrink-0 px-1 font-mono text-etiqueta uppercase text-texto-3">{lista.length} resultado{lista.length === 1 ? '' : 's'}</span>}

      {/* overflow-anchor: none, así el navegador no "corrige" el scroll al cambiar las tarjetas que se
          dibujan (hacía saltar la grilla). scrollbar-gutter: el ancho no cambia al trabarse. */}
      <div ref={caja} onScroll={onScroll} aria-busy={trabada || undefined}
        className={cn('relative min-h-0 flex-1 pr-1 [overflow-anchor:none] [scrollbar-gutter:stable]', trabada ? 'overflow-y-hidden' : 'overflow-y-auto')}>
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
          <div style={{ height: filas * paso - GAP + AIRE_FINAL, position: 'relative' }}>
            <div className="absolute inset-x-0 grid" style={{ top: desde * paso, gap: GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: ALTO }}>
              {tramo.map(p => <ProductoCard key={p.id} producto={p} enVenta={enVenta.get(p.id) ?? 0} precio={precioDe(p)} onAgregar={onAgregar} />)}
            </div>
          </div>
        )}
        {trabada && (
          <span role="status" className="pointer-events-none sticky bottom-2 z-10 mx-auto mt-[-34px] block w-fit rounded-pastilla border border-borde bg-superficie px-3 py-1.5 text-[12px] text-texto-2 shadow-md">
            Cargando productos…
          </span>
        )}
      </div>
    </div>
  )
}
