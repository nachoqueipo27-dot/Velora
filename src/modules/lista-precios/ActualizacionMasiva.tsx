import { useEffect, useMemo, useState } from 'react'
import { Info } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useListaPreciosStore } from '../../store/listaPreciosStore'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { REDONDEOS, leerRedondeo, type Redondeo } from '../../lib/finanzas/avisos'
import { Boton, Dialogo, cabeceraTabla, campo, etiqueta, panel } from '../../components/ui/kit'
import { margenDe, productosDelProveedor, textoMargen } from './comun'

type Alcance = 'todos' | 'seleccion' | `cat:${string}` | `prov:${number}`

/**
 * Actualizar por porcentaje (Precios.dc.html): a todos, a una categoría, a lo de un proveedor
 * o a los elegidos en la lista; redondeo y la vista previa "Así quedan" antes de aplicar.
 */
export const ActualizacionMasiva = ({ seleccion, onAplicado }: { seleccion: Set<number>; onAplicado: () => void }) => {
  const { items, previsualizacion, cargarItems, previsualizarAumento, cancelarPrevisualizacion, aplicarAumento } = useListaPreciosStore()
  const { proveedores, cargarProveedores } = useProveedoresStore()
  const ed = useEdicion('lista-precios')
  const verCostos = usePermiso('inventario') === 'editar'
  const [alcance, setAlcance] = useState<Alcance>(seleccion.size ? 'seleccion' : 'todos')
  const [porcentaje, setPorcentaje] = useState('')
  const [redondeo, setRedondeo] = useState<Redondeo>(0)
  const [motivo, setMotivo] = useState('')
  const [idsProveedor, setIdsProveedor] = useState<number[]>([])
  const [confirmar, setConfirmar] = useState(false)
  const [aplicando, setAplicando] = useState(false)

  useEffect(() => { void cargarItems(); void cargarProveedores(); leerRedondeo().then(setRedondeo).catch(() => {}) }, [cargarItems, cargarProveedores])
  useEffect(() => () => cancelarPrevisualizacion(), [cancelarPrevisualizacion])
  useEffect(() => {
    if (!alcance.startsWith('prov:')) { setIdsProveedor([]); return }
    productosDelProveedor(Number(alcance.slice(5))).then(setIdsProveedor).catch(() => setIdsProveedor([]))
  }, [alcance])

  const categorias = useMemo(() => {
    const m = new Map<string, number>()
    items.forEach(i => { if (i.categoria) m.set(i.categoria, (m.get(i.categoria) ?? 0) + 1) })
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [items])

  const ids = useMemo(() => {
    if (alcance === 'todos') return items.map(i => i.productoId)
    if (alcance === 'seleccion') return items.filter(i => seleccion.has(i.productoId)).map(i => i.productoId)
    if (alcance.startsWith('cat:')) return items.filter(i => i.categoria === alcance.slice(4)).map(i => i.productoId)
    const del = new Set(idsProveedor)
    return items.filter(i => del.has(i.productoId)).map(i => i.productoId)
  }, [alcance, items, seleccion, idsProveedor])

  const pct = Number(porcentaje.replace(',', '.'))
  const pctValido = porcentaje.trim() !== '' && Number.isFinite(pct) && pct !== 0 && pct > -100

  // La vista previa se arma sola con cada cambio (todavía no se aplica).
  useEffect(() => {
    if (pctValido && ids.length) previsualizarAumento(pct, ids, redondeo)
    else cancelarPrevisualizacion()
  }, [pct, pctValido, ids, redondeo, previsualizarAumento, cancelarPrevisualizacion])

  const cambian = (previsualizacion ?? []).filter(i => (i.precioNuevo ?? i.precioActual) !== i.precioActual).length

  const aplicar = async () => {
    setAplicando(true)
    try {
      const n = await aplicarAumento(pct, ids, redondeo, motivo.trim() || undefined)
      toast.success(`${n} precio${n === 1 ? '' : 's'} actualizado${n === 1 ? '' : 's'}. La lista de antes quedó en Historial de listas.`)
      setConfirmar(false); setPorcentaje(''); setMotivo('')
      onAplicado()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron actualizar los precios')
    } finally {
      setAplicando(false)
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section data-ayuda="aumento-porcentaje" className={cn(panel, 'flex min-w-0 max-w-[420px] flex-[1_1_340px] flex-col gap-3.5 p-5')}>
        <h2 className="text-[15px] font-semibold">Actualizar por porcentaje</h2>
        <label className={etiqueta}>Aplicar a
          <select value={alcance} onChange={e => setAlcance(e.target.value as Alcance)} className={campo}>
            <option value="todos">Todos los productos ({items.length})</option>
            {seleccion.size > 0 && <option value="seleccion">Los elegidos en la lista ({seleccion.size})</option>}
            {categorias.map(([c, n]) => <option key={c} value={`cat:${c}`}>Categoría: {c} ({n} producto{n === 1 ? '' : 's'})</option>)}
            {proveedores.filter(p => p.activo).map(p => <option key={p.id} value={`prov:${p.id}`}>Proveedor: {p.nombre}</option>)}
          </select>
          <span className="text-[12px] text-texto-3">Por proveedor: los productos que le compraste (en sus órdenes o recepciones).</span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={etiqueta}>Aumento
            <div className="relative">
              <input value={porcentaje} onChange={e => setPorcentaje(e.target.value)} inputMode="decimal" placeholder="12"
                className="h-10 w-full rounded-control border-2 border-texto bg-superficie pl-3 pr-8 font-mono text-[16px] font-semibold text-texto outline-none" />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-texto-2">%</span>
            </div>
            <span className="text-[12px] text-texto-3">Negativo para bajar (ej.: −10).</span>
          </label>
          <label className={etiqueta}>Redondear a
            <select value={redondeo} onChange={e => setRedondeo(Number(e.target.value) as Redondeo)} className={campo}>
              {REDONDEOS.map(r => <option key={r} value={r}>{r === 0 ? 'Sin redondeo' : `$ ${r}`}</option>)}
            </select>
          </label>
        </div>
        <label className={etiqueta}>Motivo
          <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej.: Ajuste por inflación de noviembre" className={campo} />
          <span className="text-[12px] text-texto-3">Opcional. Queda en el historial de cambios.</span>
        </label>
        <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-relaxed text-texto-2">
          <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
          <span>Sube el precio de venta de todos los productos elegidos y lo redondea para que quede un número fácil de cobrar. Antes de aplicar se guarda una copia de la lista actual, así podés volver atrás desde "Historial de listas".</span>
        </div>
        <Boton principal className="h-11 text-seccion" disabled={!pctValido || cambian === 0} onClick={() => setConfirmar(true)} {...ed}>
          {pctValido ? `Aplicar a ${cambian} producto${cambian === 1 ? '' : 's'}` : 'Poné un porcentaje'}
        </Boton>
      </section>

      <section data-ayuda="aumento-vista-previa" className={cn(panel, 'min-w-0 flex-[999_1_460px] overflow-hidden')}>
        <div className="flex items-baseline justify-between gap-3 border-b border-borde px-[18px] py-4">
          <h2 className="text-[15px] font-semibold">Así quedan</h2>
          <span className="text-[12px] text-texto-2">Vista previa · todavía no se aplicó</span>
        </div>
        {!previsualizacion || previsualizacion.length === 0 ? (
          <p className="px-[18px] py-10 text-center text-[13px] text-texto-3">
            {ids.length === 0 ? 'No hay productos en lo que elegiste.' : 'Poné el porcentaje para ver cómo quedan los precios.'}
          </p>
        ) : (
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full min-w-[520px] border-collapse text-seccion tabular-nums">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-[18px] py-3 font-normal">Producto</th>
                  <th className="px-2 py-3 text-right font-normal">Precio</th>
                  {verCostos && <th className="px-[18px] py-3 text-right font-normal">Margen nuevo</th>}
                </tr>
              </thead>
              <tbody>
                {previsualizacion.map(i => {
                  const nuevo = i.precioNuevo ?? i.precioActual
                  const m = margenDe(nuevo, i.precioCosto)
                  return (
                    <tr key={i.productoId} className="border-b border-borde last:border-0">
                      <td className="px-[18px] py-2.5 font-medium">{i.nombre}</td>
                      <td className="px-2 py-2.5 text-right font-mono">
                        {nuevo !== i.precioActual && <span className="mr-2 text-texto-3 line-through">{formatearPesos(i.precioActual)}</span>}
                        <span className="font-semibold">{formatearPesos(nuevo)}</span>
                      </td>
                      {verCostos && <td className={cn('px-[18px] py-2.5 text-right font-mono text-[13px]', m < 0 ? 'text-error' : 'text-texto-2')}>{i.precioCosto > 0 ? textoMargen(m) : '—'}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialogo abierto={confirmar} titulo="Aplicar la actualización" onCerrar={() => setConfirmar(false)}
        acciones={<><Boton onClick={() => setConfirmar(false)} disabled={aplicando}>Cancelar</Boton>
          <Boton principal onClick={() => void aplicar()} disabled={aplicando} {...ed}>{aplicando ? 'Aplicando…' : 'Aplicar'}</Boton></>}>
        <div className="flex flex-col gap-2 pb-1 text-[13px] text-texto-2">
          <p>Cambia el precio de <span className="font-medium text-texto">{cambian} producto{cambian === 1 ? '' : 's'}</span> ({pct > 0 ? '+' : ''}{pct}%{redondeo ? `, redondeado a $ ${redondeo}` : ''}).</p>
          <p className="text-[12px] text-texto-3">Antes se guarda una copia de la lista actual para poder restaurarla. Si las etiquetas llevan precio, Velora te avisa para reimprimirlas.</p>
        </div>
      </Dialogo>
    </div>
  )
}
