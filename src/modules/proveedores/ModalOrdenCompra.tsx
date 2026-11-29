import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { ScanBarcode, Search, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useProveedoresStore, type ItemOrdenInput } from '../../store/proveedoresStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { useEscaneoEnModulo } from '../../lib/escaneo'
import { toast } from '../../store/toastStore'
import { permiteDecimales, type Producto } from '../../types/inventario'
import { aCentavos, aPesos, formatearPesos, porCantidad } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { Boton, BotonIcono, Dialogo, cabeceraTabla, campo, etiqueta } from '../../components/ui/kit'
import { Ayuda } from './comun'
import type { OrdenCompra } from '../../types/proveedores'

// El form trabaja el costo en pesos (editable); el store y la base, en centavos.
const subtotalCentavos = (i: { cantidad: number; precioCosto: number }) => porCantidad(aCentavos(i.precioCosto), i.cantidad)
const money = formatearPesos
const celda = 'h-8 w-full rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] text-texto outline-none focus:border-texto'

interface ModalOrdenCompraProps {
  open: boolean
  onClose: () => void
  /** Proveedor ya elegido (desde la ficha). */
  proveedorInicial?: number | null
  /** Orden en borrador para editar (el mismo formulario, cargado con la orden). */
  orden?: OrdenCompra | null
  /** Productos ya cargados (desde «Qué pedir», 3.5.0): cantidad y costo en pesos. */
  itemsIniciales?: ItemOrdenInput[]
}

/** Nueva orden de compra: proveedor, productos (buscador o lector), cantidades y costos. */
export const ModalOrdenCompra = ({ open, onClose, proveedorInicial, orden, itemsIniciales }: ModalOrdenCompraProps) => (
  <Dialogo abierto={open} titulo={orden ? `Editar la orden #${conCaja(orden.numero, 4)}` : 'Nueva orden de compra'} onCerrar={onClose} ancho="w-[760px]">
    <Formulario onClose={onClose} proveedorInicial={orden?.proveedorId ?? proveedorInicial ?? null} orden={orden ?? null} itemsIniciales={itemsIniciales} />
  </Dialogo>
)

