import { numeroVenta } from '../../lib/ticket/contenido'
import { useCallback, useEffect, useRef, useState } from 'react'
import { matrizQr } from '../../lib/ticket/escpos'
import { formatearPesos } from '../../lib/dinero'
import { cancelarQR, crearQR, ErrorMP, estadoQR, refVenta, type EstadoQR, type OrdenQR } from '../../lib/mercadopago'
import { Boton } from '../../components/ui/kit'
import type { PagoVenta } from '../../types/pos'
import { conSeguridad, useClienteStore } from '../../lib/pantalla/cliente'
import { marcarOcupado } from '../../lib/actualizador'

// Cobro con QR de Mercado Pago (Cobro.dc.html): QR por el monto exacto, "Esperando el pago…" con
// el vencimiento a los 15 minutos. Se confirma por webhook; la app consulta cada 2 s como respaldo.
// Rechazado, cancelado o vencido: no se cobra nada y los productos siguen en la venta.
// "Cambiar forma de pago" cancela primero la orden; si el pago entró justo antes, se registra.

type Fase = 'creando' | 'esperando' | 'aprobado' | 'fallo' | 'sin_conexion'
const CONSULTA_MS = 2000

const Qr = ({ datos }: { datos: string }) => {
  const m = matrizQr(datos)
  const n = m.length + 8
  return (
    <svg width={184} height={184} viewBox={`0 0 ${n} ${n}`} role="img" aria-label="QR del cobro" shapeRendering="crispEdges" className="shrink-0 rounded-control bg-superficie">
      {m.flatMap((fila, y) => fila.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x + 4} y={y + 4} width={1} height={1} className="fill-texto" /> : null)))}
    </svg>
  )
}

const reloj = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

