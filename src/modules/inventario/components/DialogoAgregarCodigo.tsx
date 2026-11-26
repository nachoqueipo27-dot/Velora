import { useEffect, useState } from 'react'
import { cargarCodigos, type CodigoProducto } from '../../../lib/codigos'
import { useInventarioStore } from '../../../store/inventarioStore'
import { toast } from '../../../store/toastStore'
import { Boton, Dialogo } from '../../../components/ui/kit'
import { SeccionCodigos } from './SeccionCodigos'

/** Ficha del producto → Códigos de barras → Agregar: alta de códigos sin abrir Editar. */
export const DialogoAgregarCodigo = ({ productoId, nombre, abierto, onCerrar, onGuardado }: {
  productoId: number; nombre: string; abierto: boolean; onCerrar: () => void; onGuardado: () => void
}) => {
  const guardarCodigosProducto = useInventarioStore(s => s.guardarCodigosProducto)
  const [codigos, setCodigos] = useState<CodigoProducto[] | null>(null)
  const [originales, setOriginales] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!abierto) return
    setCodigos(null)
    cargarCodigos(productoId)
      .then(c => { setCodigos(c); setOriginales(JSON.stringify(c)) })
      .catch(e => { console.error('cargarCodigos', e); setCodigos([]) })
  }, [abierto, productoId])

  const guardar = async () => {
    if (!codigos) return
    setGuardando(true)
    try {
      await guardarCodigosProducto(productoId, codigos)
      toast.success('Códigos guardados')
      onGuardado()
      onCerrar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron guardar los códigos')
    } finally { setGuardando(false) }
  }

  return (
    <Dialogo abierto={abierto} titulo={`Códigos de ${nombre}`} onCerrar={onCerrar} ancho="w-[520px]"
      acciones={<>
        <Boton onClick={onCerrar} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando || !codigos || JSON.stringify(codigos) === originales}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Boton>
      </>}>
      <div className="flex flex-col gap-2 pb-1">
        <p className="text-[13px] text-texto-2">Escaneá el código o escribilo y tocá «+». Se guarda sin cambiar el resto del producto.</p>
        {codigos === null ? <div className="py-4 text-texto-3">Cargando…</div>
          : <SeccionCodigos productoId={productoId} value={codigos} onChange={setCodigos} />}
      </div>
    </Dialogo>
  )
}
