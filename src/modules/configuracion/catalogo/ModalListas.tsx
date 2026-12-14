import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { formatearPesos } from '../../../lib/dinero'
import { toast } from '../../../store/toastStore'
import {
  bajarModeloLista, guardarListaMayorista, preciosDeLista, preciosDesdeExcel, redondearA,
  type InfoLista, type ProductoLista,
} from '../../../lib/catalogo/listasMayorista'
import { Boton, Dialogo, campo, etiqueta } from '../../../components/ui/kit'
import { Chip, Interruptor, Opcion, centavosAPesos, pesosACentavos } from './comunes'

// Listas de precios del mayorista (51, modales de CatalogoMayorista.dc.html): "Nueva lista de
// precios" (cómo arranca) y "Precios de la lista" (la tabla para editar). Son las listas de siempre
// (Precios → Listas): un % sobre el precio de venta y precios fijos por producto.

const pctDe = (t: string) => Math.min(90, Math.max(0, Number(t.replace(/\D/g, '')) || 0))
const menos = (precio: number, pct: number, red: 1 | 10 | 100) => redondearA(Math.round(precio * (100 - pct) / 100), red)

type Origen = 'pct' | 'copia' | 'vacia' | 'excel' | 'medida'
const ORIGENES: [Origen, string, string][] = [
  ['pct', 'Precio de venta con un % menos', 'La forma más rápida: todos los productos con el mismo descuento'],
  ['copia', 'Copiando otra lista', 'Arranca igual a una que ya tenés'],
  ['vacia', 'Vacía', 'Cargás los precios a mano'],
  ['excel', 'Desde un Excel', 'Subís una planilla con los precios'],
  ['medida', 'A medida', 'Elegís categorías o productos, un descuento para cada una y precios puntuales'],
]

