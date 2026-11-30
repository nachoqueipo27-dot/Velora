import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { ScanBarcode, Search, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { usePresupuestosStore, calcularTotales, subtotalItem, type ItemPresupuestoInput } from '../../store/presupuestosStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { useEscaneoEnModulo } from '../../lib/escaneo'
import { permiteDecimales, type Producto } from '../../types/inventario'
import type { Presupuesto } from '../../types/presupuestos'
import { aCentavos, aPesos, formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { Boton, BotonIcono, Dialogo, Segmentado, cabeceraTabla, campo, etiqueta } from '../../components/ui/kit'
import { ElegirCliente, type ClienteElegido } from '../../components/ui/ElegirCliente'
import { disenoActual } from '../../lib/documentos/diseno'

// El form trabaja en pesos (lo que tipea el usuario); el store y la base, en centavos.
const itemACentavos = (i: ItemPresupuestoInput): ItemPresupuestoInput =>
  ({ ...i, precioUnitario: aCentavos(i.precioUnitario), descuentoItem: aCentavos(i.descuentoItem) })
const descuentoACentavos = (valor: string, tipo: 'porcentaje' | 'monto') =>
  tipo === 'monto' ? aCentavos(Number(valor) || 0) : (Number(valor) || 0)

const money = formatearPesos
const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>
const celda = 'h-8 w-full rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] text-texto outline-none focus:border-texto'

interface ModalPresupuestoProps {
  open: boolean
  onClose: () => void
  presupuesto?: Presupuesto | null
}

/** Nuevo / Editar presupuesto: cliente, vigencia, ítems (buscador o lector) y descuento. */
export const ModalPresupuesto = ({ open, onClose, presupuesto }: ModalPresupuestoProps) => {
  const titulo = presupuesto ? `Editar presupuesto #${conCaja(presupuesto.numero, 4)}` : 'Nuevo presupuesto'
  return (
    <Dialogo abierto={open} titulo={titulo} onCerrar={onClose} ancho="w-[860px]">
      <Formulario presupuesto={presupuesto ?? null} onClose={onClose} />
    </Dialogo>
  )
}

// Va adentro del diálogo: solo existe (y atiende el lector) mientras está abierto.
const Formulario = ({ presupuesto, onClose }: { presupuesto: Presupuesto | null; onClose: () => void }) => {
  const { crearPresupuesto, actualizarPresupuesto, cargarItems, seleccionar, presupuestoActivo } = usePresupuestosStore()
  const ed = useEdicion('presupuestos')
  const { productos, cargarProductos } = useInventarioStore()
  const esEdicion = !!presupuesto

  const [cliente, setCliente] = useState<ClienteElegido | null>(presupuesto ? { id: presupuesto.clienteId, nombre: presupuesto.clienteNombre } : null)
  const [descripcion, setDescripcion] = useState(presupuesto?.descripcion ?? '')
  const [vigenciaDias, setVigenciaDias] = useState(String(presupuesto?.vigenciaDias ?? disenoActual().validezDias))
  const [tipoItem, setTipoItem] = useState<'simple' | 'conjunto'>('simple')
  const [busqueda, setBusqueda] = useState('')
  const [items, setItems] = useState<ItemPresupuestoInput[]>([])
  const [descuento, setDescuento] = useState(presupuesto ? String(presupuesto.tipoDescuento === 'monto' ? aPesos(presupuesto.descuento) : presupuesto.descuento) : '0')
  const [tipoDescuento, setTipoDescuento] = useState<'porcentaje' | 'monto'>(presupuesto?.tipoDescuento ?? 'porcentaje')
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    void cargarProductos()
    if (!presupuesto) return
    void cargarItems(presupuesto.id).then(() => setItems(usePresupuestosStore.getState().items.map(i => ({
      productoId: i.productoId, tipoItem: i.tipoItem, nombre: i.nombre,
      cantidad: i.cantidad, precioUnitario: aPesos(i.precioUnitario), descuentoItem: aPesos(i.descuentoItem),
    }))))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const prodPorId = useMemo(() => new Map(productos.map(p => [p.id, p])), [productos])
  const disponibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    if (!q) return []
    const ya = new Set(items.map(i => i.productoId))
    return productos.filter(p => p.tipo === tipoItem && p.activo && !ya.has(p.id)
      && (p.nombre.toLowerCase().includes(q) || (p.codigoSku ?? '').toLowerCase().includes(q))).slice(0, 6)
  }, [productos, items, busqueda, tipoItem])

  const { subtotal, totalFinal } = useMemo(
    () => calcularTotales(items.map(itemACentavos), descuentoACentavos(descuento, tipoDescuento), tipoDescuento),
    [items, descuento, tipoDescuento])

  const agregar = (p: Producto, cantidad = 1) => {
    setItems(prev => {
      const ya = prev.find(i => i.productoId === p.id)
      if (ya) return prev.map(i => i.productoId === p.id ? { ...i, cantidad: i.cantidad + cantidad } : i)
      return [...prev, { productoId: p.id, tipoItem: p.tipo, nombre: p.nombre, cantidad, precioUnitario: aPesos(p.precio), descuentoItem: 0 }]
    })
    setBusqueda('')
  }
  const setItem = (id: number, patch: Partial<ItemPresupuestoInput>) => setItems(items.map(i => i.productoId === id ? { ...i, ...patch } : i))
  const quitar = (id: number) => setItems(items.filter(i => i.productoId !== id))

  // Lector: cada escaneo suma el producto (un pack suma sus unidades).
  useEscaneoEnModulo('presupuestos', ({ codigo, resultado }) => {
    if (!resultado) { toast.info(`El código ${codigo} no está en el inventario`); return }
    const p = resultado.producto
    if (!p.activo) { toast.error(`«${p.nombre}» está desactivado`); return }
    agregar(p, permiteDecimales(p.unidadMedida) ? 1 : Math.max(1, resultado.unidades))
  })

  const invalido = !cliente || items.length === 0

  const guardar = async () => {
    if (invalido || !cliente) { setTouched(true); return }
    setGuardando(true)
    try {
      const data = {
        clienteId: cliente.id, descripcion: descripcion.trim(), vigenciaDias: Math.max(1, Math.round(Number(vigenciaDias)) || 7),
        descuento: descuentoACentavos(descuento, tipoDescuento), tipoDescuento, items: items.map(itemACentavos),
      }
      if (esEdicion && presupuesto) {
        await actualizarPresupuesto(presupuesto.id, data)
        // El detalle abierto muestra la versión guardada.
        if (presupuestoActivo?.id === presupuesto.id) {
          seleccionar(usePresupuestosStore.getState().presupuestos.find(x => x.id === presupuesto.id) ?? null)
          await cargarItems(presupuesto.id)
        }
        toast.success('Presupuesto guardado')
      } else {
        await crearPresupuesto(data)
        toast.success('Presupuesto creado como borrador')
      }
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar el presupuesto')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-1">
      <div className="grid gap-3.5 sm:grid-cols-[minmax(0,1fr)_160px]">
        <div className={etiqueta}>Cliente *
          <ElegirCliente valor={cliente} onCambiar={setCliente} />
          {touched && !cliente ? <span className="text-[12px] text-error">Elegí el cliente.</span>
            : <Ayuda>Buscalo por nombre, teléfono o DNI; si no existe, se crea desde acá.</Ayuda>}
        </div>
        <label className={etiqueta}>Vigencia (días)
          <input type="number" min={1} value={vigenciaDias} onChange={e => setVigenciaDias(e.target.value)} className={cn(campo, 'font-mono')} />
          <Ayuda>Cuenta desde que se envía.</Ayuda>
        </label>
      </div>

      <label className={etiqueta}>Descripción
        <input value={descripcion} onChange={e => setDescripcion(e.target.value)} placeholder="Ej.: Cámaras y cableado" className={campo} />
        <Ayuda>Aparece debajo del cliente en la lista y en el PDF.</Ayuda>
      </label>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-texto-2">Ítems *</span>
          <span className="flex items-center gap-1.5 text-[12px] text-texto-3"><ScanBarcode size={13} aria-hidden="true" />También podés escanear con el lector.</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmentado etiqueta="Tipo de ítem" chico valor={tipoItem} onCambiar={t => { setTipoItem(t); setBusqueda('') }}
            opciones={[{ id: 'simple', label: 'Productos' }, { id: 'conjunto', label: 'Conjuntos' }]} />
          <div className="relative min-w-[220px] flex-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-texto-3" aria-hidden="true" />
            <input value={busqueda} onChange={e => setBusqueda(e.target.value)} aria-label="Buscar producto"
              placeholder={tipoItem === 'simple' ? 'Buscar producto por nombre o código' : 'Buscar conjunto'} className={cn(campo, 'pl-8')} />
            {disponibles.length > 0 && (
              <div role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-tarjeta border border-borde bg-superficie py-1 shadow-lg">
                {disponibles.map(p => (
                  <button key={p.id} type="button" role="option" aria-selected={false} onClick={() => agregar(p)}
                    className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-cuerpo hover:bg-superficie-suave">
                    <span className="truncate">{p.nombre}</span>
                    <span className="shrink-0 font-mono text-[12px] text-texto-2">{money(p.precio)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {items.length === 0 ? (
          <p className={cn('rounded-control border border-dashed border-borde px-3 py-4 text-center text-[13px]', touched ? 'text-error' : 'text-texto-3')}>
            {touched ? 'Agregá al menos un ítem.' : 'Buscá o escaneá los productos que van en el presupuesto.'}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-tarjeta border border-borde">
            <table className="w-full min-w-[620px] border-collapse text-[13px]">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-3 py-2.5 font-normal">Ítem</th>
                  <th className="w-[90px] px-1.5 py-2.5 text-right font-normal">Cantidad</th>
                  <th className="w-[120px] px-1.5 py-2.5 text-right font-normal">Precio $</th>
                  <th className="w-[110px] px-1.5 py-2.5 text-right font-normal">Descuento $</th>
                  <th className="w-[110px] px-3 py-2.5 text-right font-normal">Subtotal</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {items.map(it => {
                  const permite = permiteDecimales(prodPorId.get(it.productoId)?.unidadMedida ?? 'unidad')
                  return (
                    <tr key={it.productoId} className="border-b border-borde last:border-0">
                      <td className="max-w-[240px] truncate px-3 py-1.5 font-medium">{it.nombre}</td>
                      <td className="px-1.5 py-1.5">
                        <input type="number" min={permite ? 0.01 : 1} step={permite ? '0.01' : '1'} value={it.cantidad} aria-label={`Cantidad de ${it.nombre}`}
                          onChange={e => { const v = Number(e.target.value); setItem(it.productoId, { cantidad: permite ? Math.max(0.01, v) : Math.max(1, Math.round(v)) }) }}
                          className={celda} />
                      </td>
                      <td className="px-1.5 py-1.5">
                        <input type="number" min={0} step="0.01" value={it.precioUnitario} aria-label={`Precio de ${it.nombre}`}
                          onChange={e => setItem(it.productoId, { precioUnitario: Number(e.target.value) })} className={celda} />
                      </td>
                      <td className="px-1.5 py-1.5">
                        <input type="number" min={0} step="0.01" value={it.descuentoItem} aria-label={`Descuento de ${it.nombre}`}
                          onChange={e => setItem(it.productoId, { descuentoItem: Number(e.target.value) })} className={celda} />
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono">{money(subtotalItem(itemACentavos(it)))}</td>
                      <td className="px-1 py-1.5"><BotonIcono onClick={() => quitar(it.productoId)} aria-label={`Quitar ${it.nombre}`}><Trash2 size={14} /></BotonIcono></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Ayuda>El precio sale del inventario y se puede cambiar solo para este presupuesto. El descuento del ítem es en pesos.</Ayuda>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4 border-t border-borde pt-4">
        <div className={etiqueta}>Descuento de todo el presupuesto
          <div className="flex items-center gap-2">
            <input type="number" min={0} value={descuento} onChange={e => setDescuento(e.target.value)} aria-label="Descuento"
              className={cn(campo, 'w-28 text-right font-mono')} />
            <Segmentado etiqueta="Tipo de descuento" chico valor={tipoDescuento} onCambiar={setTipoDescuento}
              opciones={[{ id: 'porcentaje', label: '%' }, { id: 'monto', label: '$' }]} />
          </div>
          <Ayuda>En porcentaje o en pesos, sobre el subtotal.</Ayuda>
        </div>
        <div className="flex min-w-[220px] flex-col gap-1">
          <div className="flex justify-between gap-6 text-[13px] text-texto-2"><span>Subtotal</span><span className="font-mono">{money(subtotal)}</span></div>
          {subtotal !== totalFinal && <div className="flex justify-between gap-6 text-[13px] text-texto-2"><span>Descuento</span><span className="font-mono">− {money(subtotal - totalFinal)}</span></div>}
          <div className="flex items-baseline justify-between gap-6"><span className="text-seccion font-medium">Total</span><span className="font-mono text-[22px] font-semibold">{money(totalFinal)}</span></div>
        </div>
      </div>

      <div className="flex justify-end gap-2 pb-4 pt-1">
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : esEdicion ? 'Guardar' : 'Crear borrador'}</Boton>
      </div>
    </div>
  )
}
