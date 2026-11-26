import { useCallback, useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { usePosStore } from '../../store/posStore'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { cambiosPendientes, convertirCambioEnSaldo, type CambioPendiente } from '../../lib/cambiosPendientes'
import { Boton, Dialogo } from '../../components/ui/kit'
import { ElegirCliente, type ClienteElegido } from '../../components/ui/ElegirCliente'

const numeroDev = (n: number) => `#${String(n).padStart(3, '0')}`

/** Lo mínimo del cambio para pasarlo a saldo a favor (sirve desde el aviso o desde el crédito del carrito). */
export interface CambioAConvertir { id: number; numero: number; monto: number; cliente: ClienteElegido | null }

/** Descartar un cambio = pasarlo a saldo a favor. Pide el cliente si no tenía (se puede crear). */
export const DialogoCambioASaldo = ({ cambio, onCerrar, onListo }: {
  cambio: CambioAConvertir | null; onCerrar: () => void; onListo: () => void
}) => {
  const ed = useEdicion('punto-venta')
  const [cliente, setCliente] = useState<ClienteElegido | null>(null)
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { setCliente(cambio?.cliente ?? null); setGuardando(false) }, [cambio])

  const confirmar = async () => {
    if (!cambio || !cliente) return
    setGuardando(true)
    try {
      await convertirCambioEnSaldo(cambio.id, cliente)
      toast.success(`${formatearPesos(cambio.monto)} quedaron como saldo a favor de ${cliente.nombre}`)
      onListo()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo pasar a saldo a favor')
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto={!!cambio} titulo="Pasar el cambio a saldo a favor" onCerrar={onCerrar}
      acciones={<>
        <Boton onClick={onCerrar} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void confirmar()} disabled={guardando || !cliente} {...ed}>
          {guardando ? 'Guardando…' : 'Pasar a saldo a favor'}
        </Boton>
      </>}>
      {cambio && (
        <div className="flex flex-col gap-3 pb-1">
          <p className="text-[13px] text-texto-2">
            El crédito de la Devolución {numeroDev(cambio.numero)} (<span className="font-mono text-texto">{formatearPesos(cambio.monto)}</span>) no
            se pierde: queda en la cuenta del cliente y lo usa en su próxima compra.
          </p>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-texto-2">Cliente</span>
            <ElegirCliente valor={cliente} onCambiar={setCliente} autoFocus={!cambio.cliente} />
            {!cliente && <span className="text-[12px] text-texto-3">Buscalo o escribí su nombre para crearlo.</span>}
          </div>
        </div>
      )}
    </Dialogo>
  )
}

/**
 * Aviso arriba del punto de venta: un cambio (devolución) que quedó sin usar, por ejemplo porque
 * se cerró la app antes de vender. "Usar ahora" lo carga en la venta; si no, se puede pasar a
 * saldo a favor. El que ya está en la venta no se avisa.
 */
export const AvisoCambioPendiente = () => {
  const credito = usePosStore(s => s.credito)
  const procesando = usePosStore(s => s.procesando)
  const ed = useEdicion('punto-venta')
  const [pendientes, setPendientes] = useState<CambioPendiente[]>([])
  const [convertir, setConvertir] = useState<CambioAConvertir | null>(null)

  const cargar = useCallback(() => {
    cambiosPendientes().then(setPendientes).catch(e => console.error('cambios pendientes', e))
  }, [])
  useEffect(() => { if (!procesando) cargar() }, [cargar, procesando, credito?.cambioId])

  const otros = pendientes.filter(c => c.id !== credito?.cambioId)
  const c = otros[0]
  if (!c) return null

  const usar = async () => {
    const pos = usePosStore.getState()
    pos.setCredito({ cambioId: c.id, devolucionId: c.devolucionId, numero: c.numero, monto: c.monto })
    if (c.clienteId && c.clienteNombre && !pos.cliente) await pos.setCliente({ id: c.clienteId, nombre: c.clienteNombre })
  }

  return (
    <>
      <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-tarjeta border border-acento/30 bg-acento-suave px-4 py-2.5 text-[13px]">
        <RotateCcw size={15} className="shrink-0 text-acento-texto" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Tenés un cambio pendiente de la Devolución {numeroDev(c.numero)} (<span className="font-mono font-medium">{formatearPesos(c.monto)}</span>)
          {c.clienteNombre ? <span className="text-texto-2"> · {c.clienteNombre}</span> : null}
          {otros.length > 1 && <span className="text-texto-2"> · y {otros.length - 1} más</span>}
        </span>
        <span className="flex shrink-0 gap-2">
          <Boton className="h-8 px-3" onClick={() => setConvertir({
            id: c.id, numero: c.numero, monto: c.monto,
            cliente: c.clienteId && c.clienteNombre ? { id: c.clienteId, nombre: c.clienteNombre } : null,
          })} {...ed}>Pasar a saldo a favor</Boton>
          <Boton principal className="h-8 px-3" onClick={() => void usar()} {...ed}>
            {credito ? 'Usar este' : 'Usar ahora'}
          </Boton>
        </span>
      </div>
      <DialogoCambioASaldo cambio={convertir} onCerrar={() => setConvertir(null)} onListo={() => { setConvertir(null); cargar() }} />
    </>
  )
}