export const CobroQR = ({ monto, numero, abierto, onCobrado, onCambiarForma, onCancelar }: {
  monto: number
  numero: number | null
  abierto: boolean
  /** El pago entró: la venta se registra con este pago. */
  onCobrado: (pago: PagoVenta, aviso?: string) => void
  onCambiarForma: () => void
  onCancelar: () => void
}) => {
  const [fase, setFase] = useState<Fase>('creando')
  const [orden, setOrden] = useState<OrdenQR | null>(null)
  const [motivo, setMotivo] = useState('')
  const [ahora, setAhora] = useState(Date.now())
  const [ocupado, setOcupado] = useState(false)
  // Mercado Pago está procesando el pago (el cliente ya lo confirmó en su app).
  const [enProceso, setEnProceso] = useState(false)
  const terminado = useRef(false)

  const crear = useCallback(async () => {
    setFase('creando'); setMotivo(''); setOrden(null); setEnProceso(false); terminado.current = false
    try {
      const o = await crearQR(monto, refVenta(numero ? `VTA${numero}` : 'VTA'), numero ? `Venta #${numero}` : 'Venta en el local')
      setOrden(o); setFase('esperando')
    } catch (e) {
      if (e instanceof ErrorMP && (e.codigo === 'sin_conexion' || e.codigo === 'sin_soporte' || e.codigo === 'licencia_invalida')) { setMotivo(e.message); setFase('sin_conexion') }
      else { setMotivo(e instanceof Error ? e.message : 'No se pudo crear el QR'); setFase('fallo') }
    }
  }, [monto, numero])

  useEffect(() => { if (abierto) void crear() }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps
  // 41: con el cobro de Mercado Pago esperando no se instala una actualización.
  useEffect(() => { marcarOcupado('cobro_mp_qr', abierto); return () => marcarOcupado('cobro_mp_qr', false) }, [abierto])

  const aprobar = useCallback((o: OrdenQR, e: EstadoQR, aviso?: string) => {
    if (terminado.current) return
    terminado.current = true
    setFase('aprobado')
    onCobrado({ forma: 'qr', monto, mp: { orderId: o.orderId, paymentId: e.paymentId, comision: e.comision, verificado: true } }, aviso)
  }, [monto, onCobrado])

  // Respaldo del webhook: consulta el estado cada 2 s.
  useEffect(() => {
    if (fase !== 'esperando' || !orden) return
    const t = setInterval(() => {
      setAhora(Date.now())
      estadoQR(orden.orderId).then(e => {
        if (e.estado === 'processed') aprobar(orden, e)
        else if (e.estado === 'processing' || e.estado === 'action_required') setEnProceso(true)
        else if (['canceled', 'expired', 'failed', 'refunded'].includes(e.estado)) {
          setMotivo(e.estado === 'expired' ? 'El QR venció sin pagarse.' : e.estado === 'canceled' ? 'Se canceló el cobro.' : 'El pago fue rechazado.')
          setFase('fallo')
        }
      }).catch(() => { /* un corte de red: sigue intentando */ })
    }, CONSULTA_MS)
    return () => clearInterval(t)
  }, [fase, orden, aprobar])

  // Pantalla del cliente: el QR, "Procesando tu pago" o "El pago no se completó".
  useEffect(() => {
    const { poner, quitar } = useClienteStore.getState()
    const medio = 'QR Mercado Pago'
    if (!abierto) quitar(['cobrando', 'procesando', 'rechazado'])
    else if (fase === 'aprobado' || (fase === 'esperando' && enProceso)) poner(conSeguridad({ momento: 'procesando', total: monto, medio }))
    else if (fase === 'esperando' && orden) poner({ momento: 'cobrando', total: monto, qr: { datos: orden.qrData, vence: orden.vence } })
    else if (fase === 'fallo' && orden) poner({ momento: 'rechazado', total: monto, medio })
    else quitar(['cobrando', 'procesando', 'rechazado'])
  }, [abierto, fase, orden, monto, enProceso])
  useEffect(() => () => useClienteStore.getState().quitar(['cobrando', 'procesando', 'rechazado']), [])

  // Sale de la espera: cancela la orden. Si el pago entró justo antes, se registra igual.
  const salir = async (despues: () => void) => {
    if (!orden || fase !== 'esperando') { despues(); return }
    setOcupado(true)
    try {
      const e = await cancelarQR(orden.orderId)
      if (e.estado === 'processed') { aprobar(orden, e, 'El cliente ya había pagado con el QR: la venta se registró con Mercado Pago.'); return }
      terminado.current = true
      despues()
    } catch {
      setMotivo('No se pudo cancelar el QR. Si el cliente lo paga igual, aparece en Mercado Pago: devolvelo o asignalo a una venta.')
      setFase('fallo')
    } finally { setOcupado(false) }
  }

  if (!abierto) return null
  const restante = orden ? new Date(orden.vence).getTime() - ahora : 0
  const titulo = fase === 'creando' ? 'Generando el QR…' : fase === 'esperando' ? 'Esperando el pago' : fase === 'aprobado' ? 'Pago aprobado' : 'No se pudo cobrar'

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-texto/30 p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="cobro-qr" className="flex w-[520px] max-w-full flex-col gap-[18px] rounded-panel border border-borde bg-superficie p-[26px] text-cuerpo text-texto shadow-lg">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] tracking-[0.08em] text-texto-3">{numero ? `VENTA ${numeroVenta(numero)} · ` : ''}QR MERCADO PAGO</div>
            <h2 id="cobro-qr" className="mt-1.5 text-[22px] font-semibold tracking-[-0.01em]">{titulo}</h2>
          </div>
          <span className="font-mono text-[26px] font-semibold tabular-nums">{formatearPesos(monto)}</span>
        </div>

        {fase === 'esperando' && orden && (
          <div className="flex items-center gap-[18px] rounded-tarjeta bg-fondo p-4">
            <Qr datos={orden.qrData} />
            <div className="text-[14px] leading-normal text-texto-2">
              El cliente escanea el QR con Mercado Pago o con la app de su banco. La venta se registra sola cuando entra el pago.
              <span className="mt-2 block font-mono text-texto">El QR vence en {reloj(restante)}.</span>
            </div>
          </div>
        )}
        {fase === 'creando' && (
          <div role="status" className="flex items-center gap-3 rounded-tarjeta bg-fondo p-4 text-[14px] text-texto-2">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-texto border-t-transparent" aria-hidden="true" />Pidiendo el QR a Mercado Pago…
          </div>
        )}
        {fase === 'aprobado' && (
          <div role="status" className="flex items-center gap-3 rounded-tarjeta bg-ok-suave p-4 text-[14px]">
            <span className="text-[20px] text-ok">✓</span><span><strong className="font-semibold">Pago aprobado.</strong> Registrando la venta…</span>
          </div>
        )}
        {(fase === 'fallo' || fase === 'sin_conexion') && (
          <div className="flex flex-col gap-1 rounded-tarjeta border border-error/30 bg-error/5 p-4 text-[14px]">
            <span className="font-semibold text-error">{motivo}</span>
            {fase === 'sin_conexion' && <span className="text-texto-2">Sin conexión con Mercado Pago no se puede verificar el pago.</span>}
            <span className="text-texto-2">No se cobró nada. Los productos siguen en la venta.</span>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {fase !== 'aprobado' && <Boton onClick={() => void salir(onCancelar)} disabled={ocupado}>Cancelar cobro</Boton>}
          {fase !== 'aprobado' && <Boton onClick={() => void salir(onCambiarForma)} disabled={ocupado}>Cambiar forma de pago</Boton>}
          {fase === 'fallo' && <Boton principal onClick={() => void crear()}>Generar un QR nuevo</Boton>}
          {fase === 'sin_conexion' && (
            <Boton principal onClick={() => { if (window.confirm('¿Registrar el cobro con QR sin verificarlo? Queda marcado y se revisa en el cierre de caja.')) { terminado.current = true; onCobrado({ forma: 'qr', monto, mp: { verificado: false } }) } }}>
              Registrar sin verificar
            </Boton>
          )}
        </div>
      </section>
    </div>
  )
}
