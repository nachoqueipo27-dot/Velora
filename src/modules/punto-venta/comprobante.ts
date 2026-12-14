import { useEffect, useState } from 'react'
import { factura, useArca } from '../../lib/arca/config'
import { letraParaReceptor, propuestaAlCobrar, receptorDeCliente, tiposAlCobrar } from '../../lib/arca/facturar'
import { tipoCbte } from '../../lib/arca/tipos'
import { usePosStore } from '../../store/posStore'
import { toast } from '../../store/toastStore'

// El desplegable "Comprobante" de la venta (42e): Ticket, las facturas habilitadas y Presupuesto,
// según el modo de facturación de Configuración → Facturación ARCA. Sin ARCA: Ticket y Presupuesto.
// Con ARCA sugiere lo mismo que el cobro (lo de Facturación) y, con un cliente con datos fiscales,
// la letra que le corresponde (A a inscriptos y monotributistas, B al resto; C si el comercio es
// monotributista). Lo elegido a mano queda hasta cambiar de cliente o cobrar.
// Sin ARCA también aparece «Ticket factura (fiscal)»: elegirla avisa que hay que conectar ARCA y
// la venta sigue con Ticket (con ARCA, las facturas de la lista salen como ticket fiscal).

export type ValorComprobante = number | 'ticket' | 'presupuesto'

/**
 * Lo que sugiere la venta (PURO): lo de Facturación y, con la letra del cliente, esa factura.
 * 56: una mesa con pagos separados va con Ticket (cada uno se factura después, en Comprobantes de la mesa).
 */
export function sugerirComprobante(o: { arca: boolean; propuesta: number | 'ticket'; facturas: { codigo: number; letra: string }[]; letraCliente: string | null; mesaSeparada?: boolean }): number | 'ticket' {
  if (!o.arca || o.mesaSeparada) return 'ticket'
  if (o.propuesta !== 'ticket' && o.letraCliente) return o.facturas.find(f => f.letra === o.letraCliente)?.codigo ?? o.propuesta
  return o.propuesta
}
export interface OpcionComprobante { valor: ValorComprobante | 'fiscal'; nombre: string }

export function useComprobanteVenta(): { opciones: OpcionComprobante[]; valor: ValorComprobante; elegir: (v: ValorComprobante | 'fiscal') => void; arca: boolean } {
  const { listo, cargar, fiscal, conexion, facturacion } = useArca()
  const elegido = usePosStore(s => s.comprobante)
  const cliente = usePosStore(s => s.cliente)
  const formaPago = usePosStore(s => s.formaPago)
  const mesaSeparada = usePosStore(s => !!s.mesa?.partes?.length)
  const [letraCliente, setLetraCliente] = useState<string | null>(null)
  useEffect(() => { if (!listo) void cargar() }, [listo, cargar])
  const arca = listo && factura(conexion, facturacion)

  // El cliente con datos fiscales: su letra. Cambiar de cliente vuelve a la sugerencia.
  useEffect(() => {
    let vivo = true
    if (usePosStore.getState().comprobante !== 'presupuesto') usePosStore.getState().setComprobante(null)
    void receptorDeCliente(cliente?.id ?? null).then(r => { if (vivo) setLetraCliente(r && arca ? letraParaReceptor(fiscal.condicion, r.condicionIva) : null) }).catch(() => setLetraCliente(null))
    return () => { vivo = false }
  }, [cliente?.id, arca, fiscal.condicion])

  const facturas = arca ? tiposAlCobrar(fiscal, facturacion).filter(t => tipoCbte(t)?.familia === 'factura') : []
  const opciones: OpcionComprobante[] = [
    { valor: 'ticket', nombre: 'Ticket' },
    ...(arca ? facturas.map(t => ({ valor: t, nombre: tipoCbte(t)!.nombre })) : [{ valor: 'fiscal' as const, nombre: 'Ticket factura (fiscal)' }]),
    { valor: 'presupuesto', nombre: 'Presupuesto' },
  ]
  const sugerido: ValorComprobante = sugerirComprobante({
    arca, propuesta: arca ? propuestaAlCobrar(fiscal, facturacion, formaPago).tipo : 'ticket',
    facturas: facturas.map(t => ({ codigo: t, letra: tipoCbte(t)?.letra ?? '' })), letraCliente, mesaSeparada,
  })
  const valor = elegido !== null && opciones.some(o => o.valor === elegido) ? elegido : sugerido
  const elegir = (v: ValorComprobante | 'fiscal') => {
    if (v === 'fiscal') { toast.warning('Para hacer ticket factura, conectá ARCA en Configuración → Facturación ARCA. La venta sigue con Ticket.'); return }
    usePosStore.getState().setComprobante(v)
  }
  return { opciones, valor, elegir, arca }
}
