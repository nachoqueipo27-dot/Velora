import { useEffect, useState } from 'react'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { toast } from '../../store/toastStore'
import type { Proveedor } from '../../types/proveedores'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { Ayuda } from './comun'

interface ModalProveedorProps {
  open: boolean
  onClose: () => void
  proveedor?: Proveedor | null
}

/** Nuevo / Editar proveedor, con una línea de ayuda en cada dato. */
export const ModalProveedor = ({ open, onClose, proveedor }: ModalProveedorProps) => {
  const { crearProveedor, actualizarProveedor } = useProveedoresStore()
  const ed = useEdicion('proveedores')
  const esEdicion = !!proveedor

  const [nombre, setNombre] = useState('')
  const [rubro, setRubro] = useState('')
  const [contacto, setContacto] = useState('')
  const [telefono, setTelefono] = useState('')
  const [email, setEmail] = useState('')
  const [direccion, setDireccion] = useState('')
  const [notas, setNotas] = useState('')
  const [plazo, setPlazo] = useState('0')
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (!open) return
    setNombre(proveedor?.nombre ?? ''); setRubro(proveedor?.rubro ?? ''); setContacto(proveedor?.contacto ?? '')
    setTelefono(proveedor?.telefono ?? ''); setEmail(proveedor?.email ?? ''); setDireccion(proveedor?.direccion ?? '')
    setNotas(proveedor?.notas ?? ''); setPlazo(String(proveedor?.plazoPagoDias ?? 0)); setTouched(false)
  }, [open, proveedor])

  const nombreInvalido = nombre.trim() === ''

  const guardar = async () => {
    if (nombreInvalido) { setTouched(true); return }
    setGuardando(true)
    try {
      const data = { nombre: nombre.trim(), rubro, contacto, telefono, email, direccion, notas, plazoPagoDias: Number(plazo) || 0 }
      if (esEdicion && proveedor) await actualizarProveedor(proveedor.id, data)
      else await crearProveedor(data)
      toast.success(esEdicion ? 'Proveedor guardado' : `Proveedor «${data.nombre}» creado`)
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar el proveedor')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto={open} titulo={esEdicion ? 'Editar proveedor' : 'Nuevo proveedor'} onCerrar={onClose} ancho="w-[540px]"
      acciones={<>
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      <div className="flex flex-col gap-3.5 pb-1">
        <label className={etiqueta}>Nombre *
          <input value={nombre} onChange={e => setNombre(e.target.value)} onBlur={() => setTouched(true)} autoFocus className={cn(campo, touched && nombreInvalido && 'border-error')} />
          {touched && nombreInvalido ? <span className="text-[12px] text-error">El nombre es obligatorio.</span> : <Ayuda>Así aparece en las órdenes de compra y las recepciones.</Ayuda>}
        </label>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className={etiqueta}>Rubro
            <input value={rubro} onChange={e => setRubro(e.target.value)} placeholder="Ej.: Lácteos" className={campo} />
            <Ayuda>Para filtrar la lista.</Ayuda>
          </label>
          <label className={etiqueta}>Contacto
            <input value={contacto} onChange={e => setContacto(e.target.value)} placeholder="Persona de contacto" className={campo} />
            <Ayuda>A quién le escribís para pedir.</Ayuda>
          </label>
          <label className={etiqueta}>Teléfono
            <input value={telefono} onChange={e => setTelefono(e.target.value)} inputMode="tel" className={cn(campo, 'font-mono')} />
            <Ayuda>Para el WhatsApp de pedidos y reclamos.</Ayuda>
          </label>
          <label className={etiqueta}>Email
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} className={campo} />
            <Ayuda>Opcional.</Ayuda>
          </label>
        </div>
        <label className={etiqueta}>Dirección
          <input value={direccion} onChange={e => setDireccion(e.target.value)} className={campo} />
        </label>
        <label className={etiqueta}>Plazo de pago (días)
          <input inputMode="numeric" value={plazo} onChange={e => setPlazo(e.target.value.replace(/\D/g, '').slice(0, 3))} className={cn(campo, 'w-28 font-mono')} />
          <Ayuda>Al confirmar una recepción que queda a pagar, el vencimiento se propone a esta cantidad de días. 0 = contado.</Ayuda>
        </label>
        <label className={etiqueta}>Notas
          <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={2} className={cn(campo, 'h-auto resize-none py-2')} />
          <Ayuda>Días de entrega, condiciones, lo que haga falta recordar.</Ayuda>
        </label>
      </div>
    </Dialogo>
  )
}
