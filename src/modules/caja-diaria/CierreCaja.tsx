import { useEffect, useMemo, useState } from 'react'
import { Calculator, Lock } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useCajaStore } from '../../store/cajaStore'
import { useSessionStore } from '../../store/sessionStore'
import { toast } from '../../store/toastStore'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { listarCuentas, type Cuenta } from '../../lib/finanzas/cuentas'
import { useAperturaStore } from '../../lib/caja/apertura'
import {
  BILLETES, calcularDiferencias, esperadoDelDia, leerUmbral, registrarCierre, tonoDiferencia, UMBRAL_POR_DEFECTO,
  type Conteo, type Diferencias, type Esperado,
} from '../../lib/caja/cierre'
import { usePuedoVerDiferencias } from '../../lib/caja/usoDiferencias'
import { imprimirCierre } from '../../lib/ticket/imprimir'
import type { MedioCierre } from '../../lib/ticket/contenido'
import { Boton, Pastilla, campo, etiqueta } from './ui'
import { descartarVenta, ventasEnEspera, type VentaEnEspera } from '../../lib/ventasEnEspera'
import { useSinVentaStore } from '../../lib/caja/cobrosSinVenta'
import { ListaSinVenta } from './components/CobrosSinVenta'

// Cierre de caja ciego (desde 2.9.0): primero se cuenta sin ver lo esperado; recién al confirmar
// aparecen esperado, contado y diferencia por medio (a quien tiene el permiso "Ver diferencias del
// cierre"). Después: fondo para mañana y retiro del resto a Finanzas.

const money = formatearPesos
const conSigno = (d: number) => (d === 0 ? money(0) : `${d > 0 ? '+' : '−'} ${money(Math.abs(d))}`)
const aTexto = (c: number) => (c ? String(c / 100).replace('.', ',') : '')

type Paso = 'contar' | 'resultado'

const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>

/** Campo de pesos. */
const Pesos = ({ label, valor, onCambiar, ayuda }: { label: string; valor: string; onCambiar: (v: string) => void; ayuda: string }) => (
  <label className={etiqueta}>{label}
    <input value={valor} onChange={e => onCambiar(e.target.value)} inputMode="decimal" placeholder="0" className={cn(campo, 'font-mono text-[15px]')} />
    <Ayuda>{ayuda}</Ayuda>
  </label>
)

