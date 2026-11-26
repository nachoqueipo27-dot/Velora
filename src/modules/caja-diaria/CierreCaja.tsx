import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useCajaStore } from '../../store/cajaStore'
import { Lock } from 'lucide-react'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Pastilla, campo, etiqueta } from './ui'
import { imprimirCierre } from '../../lib/ticket/imprimir'
import { useSessionStore } from '../../store/sessionStore'
import { toast } from '../../store/toastStore'

const money = formatearPesos
const hoyISO = () => new Date().toISOString().split('T')[0]
const fechaLarga = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const DESGLOSE: { key: 'totalEfectivo' | 'totalTransferencia' | 'totalTarjeta'; label: string; barra: string }[] = [
  { key: 'totalEfectivo',      label: 'Efectivo',      barra: 'bg-ok' },
  { key: 'totalTransferencia', label: 'Transferencia', barra: 'bg-info' },
  { key: 'totalTarjeta',       label: 'Tarjeta',       barra: 'bg-alerta' },
]

/** Cierre de caja del día: desglose por forma de pago, notas y el cierre (o lo ya cerrado). */
export const CierreCaja = () => {
  const { resumenHoy, diaYaCerrado, cerrarCaja, cierresCaja, cargarHistorialCierres } = useCajaStore()
  const ed = useEdicion('caja-diaria')
  const [notas, setNotas] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [cerrando, setCerrando] = useState(false)

  useEffect(() => { cargarHistorialCierres() }, [cargarHistorialCierres])

  const cierreHoy = cierresCaja.find(c => c.fecha === hoyISO())

  if (!resumenHoy) return null

  const maxForma = Math.max(1, ...DESGLOSE.map(d => resumenHoy[d.key]))

  const confirmarCierre = async () => {
    setCerrando(true)
    const r = resumenHoy
    const ok = await cerrarCaja(notas)
    await cargarHistorialCierres()
    // Ticket de cierre de caja (si está activado en Configuración → Ticket).
    if (ok && r) {
      const impreso = await imprimirCierre({
        fecha: new Date().toISOString(), cerradoPor: useSessionStore.getState().usuario?.nombre ?? 'Sistema',
        efectivo: r.totalEfectivo, transferencia: r.totalTransferencia, tarjeta: r.totalTarjeta, devoluciones: r.totalDevoluciones,
        gastos: r.totalGastos, gastosEfectivo: r.gastos.filter(g => g.cuentaId == null).reduce((t, g) => t + g.monto, 0),
        saldoNeto: r.saldoNeto, ventas: r.cobros.filter(c => c.ventaPosId != null).length, notas: notas.trim() || null,
      })
      if (impreso && !impreso.ok) toast.error(`La caja quedó cerrada, pero no se pudo imprimir el ticket: ${impreso.mensaje}`)
    }
    setCerrando(false)
    setConfirmar(false)
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4 p-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-seccion capitalize text-texto-2">{fechaLarga(hoyISO())}</p>
        {diaYaCerrado && <Pastilla tono="ok">{cierreHoy ? `Caja cerrada — ${new Date(cierreHoy.fecha + 'T00:00:00').toLocaleDateString('es-AR')}` : 'Caja cerrada'}</Pastilla>}
      </div>

      {/* Desglose por forma de pago */}
      <div className="flex flex-col gap-3 rounded-tarjeta border border-borde p-4">
        <span className="font-mono text-etiqueta uppercase text-texto-3">Desglose por forma de pago</span>
        {DESGLOSE.map(d => (
          <div key={d.key} className="flex items-center gap-3">
            <span className="w-28 text-[13px] text-texto-2">{d.label}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-superficie-suave">
              <div className={cn('h-full rounded-full transition-all duration-700', d.barra)} style={{ width: `${Math.max(0, resumenHoy[d.key] / maxForma) * 100}%` }} />
            </div>
            <span className="w-28 text-right font-mono text-[13px] font-medium tabular-nums">{money(resumenHoy[d.key])}</span>
          </div>
        ))}
        {resumenHoy.totalDevoluciones > 0 && (
          <p className="text-[12px] text-texto-3">
            Incluye devoluciones por <span className="font-mono text-error">− {money(resumenHoy.totalDevoluciones)}</span>, restadas del medio con que se devolvieron.
          </p>
        )}
        <div className="flex items-center justify-between border-t border-borde pt-3 text-seccion">
          <span className="text-texto-2">Saldo neto del día</span>
          <span className={cn('font-mono font-semibold tabular-nums', resumenHoy.saldoNeto < 0 && 'text-error')}>{money(resumenHoy.saldoNeto)}</span>
        </div>
      </div>

      {diaYaCerrado && cierreHoy ? (
        <div className="flex flex-col gap-2 rounded-tarjeta border border-borde p-4">
          <div className="flex items-center gap-2 text-ok"><Lock size={14} /><span className="text-[13px] font-medium">Caja cerrada</span></div>
          <div className="grid grid-cols-2 gap-y-1 text-[13px]">
            <span className="text-texto-2">Saldo neto</span>
            <span className="text-right font-mono tabular-nums">{money(cierreHoy.saldoNeto)}</span>
            <span className="text-texto-2">Cerrado por</span>
            <span className="text-right">{cierreHoy.cerradoPor}</span>
            {cierreHoy.notas && <><span className="text-texto-2">Notas</span><span className="text-right">{cierreHoy.notas}</span></>}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <label className={etiqueta}>Notas del cierre (opcional)
            <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={2} placeholder="Observaciones del día…"
              className={cn(campo, 'h-auto resize-none py-2')} />
          </label>
          <div className="flex justify-end">
            <Boton principal onClick={() => setConfirmar(true)} {...ed}><Lock size={14} />Cerrar caja del día</Boton>
          </div>
        </div>
      )}

      <Dialogo abierto={confirmar} titulo="Cerrar caja del día" onCerrar={() => setConfirmar(false)}
        acciones={<>
          <Boton onClick={() => setConfirmar(false)} disabled={cerrando}>Cancelar</Boton>
          <Boton principal onClick={confirmarCierre} disabled={cerrando} {...ed}>{cerrando ? 'Cerrando…' : 'Cerrar caja'}</Boton>
        </>}>
        <div className="flex flex-col gap-3 pb-1">
          <p className="text-[13px] text-texto-2">
            ¿Cerrar la caja del día <span className="capitalize text-texto">{fechaLarga(hoyISO())}</span>?
          </p>
          <p className="text-[12px] text-alerta">Una vez cerrada no podrás modificar los registros de hoy.</p>
          <div className="flex items-center justify-between rounded-control border border-borde px-3 py-2">
            <span className="text-[12px] text-texto-2">Saldo neto</span>
            <span className={cn('font-mono text-[16px] font-semibold tabular-nums', resumenHoy.saldoNeto >= 0 ? 'text-ok' : 'text-error')}>{money(resumenHoy.saldoNeto)}</span>
          </div>
        </div>
      </Dialogo>
    </div>
  )
}
