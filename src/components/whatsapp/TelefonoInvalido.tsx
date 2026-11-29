import { MessageCircle, Pencil } from 'lucide-react'
import { abrirWhatsApp, linkSinNumero } from '../../lib/whatsapp'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { Boton } from '../ui/kit'

// Cuando el teléfono no sirve para wa.me (39): en vez del link, el aviso con "Corregir" (abre la
// ficha) o "Elegir contacto en WhatsApp" (el texto sin número: la persona elige a quién).

export const corregirCliente = (id: number) => useNavigationStore.getState().pedir({ modulo: 'clientes', seccion: 'ficha', id })
export const corregirProveedor = (id: number) => useNavigationStore.getState().pedir({ modulo: 'proveedores', seccion: 'ficha', id })

export const TelefonoInvalido = ({ nombre, telefono, texto, onCorregir, onAbierto, chico }: {
  nombre: string
  telefono: string | null | undefined
  texto: string
  onCorregir?: () => void
  /** Después de abrir WhatsApp sin número (para registrar el envío). */
  onAbierto?: () => void
  chico?: boolean
}) => {
  const elegir = () => {
    abrirWhatsApp(linkSinNumero(texto)).then(() => onAbierto?.()).catch(() => toast.error('No se pudo abrir WhatsApp'))
  }
  const h = chico ? 'h-8 px-3 text-[12px]' : 'h-9'
  return (
    <div className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-3 py-2.5 text-[13px] text-texto">
      <p>{telefono?.trim() ? `El teléfono de ${nombre} no parece un celular válido.` : `${nombre} no tiene un teléfono cargado.`}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {onCorregir && <Boton className={h} onClick={onCorregir}><Pencil size={13} />Corregir</Boton>}
        <Boton className={h} onClick={elegir}><MessageCircle size={13} />Elegir contacto en WhatsApp</Boton>
      </div>
    </div>
  )
}