// Va adentro del diálogo: solo existe (y atiende el lector) mientras está abierto.
const Formulario = ({ onClose, proveedorInicial, orden, itemsIniciales }: { onClose: () => void; proveedorInicial: number | null; orden: OrdenCompra | null; itemsIniciales?: ItemOrdenInput[] }) => {
  const { proveedores, crearOrden, actualizarOrden, cargarProveedores, cargarItemsOrden } = useProveedoresStore()
  const ed = useEdicion('proveedores')
  const verCostos = usePermiso('proveedores') === 'editar'
  const { productos, cargarProductos } = useInventarioStore()

  const [proveedorId, setProveedorId] = useState<number | ''>(proveedorInicial ?? '')
  const [items, setItems] = useState<ItemOrdenInput[]>(itemsIniciales ?? [])
  const [notas, setNotas] = useState(orden?.notas ?? '')
  const [busqueda, setBusqueda] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)

  useEffect(() => { void cargarProveedores(); void cargarProductos() }, [cargarProveedores, cargarProductos])
  // Editar: arranca con los ítems de la orden (costo en pesos, como lo tipea el usuario).
  useEffect(() => {
    if (!orden) return
    void cargarItemsOrden(orden.id).then(() => setItems(useProveedoresStore.getState().items.map(i => ({
      productoId: i.productoId, cantidad: i.cantidad, precioCosto: aPesos(i.precioCosto),
    }))))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const prodPorId = useMemo(() => new Map(productos.map(p => [p.id, p])), [productos])
  const disponibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    if (!q) return []
    const ya = new Set(items.map(i => i.productoId))
    return productos.filter(p => p.tipo === 'simple' && p.activo && !ya.has(p.id)
      && (p.nombre.toLowerCase().includes(q) || (p.codigoSku ?? '').toLowerCase().includes(q))).slice(0, 6)
  }, [productos, items, busqueda])

  const total = useMemo(() => items.reduce((s, i) => s + subtotalCentavos(i), 0), [items])

  const agregar = (p: Producto, cantidad = 1) => {
    setItems(prev => prev.some(i => i.productoId === p.id)
      ? prev.map(i => i.productoId === p.id ? { ...i, cantidad: i.cantidad + cantidad } : i)
      : [...prev, { productoId: p.id, cantidad, precioCosto: aPesos(p.precioCosto) }])
    setBusqueda('')
  }
  const setItem = (id: number, patch: Partial<ItemOrdenInput>) => setItems(items.map(i => i.productoId === id ? { ...i, ...patch } : i))
  const quitar = (id: number) => setItems(items.filter(i => i.productoId !== id))

  // Lector: cada escaneo suma el producto a la orden (un pack suma sus unidades).
  useEscaneoEnModulo('proveedores', ({ codigo, resultado }) => {
    if (!resultado) { toast.info(`El código ${codigo} no está en el inventario`); return }
    const p = resultado.producto
    if (p.tipo !== 'simple') { toast.info(`«${p.nombre}» es un conjunto: pedí sus componentes`); return }
    agregar(p, permiteDecimales(p.unidadMedida) ? 1 : Math.max(1, resultado.unidades))
  })

  const invalido = proveedorId === '' || items.length === 0

  const guardar = async () => {
    if (invalido) { setTouched(true); return }
    setGuardando(true)
    try {
      const datos = items.map(i => ({ ...i, precioCosto: aCentavos(i.precioCosto) }))
      if (orden) { await actualizarOrden(orden.id, Number(proveedorId), datos, notas); toast.success('Orden guardada') }
      else { await crearOrden(Number(proveedorId), datos, notas); toast.success('Orden de compra guardada como borrador') }
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar la orden')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-1">
      <label className={etiqueta}>Proveedor *
        <select value={proveedorId} onChange={e => setProveedorId(e.target.value === '' ? '' : Number(e.target.value))}
          className={cn(campo, touched && proveedorId === '' && 'border-error')}>
          <option value="">Elegí un proveedor…</option>
          {proveedores.filter(p => p.activo).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        {touched && proveedorId === '' ? <span className="text-[12px] text-error">Elegí el proveedor.</span> : <Ayuda>A quién le pedís. La orden queda como borrador hasta que la marques como enviada.</Ayuda>}
      </label>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-texto-2">Productos *</span>
          <span className="flex items-center gap-1.5 text-[12px] text-texto-3"><ScanBarcode size={13} aria-hidden="true" />También podés escanear con el lector.</span>
        </div>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-texto-3" aria-hidden="true" />
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} aria-label="Buscar producto" placeholder="Buscar producto por nombre o código" className={cn(campo, 'pl-8')} />
          {disponibles.length > 0 && (
            <div role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-tarjeta border border-borde bg-superficie py-1 shadow-lg">
              {disponibles.map(p => (
                <button key={p.id} type="button" role="option" aria-selected={false} onClick={() => agregar(p)}
                  className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-cuerpo hover:bg-superficie-suave">
                  <span className="truncate">{p.nombre}</span>
                  <span className="shrink-0 text-[12px] text-texto-3">stock {p.stock.toLocaleString('es-AR')}{verCostos ? <> · costo <span className="font-mono">{money(p.precioCosto)}</span></> : null}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <p className={cn('rounded-control border border-dashed border-borde px-3 py-4 text-center text-[13px]', touched ? 'text-error' : 'text-texto-3')}>
            {touched ? 'Agregá al menos un producto.' : 'Buscá o escaneá lo que vas a pedir.'}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-tarjeta border border-borde">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-3 py-2.5 font-normal">Producto</th>
                  <th className="w-[100px] px-1.5 py-2.5 text-right font-normal">Cantidad</th>
                  {verCostos && <><th className="w-[120px] px-1.5 py-2.5 text-right font-normal">Costo $</th><th className="w-[110px] px-3 py-2.5 text-right font-normal">Subtotal</th></>}
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {items.map(it => {
                  const prod = prodPorId.get(it.productoId)
                  const permite = permiteDecimales(prod?.unidadMedida ?? 'unidad')
                  return (
                    <tr key={it.productoId} className="border-b border-borde last:border-0">
                      <td className="max-w-[260px] truncate px-3 py-1.5 font-medium">{prod?.nombre ?? `#${it.productoId}`}</td>
                      <td className="px-1.5 py-1.5">
                        <input type="number" min={permite ? 0.01 : 1} step={permite ? '0.01' : '1'} value={it.cantidad} aria-label="Cantidad"
                          onChange={e => { const v = Number(e.target.value); setItem(it.productoId, { cantidad: permite ? Math.max(0.01, v) : Math.max(1, Math.round(v)) }) }}
                          className={celda} />
                      </td>
                      {verCostos && <>
                        <td className="px-1.5 py-1.5">
                          <input type="number" min={0} step="0.01" value={it.precioCosto} aria-label="Costo" onChange={e => setItem(it.productoId, { precioCosto: Number(e.target.value) })} className={celda} />
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">{money(subtotalCentavos(it))}</td>
                      </>}
                      <td className="px-1 py-1.5"><BotonIcono onClick={() => quitar(it.productoId)} aria-label="Quitar"><Trash2 size={14} /></BotonIcono></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {verCostos && <Ayuda>El costo arranca con el actual del producto. Si al recibir te cobran otro, se corrige en la recepción.</Ayuda>}
      </div>

      <label className={etiqueta}>Notas
        <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={2} className={cn(campo, 'h-auto resize-none py-2')} />
        <Ayuda>Para el proveedor o para quien reciba (por ejemplo, "entregar por la mañana").</Ayuda>
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pb-4 pt-4">
        {verCostos ? <span className="flex items-baseline gap-3"><span className="text-seccion font-medium">Total</span><span className="font-mono text-[22px] font-semibold">{money(total)}</span></span> : <span />}
        <div className="flex gap-2">
          <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
          <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : orden ? 'Guardar cambios' : 'Guardar orden'}</Boton>
        </div>
      </div>
    </div>
  )
}
