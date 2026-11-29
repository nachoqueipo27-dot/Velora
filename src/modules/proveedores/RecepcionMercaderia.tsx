import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, MessageCircle, PackageCheck, Pencil, Plus, Search, Send, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { permiteDecimales } from '../../types/inventario'
import { formatearPesos, porCantidad } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { Boton, BotonIcono, cabeceraTabla, campo, panel } from '../../components/ui/kit'
import { PastillaOrden } from './comun'
import { ModalOrdenCompra } from './ModalOrdenCompra'
import { DialogoAviso } from '../../components/whatsapp/DialogoAviso'
import { mensajeDePedido } from '../../lib/whatsapp/mensajes'
import { useAvisoActivo } from '../../lib/whatsapp/plantillas'

interface RecepcionMercaderiaProps {
  onVolver: () => void
  /** Abre la recepción por escaneo de esta orden. */
  onRecibir: () => void
}

const money = formatearPesos
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-AR')

/** Detalle de una orden de compra: productos, cantidades y costos; enviar, recibir o pasar lo pendiente. */
export const RecepcionMercaderia = ({ onVolver, onRecibir }: RecepcionMercaderiaProps) => {
  const { ordenSeleccionada, items, cargarItemsOrden, actualizarEstadoOrden, agregarItemOrden, actualizarCantidadItem, eliminarItemOrden, pasarPendienteANuevaOrden } = useProveedoresStore()
  const ed = useEdicion('proveedores')
  const verCostos = usePermiso('proveedores') === 'editar'
  const { productos, cargarProductos } = useInventarioStore()
  const [busqueda, setBusqueda] = useState('')
  // Valor tipeado por ítem: se guarda recién al salir del campo (así un refetch no le
  // "come" el punto de un decimal mientras se escribe).
  const [edits, setEdits] = useState<Record<number, string>>({})
  const [editar, setEditar] = useState(false)
  // Pedido al proveedor por WhatsApp (39): el detalle en texto; si era borrador, queda enviada.
  const avisoPedido = useAvisoActivo('pedido_proveedor')
  const [pedido, setPedido] = useState(false)

  const o = ordenSeleccionada

  useEffect(() => {
    if (o) void cargarItemsOrden(o.id)
    void cargarProductos()
  }, [o, cargarItemsOrden, cargarProductos])

  const total = useMemo(() => items.reduce((s, i) => s + porCantidad(i.precioCosto, i.cantidad), 0), [items])
  const disponibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    const ya = new Set(items.map(i => i.productoId))
    return productos.filter(p => p.tipo === 'simple' && !ya.has(p.id) && q !== '' && p.nombre.toLowerCase().includes(q)).slice(0, 6)
  }, [productos, items, busqueda])
  const prodPorId = useMemo(() => new Map(productos.map(p => [p.id, p])), [productos])

  if (!o) return null
  const esBorrador = o.estado === 'borrador'
  // Editable mientras no esté recibida: puede llegar una cantidad distinta a la pedida.
  const cantidadEditable = o.estado !== 'recibida'

  const pasarPendiente = async () => {
    try { const n = await pasarPendienteANuevaOrden(o.id); toast.success(`Lo pendiente pasó a la Orden #${String(n).padStart(4, '0')}`); onVolver() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo crear la orden') }
  }

  const commitCantidad = (it: typeof items[number]) => {
    const raw = edits[it.id]
    if (raw === undefined) return
    const val = Number(raw)
    setEdits(prev => { const { [it.id]: _omit, ...resto } = prev; return resto })
    if (Number.isNaN(val)) return
    const permite = permiteDecimales(prodPorId.get(it.productoId)?.unidadMedida ?? 'unidad')
    const cantidadFinal = permite ? Math.max(0.01, val) : Math.max(1, Math.round(val))
    if (cantidadFinal !== it.cantidad) void actualizarCantidadItem(it.id, cantidadFinal)
  }

  const fechas: [string, string | null][] = [['Creada', o.creadoEn], ['Enviada', o.fechaEnvio], ['Recibida', o.fechaRecepcion]]

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVolver} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto">
        <ArrowLeft size={14} />Órdenes de compra
      </button>

      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Orden <span className="font-mono">#{conCaja(o.numero, 4)}</span></h1>
            <PastillaOrden estado={o.estado} />
          </div>
          <p className="mt-1 text-seccion text-texto-2">
            {o.proveedorNombre}
            {fechas.filter(([, f]) => f).map(([t, f]) => <span key={t}> · {t.toLowerCase()} el <span className="font-mono">{fecha(f!)}</span></span>)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {esBorrador && <Boton onClick={() => setEditar(true)} {...ed}><Pencil size={14} />Editar</Boton>}
          {(esBorrador || o.estado === 'enviada') && avisoPedido && items.length > 0 && (
            <Boton onClick={() => setPedido(true)} {...ed}><MessageCircle size={14} />{esBorrador ? 'Enviar por WhatsApp' : 'Mandar de nuevo por WhatsApp'}</Boton>
          )}
          {esBorrador && <Boton onClick={() => void actualizarEstadoOrden(o.id, 'enviada')} {...ed}><Send size={14} />Marcar como enviada</Boton>}
          {o.estado === 'parcial' && <Boton onClick={() => void pasarPendiente()} {...ed}>Pasar lo pendiente a una orden nueva</Boton>}
          {(o.estado === 'enviada' || o.estado === 'parcial') && <Boton principal onClick={onRecibir} {...ed}><PackageCheck size={14} />Recibir</Boton>}
        </div>
      </header>

      <section className={cn(panel, 'overflow-hidden')}>
        {esBorrador && (
          <div className="relative border-b border-borde px-[18px] py-3.5">
            <div className="relative max-w-md">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-texto-3" aria-hidden="true" />
              <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Agregar un producto a la orden" aria-label="Agregar producto" className={cn(campo, 'pl-8')} />
              {disponibles.length > 0 && (
                <div role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-tarjeta border border-borde bg-superficie py-1 shadow-lg">
                  {disponibles.map(p => (
                    <button key={p.id} type="button" role="option" aria-selected={false} {...ed}
                      onClick={() => { void agregarItemOrden(o.id, p.id, 1, p.precioCosto); setBusqueda('') }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-cuerpo hover:bg-superficie-suave disabled:opacity-40">
                      <Plus size={13} className="text-texto-3" />{p.nombre}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-3 font-normal">Producto</th>
                <th className="px-2 py-3 text-right font-normal">Cantidad</th>
                {verCostos && <><th className="px-2 py-3 text-right font-normal">Costo</th><th className="px-[18px] py-3 text-right font-normal">Subtotal</th></>}
                {esBorrador && <th className="w-10" />}
              </tr>
            </thead>
            <tbody>
              {items.map(it => {
                const permite = permiteDecimales(prodPorId.get(it.productoId)?.unidadMedida ?? 'unidad')
                return (
                  <tr key={it.id} className="border-b border-borde last:border-0">
                    <td className="px-[18px] py-2.5 font-medium">{it.productoNombre}</td>
                    <td className="px-2 py-2.5 text-right">
                      {cantidadEditable ? (
                        <input type="number" min={permite ? 0.01 : 1} step={permite ? '0.01' : '1'} aria-label={`Cantidad de ${it.productoNombre}`}
                          value={edits[it.id] ?? String(it.cantidad)} onChange={e => setEdits(prev => ({ ...prev, [it.id]: e.target.value }))}
                          onBlur={() => commitCantidad(it)} {...ed}
                          className="h-8 w-24 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] outline-none focus:border-texto" />
                      ) : <span className="font-mono">{it.cantidad.toLocaleString('es-AR')}</span>}
                    </td>
                    {verCostos && <>
                      <td className="px-2 py-2.5 text-right font-mono text-texto-2">{money(it.precioCosto)}</td>
                      <td className="px-[18px] py-2.5 text-right font-mono font-medium">{money(porCantidad(it.precioCosto, it.cantidad))}</td>
                    </>}
                    {esBorrador && <td className="px-1"><BotonIcono onClick={() => void eliminarItemOrden(it.id)} aria-label="Quitar" {...ed} className="hover:text-error"><Trash2 size={14} /></BotonIcono></td>}
                  </tr>
                )
              })}
              {items.length === 0 && <tr><td colSpan={5} className="px-[18px] py-6 text-center text-texto-3">Sin productos.</td></tr>}
            </tbody>
            {verCostos && items.length > 0 && (
              <tfoot>
                <tr className="border-t border-borde-fuerte">
                  <td className="px-[18px] py-3 font-semibold" colSpan={3}>Total</td>
                  <td className="px-[18px] py-3 text-right font-mono text-[16px] font-semibold">{money(total)}</td>
                  {esBorrador && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {o.notas && <p className="px-1 text-[13px] text-texto-2"><span className="text-texto-3">Notas: </span>{o.notas}</p>}
      <DialogoAviso abierto={pedido} cargar={() => mensajeDePedido(o.id)} onCerrar={() => setPedido(false)}
        onEnviado={() => { if (esBorrador) void actualizarEstadoOrden(o.id, 'enviada').catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo marcar como enviada')) }} />
      {editar && <ModalOrdenCompra open orden={o} onClose={() => setEditar(false)} />}
    </div>
  )
}
