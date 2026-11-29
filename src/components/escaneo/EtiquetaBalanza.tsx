import { useEffect, useMemo, useState } from 'react'
import { Scale } from 'lucide-react'
import { useInventarioStore } from '../../store/inventarioStore'
import { toast } from '../../store/toastStore'
import { Boton, Dialogo, campo } from '../ui/kit'
import { cn } from '../../lib/utils'
import { asignarPLU, cantidadDeEtiqueta, textoValor, type EtiquetaPendiente } from '../../lib/balanza'
import type { ResultadoCodigo } from '../../lib/codigos'
import type { Producto } from '../../types/inventario'

// Etiqueta de balanza que no dio un producto (desde 3.5.0): el PLU no está cargado (se le puede
// asignar a un producto que ya existe) o el producto no tiene precio por kg.

/** El resultado de la etiqueta para un producto (después de asignarle el PLU). null si no tiene precio. */
export function resultadoDeEtiqueta(p: EtiquetaPendiente, producto: Producto): ResultadoCodigo | null {
  const cantidad = cantidadDeEtiqueta(p.etiqueta, producto)
  if (cantidad === null) return null
  return { producto, unidades: cantidad, codigo: { codigo: p.etiqueta.codigo, tipo: 'unidad', unidadesPorPack: 1 }, balanza: p.etiqueta }
}

const DialogoAsignar = ({ pendiente, onCerrar, onAsignado }: { pendiente: EtiquetaPendiente; onCerrar: () => void; onAsignado: (p: Producto) => void }) => {
  const productos = useInventarioStore(s => s.productos)
  const [q, setQ] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase()
    return productos
      .filter(p => p.tipo === 'simple' && p.activo && !p.borrador && (!t || p.nombre.toLowerCase().includes(t) || p.codigoSku.toLowerCase().includes(t)))
      // Primero los que se venden por kilo.
      .sort((a, b) => Number(b.unidadMedida === 'kilogramo') - Number(a.unidadMedida === 'kilogramo') || a.nombre.localeCompare(b.nombre))
      .slice(0, 30)
  }, [productos, q])
  const elegir = async (p: Producto) => {
    setOcupado(true)
    try {
      const actualizado = await asignarPLU(p.id, pendiente.etiqueta.pluEtiqueta)
      toast.success(`«${p.nombre}» ahora tiene el código de balanza ${pendiente.etiqueta.pluEtiqueta}`)
      onAsignado(actualizado)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo asignar') }
    finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto titulo={`Asignar el producto ${pendiente.etiqueta.pluEtiqueta} de la balanza`} onCerrar={onCerrar} ancho="w-[480px]">
      <div className="flex flex-col gap-3 pb-5">
        <p className="text-[13px] text-texto-2">Elegí el producto que en la balanza tiene el número {pendiente.etiqueta.pluEtiqueta}. Desde ahora sus etiquetas se suman solas.</p>
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nombre o SKU" className={campo} aria-label="Buscar producto" />
        <ul className="max-h-[320px] overflow-y-auto rounded-tarjeta border border-borde">
          {lista.length === 0 && <li className="px-3 py-3 text-[13px] text-texto-3">No hay productos con ese nombre.</li>}
          {lista.map(p => (
            <li key={p.id}>
              <button type="button" disabled={ocupado} onClick={() => void elegir(p)}
                className="flex w-full items-center justify-between gap-3 border-b border-borde px-3 py-2.5 text-left text-[13px] last:border-0 hover:bg-superficie-suave disabled:opacity-50">
                <span className="min-w-0 truncate">{p.nombre}</span>
                <span className="shrink-0 text-[12px] text-texto-3">{p.unidadMedida === 'kilogramo' ? 'por kg' : p.unidadMedida}{p.plu ? ` · PLU ${p.plu}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialogo>
  )
}

interface Props {
  pendiente: EtiquetaPendiente
  /** Puede editar Inventario (asignar el PLU). */
  puedeAsignar: boolean
  /** Ya se asignó: el resultado de la etiqueta con ese producto. */
  onAsignado: (r: ResultadoCodigo) => void
  onCerrar: () => void
}

/** Barra sobre la pantalla (como la de código desconocido, Main.dc.html). */
export const BarraEtiquetaBalanza = ({ pendiente, puedeAsignar, onAsignado, onCerrar }: Props) => {
  const [asignar, setAsignar] = useState(false)
  const { etiqueta, producto } = pendiente
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !asignar) onCerrar() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [asignar, onCerrar])
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3.5 rounded-tarjeta border border-acento/30 bg-superficie px-4 py-3.5 text-texto">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-acento-suave"><Scale size={16} className="text-acento-hover" aria-hidden="true" /></span>
      <div className="min-w-0 flex-[1_1_220px]">
        <div className="text-seccion font-medium">
          {producto
            ? <>Etiqueta de balanza: «{producto.nombre}» no tiene precio por kg</>
            : <>Etiqueta de balanza: el producto <span className="font-mono">{etiqueta.pluEtiqueta}</span> no está cargado</>}
        </div>
        <div className="mt-0.5 text-cuerpo text-texto-2">
          <span className="font-mono">{etiqueta.codigo}</span> · {textoValor(etiqueta)}
          {producto ? ' · Cargale el precio en Inventario y volvé a escanear.' : puedeAsignar ? ' · Asignale este número a un producto que ya tenés.' : ' · Pedile al encargado que lo cargue.'}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {!producto && puedeAsignar && <Boton principal className="h-10" onClick={() => setAsignar(true)}>Asignar a un producto</Boton>}
        <Boton className={cn('h-10')} onClick={onCerrar}>Cerrar</Boton>
      </div>
      {asignar && (
        <DialogoAsignar pendiente={pendiente} onCerrar={() => setAsignar(false)} onAsignado={p => {
          setAsignar(false)
          const r = resultadoDeEtiqueta(pendiente, p)
          if (r) onAsignado(r)
          else { toast.info(`«${p.nombre}» no tiene precio: cargalo en Inventario y volvé a escanear`); onCerrar() }
        }} />
      )}
    </div>
  )
}
