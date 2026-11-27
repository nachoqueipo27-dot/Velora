import { useEffect, useState } from 'react'
import { formatearPesos } from '../../lib/dinero'
import { ETIQUETA_FORMA } from '../../types/pos'
import { ventaPorNumero } from '../../lib/ticket/datos'
import { cantidadTicket, numeroVenta, type VentaTicket } from '../../lib/ticket/contenido'
import { ticketConfig } from '../../lib/ticket/config'
import { useVentaEscaneadaStore } from '../../lib/ticket/escaneo'
import { Dialogo, Pastilla, cabeceraTabla } from '../ui/kit'
import { BotonesVenta } from './BotonesVenta'

const dia = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** La venta del ticket escaneado: el detalle, la garantía de lo que tiene serie y "Devolución o cambio". */
export const DialogoVentaEscaneada = () => {
  const numero = useVentaEscaneadaStore(s => s.numero)
  const cerrar = () => useVentaEscaneadaStore.setState({ numero: null })
  const [venta, setVenta] = useState<(VentaTicket & { id: number }) | null | undefined>(undefined)
  const [meses, setMeses] = useState(6)

  useEffect(() => {
    if (numero === null) return
    setVenta(undefined)
    ventaPorNumero(numero).then(setVenta).catch(() => setVenta(null))
    ticketConfig().then(c => setMeses(c.garantiaMeses)).catch(() => {})
  }, [numero])

  if (numero === null) return null
  const vence = (fecha: string, propios?: number | null) => { const d = new Date(fecha); d.setMonth(d.getMonth() + (propios ?? meses)); return d }

  return (
    <Dialogo abierto titulo={`Venta ${numeroVenta(numero)}`} onCerrar={cerrar} ancho="w-[560px]"
      acciones={venta ? <BotonesVenta ventaId={venta.id} numero={venta.numero} onAccion={cerrar} /> : undefined}>
      {venta === undefined ? <p className="pb-2 text-[13px] text-texto-3">Buscando la venta…</p>
        : venta === null ? <p className="pb-2 text-[13px] text-texto-2">No se encontró esa venta en esta PC.</p> : (
          <div className="flex flex-col gap-3 pb-1 text-[13px]">
            <p className="text-texto-2">
              {dia(venta.fecha)} · {ETIQUETA_FORMA[venta.formaPago] ?? venta.formaPago}{venta.cajero ? ` · Cajero: ${venta.cajero}` : ''}{venta.cliente ? ` · ${venta.cliente.nombre}` : ''}
            </p>
            <table className="w-full border-collapse tabular-nums">
              <thead><tr className={cabeceraTabla}><th className="py-2 font-normal">Producto</th><th className="py-2 text-right font-normal">Cant.</th><th className="py-2 text-right font-normal">Subtotal</th></tr></thead>
              <tbody>
                {venta.items.map((i, k) => (
                  <tr key={k} className="border-t border-borde">
                    <td className="py-2">
                      {i.nombre}
                      {i.serie && (
                        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-texto-2">
                          Serie <span className="font-mono">{i.serie}</span>
                          {vence(venta.fecha, i.garantiaMeses).getTime() >= Date.now()
                            ? <Pastilla tono="ok">Garantía hasta {vence(venta.fecha, i.garantiaMeses).toLocaleDateString('es-AR')}</Pastilla>
                            : <Pastilla tono="alerta">Garantía vencida el {vence(venta.fecha, i.garantiaMeses).toLocaleDateString('es-AR')}</Pastilla>}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right font-mono">{cantidadTicket(i)}</td>
                    <td className="py-2 text-right font-mono">{formatearPesos(i.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {venta.descuento > 0 && <div className="flex justify-between text-texto-2"><span>Descuento{venta.cuponUsado ? ` (cupón ${venta.cuponUsado.codigo})` : ''}</span><span className="font-mono">− {formatearPesos(venta.descuento)}</span></div>}
            <div className="flex justify-between border-t border-borde-fuerte pt-2.5 text-seccion font-semibold"><span>Total</span><span className="font-mono">{formatearPesos(venta.total)}</span></div>
          </div>
        )}
    </Dialogo>
  )
}
