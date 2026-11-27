import { useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Tag, Trash2, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { useEdicion } from '../../lib/permisos'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import {
  TIPOS_PROMO, activarPromocion, ahorroEnLinea, borrarPromocion, etiquetaPromo, guardarPromocion, resultadosPromociones,
  usePromosStore, vigente, type DatosPromo, type Promocion, type ResultadoPromo, type TipoPromo,
} from '../../lib/promociones'
import { Boton, BotonIcono, Dialogo, Pastilla, Segmentado, cabeceraTabla, campo, etiqueta, panel } from '../../components/ui/kit'

// Lista de precios → Promociones (desde 2.9.0): se aplican solas en el POS al armar el carrito.

const money = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const DIAS = [{ n: 1, l: 'Lun' }, { n: 2, l: 'Mar' }, { n: 3, l: 'Mié' }, { n: 4, l: 'Jue' }, { n: 5, l: 'Vie' }, { n: 6, l: 'Sáb' }, { n: 0, l: 'Dom' }]
const FORMAS = [{ id: 'efectivo', l: 'Efectivo' }, { id: 'transferencia', l: 'Transferencia' }, { id: 'tarjeta', l: 'Tarjeta' }]
const fecha = (d: string) => d.split('-').reverse().slice(0, 2).join('/')

function vigencia(p: Promocion): string {
  const partes: string[] = []
  if (p.desde && p.hasta) partes.push(`${fecha(p.desde)} al ${fecha(p.hasta)}`)
  else if (p.desde) partes.push(`desde el ${fecha(p.desde)}`)
  else if (p.hasta) partes.push(`hasta el ${fecha(p.hasta)}`)
  if (p.diasSemana?.length) partes.push(`solo ${DIAS.filter(d => p.diasSemana!.includes(d.n)).map(d => d.l.toLowerCase()).join(', ')}`)
  return partes.join(' · ') || 'Siempre'
}

interface Form {
  nombre: string; tipo: TipoPromo; productos: number[]; categoriaId: number | null
  n: string; m: string; pct: string; desdeUnidades: string; precio: string
  combo: { productoId: number; cantidad: string }[]; formas: string[]
  desde: string; hasta: string; dias: number[]; activa: boolean
}

const VACIO: Form = {
  nombre: '', tipo: 'nxm', productos: [], categoriaId: null, n: '2', m: '1', pct: '50', desdeUnidades: '12', precio: '',
  combo: [], formas: ['efectivo'], desde: '', hasta: '', dias: [], activa: true,
}

function aForm(p: Promocion): Form {
  const f: Form = { ...VACIO, nombre: p.nombre, tipo: p.tipo, desde: p.desde ?? '', hasta: p.hasta ?? '', dias: p.diasSemana ?? [], activa: p.activa }
  const pesos = (c: number) => String(c / 100).replace('.', ',')
  switch (p.tipo) {
    case 'nxm': return { ...f, productos: p.config.productos, categoriaId: p.config.categoriaId, n: String(p.config.n), m: String(p.config.m) }
    case 'segunda': return { ...f, productos: p.config.productos, categoriaId: p.config.categoriaId, pct: String(p.config.pct) }
    case 'mayorista': return { ...f, productos: p.config.productos, categoriaId: p.config.categoriaId, desdeUnidades: String(p.config.desde), precio: pesos(p.config.precio) }
    case 'combo': return { ...f, combo: p.config.items.map(i => ({ productoId: i.productoId, cantidad: String(i.cantidad) })), precio: pesos(p.config.precio) }
    case 'medio_pago': return { ...f, formas: p.config.formas, pct: String(p.config.pct) }
  }
}

function aDatos(f: Form): DatosPromo {
  const base = { nombre: f.nombre, desde: f.desde || null, hasta: f.hasta || null, diasSemana: f.dias.length ? f.dias : null, activa: f.activa }
  const prod = { productos: f.productos, categoriaId: f.categoriaId }
  switch (f.tipo) {
    case 'nxm': return { ...base, tipo: 'nxm', config: { ...prod, n: Number(f.n) || 0, m: Number(f.m) || 0 } }
    case 'segunda': return { ...base, tipo: 'segunda', config: { ...prod, pct: Number(f.pct) || 0 } }
    case 'mayorista': return { ...base, tipo: 'mayorista', config: { ...prod, desde: Number(f.desdeUnidades) || 0, precio: aCentavos(f.precio) } }
    case 'combo': return { ...base, tipo: 'combo', config: { items: f.combo.map(i => ({ productoId: i.productoId, cantidad: Number(i.cantidad) || 0 })), precio: aCentavos(f.precio) } }
    case 'medio_pago': return { ...base, tipo: 'medio_pago', config: { formas: f.formas, pct: Number(f.pct) || 0 } }
  }
}

/** Buscador para sumar productos a la promo. */
const ElegirProducto = ({ onElegir, excluir }: { onElegir: (id: number) => void; excluir: number[] }) => {
  const productos = useInventarioStore(s => s.productos)
  const [q, setQ] = useState('')
  const lista = q.trim().length < 2 ? [] : productos.filter(p => p.activo && !p.borrador && !excluir.includes(p.id) && p.nombre.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6)
  return (
    <div className="relative">
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar producto para sumar…" className={campo} />
      {lista.length > 0 && (
        <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-control border border-borde bg-superficie shadow-lg">
          {lista.map(p => (
            <button key={p.id} type="button" onClick={() => { onElegir(p.id); setQ('') }} className="flex w-full justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-superficie-suave">
              <span className="truncate">{p.nombre}</span><span className="font-mono text-texto-2">{money(p.precio)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const ModalPromo = ({ abierta, promo, onCerrar }: { abierta: boolean; promo: Promocion | null; onCerrar: () => void }) => {
  const { productos, categorias, cargarCategorias } = useInventarioStore()
  const ed = useEdicion('lista-precios')
  const [f, setF] = useState<Form>(VACIO)
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { if (abierta) { setF(promo ? aForm(promo) : VACIO); setGuardando(false); void cargarCategorias() } }, [abierta, promo, cargarCategorias])
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(x => ({ ...x, [k]: v }))
  const nombreDe = (id: number) => productos.find(p => p.id === id)?.nombre ?? `#${id}`
  const precioDe = (id: number) => productos.find(p => p.id === id)?.precio ?? 0

  // Vista previa del ahorro con un ejemplo armado con lo que se eligió.
  const ejemplo = useMemo((): string | null => {
    const d = aDatos(f)
    const p = { ...d, id: 0 } as Promocion
    const primero = f.productos[0] ?? productos.find(x => f.categoriaId !== null && x.categoriaId === f.categoriaId)?.id
    switch (d.tipo) {
      case 'nxm': case 'segunda': case 'mayorista': {
        if (!primero) return null
        const cant = d.tipo === 'nxm' ? d.config.n : d.tipo === 'segunda' ? 2 : d.config.desde
        const linea = { productoId: primero, cantidad: cant, precioUnitario: precioDe(primero), categoriaId: productos.find(x => x.id === primero)?.categoriaId ?? null }
        const ahorro = ahorroEnLinea(p, linea)
        return ahorro > 0 ? `Llevando ${cant} × ${nombreDe(primero)} (${money(linea.precioUnitario)} c/u) el cliente ahorra ${money(ahorro)}: paga ${money(linea.precioUnitario * cant - ahorro)}.` : null
      }
      case 'combo': {
        if (d.config.items.length < 2) return null
        const lista = d.config.items.reduce((t, i) => t + precioDe(i.productoId) * i.cantidad, 0)
        return d.config.precio > 0 ? `Por separado ${money(lista)}; en combo ${money(d.config.precio)}: ahorra ${money(Math.max(0, lista - d.config.precio))}.` : null
      }
      case 'medio_pago': return d.config.pct > 0 ? `En una compra de ${money(1000000)} pagando con ${d.config.formas.join(' o ')}, ahorra ${money(Math.round(1000000 * d.config.pct / 100))}.` : null
    }
  }, [f, productos]) // eslint-disable-line react-hooks/exhaustive-deps

  const guardar = async () => {
    setGuardando(true)
    try { await guardarPromocion(aDatos(f), promo?.id); toast.success('Promoción guardada'); onCerrar() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar'); setGuardando(false) }
  }

  const porProducto = f.tipo === 'nxm' || f.tipo === 'segunda' || f.tipo === 'mayorista'
  const ayuda = TIPOS_PROMO.find(t => t.id === f.tipo)?.ayuda

  return (
    <Dialogo abierto={abierta} titulo={promo ? 'Editar promoción' : 'Nueva promoción'} onCerrar={onCerrar} ancho="w-[600px]"
      acciones={<><Boton onClick={onCerrar} disabled={guardando}>Cancelar</Boton><Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton></>}>
      <div className="flex flex-col gap-3.5 pb-1">
        <label className={etiqueta}>Nombre<input value={f.nombre} onChange={e => set('nombre', e.target.value)} placeholder="2x1 en gaseosas" maxLength={60} className={campo} autoFocus /></label>
        <label className={etiqueta}>Tipo
          <select value={f.tipo} onChange={e => set('tipo', e.target.value as TipoPromo)} className={campo}>
            {TIPOS_PROMO.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <span className="text-[12px] text-texto-3">{ayuda}</span>
        </label>

        {porProducto && (
          <div className="flex flex-col gap-2 rounded-tarjeta border border-borde p-3">
            <span className="text-[12px] text-texto-2">Productos (o toda una categoría)</span>
            <div className="flex flex-wrap gap-1.5">
              {f.productos.map(id => (
                <span key={id} className="flex items-center gap-1 rounded-pastilla bg-superficie-suave px-2.5 py-1 text-[12px]">
                  {nombreDe(id)}<button type="button" aria-label="Quitar" onClick={() => set('productos', f.productos.filter(x => x !== id))}><X size={12} /></button>
                </span>
              ))}
            </div>
            <ElegirProducto excluir={f.productos} onElegir={id => set('productos', [...f.productos, id])} />
            <select value={f.categoriaId ?? ''} onChange={e => set('categoriaId', e.target.value ? Number(e.target.value) : null)} className={campo} aria-label="Categoría">
              <option value="">Sin categoría (solo los productos elegidos)</option>
              {categorias.map(c => <option key={c.id} value={c.id}>Toda la categoría {c.nombre}</option>)}
            </select>
            <span className="text-[12px] text-texto-3">Con una categoría, cada producto de la categoría cuenta por separado (2x1 de la misma gaseosa, no mezclando).</span>
          </div>
        )}

        {f.tipo === 'nxm' && (
          <div className="flex items-center gap-2 text-[13px]">Llevás <input value={f.n} onChange={e => set('n', e.target.value.replace(/\D/g, ''))} className={cn(campo, 'h-9 w-16 text-center font-mono')} aria-label="N" />
            y pagás <input value={f.m} onChange={e => set('m', e.target.value.replace(/\D/g, ''))} className={cn(campo, 'h-9 w-16 text-center font-mono')} aria-label="M" /></div>
        )}
        {f.tipo === 'segunda' && (
          <div className="flex items-center gap-2 text-[13px]">La segunda unidad sale al <input value={f.pct} onChange={e => set('pct', e.target.value.replace(/\D/g, ''))} className={cn(campo, 'h-9 w-16 text-center font-mono')} aria-label="Porcentaje" />% del precio</div>
        )}
        {f.tipo === 'mayorista' && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">Desde <input value={f.desdeUnidades} onChange={e => set('desdeUnidades', e.target.value.replace(/\D/g, ''))} className={cn(campo, 'h-9 w-16 text-center font-mono')} aria-label="Desde unidades" />
            unidades, cada una a $ <input value={f.precio} onChange={e => set('precio', e.target.value)} inputMode="decimal" className={cn(campo, 'h-9 w-28 font-mono')} aria-label="Precio mayorista" /></div>
        )}
        {f.tipo === 'combo' && (
          <div className="flex flex-col gap-2 rounded-tarjeta border border-borde p-3">
            {f.combo.map((i, k) => (
              <div key={i.productoId} className="flex items-center gap-2 text-[13px]">
                <input value={i.cantidad} onChange={e => set('combo', f.combo.map((x, j) => (j === k ? { ...x, cantidad: e.target.value.replace(/\D/g, '') } : x)))} className={cn(campo, 'h-9 w-14 text-center font-mono')} aria-label="Cantidad" />
                <span className="min-w-0 flex-1 truncate">× {nombreDe(i.productoId)} <span className="text-texto-3">({money(precioDe(i.productoId))})</span></span>
                <BotonIcono aria-label="Quitar" onClick={() => set('combo', f.combo.filter((_, j) => j !== k))}><X size={13} /></BotonIcono>
              </div>
            ))}
            <ElegirProducto excluir={f.combo.map(i => i.productoId)} onElegir={id => set('combo', [...f.combo, { productoId: id, cantidad: '1' }])} />
            <label className="flex items-center gap-2 text-[13px]">Precio del combo $ <input value={f.precio} onChange={e => set('precio', e.target.value)} inputMode="decimal" className={cn(campo, 'h-9 w-32 font-mono')} /></label>
          </div>
        )}
        {f.tipo === 'medio_pago' && (
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            <input value={f.pct} onChange={e => set('pct', e.target.value.replace(/\D/g, ''))} className={cn(campo, 'h-9 w-16 text-center font-mono')} aria-label="Porcentaje" />% menos pagando con
            {FORMAS.map(m => (
              <label key={m.id} className="flex items-center gap-1.5">
                <input type="checkbox" checked={f.formas.includes(m.id)} onChange={e => set('formas', e.target.checked ? [...f.formas, m.id] : f.formas.filter(x => x !== m.id))} className="h-4 w-4 accent-texto" />{m.l}
              </label>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-2 rounded-tarjeta border border-borde p-3">
          <span className="text-[12px] text-texto-2">Vigencia</span>
          <div className="flex flex-wrap gap-3">
            <label className={etiqueta}>Desde<input type="date" value={f.desde} onChange={e => set('desde', e.target.value)} className={cn(campo, 'w-40')} /></label>
            <label className={etiqueta}>Hasta<input type="date" value={f.hasta} onChange={e => set('hasta', e.target.value)} className={cn(campo, 'w-40')} /></label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DIAS.map(d => {
              const on = f.dias.includes(d.n)
              return <button key={d.n} type="button" aria-pressed={on} onClick={() => set('dias', on ? f.dias.filter(x => x !== d.n) : [...f.dias, d.n])}
                className={cn('h-8 w-12 rounded-pastilla border text-[12px]', on ? 'border-texto bg-texto font-medium text-superficie' : 'border-borde-fuerte text-texto-2 hover:bg-superficie-suave')}>{d.l}</button>
            })}
          </div>
          <span className="text-[12px] text-texto-3">Sin fechas vale siempre. Sin días marcados vale todos los días; por ejemplo, marcá solo «Mar» para una promo de los martes.</span>
        </div>

        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.activa} onChange={e => set('activa', e.target.checked)} className="h-4 w-4 accent-texto" />Activa</label>
        {ejemplo && <div className="rounded-control bg-ok-suave px-3 py-2 text-[13px] text-ok">{ejemplo}</div>}
      </div>
    </Dialogo>
  )
}

export const Promociones = () => {
  const { promos, cargar } = usePromosStore()
  const ed = useEdicion('lista-precios')
  const cargarProductos = useInventarioStore(s => s.cargarProductos)
  const [editar, setEditar] = useState<Promocion | null>(null)
  const [nueva, setNueva] = useState(false)
  const [borrar, setBorrar] = useState<Promocion | null>(null)
  const [resultados, setResultados] = useState<ResultadoPromo[]>([])

  useEffect(() => { void cargar(); void cargarProductos() }, [cargar, cargarProductos])
  useEffect(() => {
    const hoy = new Date(); const desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1)
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    resultadosPromociones(iso(desde), iso(hoy)).then(setResultados).catch(() => setResultados([]))
  }, [promos])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-texto-2">Se aplican solas en el Punto de venta al armar el carrito. Si dos aplican al mismo producto, se usa la que más ahorra.</p>
        <Boton principal onClick={() => setNueva(true)} {...ed}><Plus size={14} />Nueva promoción</Boton>
      </div>
      <section className={cn(panel, 'overflow-hidden')}>
        {promos.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-texto-3"><Tag size={22} aria-hidden="true" /><p className="text-[13px]">Todavía no hay promociones.</p></div>
        ) : (
          <table className="w-full border-collapse text-[13px]">
            <thead><tr className={cabeceraTabla}>
              <th className="px-[18px] py-2.5 font-normal">Promoción</th><th className="px-2 py-2.5 font-normal">Tipo</th>
              <th className="px-2 py-2.5 font-normal">Vigencia</th><th className="px-2 py-2.5 font-normal">Estado</th><th className="w-24" />
            </tr></thead>
            <tbody>
              {promos.map(p => (
                <tr key={p.id} className="border-b border-borde last:border-0">
                  <td className="px-[18px] py-2.5 font-medium">{p.nombre}</td>
                  <td className="px-2 py-2.5"><Pastilla tono="acento">{etiquetaPromo(p)}</Pastilla></td>
                  <td className="px-2 py-2.5 text-texto-2">{vigencia(p)}</td>
                  <td className="px-2 py-2.5">
                    <Segmentado etiqueta={`Estado de ${p.nombre}`} chico valor={p.activa ? 'si' : 'no'} onCambiar={v => void activarPromocion(p.id, v === 'si').catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo cambiar'))}
                      opciones={[{ id: 'si', label: vigente(p) ? 'Activa hoy' : 'Activa' }, { id: 'no', label: 'Pausada' }]} />
                  </td>
                  <td className="pr-[18px] text-right">
                    <BotonIcono aria-label="Editar" onClick={() => setEditar(p)} {...ed}><Pencil size={14} /></BotonIcono>
                    <BotonIcono aria-label="Borrar" onClick={() => setBorrar(p)} {...ed} className="hover:bg-error/10 hover:text-error"><Trash2 size={14} /></BotonIcono>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {resultados.length > 0 && (
        <section className={cn(panel, 'overflow-hidden')}>
          <div className="border-b border-borde px-[18px] py-3 text-seccion font-semibold">Resultados del mes</div>
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead><tr className={cabeceraTabla}><th className="px-[18px] py-2.5 font-normal">Promoción</th><th className="px-2 py-2.5 text-right font-normal">Ventas</th>
              <th className="px-2 py-2.5 text-right font-normal">Vendido</th><th className="px-[18px] py-2.5 text-right font-normal">Descontado</th></tr></thead>
            <tbody>{resultados.map(r => (
              <tr key={r.promocionId} className="border-b border-borde last:border-0"><td className="px-[18px] py-2.5">{r.nombre}</td><td className="px-2 py-2.5 text-right font-mono">{r.ventas}</td>
                <td className="px-2 py-2.5 text-right font-mono">{money(r.vendido)}</td><td className="px-[18px] py-2.5 text-right font-mono text-alerta">− {money(r.descontado)}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}

      <ModalPromo abierta={nueva || editar !== null} promo={editar} onCerrar={() => { setNueva(false); setEditar(null) }} />
      <Dialogo abierto={borrar !== null} titulo="Borrar promoción" onCerrar={() => setBorrar(null)} ancho="w-[380px]"
        acciones={<><Boton onClick={() => setBorrar(null)}>Cancelar</Boton><Boton peligro onClick={() => borrar && void borrarPromocion(borrar.id, borrar.nombre).then(() => setBorrar(null))}>Borrar</Boton></>}>
        <p className="pb-1 text-[13px] text-texto-2">¿Borrar «{borrar?.nombre}»? Las ventas que ya la usaron quedan como están.</p>
      </Dialogo>
    </div>
  )
}
