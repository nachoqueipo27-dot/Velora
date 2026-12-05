import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { Boton } from '../../components/ui/kit'
import { useClienteStore } from '../../lib/pantalla/cliente'
import { transferenciaMPLista, useMPStore } from '../../lib/mercadopago'
import { bancoListo, useCuentaBanco, type CuentaBanco } from '../../lib/transferenciaBanco'
import { usePosStore } from '../../store/posStore'
import type { PagoVenta } from '../../types/pos'

// Cobro por transferencia a la cuenta de otro banco (4.0.4). Velora no se conecta a ese banco: muestra
// los datos (al cajero y en la pantalla del cliente) y el cajero confirma que entró mirando la app del
// banco. Se registra como transferencia sin verificar (sin Mercado Pago), como las cargadas a mano.
// Misma estructura que la espera de Mercado Pago (CobroTransferencia, TransferenciaEspera.dc.html).

/**
 * Con «Transferencia» elegida y una cuenta de otro banco cargada: a qué cuenta transfiere el cliente,
 * Mercado Pago (verificada) o el otro banco (confirmada a mano). Sin la otra cuenta no se muestra.
 */
export const CuentaTransferencia = ({ className }: { className?: string }) => {
  const forma = usePosStore(s => s.formaPago)
  const varios = usePosStore(s => s.variosMedios)
  const aBanco = usePosStore(s => s.transferenciaBanco)
  const cuenta = useCuentaBanco(s => s.cuenta)
  const mp = useMPStore(s => transferenciaMPLista(s.cuenta))
  useEffect(() => { if (!useCuentaBanco.getState().listo) void useCuentaBanco.getState().cargar().catch(() => {}) }, [])
  if (forma !== 'transferencia' || varios || !bancoListo(cuenta)) return null
  const opciones: [boolean, string][] = [[false, mp ? 'Mercado Pago' : 'Sin verificar'], [true, cuenta.banco]]
  return (
    <div role="radiogroup" aria-label="A qué cuenta transfiere" className={cn('flex items-center gap-1.5 text-[12.5px] text-texto-2', className)}>
      A la cuenta
      <span className="flex rounded-[9px] border border-borde-fuerte p-0.5">
        {opciones.map(([banco, texto]) => (
          <button key={texto} type="button" role="radio" aria-checked={aBanco === banco}
            onClick={() => usePosStore.getState().setFormaPago('transferencia', banco)}
            className={cn('h-7 rounded-[7px] px-2.5 text-[13px]', aBanco === banco ? 'bg-acento-suave font-semibold text-acento-texto' : 'text-texto hover:bg-fondo')}>
            {texto}
          </button>
        ))}
      </span>
    </div>
  )
}

const Dato = ({ etiqueta, valor, grande }: { etiqueta: string; valor: string; grande?: boolean }) => {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="font-mono text-[11px] tracking-[0.08em] text-texto-3">{etiqueta}</div>
        <div className={grande ? 'mt-1 truncate font-mono text-[20px] font-semibold' : 'mt-0.5 break-all font-mono text-[15px]'}>{valor}</div>
      </div>
      <Boton className="h-9 shrink-0 px-3" onClick={() => void navigator.clipboard.writeText(valor).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500) })}>
        {copiado ? <><Check size={14} />Copiado</> : <><Copy size={14} />Copiar</>}
      </Boton>
    </div>
  )
}

export const CobroTransferenciaBanco = ({ monto, abierto, cuenta, onCobrado, onCambiarForma, onCancelar }: {
  monto: number
  abierto: boolean
  cuenta: CuentaBanco
  onCobrado: (pagos: PagoVenta[]) => void
  onCambiarForma: () => void
  onCancelar: () => void
}) => {
  // Pantalla del cliente: el total y los datos de la cuenta, mientras se espera.
  useEffect(() => {
    const { poner, quitar } = useClienteStore.getState()
    if (!abierto) { quitar(['transferencia']); return }
    poner({ momento: 'transferencia', total: monto, transferencia: { alias: cuenta.alias, titular: cuenta.titular, banco: cuenta.banco, cbu: cuenta.cbu || undefined } })
  }, [abierto, monto, cuenta])
  useEffect(() => () => useClienteStore.getState().quitar(['transferencia']), [])

  if (!abierto) return null
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-texto/30 p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="trb-t" className="flex w-[520px] max-w-full flex-col gap-[18px] rounded-panel border border-borde bg-superficie p-[26px] text-cuerpo text-texto shadow-lg">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] tracking-[0.08em] text-texto-3">VENTA · TRANSFERENCIA {cuenta.banco.toUpperCase()}</div>
            <h2 id="trb-t" className="mt-1.5 text-[22px] font-semibold tracking-[-0.01em]">Esperando la transferencia</h2>
          </div>
          <span className="font-mono text-[26px] font-semibold tabular-nums">{formatearPesos(monto)}</span>
        </div>

        <div className="flex flex-col gap-3 rounded-tarjeta border border-borde p-4">
          {cuenta.alias && <Dato etiqueta="TRANSFERIR AL ALIAS" valor={cuenta.alias} grande />}
          {cuenta.cbu && <Dato etiqueta="CBU / CVU" valor={cuenta.cbu} grande={!cuenta.alias} />}
          <div className="text-[12px] text-texto-2">{cuenta.titular} · {cuenta.banco}</div>
        </div>

        <div className="flex flex-col gap-1 rounded-tarjeta bg-fondo p-4 text-[14px]">
          <span className="font-medium">Revisá que entró en la app de {cuenta.banco}</span>
          <span className="text-[13px] text-texto-2">
            Velora no se conecta a este banco: confirmá vos que entraron <strong className="text-texto">{formatearPesos(monto)}</strong> antes de cobrar.
            Queda como transferencia sin verificar y se revisa en el cierre de caja.
          </span>
        </div>
        <span className="text-[12px] text-texto-3">Una captura de pantalla del cliente no sirve como prueba: mirá la cuenta.</span>

        <div className="flex flex-wrap justify-end gap-2">
          <Boton onClick={onCancelar}>Cancelar</Boton>
          <Boton onClick={onCambiarForma}>Cambiar medio de pago</Boton>
          <Boton principal onClick={() => onCobrado([{ forma: 'transferencia', monto }])}>Ya entró: cobrar</Boton>
        </div>
      </section>
    </div>
  )
}
