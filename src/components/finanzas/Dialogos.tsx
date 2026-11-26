import { useEffect, useState, type ReactNode } from 'react'
import { aCentavos, aPesos, formatearPesos } from '../../lib/dinero'
import { cobrarDeuda, crearPorCobrar, hoyMasDias, pagarDeuda, type PorCobrar, type PorPagar } from '../../lib/finanzas/deudas'
import { listarCuentas, type Cuenta } from '../../lib/finanzas/cuentas'
import { FORMAS_PAGO_CAJA } from '../../types/caja'
import { toast } from '../../store/toastStore'

// Diálogos de Finanzas que se usan desde varias pantallas (cliente, presupuesto, OT, proveedor).

export const campo = 'h-10 w-full rounded-control border border-borde-fuerte bg-superficie px-3 text-cuerpo text-texto outline-none focus:border-texto disabled:opacity-50'
export const etiqueta = 'flex flex-col gap-1.5 text-[13px] text-texto-2'

/** Marco de diálogo con los tokens nuevos. */
export const Dialogo = ({ titulo, subtitulo, children, onCerrar, acciones, ancho = 'w-[440px]' }: {
  titulo: string; subtitulo?: ReactNode; children: ReactNode; onCerrar: () => void; acciones: ReactNode; ancho?: string
}) => (
  <div className="fixed inset-0 z-[950] flex items-center justify-center bg-texto/30 p-6" onMouseDown={e => { if (e.target === e.currentTarget) onCerrar() }}>
    <div role="dialog" aria-modal="true" className={`flex max-h-[90vh] ${ancho} max-w-full flex-col gap-4 overflow-y-auto rounded-panel border border-borde bg-superficie p-6 text-cuerpo text-texto`}>
      <div>
        <h2 className="text-titulo font-semibold">{titulo}</h2>
        {subtitulo && <p className="mt-1 text-[13px] text-texto-2">{subtitulo}</p>}
      </div>
      {children}
      <div className="flex justify-end gap-2">{acciones}</div>
    </div>
  </div>
)

export const BotonSecundario = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className="h-10 rounded-pastilla border border-borde-fuerte px-4 hover:bg-superficie-suave disabled:opacity-50">{children}</button>
)
export const BotonPrincipal = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className="h-10 rounded-pastilla bg-texto px-4 font-medium text-superficie hover:opacity-90 disabled:opacity-40">{children}</button>
)

/** Campo de monto en pesos ("12.500,50") que trabaja en centavos. */
export const CampoMonto = ({ valor, onCambiar, autoFocus }: { valor: number; onCambiar: (c: number) => void; autoFocus?: boolean }) => {
  const [texto, setTexto] = useState(valor ? String(aPesos(valor)).replace('.', ',') : '')
  useEffect(() => { setTexto(valor ? String(aPesos(valor)).replace('.', ',') : '') }, [valor])
  return (
    <input value={texto} autoFocus={autoFocus} inputMode="decimal" placeholder="0,00"
      onChange={e => setTexto(e.target.value)} onBlur={() => onCambiar(aCentavos(texto))}
      className={`${campo} text-right font-mono`} />
  )
}