export const CierreCaja = () => {
  const { resumenHoy, diaYaCerrado, cierresCaja, cargarHistorialCierres, cargarCajaHoy } = useCajaStore()
  const ed = useEdicion('caja-diaria')
  const ve = usePuedoVerDiferencias()
  const { apertura, cargar: cargarApertura } = useAperturaStore()
  const [cuentas, setCuentas] = useState<Cuenta[]>([])
  const [umbral, setUmbral] = useState(UMBRAL_POR_DEFECTO)
  const [paso, setPaso] = useState<Paso>('contar')
  const [efectivo, setEfectivo] = useState('')
  const [porBillete, setPorBillete] = useState(false)
  const [billetes, setBilletes] = useState<Record<number, string>>({})
  const [monedas, setMonedas] = useState('')
  const [mp, setMp] = useState('')
  const [transferencia, setTransferencia] = useState('')
  const [tarjeta, setTarjeta] = useState('')
  const [notas, setNotas] = useState('')
  const [motivo, setMotivo] = useState('')
  const [fondo, setFondo] = useState('')
  const [destino, setDestino] = useState<string>('dueno')
  const [cerrando, setCerrando] = useState(false)
  const [enEspera, setEnEspera] = useState<VentaEnEspera[]>([])
  const cargarEspera = () => { ventasEnEspera().then(setEnEspera).catch(() => setEnEspera([])) }
  // Asignar un cobro de Mercado Pago sin venta puede cobrar una venta en espera.
  const sinVenta = useSinVentaStore(s => s.cobros.length)
  useEffect(() => { cargarEspera() }, [sinVenta])

  useEffect(() => { cargarHistorialCierres() }, [cargarHistorialCierres])
  useEffect(() => { cargarApertura().catch(() => {}) }, [cargarApertura])
  useEffect(() => { listarCuentas().then(setCuentas).catch(() => setCuentas([])); leerUmbral().then(setUmbral).catch(() => {}) }, [])

  // Efectivo por billete: suma sola.
  const sumaBilletes = useMemo(
    () => BILLETES.reduce((t, b) => t + b * (Number(billetes[b]) || 0), 0) + aCentavos(monedas),
    [billetes, monedas])

  if (!resumenHoy || ve === null) return null

  const hoy = new Date().toISOString().split('T')[0]
  const cierreHoy = cierresCaja.find(c => c.fecha === hoy)
  const cajaCuenta = cuentas.find(c => c.tipo === 'efectivo') ?? null
  const destinos = cuentas.filter(c => c.activa && c.id !== cajaCuenta?.id)
  const efectivoContado = porBillete ? sumaBilletes : aCentavos(efectivo)

  const conteo: Conteo = {
    efectivo: efectivoContado, transferencia: aCentavos(transferencia), tarjeta: aCentavos(tarjeta), mercadopago: aCentavos(mp),
    billetes: porBillete ? { ...Object.fromEntries(BILLETES.map(b => [String(b), Number(billetes[b]) || 0])), monedas: aCentavos(monedas) } : null,
  }
  const esperado: Esperado = esperadoDelDia(resumenHoy, apertura, cajaCuenta?.id ?? null)
  const dif: Diferencias = calcularDiferencias(esperado, conteo)
  const hayDiferencia = dif.efectivo !== 0 || dif.transferencia !== 0 || dif.tarjeta !== 0 || dif.mercadopago !== 0
  const fondoNum = fondo === '' ? Math.min(conteo.efectivo, esperado.fondoInicial) : aCentavos(fondo)
  const retiro = conteo.efectivo - fondoNum
  const fondoInvalido = fondoNum < 0 || fondoNum > conteo.efectivo
  const faltaMotivo = ve && hayDiferencia && motivo.trim() === ''

  const medios: MedioCierre[] = [
    { nombre: 'Efectivo', esperado: esperado.efectivo, contado: conteo.efectivo, diferencia: dif.efectivo },
    { nombre: 'Mercado Pago (QR y alias)', esperado: esperado.mercadopago, contado: conteo.mercadopago, diferencia: dif.mercadopago },
    { nombre: 'Transferencias a otras cuentas', esperado: esperado.transferencia, contado: conteo.transferencia, diferencia: dif.transferencia },
    { nombre: 'Tarjeta', esperado: esperado.tarjeta, contado: conteo.tarjeta, diferencia: dif.tarjeta },
  ]

  const cerrar = async () => {
    setCerrando(true)
    try {
      const nombreDestino = destino === 'dueno' ? 'del dueño' : `a ${cuentas.find(c => String(c.id) === destino)?.nombre ?? 'Finanzas'}`
      const r = await registrarCierre({
        resumen: resumenHoy, esperado, conteo, motivo: motivo.trim() || null, notas: notas.trim() || null,
        fondoManana: fondoNum, retiroDestino: destino === 'dueno' ? 'dueno' : Number(destino),
      })
      await cargarCajaHoy(); await cargarHistorialCierres(); await cargarApertura()
      toast.success(ve ? 'Caja cerrada' : 'Cierre registrado')
      // Ticket de cierre (si está activado): con esperado y diferencia solo para quien puede verlos.
      const impreso = await imprimirCierre({
        fecha: new Date().toISOString(), cerradoPor: useSessionStore.getState().usuario?.nombre ?? 'Sistema',
        ventas: resumenHoy.cobros.filter(c => c.ventaPosId != null).length, devoluciones: resumenHoy.totalDevoluciones,
        gastos: resumenHoy.totalGastos, fondoInicial: esperado.fondoInicial, medios, verDiferencias: ve,
        motivo: motivo.trim() || null, fondoManana: fondoNum, retiro: r.retiro, retiroDestino: nombreDestino, notas: notas.trim() || null,
      })
      if (impreso && !impreso.ok) toast.error(`La caja quedó cerrada, pero no se pudo imprimir el ticket: ${impreso.mensaje}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo cerrar la caja')
    } finally { setCerrando(false) }
  }

  // ── Ya cerrada ────────────────────────────────────────────────────────────
  if (diaYaCerrado) {
    const c = cierreHoy
    return (
      <div className="flex max-w-3xl flex-col gap-3 p-[18px]">
        <div className="flex items-center gap-2 text-ok"><Lock size={15} /><span className="text-seccion font-medium">{ve ? 'Caja cerrada' : 'Cierre registrado'}</span></div>
        {c && (
          <div className="grid grid-cols-2 gap-y-1.5 rounded-tarjeta border border-borde p-4 text-[13px]">
            <span className="text-texto-2">Contó y cerró</span><span className="text-right">{c.contadoPor ?? c.cerradoPor}</span>
            {c.efectivoContado != null && <><span className="text-texto-2">Efectivo contado</span><span className="text-right font-mono">{money(c.efectivoContado)}</span></>}
            {ve && c.diferenciaEfectivo != null && <><span className="text-texto-2">Diferencia de efectivo</span><span className={cn('text-right font-mono', c.diferenciaEfectivo !== 0 && 'text-alerta')}>{conSigno(c.diferenciaEfectivo)}</span></>}
            {c.fondoManana != null && <><span className="text-texto-2">Fondo para mañana</span><span className="text-right font-mono">{money(c.fondoManana)}</span></>}
            {!!c.retiro && <><span className="text-texto-2">Retiro</span><span className="text-right font-mono">{money(c.retiro)}</span></>}
          </div>
        )}
        <p className="text-[12px] text-texto-3">El detalle de cada cierre está en Historial.</p>
      </div>
    )
  }

  // ── Contar ────────────────────────────────────────────────────────────────
  if (paso === 'contar') {
    return (
      <div className="flex max-w-3xl flex-col gap-4 p-[18px]" data-ayuda="conteo-caja">
        <div>
          <h3 className="text-[15px] font-semibold">Contá la caja</h3>
          <p className="mt-0.5 text-[13px] text-texto-2">Cargá lo que contás y lo que dicen tus apps y el posnet. Velora no muestra cuánto debería haber: lo compara cuando confirmás.</p>
        </div>

        {enEspera.length > 0 && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
            <span className="min-w-0 flex-1">
              <span className="font-medium">Hay {enEspera.length} venta{enEspera.length === 1 ? '' : 's'} en espera sin cobrar</span>
              <span className="text-texto-2"> · {enEspera.map(v => v.nombre || new Date(v.creadoEn).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })).join(', ')}. Cobralas en el Punto de venta o descartalas (queda en el Historial).</span>
            </span>
            <Boton className="h-8 px-3" {...ed} onClick={() => void Promise.all(enEspera.map(v => descartarVenta(v.id, 'al cerrar la caja'))).then(() => { cargarEspera(); toast.success('Ventas en espera descartadas') })}>Descartarlas</Boton>
          </div>
        )}

        <ListaSinVenta />

        <div className="flex flex-col gap-2 rounded-tarjeta border border-borde p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-seccion font-medium">Efectivo</span>
            <button type="button" onClick={() => setPorBillete(v => !v)} className="flex items-center gap-1.5 text-[12px] text-texto-2 hover:text-texto">
              <Calculator size={13} />{porBillete ? 'Cargar el total' : 'Contar por billete'}
            </button>
          </div>
          {porBillete ? (
            <div className="flex flex-col gap-1.5">
              {BILLETES.map(b => (
                <label key={b} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="w-24 font-mono">{money(b, { sinCentavosSiCero: true })}</span>
                  <span className="text-texto-3">×</span>
                  <input value={billetes[b] ?? ''} onChange={e => setBilletes(s => ({ ...s, [b]: e.target.value.replace(/\D/g, '') }))} inputMode="numeric" placeholder="0"
                    aria-label={`Billetes de ${money(b, { sinCentavosSiCero: true })}`} className={cn(campo, 'h-9 w-24 text-right font-mono')} />
                  <span className="w-28 text-right font-mono text-texto-2">{money(b * (Number(billetes[b]) || 0), { sinCentavosSiCero: true })}</span>
                </label>
              ))}
              <label className="flex items-center justify-between gap-3 text-[13px]">
                <span className="w-24">Monedas</span><span className="text-texto-3">$</span>
                <input value={monedas} onChange={e => setMonedas(e.target.value)} inputMode="decimal" placeholder="0" aria-label="Monedas" className={cn(campo, 'h-9 w-24 text-right font-mono')} />
                <span className="w-28" />
              </label>
              <div className="flex justify-between border-t border-borde pt-2 text-seccion font-semibold"><span>Total contado</span><span className="font-mono">{money(sumaBilletes)}</span></div>
            </div>
          ) : (
            <input value={efectivo} onChange={e => setEfectivo(e.target.value)} inputMode="decimal" placeholder="0" autoFocus aria-label="Efectivo contado" className={cn(campo, 'font-mono text-[15px]')} />
          )}
          <Ayuda>Todo el efectivo que hay en la caja ahora, incluido el fondo con el que abriste.</Ayuda>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-3">
          <Pesos label="Mercado Pago / QR" valor={mp} onCambiar={setMp} ayuda="Lo que entró hoy a Mercado Pago (QR y transferencias al alias), según la app." />
          <Pesos label="Transferencias a otras cuentas" valor={transferencia} onCambiar={setTransferencia} ayuda="Lo que entró hoy por transferencia a tu banco (no al alias de Mercado Pago), según tu home banking." />
          <Pesos label="Tarjeta" valor={tarjeta} onCambiar={setTarjeta} ayuda="El total del cierre de lote del posnet." />
        </div>

        <label className={etiqueta}>Notas del cierre (opcional)
          <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={2} placeholder="Observaciones del día…" className={cn(campo, 'h-auto resize-none py-2')} />
        </label>
        <div className="flex justify-end">
          <Boton principal data-ayuda="confirmar-conteo" onClick={() => { setFondo(''); setPaso('resultado') }} {...ed}>Confirmar conteo</Boton>
        </div>
      </div>
    )
  }

  // ── Resultado ─────────────────────────────────────────────────────────────
  return (
    <div className="flex max-w-3xl flex-col gap-4 p-[18px]">
      {ve ? (
        <div data-ayuda="diferencias-caja" className="overflow-hidden rounded-tarjeta border border-borde">
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
              <th className="px-4 py-2.5 font-normal">Medio</th><th className="px-3 py-2.5 text-right font-normal">Esperado</th>
              <th className="px-3 py-2.5 text-right font-normal">Contado</th><th className="px-4 py-2.5 text-right font-normal">Diferencia</th>
            </tr></thead>
            <tbody>
              {medios.map(m => (
                <tr key={m.nombre} className="border-b border-borde last:border-0">
                  <td className="px-4 py-2.5">{m.nombre}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-texto-2">{m.esperado != null ? money(m.esperado) : '—'}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{money(m.contado)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Pastilla tono={tonoDiferencia(m.diferencia ?? 0, umbral)}>
                      {m.diferencia === 0 ? 'Justo' : `${(m.diferencia ?? 0) < 0 ? 'Faltan' : 'Sobran'} ${money(Math.abs(m.diferencia ?? 0))}`}
                    </Pastilla>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-borde bg-fondo px-4 py-2 text-[12px] text-texto-2">
            Efectivo esperado = fondo inicial {money(esperado.fondoInicial)} + cobros en efectivo − gastos pagados con la caja.
            Mercado Pago: los cobros con QR y las transferencias al alias verificadas. Ámbar: hasta {money(umbral)}; rojo: más.
          </div>
        </div>
      ) : (
        <div className="rounded-tarjeta border border-borde bg-fondo p-4 text-[13px] text-texto-2">
          Conteo cargado. La comparación con lo esperado la revisa el encargado o el dueño en el Historial de la Caja.
        </div>
      )}

      {resumenHoy.sinVerificar.length > 0 && (
        <div role="alert" className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
          <span className="font-medium">{resumenHoy.sinVerificar.length} cobro{resumenHoy.sinVerificar.length === 1 ? '' : 's'} con Mercado Pago sin verificar</span>
          <span className="text-texto-2"> · {resumenHoy.sinVerificar.map(c => `${c.concepto ?? 'Cobro'} ${money(c.monto)}`).join(', ')}. Se registraron sin internet o sin soporte: confirmá en la app de Mercado Pago que entraron.</span>
        </div>
      )}

      {resumenHoy.totalPropinas > 0 && (
        <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-tarjeta border border-borde px-4 py-3 text-[13px]">
          <span><span className="font-medium">Propinas</span><span className="text-texto-2"> · las dejaron las mesas al pagar con Mercado Pago. Están incluidas en Mercado Pago, pero no son ventas: son de los mozos.</span></span>
          <span className="font-mono font-medium">{money(resumenHoy.totalPropinas)}</span>
        </div>
      )}

      {ve && hayDiferencia && (
        <label className={etiqueta}>Motivo de la diferencia *
          <input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={200} placeholder="Ej.: se dio mal un vuelto, un gasto sin cargar…" className={cn(campo, faltaMotivo && 'border-error')} />
          <Ayuda>Queda en el cierre y en el ajuste de Finanzas que deja la cuenta Caja igual a lo contado.</Ayuda>
        </label>
      )}

      <div className="flex flex-col gap-3 rounded-tarjeta border border-borde p-4">
        <span className="text-seccion font-medium">Fondo para mañana</span>
        <div className="flex flex-wrap items-end gap-3">
          <label className={cn(etiqueta, 'w-44')}>Queda en la caja
            <input value={fondo === '' ? aTexto(fondoNum) : fondo} onChange={e => setFondo(e.target.value)} inputMode="decimal" className={cn(campo, 'font-mono', fondoInvalido && 'border-error')} />
          </label>
          <label className={cn(etiqueta, 'min-w-[220px] flex-1')}>El resto ({money(Math.max(0, retiro))}) va a
            <select value={destino} onChange={e => setDestino(e.target.value)} className={campo} disabled={retiro <= 0}>
              <option value="dueno">Retiro del dueño</option>
              {destinos.map(c => <option key={c.id} value={c.id}>{c.nombre} (Finanzas)</option>)}
            </select>
          </label>
        </div>
        <Ayuda>
          El fondo es el efectivo con el que arranca la caja mañana (se precarga al abrirla). Lo demás se registra como retiro: pasa a la cuenta que
          elijas en Finanzas o sale como retiro del dueño. {fondoInvalido && <span className="text-error">El fondo no puede ser mayor que el efectivo contado.</span>}
        </Ayuda>
      </div>

      <div className="flex justify-end gap-2">
        <Boton onClick={() => setPaso('contar')} disabled={cerrando}>Volver a contar</Boton>
        <Boton principal onClick={() => void cerrar()} disabled={cerrando || fondoInvalido || faltaMotivo} {...ed} data-ayuda="cerrar-caja"><Lock size={14} />{cerrando ? 'Cerrando…' : 'Cerrar caja'}</Boton>
      </div>
    </div>
  )
}
