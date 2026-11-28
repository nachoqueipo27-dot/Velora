import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { formatearPesos } from '../../../lib/dinero'
import { useEdicion } from '../../../lib/permisos'
import { useMPStore, type CobroSinVenta } from '../../../lib/mercadopago'
import { soporteVigente } from '../../../lib/licencia'
import { ventasEnEspera, type VentaEnEspera } from '../../../lib/ventasEnEspera'
import { listarPorCobrar, type PorCobrar } from '../../../lib/finanzas/deudas'
import {
  asignarADeuda, asignarAEspera, etiquetaMedio, horaCobro, ignorarCobro, registrarSuelto, useSinVentaStore,
} from '../../../lib/caja/cobrosSinVenta'
import { Boton, Dialogo, campo, etiqueta } from '../ui'

// "Cobros de Mercado Pago sin venta" (desde 3.2.0): en el cierre de caja la lista completa, y en
// Caja un aviso discreto que la abre. Solo monto, hora y medio: nunca datos de quien pagó.

type Accion = 'asignar' | 'suelto' | 'ignorar'

const total = (cs: CobroSinVenta[]) => cs.reduce((t, c) => t + c.monto, 0)
const titulo = (cs: CobroSinVenta[]) => `Cobros de Mercado Pago sin venta (${cs.length} · ${formatearPesos(total(cs))})`

/** ¿Hay Mercado Pago para revisar? (cuenta conectada y soporte al día) */
const useHayMP = () => {
  useEffect(() => { const s = useMPStore.getState(); if (!s.cargada) void s.cargar() }, [])
  return useMPStore(s => s.cuenta.conectada) && soporteVigente()
}