/** Cobrar una deuda (total o parcial): crea el cobro del día en la caja. */
export const DialogoCobrar = ({ deuda, onCerrar, onListo }: { deuda: PorCobrar; onCerrar: () => void; onListo: () => void }) => {
  const [monto, setMonto] = useState(deuda.saldo)
  const [forma, setForma] = useState('efectivo')
  const [guardando, setGuardando] = useState(false)
  const cobrar = async () => {
    setGuardando(true)
    try {
      await cobrarDeuda(deuda.id, monto, forma)
      toast.success(`Cobrado ${formatearPesos(monto)}: ya figura en la caja de hoy`)
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cobrar') }
    finally { setGuardando(false) }
  }
  return (
    <Dialogo titulo={`Cobrar a ${deuda.clienteNombre}`} onCerrar={onCerrar}
      subtitulo={<>{deuda.descripcion || 'Deuda'} · debe <strong className="text-texto">{formatearPesos(deuda.saldo)}</strong>{deuda.cobrado > 0 ? ` (ya pagó ${formatearPesos(deuda.cobrado)})` : ''}</>}
      acciones={<><BotonSecundario onClick={onCerrar}>Cancelar</BotonSecundario>
        <BotonPrincipal onClick={() => void cobrar()} disabled={guardando || !(monto > 0) || monto > deuda.saldo}>{guardando ? 'Cobrando…' : 'Cobrar'}</BotonPrincipal></>}>
      <label className={etiqueta}>Monto
        <CampoMonto valor={monto} onCambiar={setMonto} autoFocus />
        <span className="text-[12px] text-texto-3">Podés cobrar una parte: el resto sigue a cobrar.</span>
      </label>
      <label className={etiqueta}>Forma de pago
        <select value={forma} onChange={e => setForma(e.target.value)} className={campo}>
          {FORMAS_PAGO_CAJA.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
      </label>
    </Dialogo>
  )
}

/** Cuentas activas para elegir de dónde sale o adónde va la plata. */
export function useCuentas(): Cuenta[] {
  const [cuentas, setCuentas] = useState<Cuenta[]>([])
  useEffect(() => { listarCuentas().then(setCuentas).catch(e => console.error('cuentas', e)) }, [])
  return cuentas
}

/** Pagar (total o parcial) una cuenta por pagar desde una cuenta. */
export const DialogoPagar = ({ deuda, onCerrar, onListo }: { deuda: PorPagar; onCerrar: () => void; onListo: () => void }) => {
  const cuentas = useCuentas()
  const [monto, setMonto] = useState(deuda.saldo)
  const [cuentaId, setCuentaId] = useState<number | null>(null)
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { if (cuentaId === null && cuentas.length) setCuentaId(cuentas[0].id) }, [cuentas, cuentaId])
  const pagar = async () => {
    if (cuentaId === null) return
    setGuardando(true)
    try {
      await pagarDeuda(deuda.id, monto, cuentaId, nota)
      toast.success(`Pagado ${formatearPesos(monto)}`)
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo pagar') }
    finally { setGuardando(false) }
  }
  return (
    <Dialogo titulo={`Pagar a ${deuda.proveedorNombre}`} onCerrar={onCerrar}
      subtitulo={<>{deuda.descripcion || 'Cuenta a pagar'} · le debés <strong className="text-texto">{formatearPesos(deuda.saldo)}</strong></>}
      acciones={<><BotonSecundario onClick={onCerrar}>Cancelar</BotonSecundario>
        <BotonPrincipal onClick={() => void pagar()} disabled={guardando || cuentaId === null || !(monto > 0) || monto > deuda.saldo}>{guardando ? 'Pagando…' : 'Pagar'}</BotonPrincipal></>}>
      <label className={etiqueta}>Monto
        <CampoMonto valor={monto} onCambiar={setMonto} autoFocus />
        <span className="text-[12px] text-texto-3">Podés pagar una parte: el resto sigue a pagar.</span>
      </label>
      <label className={etiqueta}>Sale de la cuenta
        <select value={cuentaId ?? ''} onChange={e => setCuentaId(Number(e.target.value))} className={campo}>
          {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre} · {formatearPesos(c.saldo)}</option>)}
        </select>
      </label>
      <label className={etiqueta}>Nota (opcional)
        <input value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej.: transferencia 23/11" className={campo} />
      </label>
    </Dialogo>
  )
}

/** "Dejar a cobrar" un presupuesto aprobado o una OT entregada sin cobrar. */
export const DialogoDejarACobrar = ({ origen, origenId, clienteId, clienteNombre, descripcion, montoSugerido, onCerrar, onListo }: {
  origen: 'presupuesto' | 'ot'; origenId: number; clienteId: number | null; clienteNombre: string
  descripcion: string; montoSugerido: number; onCerrar: () => void; onListo: () => void
}) => {
  const [monto, setMonto] = useState(montoSugerido)
  const [vencimiento, setVencimiento] = useState(hoyMasDias(15))
  const [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    setGuardando(true)
    try {
      await crearPorCobrar({ clienteId, origen, origenId, descripcion, monto, vencimiento })
      toast.success(`Queda a cobrar ${formatearPesos(monto)} a ${clienteNombre}`)
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
    finally { setGuardando(false) }
  }
  return (
    <Dialogo titulo="Dejar a cobrar" subtitulo={`${descripcion} · ${clienteNombre}. Aparece en la ficha del cliente y en Finanzas → Por cobrar.`} onCerrar={onCerrar}
      acciones={<><BotonSecundario onClick={onCerrar}>Cancelar</BotonSecundario>
        <BotonPrincipal onClick={() => void guardar()} disabled={guardando || !(monto > 0)}>{guardando ? 'Guardando…' : 'Dejar a cobrar'}</BotonPrincipal></>}>
      <label className={etiqueta}>Monto<CampoMonto valor={monto} onCambiar={setMonto} autoFocus /></label>
      <label className={etiqueta}>Vence el
        <input type="date" value={vencimiento} onChange={e => setVencimiento(e.target.value)} className={campo} />
      </label>
    </Dialogo>
  )
}
