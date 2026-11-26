import { useEffect, useMemo, useState } from 'react'
import { LayoutTemplate, Plus, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useOTStore } from '../../store/otStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { useEdicion } from '../../lib/permisos'
import { Boton, BotonIcono, Dialogo, campo, etiqueta, panel } from '../../components/ui/kit'

const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>

/** Plantillas de OT: trabajos que se repiten, para crear la orden más rápido. */
export const PlantillasOT = () => {
  const { plantillas, cargarPlantillas, crearPlantilla, eliminarPlantilla } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const { productos, cargarProductos } = useInventarioStore()
  const [modal, setModal] = useState(false)
  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [productoId, setProductoId] = useState<number | ''>('')
  const [confirmId, setConfirmId] = useState<number | null>(null)

  useEffect(() => { void cargarPlantillas(); void cargarProductos() }, [cargarPlantillas, cargarProductos])

  const prodMap = useMemo(() => new Map(productos.map(p => [p.id, { nombre: p.nombre, tipo: p.tipo }])), [productos])

  const crear = async () => {
    if (nombre.trim() === '') return
    const prod = productoId === '' ? null : prodMap.get(Number(productoId))
    await crearPlantilla(nombre.trim(), descripcion.trim(), productoId === '' ? null : Number(productoId), prod?.tipo ?? null)
    setModal(false); setNombre(''); setDescripcion(''); setProductoId('')
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Boton onClick={() => setModal(true)} {...ed}><Plus size={14} />Nueva plantilla</Boton>
      </div>
      <section className={cn(panel, 'overflow-hidden')}>
        {plantillas.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3">
            <LayoutTemplate size={22} aria-hidden="true" />
            <p className="text-[13px]">No hay plantillas.</p>
          </div>
        ) : plantillas.map(pl => (
          <div key={pl.id} className="flex items-center justify-between gap-3 border-b border-borde px-[18px] py-3 last:border-0">
            <div className="min-w-0">
              <div className="text-seccion font-medium">{pl.nombre}</div>
              <div className="truncate text-[12px] text-texto-2">{pl.descripcion || 'Sin descripción'}{pl.productoId ? ` · ${prodMap.get(pl.productoId)?.nombre ?? ''}` : ''}</div>
            </div>
            {confirmId === pl.id ? (
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[12px] text-texto-2">¿Eliminar?</span>
                <Boton peligro className="h-8 px-3" onClick={() => { void eliminarPlantilla(pl.id); setConfirmId(null) }}>Sí</Boton>
                <Boton className="h-8 px-3" onClick={() => setConfirmId(null)}>No</Boton>
              </div>
            ) : (
              <BotonIcono onClick={() => setConfirmId(pl.id)} aria-label={`Eliminar ${pl.nombre}`} {...ed} className="hover:text-error"><Trash2 size={14} /></BotonIcono>
            )}
          </div>
        ))}
      </section>

      <Dialogo abierto={modal} titulo="Nueva plantilla" onCerrar={() => setModal(false)}
        acciones={<><Boton onClick={() => setModal(false)}>Cancelar</Boton><Boton principal onClick={() => void crear()} disabled={nombre.trim() === ''} {...ed}>Crear</Boton></>}>
        <div className="flex flex-col gap-3.5 pb-1">
          <label className={etiqueta}>Nombre *
            <input value={nombre} onChange={e => setNombre(e.target.value)} autoFocus placeholder="Ej.: Service de compresor" className={campo} />
            <Ayuda>Así aparece en "Plantilla" al crear una orden.</Ayuda>
          </label>
          <label className={etiqueta}>Descripción
            <textarea value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={2} className={cn(campo, 'h-auto resize-none py-2')} />
            <Ayuda>Se copia en la descripción del trabajo.</Ayuda>
          </label>
          <label className={etiqueta}>Producto
            <select value={productoId} onChange={e => setProductoId(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
              <option value="">Sin producto</option>
              {productos.map(p => <option key={p.id} value={p.id}>{p.nombre}{p.tipo === 'conjunto' ? ' (conjunto)' : ''}</option>)}
            </select>
            <Ayuda>Opcional. Si lo elegís, la orden ya sale con ese producto y su precio.</Ayuda>
          </label>
        </div>
      </Dialogo>
    </div>
  )
}
