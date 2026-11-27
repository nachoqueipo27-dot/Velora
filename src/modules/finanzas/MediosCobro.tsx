import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { formatearPesos } from '../../lib/dinero'
import { guardarMedio, listarMedios, type Cuenta, type MedioPago } from '../../lib/finanzas/cuentas'
import { calcularComision } from '../../lib/finanzas/sql'
import { toast } from '../../store/toastStore'
import { CampoMonto, campo } from '../../components/finanzas/Dialogos'

const NOMBRE: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', qr: 'QR Mercado Pago', saldo_favor: 'Saldo a favor' }
const EJEMPLO = 1000000 // $ 10.000, para mostrar cuánto se queda el medio

/** Pestaña Medios de cobro: a qué cuenta va cada forma de pago y cuánto cobra de comisión. */
export const MediosCobro = ({ cuentas, puedeEditar }: { cuentas: Cuenta[]; puedeEditar: boolean }) => {
  const [medios, setMedios] = useState<MedioPago[]>([])
  useEffect(() => { listarMedios().then(setMedios).catch(e => console.error('medios', e)) }, [])

  const guardar = async (m: MedioPago) => {
    try {
      await guardarMedio(m)
      setMedios(l => l.map(x => (x.formaPago === m.formaPago ? m : x)))
      toast.success('Guardado: se aplica a los cobros desde ahora')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <section className="flex flex-col rounded-panel border border-borde bg-superficie p-5">
        <h2 className="text-titulo font-semibold">Medios de cobro</h2>
        <p className="mt-1 text-[13px] text-texto-2">
          Cada forma de pago de la caja y del punto de venta suma en su cuenta. Si el medio te cobra comisión, Velora la descuenta en
          cada cobro para que el saldo y el resultado del mes sean los reales. Los cambios valen para los cobros nuevos.
        </p>
        {medios.map(m => m.formaPago === 'saldo_favor'
          ? <FilaSaldoFavor key={m.formaPago} />
          : <FilaMedio key={m.formaPago} m={m} cuentas={cuentas} puedeEditar={puedeEditar} onGuardar={g => void guardar(g)} />)}
      </section>
      <div className="flex items-start gap-2 rounded-tarjeta border border-borde bg-fondo px-3.5 py-3 text-[13px] leading-relaxed text-texto-2">
        <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
        <span>
          Valores de referencia de Mercado Pago: QR y dinero en cuenta 0,8% + IVA; débito 1,35%; crédito 5,99%. Dependen del plazo en que
          elegiste cobrar (cuanto antes, más caro) y cambian seguido: revisalos en tu cuenta de Mercado Pago o en la liquidación de tu tarjeta
          antes de cargarlos. "IVA sobre la comisión" suma el 21% a la comisión, como lo cobran ellos.
        </span>
      </div>
    </div>
  )
}

/** Saldo a favor de clientes: medio sin cuenta ni comisión (no es dinero, no se configura). */
const FilaSaldoFavor = () => (
  <div className="mt-3 flex flex-col gap-1 border-t border-borde pt-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <div className="text-seccion font-semibold">Saldo a favor</div>
      <div className="text-[12px] text-texto-3">Sin cuenta · Sin comisión</div>
    </div>
    <p className="text-[12px] text-texto-3">
      Lo que el cliente paga con su saldo a favor (de una devolución o de la diferencia de un cambio). No mueve dinero: no suma a
      ninguna cuenta ni a la caja, y los reportes lo muestran aparte.
    </p>
  </div>
)

const FilaMedio = ({ m, cuentas, puedeEditar, onGuardar }: { m: MedioPago; cuentas: Cuenta[]; puedeEditar: boolean; onGuardar: (m: MedioPago) => void }) => {
  const [borrador, setBorrador] = useState(m)
  const [pct, setPct] = useState(String(m.comisionPct).replace('.', ','))
  useEffect(() => { setBorrador(m); setPct(String(m.comisionPct).replace('.', ',')) }, [m])
  const cambio = JSON.stringify(borrador) !== JSON.stringify(m)
  const ejemplo = calcularComision(EJEMPLO, borrador)

  return (
    <fieldset disabled={!puedeEditar} className="m-0 mt-3 flex flex-col gap-2 border-t border-borde p-0 pt-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[120px] flex-[1_1_120px]">
          <div className="text-seccion font-semibold">{NOMBRE[m.formaPago] ?? m.formaPago}</div>
          <div className="text-[12px] text-texto-3">{ejemplo > 0 ? `De $ 10.000 te quedan ${formatearPesos(EJEMPLO - ejemplo)}` : 'Sin comisión'}</div>
        </div>
        <label className="flex flex-col gap-1 text-[12px] text-texto-2">Va a la cuenta
          <select value={borrador.cuentaId ?? ''} onChange={e => setBorrador({ ...borrador, cuentaId: e.target.value === '' ? null : Number(e.target.value) })} className={`${campo} w-44`}>
            <option value="">Caja (por defecto)</option>
            {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-texto-2">Comisión %
          <input value={pct} inputMode="decimal" onChange={e => setPct(e.target.value)}
            onBlur={() => { const n = Number(pct.replace(',', '.')); setBorrador({ ...borrador, comisionPct: Number.isFinite(n) && n >= 0 ? n : 0 }) }}
            className={`${campo} w-24 text-right font-mono`} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-texto-2">Fija por cobro
          <div className="w-32"><CampoMonto valor={borrador.comisionFija} onCambiar={v => setBorrador({ ...borrador, comisionFija: v })} /></div>
        </label>
        <label className="flex h-10 items-center gap-2 text-[13px]">
          <input type="checkbox" className="accent-acento" checked={borrador.ivaSobreComision}
            onChange={e => setBorrador({ ...borrador, ivaSobreComision: e.target.checked })} />IVA sobre la comisión
        </label>
        <button type="button" onClick={() => onGuardar(borrador)} disabled={!cambio}
          className="h-10 rounded-pastilla bg-texto px-4 font-medium text-superficie hover:opacity-90 disabled:opacity-30">Guardar</button>
      </div>
      <p className="text-[12px] text-texto-3">
        {m.formaPago === 'efectivo' ? 'El efectivo normalmente va a Caja y no tiene comisión.'
          : m.formaPago === 'transferencia' ? 'Las transferencias suelen entrar al banco sin comisión.'
          : 'Poné el % que te cobra tu medio (Mercado Pago, Posnet…) por cada venta.'}
      </p>
    </fieldset>
  )
}