/** Diálogo de cada acción: asignar a una venta, cobro suelto o ignorar. */
const DialogoAccion = ({ cobro, accion, onCerrar }: { cobro: CobroSinVenta | null; accion: Accion | null; onCerrar: () => void }) => {
  const [texto, setTexto] = useState('')
  const [espera, setEspera] = useState<VentaEnEspera[]>([])
  const [deudas, setDeudas] = useState<PorCobrar[]>([])
  const [elegido, setElegido] = useState<string>('')
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    setTexto(''); setElegido('')
    if (!cobro || accion !== 'asignar') return
    // Ventas en espera por el mismo total, y cuentas a cobrar donde entra el cobro.
    ventasEnEspera().then(v => setEspera(v.filter(x => x.total === cobro.monto))).catch(() => setEspera([]))
    listarPorCobrar().then(d => setDeudas(d.filter(x => x.saldo >= cobro.monto))).catch(() => setDeudas([]))
  }, [cobro, accion])

  if (!cobro || !accion) return null
  const confirmar = async () => {
    setOcupado(true)
    try {
      if (accion === 'suelto') { await registrarSuelto(cobro, texto); toast.success('Cobro registrado en la caja') }
      else if (accion === 'ignorar') { await ignorarCobro(cobro, texto); toast.success('Cobro ignorado: quedó en el Historial de actividad') }
      else if (elegido.startsWith('e')) { await asignarAEspera(cobro, Number(elegido.slice(1))); toast.success('Venta cobrada con el pago de Mercado Pago') }
      else {
        const d = deudas.find(x => `d${x.id}` === elegido)
        if (d) { await asignarADeuda(cobro, d); toast.success('Cobro asignado a la deuda') }
      }
      onCerrar()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo completar') }
    finally { setOcupado(false) }
  }
  const listo = accion === 'asignar' ? elegido !== '' : texto.trim() !== ''
  const nombres: Record<Accion, string> = { asignar: 'Asignar a una venta', suelto: 'Registrar como cobro suelto', ignorar: 'Ignorar el cobro' }

  return (
    <Dialogo abierto titulo={nombres[accion]} onCerrar={onCerrar} ancho="w-[480px]"
      acciones={<>
        <Boton onClick={onCerrar} disabled={ocupado}>Cancelar</Boton>
        <Boton principal={accion !== 'ignorar'} peligro={accion === 'ignorar'} onClick={() => void confirmar()} disabled={!listo || ocupado}>{ocupado ? 'Guardando…' : nombres[accion]}</Boton>
      </>}>
      <div className="flex flex-col gap-3 pb-1 text-[13px]">
        <div className="flex items-baseline justify-between gap-3 rounded-tarjeta bg-fondo px-4 py-3">
          <span className="text-texto-2">{etiquetaMedio(cobro)} · {horaCobro(cobro.fecha)}</span>
          <span className="font-mono text-[16px] font-semibold">{formatearPesos(cobro.monto)}</span>
        </div>
        {accion === 'asignar' && (
          espera.length + deudas.length === 0 ? (
            <p className="text-texto-2">No hay ventas en espera por {formatearPesos(cobro.monto)} ni cuentas a cobrar donde entre este cobro. Registralo como cobro suelto o ignoralo.</p>
          ) : (
            <div role="radiogroup" aria-label="Venta" className="flex max-h-[260px] flex-col gap-1.5 overflow-y-auto">
              {espera.map(v => (
                <label key={`e${v.id}`} className={cn('flex cursor-pointer items-center gap-3 rounded-control border px-3 py-2', elegido === `e${v.id}` ? 'border-texto' : 'border-borde')}>
                  <input type="radio" name="destino" checked={elegido === `e${v.id}`} onChange={() => setElegido(`e${v.id}`)} className="accent-acento" />
                  <span className="min-w-0 flex-1">Venta en espera{v.nombre ? ` «${v.nombre}»` : ''} <span className="text-texto-3">· {v.productos} producto{v.productos === 1 ? '' : 's'} · de {v.empleadoNombre}</span></span>
                  <span className="font-mono">{formatearPesos(v.total)}</span>
                </label>
              ))}
              {deudas.map(d => (
                <label key={`d${d.id}`} className={cn('flex cursor-pointer items-center gap-3 rounded-control border px-3 py-2', elegido === `d${d.id}` ? 'border-texto' : 'border-borde')}>
                  <input type="radio" name="destino" checked={elegido === `d${d.id}`} onChange={() => setElegido(`d${d.id}`)} className="accent-acento" />
                  <span className="min-w-0 flex-1">A cobrar · {d.clienteNombre}<span className="text-texto-3">{d.descripcion ? ` · ${d.descripcion}` : ''}</span></span>
                  <span className="font-mono">falta {formatearPesos(d.saldo)}</span>
                </label>
              ))}
            </div>
          )
        )}
        {accion === 'asignar' && <span className="text-[12px] text-texto-3">La venta en espera se cobra con este pago (el Punto de venta tiene que estar vacío). En una cuenta a cobrar, el pago se descuenta de lo que falta.</span>}
        {accion === 'suelto' && (
          <label className={etiqueta}>Concepto *
            <input value={texto} onChange={e => setTexto(e.target.value)} maxLength={200} autoFocus placeholder="Ej.: seña de un pedido, venta anotada a mano" className={campo} />
            <span className="text-[12px] text-texto-3">Entra a la caja de hoy como cobro con Mercado Pago, verificado, con este concepto.</span>
          </label>
        )}
        {accion === 'ignorar' && (
          <label className={etiqueta}>Motivo *
            <input value={texto} onChange={e => setTexto(e.target.value)} maxLength={200} autoFocus placeholder="Ej.: plata personal del dueño, devolución de un proveedor" className={campo} />
            <span className="text-[12px] text-texto-3">No entra a la caja. Queda anotado en el Historial de actividad con el motivo.</span>
          </label>
        )}
      </div>
    </Dialogo>
  )
}

