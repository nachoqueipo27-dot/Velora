import { Pastilla } from '../../components/ui/kit'
import { ESTADO_ORDEN_LABEL, type EstadoOrdenCompra } from '../../types/proveedores'

// Piezas compartidas de Proveedores (Proveedores.dc.html).

const TONO: Record<EstadoOrdenCompra, 'neutro' | 'info' | 'alerta' | 'ok'> = {
  borrador: 'neutro', enviada: 'info', parcial: 'alerta', recibida: 'ok',
}

/** Estado de la orden de compra en pastilla: borrador, enviada, parcial, recibida. */
export const PastillaOrden = ({ estado }: { estado: EstadoOrdenCompra }) => <Pastilla tono={TONO[estado]}>{ESTADO_ORDEN_LABEL[estado]}</Pastilla>

export const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>