/** Buscador de productos para sumar (A medida y precios puntuales). */
const BuscarProducto = ({ productos, onElegir, placeholder }: { productos: ProductoLista[]; onElegir: (p: ProductoLista) => void; placeholder: string }) => {
  const [q, setQ] = useState('')
  const res = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t.length < 2 ? [] : productos.filter(p => p.nombre.toLowerCase().includes(t) || p.codigo?.includes(t)).slice(0, 8)
  }, [q, productos])
  return (
    <div className="relative">
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={cn(campo, 'h-9')} />
      {!!res.length && (
        <div className="absolute left-0 right-0 top-10 z-10 flex flex-col rounded-control border border-borde bg-superficie shadow-lg">
          {res.map(p => (
            <button key={p.id} type="button" onClick={() => { onElegir(p); setQ('') }} className="flex justify-between gap-3 px-3 py-2 text-left text-[13px] hover:bg-superficie-suave">
              <span className="truncate">{p.nombre}</span><span className="shrink-0 font-mono text-texto-2">{formatearPesos(p.precio, { sinCentavosSiCero: true })}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export const ModalNuevaLista = ({ listas, productos, onCerrar, onCreada }: {
  listas: InfoLista[]
  productos: ProductoLista[]
  onCerrar: () => void
  onCreada: (id: number) => void
}) => {
  const sugerido = `Lista ${String.fromCharCode(65 + Math.min(25, listas.length))}`
  const [nombre, setNombre] = useState(sugerido)
  const [paraQuien, setParaQuien] = useState('')
  const [origen, setOrigen] = useState<Origen>('pct')
  const [pct, setPct] = useState('15')
  const [copiaDe, setCopiaDe] = useState<number | null>(listas[0]?.id ?? null)
  const [excel, setExcel] = useState<{ precios: Map<number, number>; texto: string } | null>(null)
  // A medida.
  const [alcance, setAlcance] = useState<'todo' | 'categorias' | 'productos'>('categorias')
  const [catsElegidas, setCatsElegidas] = useState<Set<string>>(new Set())
  const [prodsElegidos, setProdsElegidos] = useState<ProductoLista[]>([])
  const [pctCat, setPctCat] = useState<Record<string, number>>({})
  const [pctProductos, setPctProductos] = useState('15')
  const [redondeo, setRedondeo] = useState<1 | 10 | 100>(10)
  const [puntuales, setPuntuales] = useState<{ p: ProductoLista; precio: string }[]>([])
  const [soloEstos, setSoloEstos] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const categorias = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of productos) m.set(p.categoria, (m.get(p.categoria) ?? 0) + 1)
    return [...m].sort((a, b) => a[0].localeCompare(b[0], 'es'))
  }, [productos])
  const catsUsadas = alcance === 'todo' ? categorias : alcance === 'categorias' ? categorias.filter(([c]) => catsElegidas.has(c)) : []
  const pctDeCat = (c: string) => pctCat[c] ?? 10

  /** Los precios fijos de A medida. */
  const preciosMedida = (): Map<number, number> => {
    const m = new Map<number, number>()
    if (alcance === 'productos') for (const p of prodsElegidos) m.set(p.id, menos(p.precio, pctDe(pctProductos), redondeo))
    else {
      const usadas = new Set(catsUsadas.map(([c]) => c))
      for (const p of productos) if (usadas.has(p.categoria)) m.set(p.id, menos(p.precio, pctDeCat(p.categoria), redondeo))
    }
    for (const x of puntuales) { const c = pesosACentavos(x.precio); if (c != null) m.set(x.p.id, c) }
    return m
  }
  const nMedida = alcance === 'productos' ? prodsElegidos.length : catsUsadas.reduce((a, [, n]) => a + n, 0)
  const resumen = `${alcance === 'productos' ? `${prodsElegidos.length} producto${prodsElegidos.length === 1 ? '' : 's'} elegido${prodsElegidos.length === 1 ? '' : 's'}`
    : `${nMedida.toLocaleString('es-AR')} productos${alcance === 'categorias' ? ` de ${catsUsadas.map(c => c[0]).join(', ') || 'ninguna categoría'}` : ''} con descuento por categoría`}${puntuales.length ? `, ${puntuales.length} ${puntuales.length === 1 ? 'precio puntual' : 'precios puntuales'}` : ''}${soloEstos ? '. Solo ven esto.' : '. Ven el resto a precio de venta.'}`

  const elegirExcel = async () => {
    setError(null)
    try {
      const r = await preciosDesdeExcel()
      if (!r) return
      setExcel({ precios: r.precios, texto: `${r.archivo}: ${r.precios.size} precios${r.noEncontrados ? ` · ${r.noEncontrados} sin encontrar` : ''}${r.conError ? ` · ${r.conError} con error` : ''}` })
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo leer el archivo.') }
  }

  const crear = async () => {
    setGuardando(true); setError(null)
    try {
      let ajuste = 0, solo = false, precios = new Map<number, number>()
      if (origen === 'pct') ajuste = -pctDe(pct)
      if (origen === 'copia') {
        const l = listas.find(x => x.id === copiaDe)
        if (!l) throw new Error('Elegí la lista que querés copiar.')
        ajuste = l.ajustePct; solo = l.soloEstos; precios = await preciosDeLista(l.id)
      }
      if (origen === 'vacia') solo = true
      if (origen === 'excel') {
        if (!excel?.precios.size) throw new Error('Elegí la planilla con los precios.')
        precios = excel.precios; solo = true
      }
      if (origen === 'medida') { precios = preciosMedida(); solo = soloEstos }
      const id = await guardarListaMayorista({ nombre, paraQuien, soloEstos: solo, ajustePct: ajuste, precios })
      toast.success('Lista creada')
      onCreada(id)
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo crear la lista.') }
    finally { setGuardando(false) }
  }

  return (
    <Dialogo abierto titulo="Nueva lista de precios" onCerrar={onCerrar} ancho="w-[680px]"
      acciones={<>
        {error && <span role="alert" className="mr-auto self-center text-[13px] text-error">{error}</span>}
        <Boton onClick={onCerrar}>Cancelar</Boton>
        <Boton principal disabled={guardando} onClick={() => void crear()}>{guardando ? 'Creando…' : 'Crear y cargar precios'}</Boton>
      </>}>
      <p className="mb-3 text-[13px] text-texto-2">Después la asignás a los clientes que quieras.</p>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <label className={etiqueta}>Nombre<input value={nombre} onChange={e => setNombre(e.target.value)} maxLength={60} className={campo} /></label>
        <label className={etiqueta}><span>Para quién es <span className="text-texto-3">(opcional)</span></span>
          <input value={paraQuien} onChange={e => setParaQuien(e.target.value)} placeholder="Ej.: Instaladores y electricistas" maxLength={80} className={campo} /></label>
      </div>

      <span className="mt-4 block text-[13px] font-semibold">¿Cómo arranca?</span>
      <div className="mt-2 flex flex-col gap-1.5">
        {ORIGENES.map(([v, n, ej]) => <Opcion key={v} activo={origen === v} nombre={n} ejemplo={ej} onClick={() => setOrigen(v)} disabled={v === 'copia' && !listas.length} />)}
      </div>

      <div className="mt-3 pb-2">
        {origen === 'pct' && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">Precio de venta menos
            <input value={pct} onChange={e => setPct(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" aria-label="Porcentaje" className={cn(campo, 'h-9 w-16 font-mono')} />%
            <span className="text-texto-2">· después podés ajustar producto por producto</span>
          </div>
        )}
        {origen === 'copia' && (
          <div className="flex flex-wrap items-center gap-1.5 text-[13px]">Copiar los precios de
            {listas.map(l => <Chip key={l.id} activo={copiaDe === l.id} onClick={() => setCopiaDe(l.id)}>{l.nombre}</Chip>)}
          </div>
        )}
        {origen === 'excel' && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <Boton className="h-9 px-3" onClick={() => void elegirExcel()}>Elegir archivo</Boton>
            <span className="text-texto-2">{excel?.texto ?? 'Columnas: código o nombre, y precio.'} <button type="button" onClick={() => void bajarModeloLista()} className="font-semibold text-acento-texto hover:underline">Bajar modelo</button></span>
          </div>
        )}
        {origen === 'medida' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-2 rounded-[12px] border border-borde p-3">
              <b className="text-[13.5px]">1 · Qué productos entran</b>
              <div className="flex flex-wrap gap-1.5">
                <Chip activo={alcance === 'todo'} onClick={() => setAlcance('todo')}>Todo el catálogo</Chip>
                <Chip activo={alcance === 'categorias'} onClick={() => setAlcance('categorias')}>Algunas categorías</Chip>
                <Chip activo={alcance === 'productos'} onClick={() => setAlcance('productos')}>Productos elegidos</Chip>
              </div>
              {alcance === 'categorias' && (
                <div className="flex flex-wrap gap-1.5">
                  {categorias.map(([c]) => (
                    <Chip key={c} activo={catsElegidas.has(c)} onClick={() => setCatsElegidas(s => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n })}>{catsElegidas.has(c) ? '✓ ' : ''}{c}</Chip>
                  ))}
                </div>
              )}
              {alcance === 'productos' && (
                <div className="flex flex-col gap-1.5">
                  <BuscarProducto productos={productos} placeholder="Buscar productos para sumar" onElegir={p => setProdsElegidos(l => (l.some(x => x.id === p.id) ? l : [...l, p]))} />
                  <div className="flex flex-wrap gap-1.5">
                    {prodsElegidos.map(p => (
                      <button key={p.id} type="button" onClick={() => setProdsElegidos(l => l.filter(x => x.id !== p.id))} className="rounded-pastilla bg-superficie-suave px-2.5 py-1 text-[12.5px]">{p.nombre} ✕</button>
                    ))}
                  </div>
                  <span className="flex items-center gap-2 text-[13px]">Precio de venta menos
                    <input value={pctProductos} onChange={e => setPctProductos(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" aria-label="Porcentaje de los productos elegidos" className={cn(campo, 'h-9 w-16 font-mono')} />%</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-4 border-t border-borde pt-2">
                <span className="flex flex-col gap-[3px]">
                  <b className="text-[13.5px]">Los clientes con esta lista ven solo estos productos</b>
                  <span className="text-[12.5px] text-texto-2">Apagado: ven todo el catálogo, y lo que no está en la lista al precio de venta.</span>
                </span>
                <Interruptor activo={soloEstos} etiqueta="Ven solo estos productos" onCambiar={setSoloEstos} />
              </div>
            </div>

            {alcance !== 'productos' && (
              <div className="flex flex-col gap-2 rounded-[12px] border border-borde p-3">
                <b className="text-[13.5px]">2 · Descuento por categoría</b>
                {!catsUsadas.length && <span className="text-[12.5px] text-texto-2">Elegí al menos una categoría.</span>}
                {catsUsadas.map(([c, n]) => (
                  <div key={c} className="flex items-center gap-2.5 border-t border-borde pt-2 text-[13px] first:border-0">
                    <span className="min-w-0 flex-1">{c} <span className="text-texto-3">· {n} productos</span></span>
                    <span className="text-texto-2">Precio de venta menos</span>
                    <input value={String(pctDeCat(c))} onChange={e => setPctCat(x => ({ ...x, [c]: pctDe(e.target.value) }))} inputMode="numeric" aria-label={`Descuento de ${c}`} className={cn(campo, 'h-9 w-16 font-mono')} />%
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-[13px]">Redondear a
              {([1, 10, 100] as const).map(r => <Chip key={r} activo={redondeo === r} onClick={() => setRedondeo(r)}>$ {r}</Chip>)}
            </div>

            <div className="flex flex-col gap-2 rounded-[12px] border border-borde p-3">
              <b className="text-[13.5px]">3 · Precios puntuales <span className="font-normal text-texto-3">(opcional)</span></b>
              <span className="text-[12.5px] text-texto-2">Para productos que querés a un precio fijo, sin importar el descuento.</span>
              {puntuales.map((x, i) => (
                <div key={x.p.id} className="flex items-center gap-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{x.p.nombre} <span className="text-texto-3">· venta {formatearPesos(x.p.precio, { sinCentavosSiCero: true })}</span></span>
                  <span className="text-texto-2">$</span>
                  <input value={x.precio} onChange={e => setPuntuales(l => l.map((y, k) => (k === i ? { ...y, precio: e.target.value } : y)))} inputMode="decimal" aria-label="Precio puntual" className={cn(campo, 'h-9 w-28 font-mono')} />
                  <button type="button" aria-label="Quitar" onClick={() => setPuntuales(l => l.filter((_, k) => k !== i))} className="px-1.5 text-texto-3 hover:text-texto">✕</button>
                </div>
              ))}
              <BuscarProducto productos={productos} placeholder="+ Agregar precio puntual (buscá el producto)"
                onElegir={p => setPuntuales(l => (l.some(x => x.p.id === p.id) ? l : [...l, { p, precio: centavosAPesos(p.precio) }]))} />
            </div>
            <div className="rounded-[12px] bg-superficie-suave px-3 py-2.5 text-[13px]"><b>Resumen:</b> {resumen}</div>
          </div>
        )}
      </div>
    </Dialogo>
  )
}

/** Precios de la lista: la tabla para editar cada precio, aplicar un % por categoría e importar de Excel. */
export const ModalPreciosLista = ({ lista, productos, onCerrar, onGuardada }: {
  lista: InfoLista
  productos: ProductoLista[]
  onCerrar: () => void
  onGuardada: () => void
}) => {
  const [nombre, setNombre] = useState(lista.nombre)
  const [precios, setPrecios] = useState<Map<number, number> | null>(null)
  const [soloEstos, setSoloEstos] = useState(lista.soloEstos)
  const [cat, setCat] = useState('Todas')
  const [masa, setMasa] = useState('20')
  const [buscar, setBuscar] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { void preciosDeLista(lista.id).then(setPrecios) }, [lista.id])
  const categorias = useMemo(() => ['Todas', ...[...new Set(productos.map(p => p.categoria))].sort((a, b) => a.localeCompare(b, 'es'))], [productos])
  const filtrados = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    return productos.filter(p => (cat === 'Todas' || p.categoria === cat) && (!q || p.nombre.toLowerCase().includes(q) || p.codigo?.includes(q)))
  }, [productos, cat, buscar])
  const visibles = filtrados.slice(0, 200)

  const ponerPrecio = (id: number, c: number | null) => setPrecios(m => { const n = new Map(m ?? []); if (c == null) n.delete(id); else n.set(id, c); return n })
  const aplicarMasa = () => {
    const pct = pctDe(masa)
    setPrecios(m => { const n = new Map(m ?? []); for (const p of filtrados) n.set(p.id, menos(p.precio, pct, 10)); return n })
  }
  const importar = async () => {
    setAviso(null)
    try {
      const r = await preciosDesdeExcel()
      if (!r) return
      setPrecios(m => { const n = new Map(m ?? []); for (const [k, v] of r.precios) n.set(k, v); return n })
      setAviso(`${r.precios.size} precios cargados de ${r.archivo}${r.noEncontrados ? ` · ${r.noEncontrados} sin encontrar` : ''}${r.conError ? ` · ${r.conError} con error` : ''}. Revisalos y guardá.`)
    } catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo leer el archivo.') }
  }
  const guardar = async () => {
    if (!precios) return
    setGuardando(true); setAviso(null)
    try {
      await guardarListaMayorista({ id: lista.id, nombre, paraQuien: lista.paraQuien ?? '', soloEstos, ajustePct: lista.ajustePct, precios })
      toast.success('Lista guardada')
      onGuardada()
    } catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo guardar.') }
    finally { setGuardando(false) }
  }

  return (
    <Dialogo abierto titulo="Precios de la lista" onCerrar={onCerrar} ancho="w-[900px]"
      acciones={<>
        <span className="mr-auto self-center text-[12.5px] text-texto-2">Mostrando {visibles.length.toLocaleString('es-AR')} de {filtrados.length.toLocaleString('es-AR')} productos. También podés importarla desde Excel.</span>
        <Boton onClick={() => void importar()}>Importar Excel</Boton>
        <Boton principal disabled={guardando || !precios} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar lista'}</Boton>
      </>}>
      <p className="mb-3 text-[13px] text-texto-2">Lo que cargues acá es lo que ven los clientes que tienen esta lista.{lista.ajustePct ? ` Los productos sin precio cargado van con el precio de venta ${lista.ajustePct > 0 ? '+' : '−'}${Math.abs(lista.ajustePct)} %.` : ''}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className={cn(etiqueta, 'w-[220px]')}>Nombre de la lista<input value={nombre} onChange={e => setNombre(e.target.value)} aria-label="Nombre de la lista" className={campo} /></label>
        <label className="flex w-[220px] items-center gap-2 rounded-control border border-borde-fuerte px-3 focus-within:border-texto">
          <Search size={15} className="text-texto-3" aria-hidden="true" />
          <input type="search" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar producto" aria-label="Buscar producto" className="h-10 min-w-0 flex-1 bg-transparent outline-none" />
        </label>
        <span className="flex flex-wrap items-center gap-1.5 text-[13px]">Aplicar a
          <select value={cat} onChange={e => setCat(e.target.value)} aria-label="Categoría" className={cn(campo, 'h-9 w-[160px]')}>
            {categorias.map(c => <option key={c}>{c}</option>)}
          </select>
          <input value={masa} onChange={e => setMasa(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" aria-label="Porcentaje a aplicar" className={cn(campo, 'h-9 w-14 font-mono')} />% menos
          <Boton className="h-9 px-3" onClick={aplicarMasa}>Aplicar</Boton>
        </span>
      </div>
      {aviso && <p className="mt-2 text-[13px] text-texto-2">{aviso}</p>}

      <div className="mt-3 overflow-hidden rounded-[12px] border border-borde">
        <div className="grid grid-cols-[2fr_1fr_1fr_1.1fr_0.8fr] gap-2 bg-superficie-suave px-3 py-2 text-[11.5px] text-texto-3">
          <span>Producto</span><span>Categoría</span><span className="text-right">Precio de venta</span><span>Precio en la lista</span><span className="text-right">Diferencia</span>
        </div>
        <div className="max-h-[380px] overflow-y-auto">
          {visibles.map(p => {
            const fijo = precios?.get(p.id)
            const efectivo = fijo ?? (soloEstos ? null : Math.max(0, Math.round(p.precio * (1 + lista.ajustePct / 100))))
            const dif = efectivo != null && p.precio > 0 ? Math.round((efectivo - p.precio) / p.precio * 100) : null
            return (
              <div key={p.id} className="grid grid-cols-[2fr_1fr_1fr_1.1fr_0.8fr] items-center gap-2 border-t border-borde px-3 py-1.5 text-[13px]">
                <span className="truncate">{p.nombre}</span>
                <span className="truncate text-texto-2">{p.categoria}</span>
                <span className="text-right font-mono">{formatearPesos(p.precio, { sinCentavosSiCero: true })}</span>
                <span className="flex items-center gap-1"><span className="text-texto-3">$</span>
                  <input key={`${p.id}-${fijo ?? ''}`} defaultValue={centavosAPesos(fijo)} placeholder={efectivo != null && fijo == null ? centavosAPesos(efectivo) : ''}
                    onBlur={e => ponerPrecio(p.id, pesosACentavos(e.target.value))} inputMode="decimal" aria-label={`Precio de ${p.nombre} en ${nombre}`}
                    className={cn(campo, 'h-8 px-2 font-mono')} /></span>
                <span className={cn('text-right font-semibold', dif == null ? 'text-texto-3' : dif < 0 ? 'text-ok' : dif > 0 ? 'text-error' : 'text-texto')}>
                  {dif == null ? 'Sin precio' : `${dif > 0 ? '+' : ''}${dif}%`}
                </span>
              </div>
            )
          })}
          {!visibles.length && <div className="px-3 py-6 text-center text-[13px] text-texto-2">No hay productos con ese filtro.</div>}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <span className="flex flex-col gap-[3px]">
          <b className="text-[13.5px]">Productos sin precio en esta lista</b>
          <span className="text-[12.5px] text-texto-2">{soloEstos ? 'Los clientes con esta lista no los ven en el catálogo.' : lista.ajustePct ? 'Los ven con el precio de venta y el % de la lista.' : 'Los ven con el precio de venta común.'}</span>
        </span>
        <div className="flex gap-1.5">
          <Chip activo={soloEstos} onClick={() => setSoloEstos(true)}>No se muestran</Chip>
          <Chip activo={!soloEstos} onClick={() => setSoloEstos(false)}>Precio de venta</Chip>
        </div>
      </div>
    </Dialogo>
  )
}
