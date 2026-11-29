import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeft, FileText, Search } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useOTStore } from '../../store/otStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { usePresupuestosStore } from '../../store/presupuestosStore'
import { toast } from '../../store/toastStore'
import { FRECUENCIAS } from '../../types/ordenesTrabajo'
import { getDb } from '../../db'
import { aCentavos, aplicarPorcentaje, formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Segmentado, campo, etiqueta, panel } from '../../components/ui/kit'
import { ElegirCliente, type ClienteElegido } from '../../components/ui/ElegirCliente'
import { SelectorEmpleado } from './components/SelectorEmpleado'

interface CrearOTProps { onCreada: (otId: number | null) => void; onVolver: () => void }

const money = formatearPesos
const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>

/** Nueva orden de trabajo (desde cero, desde una plantilla o desde un presupuesto aprobado). */
export const CrearOT = ({ onCreada, onVolver }: CrearOTProps) => {
  const { plantillas, etiquetas, cargarPlantillas, cargarEtiquetas, crearOT } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const { productos, cargarProductos } = useInventarioStore()
  const { presupuestos, cargarPresupuestos } = usePresupuestosStore()

  const [cliente, setCliente] = useState<ClienteElegido | null>(null)
  const [plantillaId, setPlantillaId] = useState<number | ''>('')
  const [tipoItem, setTipoItem] = useState<'simple' | 'conjunto'>('simple')
  const [busqueda, setBusqueda] = useState('')
  const [producto, setProducto] = useState<{ id: number; nombre: string; precio: number } | null>(null)
  const [descripcion, setDescripcion] = useState('')
  const [empleadoId, setEmpleadoId] = useState<number | null>(null)
  const [descuento, setDescuento] = useState('0')
  const [tipoDescuento, setTipoDescuento] = useState<'porcentaje' | 'monto'>('porcentaje')
  const [garantiaDias, setGarantiaDias] = useState('0')
  const [fechaEntrega, setFechaEntrega] = useState('')
  const [esRecurrente, setEsRecurrente] = useState(false)
  const [frecuencia, setFrecuencia] = useState('semanal')
  const [proximaFecha, setProximaFecha] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10))
  const [etiquetaIds, setEtiquetaIds] = useState<number[]>([])
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)
  const [modalPres, setModalPres] = useState(false)
  const [garantiaAviso, setGarantiaAviso] = useState<string | null>(null)

  useEffect(() => { void cargarProductos(); void cargarPlantillas(); void cargarEtiquetas() }, [cargarProductos, cargarPlantillas, cargarEtiquetas])

  // Aviso: el cliente ya tiene una garantía activa de ese producto.
  useEffect(() => {
    if (!cliente || !producto) { setGarantiaAviso(null); return }
    ;(async () => {
      try {
        const db = await getDb()
        const rows = await db.select<any[]>(
          `SELECT fecha_vence FROM garantias WHERE cliente_id = ? AND producto_id = ? AND activa = 1 ORDER BY fecha_vence DESC LIMIT 1`,
          [cliente.id, producto.id])
        setGarantiaAviso(rows.length && new Date(rows[0].fecha_vence) > new Date() ? new Date(rows[0].fecha_vence).toLocaleDateString('es-AR') : null)
      } catch { setGarantiaAviso(null) }
    })()
  }, [cliente, producto])

  const disponibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return productos.filter(p => p.tipo === tipoItem && q !== '' && p.nombre.toLowerCase().includes(q)).slice(0, 6)
  }, [productos, tipoItem, busqueda])

  const precioBase = producto?.precio ?? 0 // centavos
  // El input de descuento es % o pesos; a la base va % tal cual o centavos.
  const descuentoGuardado = tipoDescuento === 'monto' ? aCentavos(Number(descuento) || 0) : (Number(descuento) || 0)
  const total = Math.max(0, tipoDescuento === 'porcentaje' ? precioBase - aplicarPorcentaje(precioBase, descuentoGuardado) : precioBase - descuentoGuardado)

  const aplicarPlantilla = (id: number | '') => {
    setPlantillaId(id)
    if (id === '') return
    const pl = plantillas.find(p => p.id === id)
    const prod = pl?.productoId ? productos.find(p => p.id === pl.productoId) : null
    if (prod) { setTipoItem(prod.tipo === 'conjunto' ? 'conjunto' : 'simple'); setProducto({ id: prod.id, nombre: prod.nombre, precio: prod.precio }) }
    if (pl?.descripcion) setDescripcion(pl.descripcion)
  }

  const crear = async () => {
    if (!cliente || !producto) { setTouched(true); return }
    setGuardando(true)
    try {
      const id = await crearOT({
        clienteId: cliente.id, empleadoId, productoId: producto.id, tipoItem,
        productoNombre: producto.nombre, descripcion, precio: precioBase,
        descuento: descuentoGuardado, tipoDescuento, garantiaDias: Math.max(0, Math.round(Number(garantiaDias)) || 0),
        esRecurrente, frecuencia: esRecurrente ? frecuencia : null,
        proximaFecha: esRecurrente ? new Date(proximaFecha).toISOString() : null, etiquetaIds,
        fechaEntrega: fechaEntrega || null,
      })
      toast.success('Orden de trabajo creada')
      onCreada(id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo crear la OT')
    } finally {
      setGuardando(false)
    }
  }

  const aprobados = presupuestos.filter(p => p.estado === 'aprobado')

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVolver} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto">
        <ArrowLeft size={14} />Órdenes de trabajo
      </button>
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Nueva orden de trabajo</h1>
        <Boton onClick={() => { void cargarPresupuestos(); setModalPres(true) }} {...ed}><FileText size={14} />Crear desde un presupuesto</Boton>
      </header>

      <section className={cn(panel, 'flex max-w-3xl flex-col gap-4 p-5')}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className={etiqueta}>Cliente *
            <ElegirCliente valor={cliente} onCambiar={setCliente} />
            {touched && !cliente ? <span className="text-[12px] text-error">Elegí el cliente.</span> : <Ayuda>Buscalo por nombre, teléfono o DNI.</Ayuda>}
          </div>
          <label className={etiqueta}>Plantilla
            <select value={plantillaId} onChange={e => aplicarPlantilla(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
              <option value="">Sin plantilla</option>
              {plantillas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
            <Ayuda>Completa el producto y la descripción de un trabajo que se repite.</Ayuda>
          </label>
        </div>

        <div className={etiqueta}>Equipo o producto *
          <div className="flex flex-wrap gap-2">
            <Segmentado etiqueta="Tipo" chico valor={tipoItem} onCambiar={t => { setTipoItem(t); setProducto(null); setBusqueda('') }}
              opciones={[{ id: 'simple', label: 'Producto' }, { id: 'conjunto', label: 'Conjunto' }]} />
            <div className="relative min-w-[220px] flex-1">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-texto-3" aria-hidden="true" />
              <input value={producto ? producto.nombre : busqueda} onChange={e => { setProducto(null); setBusqueda(e.target.value) }}
                aria-label="Buscar producto" placeholder={tipoItem === 'simple' ? 'Buscar producto' : 'Buscar conjunto'}
                className={cn(campo, 'pl-8', touched && !producto && 'border-error')} />
              {!producto && disponibles.length > 0 && (
                <div role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-tarjeta border border-borde bg-superficie py-1 shadow-lg">
                  {disponibles.map(p => (
                    <button key={p.id} type="button" role="option" aria-selected={false}
                      onClick={() => { setProducto({ id: p.id, nombre: p.nombre, precio: p.precio }); setBusqueda('') }}
                      className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-cuerpo text-texto hover:bg-superficie-suave">
                      <span className="truncate">{p.nombre}</span><span className="shrink-0 font-mono text-[12px] text-texto-2">{money(p.precio)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {touched && !producto ? <span className="text-[12px] text-error">Elegí el producto.</span>
            : <Ayuda>Lo que se repara, instala o arma. Al crear la OT se descuenta del stock (un conjunto descuenta sus componentes).</Ayuda>}
        </div>

        {garantiaAviso && (
          <div className="flex items-center gap-2 rounded-control border border-alerta/30 bg-alerta-suave px-3 py-2 text-[13px] text-alerta">
            <AlertTriangle size={15} aria-hidden="true" /> Este cliente tiene una garantía activa de este producto hasta el {garantiaAviso}.
          </div>
        )}

        <label className={etiqueta}>Descripción del trabajo
          <textarea value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={2} placeholder="Qué hay que hacer, qué falla tiene…"
            className={cn(campo, 'h-auto resize-none py-2')} />
          <Ayuda>Sale en el PDF de la orden.</Ayuda>
        </label>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <SelectorEmpleado value={empleadoId} onChange={setEmpleadoId} />
          <div className="flex flex-col gap-3.5">
            <div className={etiqueta}>Descuento
              <div className="flex items-center gap-2">
                <input type="number" min={0} value={descuento} onChange={e => setDescuento(e.target.value)} aria-label="Descuento" className={cn(campo, 'w-28 text-right font-mono')} />
                <Segmentado etiqueta="Tipo de descuento" chico valor={tipoDescuento} onCambiar={setTipoDescuento}
                  opciones={[{ id: 'porcentaje', label: '%' }, { id: 'monto', label: '$' }]} />
              </div>
              <Ayuda>Sobre el precio del producto, en porcentaje o en pesos.</Ayuda>
            </div>
            <label className={etiqueta}>Entrega comprometida
              <input type="date" value={fechaEntrega} onChange={e => setFechaEntrega(e.target.value)} className={cn(campo, 'w-44')} />
              <Ayuda>¿Para cuándo se la prometiste al cliente? Opcional: avisa en la lista y en Inicio si se pasa.</Ayuda>
            </label>
            <label className={etiqueta}>Días de garantía
              <input type="number" min={0} value={garantiaDias} onChange={e => setGarantiaDias(e.target.value)} className={cn(campo, 'w-28 font-mono')} />
              <Ayuda>Empiezan a contar cuando se entrega. 0 = sin garantía.</Ayuda>
            </label>
          </div>
        </div>

        {etiquetas.length > 0 && (
          <div className={etiqueta}>Etiquetas
            <div className="flex flex-wrap gap-2">
              {etiquetas.map(e => {
                const sel = etiquetaIds.includes(e.id)
                return (
                  <button key={e.id} type="button" aria-pressed={sel} onClick={() => setEtiquetaIds(prev => sel ? prev.filter(x => x !== e.id) : [...prev, e.id])}
                    className={cn('rounded-pastilla border px-2.5 py-1 text-[12px] font-medium transition-opacity', !sel && 'opacity-50')}
                    // El color es un dato de la etiqueta (lo eligió el comercio), no un color de pantalla.
                    style={{ borderColor: e.color, color: e.color }}>
                    {e.nombre}
                  </button>
                )
              })}
            </div>
            <Ayuda>Para agrupar y filtrar las órdenes.</Ayuda>
          </div>
        )}

        <div className="flex flex-col gap-2.5 border-t border-borde pt-4">
          <label className="flex cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" checked={esRecurrente} onChange={e => setEsRecurrente(e.target.checked)} className="accent-acento" />
            Es un trabajo que se repite
          </label>
          <Ayuda>Velora crea la próxima orden sola cuando llega la fecha (por ejemplo, un service mensual).</Ayuda>
          {esRecurrente && (
            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className={etiqueta}>Cada cuánto
                <select value={frecuencia} onChange={e => setFrecuencia(e.target.value)} className={campo}>
                  {FRECUENCIAS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </label>
              <label className={etiqueta}>Próxima orden
                <input type="date" value={proximaFecha} onChange={e => setProximaFecha(e.target.value)} className={campo} />
              </label>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-4">
          <span className="flex items-baseline gap-3"><span className="text-seccion font-medium">Total</span><span className="font-mono text-[22px] font-semibold">{money(total)}</span></span>
          <div className="flex gap-2">
            <Boton onClick={onVolver} disabled={guardando}>Cancelar</Boton>
            <Boton principal onClick={() => void crear()} disabled={guardando} {...ed}>{guardando ? 'Creando…' : 'Crear orden'}</Boton>
          </div>
        </div>
      </section>

      <Dialogo abierto={modalPres} titulo="Crear desde un presupuesto aprobado" onCerrar={() => setModalPres(false)}
        acciones={<Boton onClick={() => setModalPres(false)}>Cerrar</Boton>}>
        {aprobados.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-texto-3">No hay presupuestos aprobados.</p>
        ) : (
          <div className="flex flex-col gap-2 pb-1">
            {aprobados.map(p => (
              <button key={p.id} type="button"
                onClick={async () => {
                  try {
                    // Como "Pasar a orden" en Presupuestos: crea la OT y marca el presupuesto.
                    const otId = await usePresupuestosStore.getState().convertirAOT(p.id)
                    setModalPres(false); onCreada(otId)
                  } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo crear la OT') }
                }}
                className="flex items-center justify-between gap-3 rounded-control border border-borde px-3 py-2.5 text-left hover:bg-superficie-suave">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium">#{conCaja(p.numero, 4)} · {p.clienteNombre}</div>
                  <div className="truncate text-[12px] text-texto-3">{p.descripcion || 'Sin descripción'}</div>
                </div>
                <span className="shrink-0 font-mono text-[13px]">{money(p.totalFinal)}</span>
              </button>
            ))}
          </div>
        )}
      </Dialogo>
    </div>
  )
}