/** La lista con las acciones (cierre de caja y diálogo del aviso). */
export const ListaSinVenta = () => {
  const { cobros, cargando, error, revisado, cargar } = useSinVentaStore()
  const ed = useEdicion('caja-diaria')
  const [abierto, setAbierto] = useState<{ cobro: CobroSinVenta; accion: Accion } | null>(null)
  const hayMP = useHayMP()
  useEffect(() => { if (hayMP) void cargar() }, [hayMP, cargar])
  if (!hayMP) return null
  if (revisado && cobros.length === 0 && !error) return null

  return (
    <div className={cn('flex flex-col gap-2 rounded-tarjeta border px-4 py-3 text-[13px]', cobros.length ? 'border-alerta/30 bg-alerta-suave' : 'border-borde')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 font-medium">{revisado ? titulo(cobros) : 'Revisando los cobros de Mercado Pago…'}</span>
        <button type="button" onClick={() => void cargar()} disabled={cargando} title="Volver a revisar" aria-label="Volver a revisar"
          className="rounded-control p-1.5 text-texto-3 hover:bg-superficie hover:text-texto disabled:opacity-40"><RefreshCw size={14} className={cn(cargando && 'animate-spin')} /></button>
      </div>
      {error && <span className="text-error">{error}</span>}
      {cobros.length > 0 && (
        <>
          <span className="text-texto-2">Entraron a Mercado Pago y no están en ninguna venta. Asignalos, registralos como cobro suelto o ignoralos si no son del local.</span>
          <ul className="flex flex-col divide-y divide-borde rounded-control border border-borde bg-superficie">
            {cobros.map(c => (
              <li key={c.paymentId ?? c.orderId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="w-28 font-mono font-semibold">{formatearPesos(c.monto)}</span>
                <span className="font-mono text-texto-2">{horaCobro(c.fecha)}</span>
                <span className="min-w-0 flex-1 text-texto-2">{etiquetaMedio(c)}</span>
                <Boton className="h-8 px-3" {...ed} onClick={() => setAbierto({ cobro: c, accion: 'asignar' })}>Asignar a una venta</Boton>
                <Boton className="h-8 px-3" {...ed} onClick={() => setAbierto({ cobro: c, accion: 'suelto' })}>Cobro suelto</Boton>
                <Boton className="h-8 px-3" {...ed} onClick={() => setAbierto({ cobro: c, accion: 'ignorar' })}>Ignorar</Boton>
              </li>
            ))}
          </ul>
        </>
      )}
      <DialogoAccion cobro={abierto?.cobro ?? null} accion={abierto?.accion ?? null} onCerrar={() => setAbierto(null)} />
    </div>
  )
}

/** Aviso discreto en Caja si hay cobros sin venta hoy: abre la lista. */
export const AvisoSinVenta = () => {
  const { cobros, cargar } = useSinVentaStore()
  const hayMP = useHayMP()
  const [ver, setVer] = useState(false)
  useEffect(() => { if (hayMP) void cargar() }, [hayMP, cargar])
  if (!hayMP || cobros.length === 0) return null
  return (
    <>
      <button type="button" onClick={() => setVer(true)}
        className="flex items-center gap-2 self-start rounded-pastilla border border-alerta/30 bg-alerta-suave px-3 py-1.5 text-[12.5px] text-texto hover:border-alerta/60">
        <span className="h-1.5 w-1.5 rounded-full bg-alerta" aria-hidden="true" />
        {cobros.length === 1 ? '1 cobro' : `${cobros.length} cobros`} de Mercado Pago sin venta hoy · {formatearPesos(total(cobros))} · Revisar
      </button>
      <Dialogo abierto={ver} titulo="Cobros de Mercado Pago sin venta" onCerrar={() => setVer(false)} ancho="w-[720px]"
        acciones={<Boton onClick={() => setVer(false)}>Cerrar</Boton>}>
        <div className="pb-1"><ListaSinVenta /></div>
      </Dialogo>
    </>
  )
}
